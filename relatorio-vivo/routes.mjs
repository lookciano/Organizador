import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {structure} from './structure.mjs'
import {synthesize} from './synthesis.mjs'

const base='/relatorio-vivo'
const read=name=>readFileSync(new URL(name,import.meta.url),'utf8')
const conflict=res=>res.status(409).json({error:'O item mudou. Confira o resumo antes de reenviar.'})

export function loadReport(encoded){
  const config=JSON.parse(gunzipSync(Buffer.from(encoded,'base64'),{maxOutputLength:1000000}))
  const tree=structure(config)
  const data=JSON.stringify(config).replaceAll('<','\\u003c')
  const script=read('structure.mjs').replace('export function','function')+
    '\nconst {names,order,children,parent,number,stations,norm,projectNodes,projectSites,lots,ties}=structure('+data+')\n'+read('ui.js')
  return {tree,html:read('index.html').replace('/*JS*/',()=>script)}
}

export function registerReport(app,{db,requireUser,run,analyze,env=process.env}){
  let report,setup
  const restricted=run(async(req,res,next)=>{
    res.set('Cache-Control','private, no-store')
    if(!env.REPORT_STRUCTURE_GZ)return res.status(503).json({error:'Estrutura do relatório ainda não configurada.'})
    // Never expose the private template to arbitrary registered accounts.
    const scope=env.REPORT_PROJECT_ID
    if(scope){
      const [members]=await db().execute('SELECT role FROM memberships WHERE project_id=? AND user_id=?',[scope,req.user.id])
      if(!members.length)return res.status(403).json({error:'Acesso restrito aos participantes deste projeto.'})
    }else if(!env.BOOTSTRAP_EMAIL||req.user.email.toLowerCase()!==env.BOOTSTRAP_EMAIL.trim().toLowerCase()){
      return res.status(403).json({error:'O administrador ainda não habilitou sua equipe.'})
    }
    report??=loadReport(env.REPORT_STRUCTURE_GZ)
    req.reportScope='grande-sertao'
    next()
  })
  app.get(base+'/entrar',(_req,res)=>res.set('Cache-Control','no-store').type('html').send(read('login.html')))
  app.get(base,(req,res,next)=>{
    if(!req.headers.cookie?.includes('organizador_session='))return res.redirect(base+'/entrar')
    const json=res.json.bind(res)
    res.json=value=>res.statusCode===401?res.redirect(base+'/entrar'):json(value)
    requireUser(req,res,next)
  },restricted,(_req,res)=>res.type('html').send(report.html))
  const ready=run(async(_req,_res,next)=>{
    setup??=db().execute(`CREATE TABLE IF NOT EXISTS rv_entries (
      seq BIGINT PRIMARY KEY AUTO_INCREMENT, scope_id VARCHAR(64) NOT NULL,
      topic VARCHAR(100) NOT NULL, previous_seq BIGINT NOT NULL,
      msg TEXT NOT NULL, author VARCHAR(320) NOT NULL, recorded BIGINT NOT NULL,
      summary MEDIUMTEXT NOT NULL, UNIQUE KEY rv_revision (scope_id,topic,previous_seq)
    )`).catch(e=>{setup=null;throw e})
    await setup
    next()
  })
  const middleware=[requireUser,restricted,ready]
  const active=()=>Boolean(env.OPENROUTER_API_KEY||env.OPENAI_API_KEY)
  const select='SELECT seq,topic,msg,author,recorded AS time,summary FROM rv_entries WHERE scope_id=?'
  function unpack({summary,...row}){return {...row,items:JSON.parse(summary)}}
  app.get(base+'/api',...middleware,run(async(req,res)=>{
    const [rows]=await db().execute(select+' ORDER BY seq',[req.reportScope])
    res.json({rows:rows.map(unpack),ai:active()})
  }))
  app.post(base+'/api',...middleware,run(async(req,res)=>{
    const {id,msg,version}=req.body||{}
    if(!req.is('application/json')||typeof id!=='string'||!Object.hasOwn(report.tree.names,id)||
       typeof msg!=='string'||!msg.trim()||msg.length>6000||!Number.isSafeInteger(version)||version<0)
      return res.status(400).json({error:'Confira o item e a mensagem.'})
    if(!active())return res.status(503).json({error:'IA não configurada. Nenhuma alteração salva.'})
    const [rows]=await db().execute(select+" AND topic IN (?, '0') ORDER BY seq",[req.reportScope,id])
    const records=rows.filter(r=>r.topic===id).map(unpack)
    if((records.at(-1)?.seq||0)!==version)return conflict(res)
    const ctx=rows.findLast(r=>r.topic==='0')
    let result
    try{
      result=await synthesize(analyze,report.tree,id,msg.trim(),records,ctx?JSON.parse(ctx.summary):[])
    }catch{
      return res.status(502).json({error:'A IA não concluiu a atualização. Nada foi alterado. Tente novamente.'})
    }
    if(result.question)return res.status(422).json({error:result.question})
    try{
      await db().execute('INSERT INTO rv_entries(scope_id,topic,previous_seq,msg,author,recorded,summary) VALUES(?,?,?,?,?,?,?)',
        [req.reportScope,id,version,msg.trim(),req.user.email,Date.now(),JSON.stringify(result.items)])
    }catch(e){
      if(e.code==='ER_DUP_ENTRY')return conflict(res)
      throw e
    }
    res.status(201).json({ok:true})
  }))
}
