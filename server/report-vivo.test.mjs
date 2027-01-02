import {test} from 'node:test'
import assert from 'node:assert/strict'
import {gzipSync} from 'node:zlib'
import express from 'express'
import {once} from 'node:events'
import {registerReport,loadReport,disciplineHistory} from '../relatorio-vivo/routes.mjs'

const template={projects:[{site:'Teste',code:'SE T',lot:'GS I',groups:{CIV:[[1,'Estrutura']]}}],disciplines:{CIV:'Civil'},lots:{'GS I':'GS1'},ties:{}}
const env={REPORT_STRUCTURE_GZ:gzipSync(JSON.stringify(template)).toString('base64'),BOOTSTRAP_EMAIL:'admin@example.invalid',OPENROUTER_API_KEY:'mock'}
test('template e módulo do navegador',()=>{
 const report=loadReport(env.REPORT_STRUCTURE_GZ)
 assert.equal(report.tree.projectNodes['6.T.CIV'].site,'Teste')
 new Function(report.html.split('<script type=module>')[1].split('</script>')[0])
})
test('acesso, contexto, histórico, correção e disputa de versões',async t=>{
 const app=express(),rows=[]
 app.use(express.json())
 const run=f=>(req,res,next)=>Promise.resolve(f(req,res,next)).catch(next)
 const db=()=>({async execute(sql,args){
   if(sql.startsWith('CREATE'))return []
   if(sql.startsWith('SELECT'))return [rows.filter(r=>r.scope===args[0]&&(!args[1]||r.topic===args[1]||r.topic==='0'))]
   assert.match(sql,/^INSERT INTO rv_entries/)
   const [scope,topic,prev,msg,author,time,summary]=args
   if(rows.some(r=>r.prev===prev&&r.topic===topic))throw Object.assign(Error(),{code:'ER_DUP_ENTRY'})
   rows.push({seq:rows.length+1,scope,topic,prev,msg,author,time,summary})
   return [{insertId:rows.length}]
 }})
 const analyze=async({content})=>{
   const data=JSON.parse(content[0].text)
   if(data.passagens)return {items:[{id:'6.T.CIV',text:'Teste: fundações pendentes',source:1,decision:'confirm'}]}
   if(data.destinos){
     assert.ok(data.destinos.some(d=>d.id==='6.T.CIV'))
     assert.ok(!data.destinos.some(d=>d.id==='0'))
     assert.equal(data.contexto[0].text,'contexto')
     return {id:'6.T.CIV',decision:'confirm',question:'É a disciplina civil?'}
   }
   if(data.mensagem==='dúvida')return {question:'Qual fato?'}
   if(data.mensagem==='erro')throw Error('private')
   if(data.mensagem==='corrigir'){
     assert.equal(data.contexto[0].text,'contexto')
     assert.deepEqual(data.historico,['antes'])
   }
   return {items:[{site:'Geral',text:data.mensagem}]}
 }
 registerReport(app,{env,db,run,analyze,requireUser(req,res,next){
   if(!req.get('user'))return res.sendStatus(401)
   req.user={email:req.get('user')};next()
 }})
 const server=app.listen(0,'127.0.0.1')
 t.after(()=>server.close())
 await once(server,'listening')
 const api='http://127.0.0.1:'+server.address().port+'/relatorio-vivo/api'
 const send=(msg,version=0,id='6.T.CIV')=>fetch(api,{method:'POST',headers:{user:env.BOOTSTRAP_EMAIL,'Content-Type':'application/json'},body:JSON.stringify({msg,version,id})})
 assert.equal((await fetch(api)).status,401)
 assert.equal((await fetch(api,{headers:{user:'other'}})).status,200)
 assert.equal((await send('antigo',0,'6.T.CIV.1')).status,400)
 assert.equal((await send('contexto',0,'0')).status,201)
 const route=api.replace(/api$/,'route')
 const input={method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({msg:'projeto civil'})}
 assert.equal((await fetch(route,input)).status,401)
 input.headers.user=env.BOOTSTRAP_EMAIL
 const proposal=await (await fetch(route,input)).json()
 assert.equal(proposal.decision,'confirm')
 assert.equal(proposal.id,'6.T.CIV')
 const doc=api.replace(/api$/,'document')
 const documentRequest={...input,body:JSON.stringify({blocks:[{ref:'Página 1',text:'Fundações'}]})}
 assert.equal((await fetch(doc,{...documentRequest,headers:{'Content-Type':'application/json'}})).status,401)
 assert.equal((await fetch(doc,input)).status,400)
 const {items}=await (await fetch(doc,documentRequest)).json()
 assert.equal(items[0].id,'6.T.CIV')
 assert.equal(rows.length,1)
 assert.equal((await send('antes')).status,201)
 assert.equal((await send('corrigir',2)).status,201)
 assert.equal((await send('antes',2)).status,409)
 assert.equal((await send('dúvida',3)).status,422)
 assert.equal((await send('erro',3)).status,502)
 assert.equal(rows.length,3)
 assert.equal((await send('caixa antiga',0,'6.T.TELECOM')).status,400)
 assert.equal((await send('fibra',0,'6.T.TEL')).status,201)
 assert.equal((await send('câmeras',0,'6.T.CFTV')).status,201)
 assert.notEqual(rows.at(-2).topic,rows.at(-1).topic)
 assert.equal(JSON.parse(rows.at(-1).summary)[0].site,'Teste')
})
test('a disciplina encerra o ramo e preserva o histórico anterior',()=>{
 const {tree,legacy,html}=loadReport(env.REPORT_STRUCTURE_GZ)
 const topic='6.T.CIV'
 assert.deepEqual(tree.projectNodes[topic].children,[])
 assert.equal(tree.names[topic+'.1'],undefined)
 assert.ok(!html.includes('[[1,"Estrutura"]]'))
 const old={seq:1,topic:topic+'.1',msg:'original',items:[{text:'pendente'}]}
 const current={seq:2,topic,previous_seq:0,msg:'direto',items:[{text:'novo'}]}
 const before=disciplineHistory([old,{...current}],legacy)
 assert.equal(before[0].topic,topic)
 assert.equal(before[0].msg,'Estrutura — original')
 assert.deepEqual(before[1].items.map(x=>x.text),['novo','Estrutura — pendente'])
 const after=disciplineHistory([old,current,{...current,seq:3,previous_seq:2,items:[{text:'resolvido'}]}],legacy)
 assert.deepEqual(after.at(-1).items,[{text:'resolvido'}])
})

test('cinco disciplinas independentes, com o histórico conjunto somente para leitura',()=>{
 const {tree}=loadReport(env.REPORT_STRUCTURE_GZ)
 const fields=tree.projectSites[0].children
 assert.deepEqual(fields.map(f=>f.label),['Civil','Eletromecânico','Elétrico','Telecom','CFTV'])
 assert.ok(fields.every(f=>!f.children.length))
 assert.equal(fields[3].archive,'6.T.TELECOM')
 assert.equal(fields[4].archive,fields[3].archive)
 assert.ok(!tree.names[fields[3].archive])
})
