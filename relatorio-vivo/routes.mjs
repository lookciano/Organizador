import {routeMessage,routeDocument,validBlocks} from './routing.mjs'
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
  // Keep source references server-side for records created before discipline-only navigation.
  const legacy=new Map()
  for(const p of config.projects){
    for(const [key,entries] of Object.entries(p.groups)){
      const topic='6.'+p.code.split(' ')[1]+'.'+key
      let prefix=p.code==='SE JUS2'?'Grande Sertão · ':''
      for(const [row,label] of entries){
        if(p.code==='SE JUS2'&&label==='TAESA')prefix='Doação à TAESA · '
        legacy.set(topic+'.'+row,{topic,label:prefix+label})
      }
      p.groups[key]=[]
    }
  }
  const data=JSON.stringify(config).replaceAll('<','\\u003c')
  const script=read('structure.mjs').replace('export function','function')+
    '\nconst {names,order,children,parent,number,stations,norm,projectNodes,projectSites,lots,ties}=structure('+data+')\n'+read('ui.js')+'\n'+read('imports.js')
  return {tree,legacy,html:read('index.html').replace('/*JS*/',()=>script)}
}

// Project historical rows into their discipline without rewriting any stored records.
// The next write uses the latest sequence of the entire group as its version.
export function disciplineHistory(rows,legacy){
  const latest=new Map(), archived=new Map()
  const history=rows.map(row=>{
    const source=legacy.get(row.topic)
    if(!source){latest.set(row.topic,row);return row}
    if(!archived.has(source.topic))archived.set(source.topic,new Map())
    const label=source.label+' — '
    const entry={...row,topic:source.topic,msg:label+row.msg,
      items:row.items.map(item=>({...item,text:label+item.text}))}
    archived.get(source.topic).set(row.topic,entry)
    return entry
  })
  for(const [topic,group] of archived){
    const current=latest.get(topic)
    const pending=[...group.values()].filter(r=>r.seq>(current?.previous_seq||0))
    if(!pending.length)continue
    const last=history.findLast(r=>r.topic===topic)
    last.items=[...(current?.items||[]),...pending.flatMap(r=>r.items)]
  }
  return history
}

export function registerReport(app,{db,requireUser,run,analyze,env=process.env}){
  let report,setup
  const restricted=run(async(req,res,next)=>{
    res.set('Cache-Control','private, no-store')
    if(!env.REPORT_STRUCTURE_GZ)return res.status(503).json({error:'Estrutura do relatório ainda não configurada.'})
    report??=loadReport(env.REPORT_STRUCTURE_GZ)
    req.reportScope='grande-sertao'
    next()
  })
  app.get(base,(req,res,next)=>{
    if(!req.headers.cookie?.includes('organizador_session='))return res.redirect('/')
    const json=res.json.bind(res)
    res.json=value=>res.statusCode===401?res.redirect('/'):json(value)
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
  const select='SELECT seq,previous_seq,topic,msg,author,recorded AS time,summary FROM rv_entries WHERE scope_id=?'
  function unpack({summary,...row}){return {...row,items:JSON.parse(summary)}}
  app.get(base+'/api',...middleware,run(async(req,res)=>{
    const [rows]=await db().execute(select+' ORDER BY seq',[req.reportScope])
    res.json({rows:disciplineHistory(rows.map(unpack),report.legacy),ai:active()})
  }))
  // Classification is read-only. All writes still use the versioned topic endpoint.
  app.post(base+'/route',...middleware,run(async(req,res)=>{
    const msg=req.body?.msg
    if(!req.is('application/json')||typeof msg!=='string'||!msg.trim()||msg.length>6000)
      return res.status(400).json({error:'Digite uma atualização de até 6.000 caracteres.'})
    if(!active())return res.status(503).json({error:'IA não configurada. Nenhum registro criado.'})
    const [rows]=await db().execute(select+" AND topic=? ORDER BY seq DESC LIMIT 1",[req.reportScope,'0'])
    try{
      const context=rows.length?unpack(rows[0]).items:[]
      res.json(await routeMessage(analyze,report.tree,msg.trim(),context))
    }catch{
      res.status(502).json({error:'Não consegui identificar o destino. Tente novamente ou escolha o local.'})
    }
  }))
  app.post(base+'/document',...middleware,run(async(req,res)=>{
    const {blocks,previous=''}=req.body||{}
    if(!req.is('application/json')||!validBlocks(blocks)||typeof previous!=='string'||previous.length>1500)
      return res.status(400).json({error:'Trecho de documento inválido ou muito grande.'})
    if(!active())return res.status(503).json({error:'A IA está indisponível. Nenhuma alteração salva.'})
    const [rows]=await db().execute(select+" AND topic=? ORDER BY seq DESC LIMIT 1",[req.reportScope,'0'])
    try{
      const context=rows.length?unpack(rows[0]).items:[]
      const items=await routeDocument(analyze,report.tree,blocks,context,previous)
      res.json({items})
    }catch{
      res.status(502).json({error:'A IA não concluiu este trecho. Tente novamente ou divida o documento.'})
    }
  }))
  app.post(base+'/api',...middleware,run(async(req,res)=>{
    const {id,msg,version}=req.body||{}
    if(!req.is('application/json')||typeof id!=='string'||!Object.hasOwn(report.tree.names,id)||
       typeof msg!=='string'||!msg.trim()||msg.length>6000||!Number.isSafeInteger(version)||version<0)
      return res.status(400).json({error:'Confira o item e a mensagem.'})
    if(!active())return res.status(503).json({error:'IA não configurada. Nenhuma alteração salva.'})
    const discipline=report.tree.projectNodes[id]?.children.length===0
    const condition=discipline?" AND (topic IN (?, '0') OR topic LIKE ?)":" AND topic IN (?, '0')"
    const params=[req.reportScope,id]
    if(discipline)params.push(id+'.%')
    const [rows]=await db().execute(select+condition+' ORDER BY seq',params)
    const records=disciplineHistory(rows.map(unpack),report.legacy).filter(r=>r.topic===id)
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
      const [insert]=await db().execute('INSERT INTO rv_entries(scope_id,topic,previous_seq,msg,author,recorded,summary) VALUES(?,?,?,?,?,?,?)',
        [req.reportScope,id,version,msg.trim(),req.user.email,Date.now(),JSON.stringify(result.items)])
      return res.status(201).json({ok:true,seq:insert.insertId})
    }catch(e){
      if(e.code==='ER_DUP_ENTRY')return conflict(res)
      throw e
    }
  }))
}
