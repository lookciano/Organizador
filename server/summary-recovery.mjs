import {createHash} from 'node:crypto';
// One targeted recovery for the legacy omission failure, without regenerating
// completed summaries or resetting the consolidated memory and progress.
export async function recoverIncompleteTopicSummaries(pool){
 const message='A IA deixou de atualizar um assunto do recorte incremental';
 const [rows]=await pool.execute(`SELECT s.node_id,s.project_id,s.revision FROM topic_summaries s JOIN structure_nodes n ON n.id=s.node_id AND n.project_id=s.project_id WHERE s.analysis_status='failed' AND s.analysis_error=? AND n.archived=0`,[message]);
 let recovered=0;
 for(const row of rows){
  const sql=await pool.getConnection();
  try{
   await sql.beginTransaction();
   const key='summary_coverage_v1:'+createHash('sha256').update(`${row.node_id}:${row.revision}`).digest('hex');
   const [marker]=await sql.execute('INSERT IGNORE INTO app_migrations (project_id,migration_key,applied_at) VALUES (?,?,?)',[row.project_id,key,new Date().toISOString()]);
   if(marker.affectedRows){
    const [updated]=await sql.execute(`UPDATE topic_summaries SET analysis_status='pending',analysis_error=NULL WHERE node_id=? AND project_id=? AND revision=? AND analysis_status='failed' AND analysis_error=?`,[row.node_id,row.project_id,row.revision,message]);
    recovered+=updated.affectedRows;
   }
   await sql.commit();
  }catch(e){await sql.rollback();throw e;}finally{sql.release();}
 }
 return recovered;
}
