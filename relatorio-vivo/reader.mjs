const types=['pdf','docx','xlsx','png','jpg','jpeg','webp']
const limit=300000
const base='/rv-reader/'

export function batches(blocks){
  const chunks=[]
  let chunk=[],size=0
  for(const block of blocks){
    const text=block.text.trim()
    for(let start=0;start<text.length;){
      let end=Math.min(start+3600,text.length)
      if(end<text.length){
        const cut=Math.max(text.lastIndexOf('\n',end),text.lastIndexOf(' ',end))
        if(cut>start+1800)end=cut
      }
      const part=text.slice(start,end).trim()
      start=end
      if(!part)continue
      const cost=part.length+block.ref.length
      if(size+cost>8500||chunk.length>=80){chunks.push(chunk);chunk=[];size=0}
      chunk.push({ref:block.ref,text:part})
      size+=cost
    }
  }
  if(chunk.length)chunks.push(chunk)
  return chunks
}

export async function readDocument(file,progress,signal){
  const ext=file.name.split('.').pop().toLowerCase()
  if(!types.includes(ext))throw Error('Use DOCX, PDF, XLSX, JPG, PNG ou WebP.')
  if(!file.size||file.size>20*1024*1024)throw Error('Selecione um arquivo de até 20 MB que não esteja vazio.')
  const blocks=[],warnings=[]
  let total=0,ocr=null,usedOCR=false
  function add(ref,value){
    signal.throwIfAborted()
    const text=value.replaceAll('\0','').trim()
    if(!text)return
    total+=text.length
    if(total>limit)throw Error('O texto ultrapassa 300 mil caracteres. Divida o arquivo em partes menores.')
    blocks.push({ref,text})
  }
  async function recognize(image){
    signal.throwIfAborted()
    if(!ocr){
      const {default:T}=await import('tesseract.js')
      ocr=await T.createWorker('por',1,{
        langPath:location.origin+base.slice(0,-1),workerPath:location.origin+base+'worker.min.js',
        corePath:location.origin+base+'ocr.wasm.js',workerBlobURL:false,cacheMethod:'none'
      })
      usedOCR=true
    }
    signal.throwIfAborted()
    const {data}=await ocr.recognize(image)
    return data.text.trim()
  }
  try{
    progress('Lendo o arquivo…')
    if(ext==='docx'){
      const {default:mammoth}=await import('mammoth/mammoth.browser.min.js')
      const result=await mammoth.extractRawText({arrayBuffer:await file.arrayBuffer()})
      result.value.split(/\n\s*\n/).forEach((text,i)=>add('Parágrafo '+(i+1),text))
    }else if(ext==='xlsx'){
      const {default:read}=await import('read-excel-file/browser')
      const sheets=await read(await file.arrayBuffer())
      for(const {sheet,data} of sheets){
        let count=0
        for(const [i,row] of data.entries()){
          const line=row.map(v=>v instanceof Date?v.toLocaleString('pt-BR',{timeZone:'UTC',dateStyle:'short',...(v.getUTCHours()||v.getUTCMinutes()?{timeStyle:'short'}:{})}):String(v??'').trim()).join(' | ').replace(/(\s*\|\s*)+$/,'')
          if(!line.trim())continue
          count++
          add(sheet+' · linha '+(i+1),line)
        }
        if(!count)warnings.push('Aba sem texto legível: '+sheet)
      }
    }else if(ext==='pdf'){
      const pdfjs=await import('pdfjs-dist/legacy/build/pdf.mjs')
      pdfjs.GlobalWorkerOptions.workerSrc=base+'pdf.worker.mjs'
      const task=pdfjs.getDocument({data:await file.arrayBuffer(),isEvalSupported:false,useSystemFonts:true})
      try{
        const pdf=await task.promise
        if(pdf.numPages>200)throw Error('Divida o PDF em arquivos de até 200 páginas.')
        for(let i=1;i<=pdf.numPages;i++){
          signal.throwIfAborted()
          const ref='Página '+i
          progress('Lendo página '+i+' de '+pdf.numPages+'…')
          const page=await pdf.getPage(i)
          const {items}=await page.getTextContent()
          let text=items.map(item=>'str' in item?item.str+(item.hasEOL?'\n':' '):'').join('').trim()
          if(text.length<35){
            progress('Reconhecendo texto na página '+i+' de '+pdf.numPages+'…')
            const bounds=page.getViewport({scale:1})
            const viewport=page.getViewport({scale:Math.min(2.5,2400/Math.max(bounds.width,bounds.height))})
            const canvas=document.createElement('canvas')
            canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height)
            await page.render({canvas,viewport}).promise
            const scanned=await recognize(canvas)
            if(scanned.length>text.length)text=scanned
            canvas.width=0
          }
          if(!text)warnings.push(ref+' sem texto legível.')
          for(const paragraph of text.split(/\n\s*\n/))add(ref,paragraph)
          page.cleanup()
        }
      }finally{await task.destroy()}
    }else{
      progress('Reconhecendo texto da imagem em português…')
      const image=await createImageBitmap(file)
      try{
        const ratio=Math.min(2,2800/Math.max(image.width,image.height))
        const canvas=document.createElement('canvas')
        canvas.width=Math.round(image.width*ratio);canvas.height=Math.round(image.height*ratio)
        const ctx=canvas.getContext('2d',{alpha:false})
        ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height)
        ctx.drawImage(image,0,0,canvas.width,canvas.height)
        add('Imagem',await recognize(canvas))
      }finally{image.close()}
    }
    if(!blocks.length)throw Error('Não encontrei texto legível. Tente um arquivo mais nítido ou com texto selecionável.')
    if(usedOCR)warnings.push('Texto reconhecido por OCR. Confira nomes, números e datas.')
    return {chunks:batches(blocks),warnings}
  }finally{if(ocr)await ocr.terminate()}
}
