import test from 'node:test';
import assert from 'node:assert/strict';
import mysql from 'mysql2/promise';
import {execFileSync,spawn} from 'node:child_process';
import {once} from 'node:events';
import net from 'node:net';
import {createHash} from 'node:crypto';
import {persistSourceEntries,writeCurrentItem} from '../server/source-ingestion.mjs';
const target=process.env.TEST_DATABASE_URL;
test('TiDB: additive migration, preserved accounts and safe ingestion', {skip:!target,timeout:120000}, async t=>{
 const url=new URL(target);assert.ok(['localhost','127.0.0.1'].includes(url.hostname));assert.match(url.pathname,/^\/pr1_validation_[a-z0-9_]+$/);assert.ok(process.env.NODE_EXTRA_CA_CERTS);
 const sql=await mysql.createConnection({host:url.hostname,port:Number(url.port),user:'root',ssl:{rejectUnauthorized:true}});
 t.after(()=>sql.end());await sql.query(`CREATE DATABASE \`${url.pathname.slice(1)}\``);await sql.query(`USE \`${url.pathname.slice(1)}\``);
 const baseline=execFileSync('git',['show','01bd0de:server/db.mjs'],{encoding:'utf8'});
 const statements=[...baseline.split('const schema = [')[1].split('\n];')[0].matchAll(/`([^`]+)`/g)].map(m=>m[1]);
 for(const statement of statements)await sql.query(statement);
 const stamp='2026-11-20T00:00:00.000Z';
 await sql.execute('INSERT INTO users VALUES (?,?,?,?)',['owner','existing@example.invalid','preserve-this-hash',stamp]);
 await sql.execute('INSERT INTO projects VALUES (?,?,?,?,?)',['project','Projeto sintético','','owner',stamp]);
 await sql.execute('INSERT INTO memberships VALUES (?,?,?,?)',['project','owner','owner',stamp]);
 await sql.execute('INSERT INTO structure_nodes VALUES (?,?,?,?,?,?,?)',['node','project',null,'Equipamentos',0,0,stamp]);
 await sql.execute('INSERT INTO projects VALUES (?,?,?,?,?)',['legacy','Projeto existente','','owner',stamp]);
 await sql.execute('INSERT INTO memberships VALUES (?,?,?,?)',['legacy','owner','owner',stamp]);
 await sql.execute('INSERT INTO sources (id,project_id,author_id,title,kind,body,analysis_status,created_at) VALUES (?,?,?,?,?,?,?,?)',['legacy-source','legacy','owner','Ata existente','text','Conteúdo preservado','completed',stamp]);
 await sql.execute('INSERT INTO items (id,project_id,title,summary,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?)',['legacy-item','legacy','Assunto existente','Histórico preservado','pendente',stamp,stamp]);
 await sql.execute('INSERT INTO item_updates (id,item_id,source_id,summary,evidence,new_status,created_at) VALUES (?,?,?,?,?,?,?)',['legacy-update','legacy-item','legacy-source','Registro existente','Evidência existente','pendente',stamp]);
 for(const id of ['project','legacy'])await sql.execute('INSERT INTO app_migrations VALUES (?,?,?)',[id,'station_titles_v1',stamp]);
 const [tables]=await sql.query('SHOW TABLES');const names=tables.map(r=>Object.values(r)[0]);
 const snapshot=async()=>{const result={};for(const name of names){const [rows]=await sql.query(`SELECT * FROM \`${name}\``);result[name]=rows.map(row=>JSON.stringify(row)).sort();}return result;};
 const before=await snapshot();
 process.env.DATABASE_URL=target;process.env.BOOTSTRAP_EMAIL='existing@example.invalid';process.env.BOOTSTRAP_PASSWORD='a-different-password-for-test';
 const {initializeDatabase,db}=await import('../server/db.mjs');t.after(()=>db().end());
 await t.test('migration is repeatable and preserves every existing row including password hashes',async()=>{
  await initializeDatabase();await initializeDatabase();assert.deepEqual(await snapshot(),before);
  const [after]=await sql.query('SHOW TABLES');assert.deepEqual(after.map(r=>Object.values(r)[0]).filter(n=>!names.includes(n)).sort(),['item_fact_dates','source_observations']);
 });
 const base={existingItemId:'',nodeId:'node',title:'Reator de Ourolândia',summary:'Entrega confirmada.',location:'Ourolândia',discipline:'Elétrica',supplier:'ABC',responsible:'Maria',status:'concluido',dueDate:'',attention:false,confidence:0.98,evidence:'Em 19/11/2026 o reator foi entregue.',relation:'new',factDate:'2026-11-19'};
 const source=async id=>{await sql.execute('INSERT INTO sources (id,project_id,author_id,title,kind,body,analysis_status,created_at) VALUES (?,?,?,?,?,?,?,?)',[id,'project','owner',id,'text','Fonte sintética','pending',stamp]);return {id,author_id:'owner'};};
 const ingest=async(src,entries)=>{await sql.beginTransaction();try{const result=await persistSourceEntries(sql,'project',src,entries);await sql.commit();return result;}catch(e){await sql.rollback();throw e;}};
 const getItem=async()=>{const [[row]]=await sql.execute('SELECT * FROM items WHERE project_id=?',['project']);return row;};
 let current;
 await t.test('first information is applied and identical/semantic repetitions keep item and history unchanged',async()=>{
  const first=await source('first');assert.equal((await ingest(first,[base])).applied,1);current=await getItem();
  assert.equal((await ingest(first,[base])).alreadyProcessed,true);
  assert.equal((await ingest(await source('repeat'),[{...base,existingItemId:current.id}])).repeat,1);
  assert.equal((await ingest(await source('paraphrase'),[{...base,existingItemId:current.id,summary:'Recebimento do reator confirmado.',relation:'repeat',basedOnUpdatedAt:current.updated_at}])).repeat,1);
  assert.deepEqual(await getItem(),current);const [[count]]=await sql.execute('SELECT COUNT(*) AS n FROM item_updates WHERE item_id<>\'legacy-item\'');assert.equal(count.n,1);
 });
 await t.test('older information and an undated conflicting update preserve current status',async()=>{
  assert.equal((await ingest(await source('old'),[{...base,existingItemId:current.id,summary:'Ainda não entregue.',status:'pendente',factDate:'2026-11-01'}])).historical,1);
  assert.equal((await ingest(await source('uncertain'),[{...base,existingItemId:current.id,summary:'Ainda não entregue.',status:'pendente',factDate:''}])).review,1);
  assert.deepEqual(await getItem(),current);
  const [[counts]]=await sql.execute('SELECT COUNT(*) AS n FROM source_observations');assert.equal(counts.n,5);
 });
 await t.test('newer confirmed fact updates the same subject; repeat upload remains idempotent',async()=>{
  const later=await source('later');assert.equal((await ingest(later,[{...base,existingItemId:current.id,summary:'Equipamento devolvido.',status:'pendente',factDate:'2026-11-21'}])).applied,1);
  assert.equal((await getItem()).id,current.id);assert.equal((await getItem()).status,'pendente');
  assert.equal((await ingest(later,[base])).alreadyProcessed,true);
 });
 await t.test('transaction rollback keeps source, item and audit unchanged',async()=>{
  const src=await source('rollback');const saved=await getItem();
  await sql.beginTransaction();await persistSourceEntries(sql,'project',src,[{...base,existingItemId:saved.id,summary:'Teste a descartar.',factDate:'2026-11-22'}]);await sql.rollback();
  assert.deepEqual(await getItem(),saved);const [[row]]=await sql.execute('SELECT analysis_status FROM sources WHERE id=?',[src.id]);assert.equal(row.analysis_status,'pending');
  const [[count]]=await sql.execute('SELECT COUNT(*) AS n FROM source_observations WHERE source_id=?',[src.id]);assert.equal(count.n,0);
 });
 await t.test('review application respects manual title and topic locks',async()=>{
  const old=await getItem();await sql.execute('INSERT INTO item_organization (item_id,project_id,title_locked,node_locked,updated_at) VALUES (?,?,?,?,?)',[old.id,'project',1,1,stamp]);
  await sql.beginTransaction();await writeCurrentItem(sql,'project',{id:'uncertain',author_id:'owner'},{...base,title:'Outro título',summary:'Revisão confirmada.'},old);await sql.commit();assert.equal((await getItem()).title,old.title);
 });
 await t.test('review API is project-scoped, detects stale edits and resolves once',async()=>{
  const reserve=net.createServer();reserve.listen(0,'127.0.0.1');await once(reserve,'listening');const port=reserve.address().port;await new Promise(resolve=>reserve.close(resolve));
  const origin=`http://127.0.0.1:${port}`;
  const server=spawn(process.execPath,['server/index.mjs'],{env:{PATH:process.env.PATH,NODE_EXTRA_CA_CERTS:process.env.NODE_EXTRA_CA_CERTS,DATABASE_URL:target,BOOTSTRAP_EMAIL:'existing@example.invalid',BOOTSTRAP_PASSWORD:'synthetic-unchanged-password',PORT:String(port),HOST:'127.0.0.1',APP_ORIGIN:origin},stdio:'ignore'});
  t.after(async()=>{if(server.exitCode===null){server.kill('SIGTERM');await once(server,'exit');}});
  let ready=false;for(let n=0;n<100;n++){try{if((await fetch(origin+'/health')).ok){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,100));}assert.ok(ready);
  const token='synthetic-stage-one-session';await sql.execute('INSERT INTO sessions VALUES (?,?,?)',[createHash('sha256').update(token).digest('hex'),'owner',new Date(Date.now()+600000).toISOString()]);
  const call=async(path,body,authorized=true)=>{const response=await fetch(origin+path,{method:body?'POST':'GET',headers:{...(authorized?{Cookie:`organizador_session=${token}`} : {}),...(body?{'Content-Type':'application/json',Origin:origin}:{})},...(body?{body:JSON.stringify(body)}:{})});return {status:response.status,body:await response.json()};};
  const path='/api/projects/project/sources/uncertain/review';
  assert.equal((await call(path,null,false)).status,401);
  const state=await call('/api/state?projectId=project');assert.equal(state.status,200);assert.equal(state.body.sources.find(s=>s.id==='repeat').topic_count,1);assert.equal(state.body.sources.find(s=>s.id==='uncertain').review_count,1);
  const view=await call(path);assert.equal(view.status,200);assert.equal(view.body.observations.length,1);
  const observation=view.body.observations[0],resolve=`/api/projects/project/observations/${observation.id}/resolve`;
  assert.equal((await call(`/api/projects/legacy/observations/${observation.id}/resolve`,{action:'accept',expectedUpdatedAt:observation.expected_updated_at})).status,404);
  assert.equal((await call(resolve,{action:'accept',expectedUpdatedAt:'stale'})).status,409);
  assert.equal((await call(resolve,{action:'accept',expectedUpdatedAt:observation.expected_updated_at})).status,200);
  assert.equal((await call(resolve,{action:'accept',expectedUpdatedAt:observation.expected_updated_at})).status,409);
  const result=await call(path);assert.equal(result.body.observations[0].decision,'confirmed');
 });
 await t.test('simultaneous uploads create only one subject',async()=>{
  const sources=[await source('concurrent-a'),await source('concurrent-b')];
  const results=await Promise.all(sources.map(async src=>{const connection=await db().getConnection();try{await connection.beginTransaction();const result=await persistSourceEntries(connection,'project',src,[{...base,title:'Disjuntor único'}]);await connection.commit();return result;}catch(e){await connection.rollback();throw e;}finally{connection.release();}}));
  assert.equal(results.reduce((n,r)=>n+r.applied,0),1);assert.equal(results.reduce((n,r)=>n+r.repeat,0),1);
  const [[count]]=await sql.execute('SELECT COUNT(*) AS n FROM items WHERE title=?',['Disjuntor único']);assert.equal(count.n,1);
 });
 const [[user]]=await sql.execute('SELECT password_hash FROM users WHERE id=?',['owner']);assert.equal(user.password_hash,'preserve-this-hash');
});
