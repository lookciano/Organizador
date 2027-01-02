import {buildBrief,readBullets} from './report-brief.mjs';
import { applyMemoryBoundaries, inheritedPresentation, presentationChangedSince } from './topic-conversation-policy.mjs';
import { createHash } from 'node:crypto';
import { db } from './db.mjs';
import { structurePaths, summarizeTopicHistory, incrementalCutoff } from './ai.mjs';
import { loadProjectContext, selectProjectContext } from './project-context.mjs';
import { prepareExecutiveSummaries } from './executive-summaries.mjs';
import { buildStationRegistry } from './stations.mjs';
import { parseLegacySummary } from './summary-state.mjs';

const hasModelKey = () => Boolean(process.env.OPENROUTER_API_KEY || process.env.OPENAI_API_KEY);
const SUMMARY_VERSION = 9;
const MAIN_SECTION_SUMMARY_VERSION = 11;
// As chamadas de síntese são espera de rede no provedor. O limite existe para
// respeitar a taxa contratada, não por uso de CPU; pode ser ajustado por ambiente.
const MAX_CONCURRENT_SUMMARIES = (() => {
  const configured = Number(process.env.SUMMARY_CONCURRENCY);
  return Number.isSafeInteger(configured) && configured > 0 ? Math.min(configured, 8) : 4;
})();
const active = new Set();
const waiting = [];
let running = 0;

function relatedItems(nodes, items) {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const groups = new Map(nodes.map((node) => [node.id, []]));
  for (const item of items) {
    const visited = new Set();
    let node = byId.get(item.node_id);
    while (node && !visited.has(node.id)) {
      groups.get(node.id).push(item);
      visited.add(node.id);
      node = byId.get(node.parent_id);
    }
  }
  return groups;
}

function contextQuery(path, items) {
  return [path, ...items.flatMap((item) => [item.title, item.summary, item.location, item.discipline, item.supplier, item.responsible])].filter(Boolean).join(' ');
}

function fingerprint(topicPath, items, isMainSection = false, paths = new Map(), projectContext = '', presentation = '', legacy = false) {
  const records = items.map((item) => [item.id, item.node_id,
    ...(legacy ? (isMainSection ? [paths.get(item.node_id) || ''] : []) : [paths.get(item.node_id) || '', item.location, item.discipline]),
    item.title, item.summary, item.status, item.responsible, item.supplier, item.due_date, item.attention, item.updated_at, item.update_count || 0]);
  records.sort((a, b) => a[0].localeCompare(b[0]));
  const version = legacy ? (isMainSection ? 10 : 8) : (isMainSection ? MAIN_SECTION_SUMMARY_VERSION : SUMMARY_VERSION);
  const input = [version, topicPath, records];
  if (presentation) input.push(['presentation',presentation]);
  if (projectContext) input.push(createHash('sha256').update(projectContext).digest('hex'));
  return createHash('sha256').update(JSON.stringify(input)).digest('hex');
}

// Keep matching completed summaries from the previous release until the source changes.
export function summaryRevision(old, inputs) {
  const current = fingerprint(...inputs);
  if (old?.analysis_status === 'completed' && old.summary && old.revision !== current
      && old.revision === fingerprint(...inputs, true)) return old.revision;
  return current;
}

async function generate(nodeId, projectId, revision) {
  const [rows] = await db().execute('SELECT revision,analysis_status,summary,state_json,generated_at FROM topic_summaries WHERE node_id=? AND project_id=?', [nodeId, projectId]);
  if (!rows.length || rows[0].revision !== revision || !['pending', 'processing'].includes(rows[0].analysis_status)) return;
  await db().execute("UPDATE topic_summaries SET analysis_status=? WHERE node_id=? AND revision=? AND analysis_status IN ('pending','processing')", ['processing', nodeId, revision]);
  const started = Date.now();
  try {
    const [[projects], [nodes]] = await Promise.all([
      db().execute('SELECT name FROM projects WHERE id=?', [projectId]),
      db().execute('SELECT id,parent_id,title FROM structure_nodes WHERE project_id=? AND archived=0', [projectId]),
    ]);
    const node = nodes.find((entry) => entry.id === nodeId);
    if (!projects.length || !node) return;
    const descendants = new Set([nodeId]);
    let expanded = true;
    while (expanded) {
      expanded = false;
      for (const entry of nodes) if (entry.parent_id && descendants.has(entry.parent_id) && !descendants.has(entry.id)) {
        descendants.add(entry.id);
        expanded = true;
      }
    }
    const ids = [...descendants];
    const placeholders = ids.map(() => '?').join(',');
    const [items] = await db().execute(`SELECT * FROM items WHERE project_id=? AND node_id IN (${placeholders}) ORDER BY title`, [projectId, ...ids]);
    const updates = [];
    for (let start = 0; start < items.length; start += 400) {
      const batch = items.slice(start, start + 400).map((item) => item.id);
      const marks = batch.map(() => '?').join(',');
      const [rows] = await db().execute(`SELECT u.id,u.item_id,u.summary,u.evidence,u.new_status,u.created_at,s.title AS source_title FROM item_updates u LEFT JOIN sources s ON s.id=u.source_id WHERE u.item_id IN (${marks})`, batch);
      updates.push(...rows);
    }
    const paths = new Map(structurePaths(nodes).map((entry) => [entry.id, entry.path]));
    const path = paths.get(nodeId) || node.title;
    for (const item of items) item.node_path = paths.get(item.node_id) || '';
    const [[priorSummaries], [progressRows], contextEntries] = await Promise.all([
      db().execute('SELECT revision,summary,generated_at FROM topic_summary_history WHERE node_id=? AND project_id=? AND revision<>? ORDER BY generated_at DESC,revision DESC LIMIT 1', [nodeId, projectId, revision]),
      db().execute('SELECT completed_count,result_json FROM topic_summary_progress WHERE node_id=? AND project_id=? AND revision=?', [nodeId, projectId, revision]),
      loadProjectContext(projectId),
    ]);
    let resumeProgress;
    if (progressRows.length) {
      try { resumeProgress = { completed_count: progressRows[0].completed_count, result: JSON.parse(progressRows[0].result_json) }; }
      catch { console.warn('Progresso anterior da síntese inválido; reiniciando:', nodeId); }
    }
    const projectContext = selectProjectContext(contextEntries, contextQuery(path, items));
    // Registro canônico: "Ourolândia", "Ourolândia II" e "SE Ourolândia lote GS3"
    // passam a ser uma única subestação na síntese.
    const stationRegistry = buildStationRegistry(nodes);
    // Síntese incremental: quando já existe uma síntese anterior, o histórico até
    // aquela data já está condensado nela. Reenviamos só o que veio depois, mais o
    // estado atual. Sem síntese anterior (primeira geração), lê o histórico inteiro.
    let priorState = null;
    if (rows[0].summary?.trim() && rows[0].generated_at) {
      try {
        const parsed = JSON.parse(rows[0].state_json || 'null');
        if (Array.isArray(parsed) && parsed.every((bullet) => bullet && typeof bullet.item_id === 'string' && typeof bullet.text === 'string' && Array.isArray(bullet.locations))) priorState = parsed;
      } catch { /* A síntese legada pode não ter estado estruturado. */ }
      if (!priorState) priorState = parseLegacySummary(rows[0].summary, items, !node.parent_id, rows[0].generated_at);
    }
    const [[boundaries],[preferences]]=await Promise.all([
      db().execute('SELECT item_id,cutoff_at,canonical_text FROM item_memory_boundaries WHERE project_id=?',[projectId]),
      db().execute('SELECT node_id,style,updated_at FROM topic_presentation WHERE project_id=?',[projectId]),
    ]);
    const bounded=applyMemoryBoundaries(items,updates,priorState,priorSummaries,boundaries,rows[0].generated_at||'');
    const presentation=inheritedPresentation(nodeId,nodes,new Map(preferences.map(p=>[p.node_id,p.style])));
    const reorganize=presentationChangedSince(nodeId,nodes,new Map(preferences.map(p=>[p.node_id,p])),rows[0].generated_at||'');
    const incrementalSince = priorState ? incrementalCutoff([rows[0]], updates) || rows[0].generated_at : '';
    const model = process.env.OPENROUTER_API_KEY ? process.env.OPENROUTER_MODEL || 'deepseek/deepseek-v4.1-flash-1017' : process.env.OPENAI_MODEL || 'gpt-4.1-mini';
    console.info('Iniciando síntese:', nodeId, { modelo: model, assuntos: items.length, registros: updates.length, memoriaEstruturada: Boolean(priorState), retomandoDe: resumeProgress?.completed_count || 0, recorteIncremental: incrementalSince || 'completo', subestacoes: stationRegistry.length });
    const result = await summarizeTopicHistory({ projectName: projects[0].name, topicPath: path, items, updates, priorSummaries, priorState, isMainSection: !node.parent_id, projectContext, resumeProgress, incrementalSince, stationRegistry, ...bounded, presentation, reorganize,
      onProgress: async ({ completed, total, result: partial }) => {
        await db().execute(`INSERT INTO topic_summary_progress (node_id,project_id,revision,completed_count,result_json,updated_at)
          SELECT node_id,project_id,revision,?,?,? FROM topic_summaries
          WHERE node_id=? AND project_id=? AND revision=? AND analysis_status='processing'
          ON DUPLICATE KEY UPDATE revision=VALUES(revision),completed_count=VALUES(completed_count),result_json=VALUES(result_json),updated_at=VALUES(updated_at)`,
        [completed, JSON.stringify(partial), new Date().toISOString(), nodeId, projectId, revision]);
        console.info('Progresso da síntese:', nodeId, { assuntosAnalisados: completed, total });
      },
    });
    const generatedAt = new Date().toISOString();
    const connection = await db().getConnection();
    try {
      await connection.beginTransaction();
      const [saved] = await connection.execute("UPDATE topic_summaries SET summary=?,state_json=?,important_change=?,analysis_status='completed',analysis_error=NULL,generated_at=? WHERE node_id=? AND project_id=? AND revision=? AND analysis_status='processing'",
        [result.summary, JSON.stringify(result.state), result.importantChange, generatedAt, nodeId, projectId, revision]);
      if (saved.affectedRows) await connection.execute('INSERT IGNORE INTO topic_summary_history (node_id,project_id,revision,summary,important_change,generated_at) VALUES (?,?,?,?,?,?)',
        [nodeId, projectId, revision, result.summary, result.importantChange, generatedAt]);
      if (saved.affectedRows) await connection.execute('DELETE FROM topic_summary_progress WHERE node_id=? AND project_id=? AND revision=?', [nodeId, projectId, revision]);
      await connection.commit();
      if (saved.affectedRows && !node.parent_id) {
        void prepareExecutiveSummaries(projectId, [node], [{ node_id: nodeId, summary: result.summary, analysis_status: 'completed' }])
          .catch((error) => console.error('Falha ao agendar resumo executivo:', nodeId, error));
      }
      console.info(saved.affectedRows ? 'Síntese concluída:' : 'Síntese de versão superada descartada:', nodeId, { segundos: Math.round((Date.now() - started) / 1000), assuntos: items.length });
    } catch (error) { await connection.rollback(); throw error; }
    finally { connection.release(); }
  } catch (error) {
    console.error('Falha ao sintetizar tópico:', nodeId, error);
    const status = hasModelKey() ? 'failed' : 'needs_key';
    await db().execute('UPDATE topic_summaries SET analysis_status=?,analysis_error=? WHERE node_id=? AND project_id=? AND revision=?',
      [status, String(error.message || error).slice(0, 1000), nodeId, projectId, revision]);
  }
}

function schedule(nodeId, projectId, revision) {
  const key = `${projectId}:${nodeId}:${revision}`;
  if (active.has(key)) return;
  active.add(key);
  waiting.push({ key, nodeId, projectId, revision });
  drain();
}

function drain() {
  while (running < MAX_CONCURRENT_SUMMARIES && waiting.length) {
    const job = waiting.shift();
    running++;
    void generate(job.nodeId, job.projectId, job.revision)
      .catch((error) => console.error('Falha na fila de sínteses:', error))
      .finally(() => {
        running--;
        active.delete(job.key);
        drain();
      });
  }
}

export async function prepareTopicSummaries(projectId, nodes, items, view) {
  const activeNodes = nodes.filter((node) => !node.archived);
  const paths = new Map(structurePaths(activeNodes).map((node) => [node.id, node.path]));
  const groups = relatedItems(activeNodes, items);
  const [[rows], contextEntries, [preferences]] = await Promise.all([
    db().execute(`SELECT s.node_id,s.revision,s.summary,${view?"s.state_json,":""}s.important_change,s.analysis_status,s.analysis_error,s.generated_at,
      IF(p.revision=s.revision,p.completed_count,0) AS progress_completed FROM topic_summaries s
      LEFT JOIN topic_summary_progress p ON p.node_id=s.node_id WHERE s.project_id=?`, [projectId]),
    loadProjectContext(projectId),
    db().execute('SELECT node_id,style FROM topic_presentation WHERE project_id=?',[projectId]),
  ]);
  const presentations=new Map(preferences.map(p=>[p.node_id,p.style]));
  const existing = new Map(rows.map((row) => [row.node_id, row]));
  const result = [];
  const writes = [];
  const jobs = [];
  for (const node of activeNodes) {
    const records = groups.get(node.id) || [];
    if (!records.length) {
      const old = existing.get(node.id);
      if (old?.summary && old.analysis_status === 'completed' && old.generated_at) {
        writes.push(db().execute('INSERT IGNORE INTO topic_summary_history (node_id,project_id,revision,summary,important_change,generated_at) VALUES (?,?,?,?,?,?)',
          [node.id, projectId, old.revision, old.summary, old.important_change || '', old.generated_at]));
      }
      if (old) writes.push(db().execute('DELETE FROM topic_summaries WHERE node_id=? AND project_id=?', [node.id, projectId]));
      continue;
    }
    const topicPath = paths.get(node.id) || node.title;
    const projectContext = selectProjectContext(contextEntries, contextQuery(topicPath, records));
    const old = existing.get(node.id);
    const inputs = [topicPath, records, !node.parent_id, paths, projectContext, inheritedPresentation(node.id,nodes,presentations)];
    const revision = summaryRevision(old, inputs);
    const retryWithKey = old?.analysis_status === 'needs_key' && hasModelKey();
    const retryAfterColumnExpansion = old?.analysis_status === 'failed' && /Data too long for column 'summary'/i.test(old.analysis_error || '');
    const initialStatus = hasModelKey() ? 'pending' : 'needs_key';
    if (retryAfterColumnExpansion && old.revision === revision) {
      writes.push(db().execute('UPDATE topic_summaries SET analysis_status=?,analysis_error=NULL WHERE node_id=? AND project_id=? AND revision=?',
        [initialStatus, node.id, projectId, revision]));
    } else if (!old || old.revision !== revision || retryWithKey) {
      if (old?.summary && old.analysis_status === 'completed' && old.generated_at) {
        writes.push(db().execute('INSERT IGNORE INTO topic_summary_history (node_id,project_id,revision,summary,important_change,generated_at) VALUES (?,?,?,?,?,?)',
          [node.id, projectId, old.revision, old.summary, old.important_change || '', old.generated_at]));
      }
      writes.push(db().execute(`INSERT INTO topic_summaries (node_id,project_id,revision,summary,important_change,analysis_status) VALUES (?,?,?,?,?,?)
        ON DUPLICATE KEY UPDATE
          analysis_error=IF(revision<>VALUES(revision) OR analysis_status='needs_key',NULL,analysis_error),
          analysis_status=IF(revision<>VALUES(revision) OR analysis_status='needs_key',VALUES(analysis_status),analysis_status),
          revision=VALUES(revision)`,
        [node.id, projectId, revision, old?.summary || '', old?.important_change || '', initialStatus]));
    }
    const status = !old || old.revision !== revision || retryWithKey || retryAfterColumnExpansion ? initialStatus : old.analysis_status;
    const current = { node_id: node.id, summary: old?.summary || '', important_change: status === 'completed' ? old?.important_change || '' : '', analysis_status: status, analysis_error: status === 'failed' ? old?.analysis_error : null, generated_at: old?.generated_at || null, progress_completed: old?.revision === revision ? Number(old?.progress_completed || 0) : 0, progress_total: records.length };
    if(view){
      const bullets=status==='completed'?readBullets(old,records,!node.parent_id):[];
      current.brief=buildBrief(records,bullets,view.decisions,view.registry,paths);
    }
    result.push(current);
    if (hasModelKey() && ['pending', 'processing'].includes(status)) {
      const work = records.reduce((total, item) => total + Number(item.update_count || 0) + 1, 0);
      jobs.push({ nodeId: node.id, projectId, revision, work });
    }
  }
  await Promise.all(writes);
  jobs.sort((a, b) => a.work - b.work);
  for (const job of jobs) schedule(job.nodeId, job.projectId, job.revision);
  return result;
}

export async function refreshTopicSummariesForProject(projectId) {
  const [[nodes], [items], [counts]] = await Promise.all([
    db().execute('SELECT id,parent_id,title,archived FROM structure_nodes WHERE project_id=?', [projectId]),
    db().execute('SELECT * FROM items WHERE project_id=?', [projectId]),
    db().execute('SELECT u.item_id,COUNT(*) AS update_count FROM item_updates u JOIN items i ON i.id=u.item_id WHERE i.project_id=? GROUP BY u.item_id', [projectId]),
  ]);
  const byId = new Map(counts.map((row) => [row.item_id, Number(row.update_count)]));
  for (const item of items) item.update_count = byId.get(item.id) || 0;
  return prepareTopicSummaries(projectId, nodes, items);
}

export async function retryTopicSummary(projectId, nodeId) {
  const [rows] = await db().execute('SELECT revision FROM topic_summaries WHERE node_id=? AND project_id=?', [nodeId, projectId]);
  if (!rows.length) return false;
  await db().execute('UPDATE topic_summaries SET analysis_status=?,analysis_error=NULL WHERE node_id=? AND project_id=?', [hasModelKey() ? 'pending' : 'needs_key', nodeId, projectId]);
  if (hasModelKey()) schedule(nodeId, projectId, rows[0].revision);
  return true;
}
