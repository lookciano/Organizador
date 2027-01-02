import {test} from 'node:test'
import assert from 'node:assert/strict'
import {gzipSync} from 'node:zlib'
import {JSDOM} from 'jsdom'
import {routeMessage} from '../relatorio-vivo/routing.mjs'
import {loadReport} from '../relatorio-vivo/routes.mjs'
const projects=[['SE JPSE','João Pessoa II','GS I'],['SE JUS2','Jussiape','GS II'],['SE JUS3','Jussiape','GS III']].map(([code,site,lot])=>({code,site,lot,groups:{}}))
const {html,tree}=loadReport(gzipSync(JSON.stringify({projects,ties:{},lots:{'GS I':'GS1','GS II':'GS2','GS III':'GS3'}})).toString('base64'))
const message='Os projetos de fundação da subestação de João Pessoa não foram emitidos, pois faltam as informações de entrada para início da elaboração dos desenhos.'
const choose=(id,decision='save')=>async()=>({id,decision,question:''})
test('caminho civil de João Pessoa, lotes e ambiguidades',async()=>{
 const route=(id,msg,decision)=>routeMessage(choose(id,decision),tree,msg,[])
 assert.equal((await route('6.JPSE.CIV',message)).decision,'save')
 assert.equal((await route('6.JPSE.ELE',message)).decision,'confirm')
 assert.equal((await route('6.JPSE.CIV',message,'confirm')).decision,'confirm')
 assert.equal((await route('6.JUS2.CIV','Fundações de Jussiape pendentes')).decision,'confirm')
 assert.equal((await route('6.JUS3.CIV','Fundações de Jussiape GS2')).decision,'confirm')
 assert.equal((await route('6.JUS2.CIV','Fundações de Jussiape GS2')).decision,'save')
 assert.equal((await route('6.JPSE.CIV','Projetos de fundação pendentes')).decision,'confirm')
 assert.equal((await route('6.JPSE.CIV','João Pessoa e Jussiape')).decision,'confirm')
 for(const id of ['0','__proto__','6.JPSE.CIV.1',''])assert.equal((await route(id,message)).decision,'clarify')
})
test('entrada geral só grava automaticamente com destino seguro e permite trocar ou cancelar a sugestão',async t=>{
 const dom=new JSDOM(html,{runScripts:'outside-only'})
 const win=dom.window
 t.after(()=>win.close())
 const el=id=>win.document.getElementById(id)
 const updates=[]
 let result={id:'6.JPSE.CIV',decision:'save'}
 win.fetch=async(url,init)=>{
   const body=init?JSON.parse(init.body):null
   if(url.endsWith('/route'))return {ok:true,json:async()=>result}
   if(body)updates.push(body)
   return {ok:true,json:async()=>({ai:true,rows:[]})}
 }
 win.eval(win.document.querySelector('script').textContent)
 const tick=()=>new Promise(r=>setTimeout(r,5))
 await tick()
 const send=async text=>{
   el('incoming').value=text
   el('incoming').dispatchEvent(new win.Event('input'))
   el('classify').click()
   await tick()
 }
 await send(message)
 assert.deepEqual(updates,[{id:'6.JPSE.CIV',version:0,msg:message}])
 assert.match(el('notice').textContent,/Projetos Construtivos.*João Pessoa II.*Civil/)
 result={id:'6.JUS2.CIV',decision:'confirm',question:'Qual lote?'}
 await send('Fundações de Jussiape')
 assert.equal(updates.length,1)
 assert.equal(el('choice').hidden,false)
 el('cancelInput').click()
 assert.equal(updates.length,1)
 await send('Fundações de Jussiape')
 el('destination').value='6.JUS3.CIV'
 el('destination').dispatchEvent(new win.Event('change'))
 el('accept').click()
 await tick()
 assert.equal(updates.length,2)
 assert.equal(updates[1].id,'6.JUS3.CIV')
 await send('mais uma dúvida')
 el('incoming').dispatchEvent(new win.Event('input'))
 assert.equal(el('choice').hidden,true)
 assert.equal(updates.length,2)
})
