// Only extracted text is sent for analysis. The approved entries use the same
// versioned write as typed messages, never a separate bulk database mutation.
const panel=$('#importPanel'), upload=$('#upload'), progress=$('#fileProgress')
const review=$('#proposals'), apply=$('#applyFile'), analyzeFile=$('#analyzeFile')
const pageSize=8
let documentJob=null
$('#attach').onclick=()=>upload.click()
function fileStatus(text,error=false){
 $('#fileStatus').textContent=text
 $('#fileStatus').classList.toggle('error',error)
}
function dismissFile(){
 if(documentJob?.saving)return
 documentJob?.controller.abort()
 documentJob=null
 upload.value=''
 panel.hidden=true
 $('#inbox').hidden=false
 review.replaceChildren()
 $('#incoming').focus()
}
$('#dismissFile').onclick=dismissFile

upload.onchange=async()=>{
 const file=upload.files[0]
 if(!file||documentJob||routing)return
 const job=documentJob={file:file.name,controller:new AbortController(),index:0,page:0,items:[],seen:new Set(),busy:true}
 $('#inbox').hidden=true
 panel.hidden=false
 $('#filename').textContent=file.name
 $('#warnings').textContent=''
 $('#dismissFile').textContent='Cancelar'
 $('#paging').hidden=apply.hidden=analyzeFile.hidden=$('#toggleSelection').hidden=true
 progress.hidden=false
 progress.removeAttribute('value')
 fileStatus('Preparando a leitura…')
 try{
   const {readDocument}=await import('/rv-reader/reader.js')
   if(job!==documentJob)return
   const {chunks,warnings}=await readDocument(file,text=>{if(job===documentJob)fileStatus(text)},job.controller.signal)
   if(job!==documentJob)return
   job.chunks=chunks
   $('#warnings').textContent=warnings.slice(0,5).join(' ')+(warnings.length>5?' Outros avisos: '+(warnings.length-5):'')
   fileStatus('Leitura concluída em '+chunks.length+' parte(s). A IA receberá o texto extraído. Confira as sugestões antes de registrar.')
   analyzeFile.hidden=false
   analyzeFile.textContent='Analisar com IA'
   analyzeFile.disabled=false
 }catch(e){
   if(job===documentJob){
     const hint=/^(Use |Selecione |O texto |Divida |Não encontrei )/.test(e.message)?e.message:'Confira o formato e se o arquivo está protegido por senha. Use DOCX, PDF, XLSX, JPG, PNG ou WebP.'
     fileStatus('Não foi possível ler o arquivo. '+hint,true)
   }
 }finally{if(job===documentJob){progress.hidden=true;job.busy=false}}
}
function fileControls(){
 const job=documentJob
 const pendingItems=job.items.filter(r=>!r.done)
 const selected=pendingItems.filter(r=>r.checked)
 const allSelected=pendingItems.filter(r=>r.id).every(r=>r.checked)
 apply.hidden=$('#toggleSelection').hidden=!pendingItems.length
 $('#toggleSelection').textContent=allSelected?'Desmarcar todos':'Selecionar todos'
 apply.textContent='Registrar selecionados ('+selected.length+')'
 apply.disabled=job.busy||!selected.length||selected.some(r=>!r.id||!r.text.trim())
 $('#toggleSelection').disabled=job.busy
 $('#dismissFile').disabled=job.saving===true
 $('#dismissFile').textContent=job.items.some(r=>r.done)?'Fechar':'Cancelar'
 const pages=Math.ceil(job.items.length/pageSize)
 $('#paging').hidden=pages<2
 $('#pageCount').textContent=(job.page+1)+' de '+pages
 $('#prevPage').disabled=job.busy||job.page===0
 $('#nextPage').disabled=job.busy||job.page+1>=pages
}
function renderProposals(){
 const job=documentJob
 const start=job.page*pageSize
 review.innerHTML=job.items.slice(start,start+pageSize).map((entry,i)=>{
   const pos=i+start
   if(entry.done)return '<div class="proposal"><span class="done">Registrado</span> · '+esc(destinationPath(entry.id))+'<p>'+esc(entry.text)+'</p><button data-open="'+entry.id+'">Ver registro</button></div>'
   return '<div class="proposal" data-index="'+pos+'">'+
    '<label><input type="checkbox" '+(entry.checked?'checked':'')+'><b>'+(pos+1)+'. '+esc(entry.ref)+'</b></label>'+
    '<textarea rows="3" maxlength="4800" aria-label="Informação '+(pos+1)+'">'+esc(entry.text)+'</textarea>'+
    '<small class="doubt">'+esc(entry.question||'')+'</small>'+
    '<select aria-label="Destino da informação '+(pos+1)+'">'+destination.innerHTML+'</select>'+
    '<small class="chosen"></small><small class="error">'+esc(entry.error||'')+'</small>'+
    '<details><summary>Conferir trecho original</summary><pre>'+esc(entry.original)+'</pre></details></div>'
 }).join('')
 for(const card of review.querySelectorAll('[data-index]')){
   const entry=job.items[Number(card.dataset.index)]
   const select=card.querySelector('select'),text=card.querySelector('textarea'),check=card.querySelector('input')
   const path=()=>{card.querySelector('.chosen').textContent=entry.id?destinationPath(entry.id):'Selecione um destino para incluir este item.'}
   select.value=entry.id
   path()
   check.disabled=select.disabled=text.disabled=job.busy
   check.onchange=()=>{entry.checked=check.checked;fileControls()}
   select.onchange=()=>{entry.id=select.value;check.checked=entry.checked=!!entry.id;path();fileControls()}
   text.oninput=()=>{entry.text=text.value;fileControls()}
 }
 fileControls()
}
$('#toggleSelection').onclick=()=>{
 const flag=documentJob.items.some(r=>!r.done&&r.id&&!r.checked)
 for(const entry of documentJob.items)if(!entry.done)entry.checked=flag&&!!entry.id
 renderProposals()
}
function pageBy(offset){
 documentJob.page+=offset
 renderProposals()
 panel.scrollIntoView({block:'start'})
}
$('#prevPage').onclick=()=>pageBy(-1)
$('#nextPage').onclick=()=>pageBy(1)

analyzeFile.onclick=async()=>{
 const job=documentJob
 if(!job||job.busy)return
 job.busy=true
 analyzeFile.disabled=true
 progress.hidden=false
 progress.max=job.chunks.length
 renderProposals()
 try{
   while(job.index<job.chunks.length){
     const blocks=job.chunks[job.index]
     progress.value=job.index
     fileStatus('Analisando parte '+(job.index+1)+' de '+job.chunks.length+' · '+job.items.length+' sugestões. Nenhum registro gravado nesta análise.')
     const last=job.chunks[job.index-1]||[]
     const previous=last.map(b=>b.ref+' '+b.text).join('\n').slice(-1400)
     const response=await fetch('/relatorio-vivo/document',{method:'POST',signal:job.controller.signal,headers:{'Content-Type':'application/json'},body:JSON.stringify({blocks,previous})})
     const result=await response.json()
     if(job!==documentJob)return
     if(!response.ok)throw Error(result.error||'Falha na análise.')
     for(const proposal of result.items){
       const source=blocks[proposal.source-1]
       const key=JSON.stringify([proposal.id,proposal.text])
       if(job.seen.has(key))continue
       job.seen.add(key)
       job.items.push({...proposal,original:source.text,ref:source.ref,checked:proposal.decision==='save'&&!!proposal.id})
     }
     job.index++
   }
   analyzeFile.hidden=true
   fileStatus(job.items.length?job.items.length+' sugestões. Revise os textos e destinos. Itens com dúvida começam desmarcados.':'Não foram identificadas atualizações neste documento.')
 }catch(e){
   if(job===documentJob){
     fileStatus('Análise incompleta na parte '+(job.index+1)+'. '+e.message,true)
     analyzeFile.textContent='Retomar análise'
   }
 }finally{
   if(job===documentJob){
     progress.hidden=true
     job.busy=false
     analyzeFile.disabled=false
     renderProposals()
   }
 }
}

function documentWrites(job){
 const groups=new Map()
 for(const entry of job.items){
   if(entry.done||!entry.checked||!entry.id)continue
   const body='['+entry.ref+'] '+entry.text.trim()
   const parts=groups.get(entry.id)||[]
   let part=parts.at(-1)
   if(!part||part.msg.length+body.length+1>6000){
     part={id:entry.id,msg:'Fonte: '+job.file.replace(/[\r\n]/g,' ').slice(0,200),entries:[]}
     parts.push(part)
   }
   part.msg+='\n'+body
   part.entries.push(entry)
   groups.set(entry.id,parts)
 }
 return [...groups.values()].flat()
}
apply.onclick=async()=>{
 const job=documentJob
 if(!job||job.busy||apply.disabled)return
 const writes=documentWrites(job)
 if(!writes.length)return
 job.busy=job.saving=true
 analyzeFile.disabled=true
 renderProposals()
 const versions=new Map()
 try{
   for(const [i,part] of writes.entries()){
     fileStatus('Registrando grupo '+(i+1)+' de '+writes.length+'…')
     const version=versions.get(part.id)??latest(part.id)?.seq??0
     try{
       const result=await postReport('api',{id:part.id,msg:part.msg,version})
       versions.set(part.id,result.seq)
       for(const entry of part.entries){entry.done=true;entry.checked=false}
     }catch(error){
       const first=part.entries[0]
       first.error=error.status?error.message:'Conexão interrompida. Verifique o histórico antes de reenviar.'
       job.page=Math.floor(job.items.indexOf(first)/pageSize)
       fileStatus('Envio interrompido. '+job.items.filter(r=>r.done).length+' informações já registradas. '+first.error,true)
       return
     }
   }
   fileStatus(job.items.filter(r=>r.done).length+' informações registradas deste arquivo. '+(job.items.some(r=>!r.done)?'Os itens não enviados continuam disponíveis para revisão.':''))
 }finally{
   await sync()
   job.saving=job.busy=false
   analyzeFile.disabled=false
   renderProposals()
 }
}
