import {test} from 'node:test'
import assert from 'node:assert/strict'
import {batches} from '../relatorio-vivo/reader.mjs'
import {structure} from '../relatorio-vivo/structure.mjs'
import {validBlocks,routeDocument} from '../relatorio-vivo/routing.mjs'
const tree=structure({
  projects:[['JPSE','João Pessoa II','I'],['JUS2','Jussiape','II'],['JUS3','Jussiape','III']]
    .map(([code,site,lot])=>({site,code:'SE '+code,lot:'GS '+lot,groups:{}})),
  lots:{'GS I':'GS1','GS II':'GS2','GS III':'GS3'},ties:{}
})
const blocks=[
  {ref:'Página 1',text:'Fundações de João Pessoa pendentes.'},
  {ref:'Página 2',text:'Jussiape aguarda o projeto elétrico.'}
]
test('mantém referências nos arquivos longos sem omitir conteúdo e limita o tamanho das partes',()=>{
  const text='x'.repeat(26000)
  const rows=Array.from({length:162},(_,i)=>({ref:'Aba · linha '+(i+1),text:'pendência '+i}))
  const chunks=batches([{ref:'Página 1',text},...rows])
  assert.ok(chunks.every(validBlocks))
  assert.equal(chunks.flat().filter(b=>b.ref==='Página 1').map(b=>b.text).join(''),text)
  assert.deepEqual(chunks.flat().slice(-162),rows)
  for(const invalid of [[],[null],rows,[{ref:'x',text}],[{ref:'',text:'a'}]])assert.ok(!validBlocks(invalid))
})
test('separa assuntos, exige esclarecimento de lote e nunca oferece destino inventado',async()=>{
  const analyze=async({content})=>{
    const prompt=JSON.parse(content[0].text)
    assert.equal(prompt.passagens[1].origem,'Página 2')
    assert.equal(prompt.contexto[0].text,'contexto')
    assert.equal(prompt.trechoAnterior,'anterior')
    return {items:[
      {id:'6.JPSE.CIV',text:blocks[0].text,decision:'save',source:1},
      {id:'6.JUS2.ELE',text:blocks[1].text,decision:'save',source:2},
      {id:'inválido',text:'outra',decision:'save',source:2}
    ]}
  }
  const results=await routeDocument(analyze,tree,blocks,[{text:'contexto'}],'anterior')
  assert.deepEqual(results.map(r=>r.decision),['save','confirm','clarify'])
  assert.equal(results[0].source,1)
  assert.equal(results[2].id,'')
  await assert.rejects(routeDocument(async()=>({items:[{source:10,text:'sem referência'}]}),tree,blocks,[]))
})
