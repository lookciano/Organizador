import {buildStationRegistry,canonicalStation} from './stations.mjs';
import {structurePaths,contextCheck} from './structural-memory.mjs';
import { randomUUID } from 'node:crypto';
import { exactItemKey, similarSubject, sameLocation, observationDecision } from './ingestion-policy.mjs';

export async function writeCurrentItem(sql, projectId, source, entry, old) {
  const id=old?.id||randomUUID();
  const stamp=new Date(Math.max(Date.now(),Date.parse(old?.updated_at||'')+1||0)).toISOString();
  let status=entry.status;
  if(old){
    const [[lock={}]]=await sql.execute('SELECT title_locked,node_locked FROM item_organization WHERE item_id=? AND project_id=?',[id,projectId]);
    status=entry.status==='informativo'?old.status:entry.status;
    await sql.execute('UPDATE items SET node_id=?,title=?,summary=?,location=?,discipline=?,supplier=?,responsible=?,status=?,due_date=?,attention=?,confidence=?,latest_source_id=?,updated_at=? WHERE id=? AND project_id=?',
      [lock.node_locked?old.node_id:old.node_id||entry.nodeId,old.title,entry.summary||old.summary,entry.location||old.location,entry.discipline||old.discipline,entry.supplier||old.supplier,entry.responsible||old.responsible,status,entry.dueDate||old.due_date,Number(entry.attention||old.attention),entry.confidence,source.id,stamp,id,projectId]);
  } else {
    await sql.execute('INSERT INTO items (id,project_id,node_id,title,summary,location,discipline,supplier,responsible,status,due_date,attention,confidence,latest_source_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      [id,projectId,entry.nodeId,entry.title,entry.summary,entry.location,entry.discipline,entry.supplier,entry.responsible,status,entry.dueDate,Number(entry.attention),entry.confidence,source.id,stamp,stamp]);
  }
  await sql.execute('INSERT INTO item_updates (id,item_id,source_id,author_id,summary,evidence,previous_status,new_status,created_at) VALUES (?,?,?,?,?,?,?,?,?)',
    [randomUUID(),id,source.id,source.author_id,entry.summary,entry.evidence,old?.status||null,status,stamp]);
  await sql.execute('INSERT INTO item_fact_dates (item_id,project_id,fact_date,item_updated_at) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE fact_date=VALUES(fact_date),item_updated_at=VALUES(item_updated_at)',[id,projectId,entry.factDate||'',stamp]);
  return id;
}

// Caller owns the transaction. Serializing per project prevents concurrent uploads
// from creating the same new subject; completed sources are idempotent on retry.
export async function persistSourceEntries(sql, projectId, source, entries) {
  await sql.execute('SELECT id FROM projects WHERE id=? FOR UPDATE',[projectId]);
  const [[current]]=await sql.execute('SELECT analysis_status FROM sources WHERE id=? AND project_id=? FOR UPDATE',[source.id,projectId]);
  if(current?.analysis_status==='completed')return {applied:0,repeat:0,historical:0,review:0,alreadyProcessed:true};
  const counts={applied:0,repeat:0,historical:0,review:0};
  const [nodes]=await sql.execute('SELECT id,parent_id,title FROM structure_nodes WHERE project_id=? AND archived=0',[projectId]);
  const registry=buildStationRegistry(nodes);
  const paths=new Map(structurePaths(nodes).map(n=>[n.id,n]));
  const comparable=item=>({...item,location:canonicalStation(item.location,registry)||item.location});
  for(const original of entries){
    const entry={...original};
    const node=paths.get(entry.nodeId);
    const scope=contextCheck(node,registry,entry,null,entry.evidence);
    let warning=scope.warning||(entry.nodeId&&!node?'A caixa mudou durante a análise. Confira a classificação.':'');
    if(!entry.location&&node&&!warning)entry.location=scope.location;
    let old,possibleDuplicate=false;
    if(entry.existingItemId){
      const [[candidate]]=await sql.execute('SELECT * FROM items WHERE id=? AND project_id=? FOR UPDATE',[entry.existingItemId,projectId]);
      if(candidate){
        old=candidate;
        if(entry.nodeId&&old.node_id&&entry.nodeId!==old.node_id)warning='A caixa do assunto mudou. Confira o contexto antes de atualizar.';
        else if(!sameLocation(comparable(old).location,comparable(entry).location))warning='Os locais divergem. Confira a instalação.';
      }else warning='O assunto selecionado não está mais disponível.';
    }
    if(!old&&!warning){
      const [candidates]=await sql.execute('SELECT * FROM items WHERE project_id=? AND (node_id=? OR (node_id IS NULL AND ? IS NULL)) FOR UPDATE',[projectId,entry.nodeId,entry.nodeId]);
      const exact=candidates.filter(item=>exactItemKey(comparable(item))===exactItemKey(comparable(entry)));
      if(exact.length>1)warning='Existem vários assuntos com este título. Identifique o lote antes de consolidar.';
      if(!exact.length){
        const nearby=candidates.filter(item=>similarSubject(comparable(entry),comparable(item)));
        if(nearby.length>1)warning='Há vários assuntos semelhantes. Identifique o equipamento antes de consolidar.';
        if(nearby.length===1){old=nearby[0];possibleDuplicate=true;}
      }
      if(exact.length===1){const [[fresh]]=await sql.execute('SELECT * FROM items WHERE id=? AND project_id=? FOR UPDATE',[exact[0].id,projectId]);if(fresh&&exactItemKey(comparable(fresh))===exactItemKey(comparable(entry)))old=fresh;}
    }
    if(old){
      warning ||= contextCheck(paths.get(old.node_id)||node,registry,entry,old,entry.evidence).warning;
      if(old.location&&comparable(old).location===comparable(entry).location)entry.location=old.location;
    }else if(warning){
      // Preserve the source in the existing classification inbox, outside the tree.
      entry.nodeId=null;
      entry.attention=true;
    }
    const [[chronology]]=old?await sql.execute('SELECT fact_date,item_updated_at FROM item_fact_dates WHERE item_id=? AND project_id=?',[old.id,projectId]):[[]];
    const {decision,reason}=warning
      ? {decision:old?'review':'applied',reason:warning}
      : possibleDuplicate
      ? {decision:'review',reason:'Possível duplicidade na mesma caixa. Confira o equipamento e o local antes de atualizar.'}
      : observationDecision(old,entry,chronology);
    const itemId=decision==='applied'?await writeCurrentItem(sql,projectId,source,entry,old):old.id;
    await sql.execute('INSERT INTO source_observations (id,project_id,source_id,item_id,entry_json,decision,reason,fact_date,created_at) VALUES (?,?,?,?,?,?,?,?,?)',
      [randomUUID(),projectId,source.id,itemId,JSON.stringify({...original,before:old||null}),decision,reason,entry.factDate||'',new Date().toISOString()]);
    if(decision==='repeat'&&entry.factDate&&(!chronology?.fact_date||entry.factDate>chronology.fact_date)){
      await sql.execute('INSERT INTO item_fact_dates (item_id,project_id,fact_date,item_updated_at) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE fact_date=VALUES(fact_date),item_updated_at=VALUES(item_updated_at)',[itemId,projectId,entry.factDate,old.updated_at]);
    }
    counts[decision]++;
  }
  await sql.execute("UPDATE sources SET analysis_status='completed',analysis_error=NULL WHERE id=? AND project_id=?",[source.id,projectId]);
  return counts;
}
