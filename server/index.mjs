import {dependencyWarnings} from './subject-identity.mjs';
import {shortSituation} from './report-brief.mjs';
import {inspectReport,currentDecisions,decide,previewSources} from './reconciliation.mjs';
import {contextCheck,reviewMemory} from './structural-memory.mjs';
import { reportStation } from './report-stations.mjs';
import { buildStationRegistry } from './stations.mjs';
import { registerAssistant } from './assistant.mjs';
import { connect, transaction } from './connections.mjs';
import { recoverIncompleteTopicSummaries } from './summary-recovery.mjs';
import { editStructure, readStructure } from './structure-editor.mjs';
import { processTopicConversation, undoTopicMessage } from './topic-conversation.mjs';
import { persistSourceEntries, writeCurrentItem } from './source-ingestion.mjs';
import { registerAnalysisRoutes } from './analysis-jobs.mjs';
import express from 'express';
import { registerChataskRoutes } from './chatask.mjs';
import { registerSecondBrainRoutes } from './second-brain.mjs';
import bcrypt from 'bcryptjs';
import nodemailer from 'nodemailer';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { db, createProject, initializeDatabase } from './db.mjs';
import { suggestReportText, analyzeProjectMatrix, classifyNode, extractItems, structurePaths } from './ai.mjs';
import { extractFileText, MAX_SOURCE_TEXT } from './file-text.mjs';
import { prepareTopicSummaries, refreshTopicSummariesForProject, retryTopicSummary } from './topic-summaries.mjs';
import { prepareExecutiveSummaries, retryExecutiveSummary, resumeExecutiveSummaries } from './executive-summaries.mjs';
import { exportStructureCsv, planStructureImport, structureRevision } from './structure-csv.mjs';
import { loadProjectContext, projectContextWindow } from './project-context.mjs';

const reportOnly = process.env.REPORT_ONLY === 'true';
const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '12mb' }));
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    const origin = req.get('origin');
    const expected = process.env.APP_ORIGIN || `${req.protocol}://${req.get('host')}`;
    if (origin && origin !== expected) return res.status(403).json({ error: 'Origem não permitida' });
  }
  next();
});

const now = () => new Date().toISOString();
const hash = (value) => createHash('sha256').update(value).digest('hex');
const normalizeEmail = (value) => String(value || '').trim().toLowerCase();
const text = (value, max = 255) => String(value || '').trim().slice(0, max);
const fail = (res, code, message) => res.status(code).json({ error: message });
const run = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
const updateTopicSummaries = (projectId) => { void refreshTopicSummariesForProject(projectId).catch((error) => console.error('Falha ao atualizar sínteses:', error)); };
async function lockOrganization(connection, projectId, itemId, title, node) {
  if (!title && !node) return;
  await connection.execute(`INSERT INTO item_organization (item_id,project_id,title_locked,node_locked,updated_at) VALUES (?,?,?,?,?)
    ON DUPLICATE KEY UPDATE title_locked=GREATEST(title_locked,VALUES(title_locked)),node_locked=GREATEST(node_locked,VALUES(node_locked)),updated_at=VALUES(updated_at)`,
    [itemId, projectId, Number(title), Number(node), now()]);
}

function readCookie(req, name) {
  return (req.headers.cookie || '').split(';').map((part) => part.trim()).find((part) => part.startsWith(`${name}=`))?.slice(name.length + 1) || '';
}

function setSessionCookie(req, res, token) {
  const secure = req.secure || process.env.NODE_ENV === 'production';
  res.cookie('organizador_session', token, { httpOnly: true, sameSite: 'lax', secure, path: '/', maxAge: 30 * 24 * 60 * 60 * 1000 });
}

async function issueSession(req, res, userId) {
  const token = randomBytes(32).toString('hex');
  await db().execute('INSERT INTO sessions (token_hash,user_id,expires_at) VALUES (?,?,?)',
    [hash(token), userId, new Date(Date.now() + 30 * 86400000).toISOString()]);
  setSessionCookie(req, res, token);
}

const loginAttempts = new Map();
app.post('/api/auth/login', run(async (req, res) => {
  const email = normalizeEmail(req.body.email);
  const password = String(req.body.password || '');
  const key = `${req.ip}:${email}`;
  const previous = loginAttempts.get(key);
  const attempt = previous && previous.until > Date.now() ? previous : { count: 0, until: 0 };
  if (attempt.count >= 8 && attempt.until > Date.now()) return fail(res, 429, 'Muitas tentativas. Tente mais tarde.');
  const [rows] = await db().execute('SELECT id,email,password_hash FROM users WHERE email=?', [email]);
  if (!rows.length || !(await bcrypt.compare(password, rows[0].password_hash))) {
    loginAttempts.set(key, { count: attempt.count + 1, until: Date.now() + 15 * 60000 });
    return fail(res, 401, 'E-mail ou senha inválidos');
  }
  loginAttempts.delete(key);
  await issueSession(req, res, rows[0].id);
  res.json({ user: { id: rows[0].id, email: rows[0].email } });
}));

app.post('/api/auth/logout', run(async (req, res) => {
  const token = readCookie(req, 'organizador_session');
  if (token) {
    await db().execute('DELETE FROM chatask_connections WHERE session_hash=?', [hash(token)]);
    await db().execute('DELETE FROM sessions WHERE token_hash=?', [hash(token)]);
  }
  res.clearCookie('organizador_session', { path: '/' });
  res.json({ ok: true });
}));

async function requireUser(req, res, next) {
  try {
    const token = readCookie(req, 'organizador_session');
    if (!token) return fail(res, 401, 'Faça login para continuar');
    const [rows] = await db().execute(
      'SELECT u.id,u.email FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>?',
      [hash(token), now()]);
    if (!rows.length) return fail(res, 401, 'Sessão expirada');
    req.user = rows[0];
    next();
  } catch (error) { next(error); }
}

async function membership(req, res, next) {
  try {
    const [rows] = await db().execute('SELECT role FROM memberships WHERE project_id=? AND user_id=?', [req.params.projectId, req.user.id]);
    if (!rows.length) return fail(res, 403, 'Você não participa deste projeto');
    req.role = rows[0].role;
    next();
  } catch (error) { next(error); }
}

if (reportOnly || process.env.REPORT_STRUCTURE_GZ) {
  const { registerReport } = await import('../relatorio-vivo/routes.mjs');
  const { requestAnalysis } = await import('./ai.mjs');
  registerReport(app, { db, requireUser, run, analyze: requestAnalysis });
}
if (reportOnly) {
  app.get('/', (_req, res) => res.redirect('/relatorio-vivo'));
  app.get('/health', (_req, res) => res.json({ ok: true }));
  app.use((_req, res) => res.sendStatus(404));
  app.use((_error, _req, res, _next) => fail(res, 500, 'Não foi possível concluir a operação'));
}

registerSecondBrainRoutes(app, requireUser, membership, run);
registerAssistant(app,requireUser,membership,run,updateTopicSummaries);
app.post('/api/projects/:projectId/connections',requireUser,membership,run(async(req,res)=>{
  await transaction(db(),sql=>connect(sql,req.params.projectId,req.user.id,req.body||{}));
  res.json({ok:true});
}));
registerAnalysisRoutes(app, requireUser, membership, run, readCookie);

const ownerOnly = (req, res, next) => req.role === 'owner' ? next() : fail(res, 403, 'Somente o responsável pelo projeto pode alterar esta configuração');

registerChataskRoutes(app, requireUser, membership, ownerOnly, readCookie);

app.get('/api/auth/me', requireUser, (req, res) => res.json({ user: req.user }));

app.get('/api/state', requireUser, run(async (req, res) => {
  const [projects] = await db().execute(
    'SELECT p.id,p.name,p.description,p.created_at,m.role FROM projects p JOIN memberships m ON m.project_id=p.id WHERE m.user_id=? ORDER BY p.created_at DESC', [req.user.id]);
  let projectId = text(req.query.projectId, 36);
  if (req.query.topicId !== undefined) {
    const topicId = String(req.query.topicId);
    if (!/^[a-zA-Z0-9_-]{1,36}$/.test(topicId)) return fail(res, 404, 'Tópico indisponível');
    const [[target]] = await db().execute(`SELECT n.project_id FROM structure_nodes n
      JOIN memberships m ON m.project_id=n.project_id AND m.user_id=?
      WHERE n.id=? AND n.archived=0 LIMIT 1`, [req.user.id, topicId]);
    if (!target) return fail(res, 404, 'Tópico indisponível');
    projectId = target.project_id;
  }
  if (!projectId) return res.json({ user: req.user, projects });
  const project = projects.find((entry) => entry.id === projectId);
  if (!project) return fail(res, 403, 'Projeto não autorizado');
  const [[nodes], [sources], [items], [members], [invitations], [contextEntries]] = await Promise.all([
    db().execute('SELECT id,parent_id,title,sort_order,archived,created_at FROM structure_nodes WHERE project_id=? ORDER BY sort_order,title', [projectId]),
    db().execute('SELECT s.id,s.title,s.kind,s.body,s.file_name,s.content_type,s.analysis_status,s.analysis_error,s.created_at,(SELECT COUNT(*) FROM source_observations o WHERE o.source_id=s.id AND o.project_id=s.project_id AND o.decision=\'review\') AS review_count,(SELECT COUNT(*) FROM source_observations o WHERE o.source_id=s.id AND o.project_id=s.project_id AND o.decision=\'repeat\') AS repeat_count,u.email AS author_email FROM sources s LEFT JOIN users u ON u.id=s.author_id WHERE s.project_id=? ORDER BY s.created_at DESC LIMIT 200', [projectId]),
    db().execute('SELECT i.*,s.title AS source_title,f.fact_date FROM items i LEFT JOIN sources s ON s.id=i.latest_source_id LEFT JOIN item_fact_dates f ON f.item_id=i.id AND f.project_id=i.project_id AND f.item_updated_at=i.updated_at WHERE i.project_id=? ORDER BY i.updated_at DESC', [projectId]),
    db().execute('SELECT u.id,u.email,m.role FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.project_id=? ORDER BY m.role,u.email', [projectId]),
    db().execute('SELECT id,email,role,expires_at,accepted_at,created_at FROM invitations WHERE project_id=? ORDER BY created_at DESC LIMIT 100', [projectId]),
    db().execute('SELECT c.id,c.title,c.body,LEFT(c.extracted_text,1200) AS excerpt,c.file_name,c.archived,c.created_at,u.email AS author_email FROM project_context_entries c LEFT JOIN users u ON u.id=c.author_id WHERE c.project_id=? ORDER BY c.created_at DESC,c.id DESC', [projectId]),
  ]);
  if (items.length) {
    const ids = items.map((item) => item.id);
    const itemById = new Map(items.map((item) => [item.id, item]));
    for (let start = 0; start < ids.length; start += 400) {
      const batch = ids.slice(start, start + 400);
      const placeholders = batch.map(() => '?').join(',');
      // Return one row per item. The full history stays available on demand.
      const [history] = await db().execute(`SELECT u.item_id,u.summary,u.created_at,a.email AS author_email,r.total
        FROM (SELECT id,COUNT(*) OVER (PARTITION BY item_id) AS total,
          ROW_NUMBER() OVER (PARTITION BY item_id ORDER BY created_at DESC,id DESC) AS row_num
          FROM item_updates WHERE item_id IN (${placeholders})) r
        JOIN item_updates u ON u.id=r.id LEFT JOIN users a ON a.id=u.author_id WHERE r.row_num=1`, batch);
      for (const update of history) {
        const item = itemById.get(update.item_id);
        if (!item) continue;
        item.update_count = Number(update.total);
        item.latest_update = update.summary;
        item.latest_update_at = update.created_at;
        item.latest_update_author = update.author_email;
      }
    }
  }
  if (sources.length) {
    const sourceIds = sources.map((source) => source.id);
    const placeholders = sourceIds.map(() => '?').join(',');
    const [counts] = await db().execute(`SELECT source_id,COUNT(DISTINCT item_id) AS topic_count FROM (SELECT source_id,item_id FROM item_updates WHERE source_id IN (${placeholders}) UNION ALL SELECT source_id,item_id FROM source_observations WHERE source_id IN (${placeholders}) AND project_id=?) AS all_records GROUP BY source_id`, [...sourceIds,...sourceIds,projectId]);
    const bySource = new Map(counts.map((row) => [row.source_id, Number(row.topic_count)]));
    for (const source of sources) source.topic_count = bySource.get(source.id) || 0;
  }
  const [[equipment],[links]]=await Promise.all([
    db().execute('SELECT item_id,equipment FROM equipment_items WHERE project_id=?',[projectId]),
    db().execute('SELECT origin_id,target_id,kind,shared_at,shared_version,snapshot FROM item_links WHERE project_id=?',[projectId])
  ]);
  const byItem=new Map(equipment.map(row=>[row.item_id,row.equipment]));
  const activeNodes=nodes.filter(n=>!n.archived);
  const registry=buildStationRegistry(activeNodes);
  const paths=new Map(structurePaths(activeNodes).map(n=>[n.id,n.path]));
  const scopes=new Map();
  for(const item of items){
    if(item.summary?.length>180)item.situation=shortSituation(item.summary);
    if(byItem.has(item.id))item.equipment=byItem.get(item.id);
    if(!paths.has(item.node_id))continue;
    const key=JSON.stringify([item.node_id,item.location]);
    if(!scopes.has(key))scopes.set(key,reportStation({node_path:paths.get(item.node_id),location:item.location},registry));
    item.report_station=scopes.get(key);
  }
  const dependencies=dependencyWarnings(items,i=>i.report_station?.names.length===1?i.report_station.names[0]:'');
  for(const item of items)if(dependencies.has(item.id))item.scope_warning=dependencies.get(item.id);
  const hints=reviewMemory(items,paths,registry);
  for(const item of items)if(hints.has(item.id))item.memory_warning=hints.get(item.id);
  for(const edge of links)if(edge.snapshot)edge.snapshot=JSON.parse(edge.snapshot);
  const decisions=await currentDecisions(db(),projectId,items,paths);
  const topicSummaries = await prepareTopicSummaries(projectId,nodes,items,{decisions,registry});
  const executiveSummaries = await prepareExecutiveSummaries(projectId,nodes,topicSummaries);
  res.json({ decisions, user: req.user, projects, project, nodes, sources, items, links, members, invitations, contextEntries, topicSummaries, executiveSummaries });
}));

app.post('/api/projects/:projectId/topics/:nodeId/summary/retry', requireUser, membership, run(async (req, res) => {
  const found = await retryTopicSummary(req.params.projectId, req.params.nodeId);
  if (!found) return fail(res, 404, 'Síntese não encontrada');
  res.json({ status: 'pending' });
}));

app.post('/api/projects/:projectId/topics/:nodeId/executive/retry', requireUser, membership, run(async (req, res) => {
  const found = await retryExecutiveSummary(req.params.projectId, req.params.nodeId);
  if (!found) return fail(res, 404, 'Síntese principal não encontrada');
  res.json({ status: 'pending' });
}));

app.post('/api/projects', requireUser, run(async (req, res) => {
  const name = text(req.body.name, 200);
  if (name.length < 3) return fail(res, 400, 'Dê um nome ao projeto');
  const source = req.body.structureProjectId;
  if(source !== undefined && (typeof source !== 'string' || source.length>36 || !source)) return fail(res,400,'Selecione um projeto de origem válido');
  let id;
  try {id = await createProject(name, text(req.body.description, 2000), req.user.id, req.body.withTemplate !== false, source || null);}
  catch(error) {if([403,409].includes(error.status))return fail(res,error.status,error.message);throw error;}
  res.status(201).json({ id });
}));

const contextMime = new Set(['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'text/plain', 'text/markdown']);

app.post('/api/projects/:projectId/context', requireUser, membership, run(async (req, res) => {
  const body = text(req.body.body, 30001);
  if (body.length > 30000) return fail(res, 400, 'Divida o texto do contexto em partes de até 30 mil caracteres');
  let fileData = null;
  let fileName = null;
  let contentType = null;
  let extracted = '';
  if (req.body.fileData) {
    fileName = text(req.body.fileName, 255);
    contentType = text(req.body.contentType, 120);
    if (!fileName || !contextMime.has(contentType)) return fail(res, 400, 'Anexe PDF, DOCX, TXT ou Markdown');
    fileData = Buffer.from(String(req.body.fileData), 'base64');
    if (!fileData.length || fileData.length > 5 * 1024 * 1024) return fail(res, 400, 'O arquivo deve ter até 5 MB');
    try { extracted = (await extractFileText(fileData, contentType)).trim(); }
    catch (error) { return fail(res, 400, `Não foi possível ler o documento: ${error.message}`); }
    if (!extracted) return fail(res, 400, 'Não encontrei texto legível no documento. Envie uma versão com texto selecionável.');
  }
  if (!body && !fileData) return fail(res, 400, 'Escreva o contexto ou anexe um documento');
  const title = text(req.body.title, 255) || text(body.split(/\r?\n/).find((line) => line.trim()) || fileName || 'Contexto do projeto', 120);
  const id = randomUUID();
  await db().execute('INSERT INTO project_context_entries (id,project_id,author_id,title,body,extracted_text,file_name,content_type,file_data,archived,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
    [id, req.params.projectId, req.user.id, title, body, extracted, fileName, contentType, fileData, 0, now()]);
  updateTopicSummaries(req.params.projectId);
  res.status(201).json({ id });
}));

app.get('/api/projects/:projectId/context/:entryId', requireUser, membership, run(async (req, res) => {
  const [rows] = await db().execute('SELECT id,title,body,extracted_text,file_name,archived,created_at FROM project_context_entries WHERE id=? AND project_id=?', [req.params.entryId, req.params.projectId]);
  if (!rows.length) return fail(res, 404, 'Contexto não encontrado');
  res.json({ entry: rows[0] });
}));

app.get('/api/projects/:projectId/context/:entryId/file', requireUser, membership, run(async (req, res) => {
  const [rows] = await db().execute('SELECT file_name,content_type,file_data FROM project_context_entries WHERE id=? AND project_id=?', [req.params.entryId, req.params.projectId]);
  if (!rows.length || !rows[0].file_data) return fail(res, 404, 'Arquivo não encontrado');
  res.setHeader('Content-Type', rows[0].content_type);
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(rows[0].file_name)}`);
  res.send(rows[0].file_data);
}));

app.patch('/api/projects/:projectId/context/:entryId', requireUser, membership, ownerOnly, run(async (req, res) => {
  if (typeof req.body.archived !== 'boolean') return fail(res, 400, 'Informe se o contexto deve ser arquivado');
  const [result] = await db().execute('UPDATE project_context_entries SET archived=? WHERE id=? AND project_id=?', [Number(req.body.archived), req.params.entryId, req.params.projectId]);
  if (!result.affectedRows) return fail(res, 404, 'Contexto não encontrado');
  updateTopicSummaries(req.params.projectId);
  res.json({ ok: true });
}));

app.post('/api/projects/:projectId/matrix/analyze', requireUser, membership, run(async (req, res) => {
  const kind = text(req.body.kind, 30);
  if (!['responsibility', 'communication'].includes(kind)) return fail(res, 400, 'Escolha a matriz de responsabilidades ou comunicação');
  if (!process.env.OPENROUTER_API_KEY && !process.env.OPENAI_API_KEY) return fail(res, 503, 'Configure a chave da IA para analisar a matriz');
  const [[projects], [nodes], [items], contextEntries] = await Promise.all([
    db().execute('SELECT name FROM projects WHERE id=?', [req.params.projectId]),
    db().execute('SELECT id,parent_id,title,archived FROM structure_nodes WHERE project_id=?', [req.params.projectId]),
    db().execute('SELECT * FROM items WHERE project_id=? ORDER BY title', [req.params.projectId]),
    loadProjectContext(req.params.projectId),
  ]);
  if (!projects.length) return fail(res, 404, 'Projeto não encontrado');
  const chosen = text(req.body.nodeId, 36);
  if (chosen && !nodes.some((node) => node.id === chosen && !node.archived)) return fail(res, 400, 'Tópico inválido');
  const included = new Set(chosen ? [chosen] : nodes.filter((node) => !node.archived).map((node) => node.id));
  if (chosen) {
    let changed = true;
    while (changed) {
      changed = false;
      for (const node of nodes) if (!node.archived && node.parent_id && included.has(node.parent_id) && !included.has(node.id)) { included.add(node.id); changed = true; }
    }
  }
  const selected = chosen ? items.filter((item) => included.has(item.node_id)) : items;
  const rows = await analyzeProjectMatrix({ projectName: projects[0].name, kind, items: selected, nodes: nodes.filter((node) => !node.archived), contextEntries });
  res.json({ rows, generatedAt: now() });
}));

app.post('/api/projects/:projectId/invitations', requireUser, membership, ownerOnly, run(async (req, res) => {
  const email = normalizeEmail(req.body.email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(res, 400, 'Informe um e-mail válido');
  const [members] = await db().execute('SELECT u.id FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.project_id=? AND u.email=?', [req.params.projectId, email]);
  if (members.length) return fail(res, 409, 'Esta pessoa já participa do projeto');
  const token = randomBytes(32).toString('hex');
  const [pending] = await db().execute('SELECT id FROM invitations WHERE project_id=? AND email=? AND accepted_at IS NULL ORDER BY created_at DESC LIMIT 1', [req.params.projectId, email]);
  const id = pending[0]?.id || randomUUID();
  const expires = new Date(Date.now() + 7 * 86400000).toISOString();
  const connection = await db().getConnection();
  try {
    await connection.beginTransaction();
    if (pending.length) {
      const [updated] = await connection.execute('UPDATE invitations SET token_hash=?,invited_by=?,expires_at=?,created_at=? WHERE id=? AND project_id=? AND accepted_at IS NULL',
        [hash(token), req.user.id, expires, now(), id, req.params.projectId]);
      if (!updated.affectedRows) { const error = new Error('O convite mudou. Tente novamente.'); error.status = 409; throw error; }
    }
    else await connection.execute('INSERT INTO invitations (id,project_id,email,role,token_hash,invited_by,expires_at,created_at) VALUES (?,?,?,?,?,?,?,?)',
      [id, req.params.projectId, email, 'member', hash(token), req.user.id, expires, now()]);
    await connection.execute('DELETE FROM invitations WHERE project_id=? AND email=? AND accepted_at IS NULL AND id<>?', [req.params.projectId, email, id]);
    await connection.commit();
  } catch (error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
  const origin = process.env.APP_ORIGIN || `${req.protocol}://${req.get('host')}`;
  const inviteUrl = `${origin}/?convite=${encodeURIComponent(token)}`;
  let emailed = false;
  if (process.env.SMTP_HOST && process.env.SMTP_FROM) {
    const transport = nodemailer.createTransport({ host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT || 587), secure: Number(process.env.SMTP_PORT || 587) === 465, auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD } : undefined });
    const [projects] = await db().execute('SELECT name FROM projects WHERE id=?', [req.params.projectId]);
    try {
      await transport.sendMail({ from: process.env.SMTP_FROM, to: email, subject: `Convite para ${projects[0].name}`, text: `Você foi convidado para acompanhar o projeto ${projects[0].name}. Abra o link para aceitar: ${inviteUrl}\n\nO convite expira em 7 dias.` });
      emailed = true;
    } catch (error) {
      console.error('Falha ao enviar convite:', error.message);
    }
  }
  res.status(201).json({ id, emailed, renewed: Boolean(pending.length), inviteUrl: emailed ? undefined : inviteUrl });
}));

app.post('/api/projects/:projectId/invitations/:invitationId/link', requireUser, membership, ownerOnly, run(async (req, res) => {
  const [rows] = await db().execute('SELECT id,email FROM invitations WHERE id=? AND project_id=? AND accepted_at IS NULL', [req.params.invitationId, req.params.projectId]);
  if (!rows.length) return fail(res, 404, 'Convite pendente não encontrado');
  const token = randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + 7 * 86400000).toISOString();
  const [updated] = await db().execute('UPDATE invitations SET token_hash=?,expires_at=?,created_at=?,invited_by=? WHERE id=? AND project_id=? AND accepted_at IS NULL',
    [hash(token), expiresAt, now(), req.user.id, req.params.invitationId, req.params.projectId]);
  if (!updated.affectedRows) return fail(res, 409, 'O convite já foi aceito ou cancelado. Atualize a lista.');
  const origin = process.env.APP_ORIGIN || `${req.protocol}://${req.get('host')}`;
  res.json({ email: rows[0].email, inviteUrl: `${origin}/?convite=${encodeURIComponent(token)}`, expiresAt });
}));

app.delete('/api/projects/:projectId/invitations/:invitationId', requireUser, membership, ownerOnly, run(async (req, res) => {
  const [result] = await db().execute('DELETE FROM invitations WHERE id=? AND project_id=? AND accepted_at IS NULL', [req.params.invitationId, req.params.projectId]);
  if (!result.affectedRows) return fail(res, 404, 'Convite pendente não encontrado');
  res.json({ ok: true });
}));

app.get('/api/invitations/:token', run(async (req, res) => {
  const [rows] = await db().execute('SELECT i.email,i.expires_at,i.accepted_at,p.name AS project_name FROM invitations i JOIN projects p ON p.id=i.project_id WHERE i.token_hash=?', [hash(req.params.token)]);
  if (!rows.length || rows[0].accepted_at || rows[0].expires_at < now()) return fail(res, 404, 'Convite inválido ou expirado');
  res.json({ email: rows[0].email, projectName: rows[0].project_name });
}));

app.post('/api/invitations/:token/accept', run(async (req, res) => {
  const [rows] = await db().execute('SELECT * FROM invitations WHERE token_hash=?', [hash(req.params.token)]);
  const invite = rows[0];
  if (!invite || invite.accepted_at || invite.expires_at < now()) return fail(res, 404, 'Convite inválido ou expirado');
  const [existingUsers] = await db().execute('SELECT id,password_hash FROM users WHERE email=?', [invite.email]);
  const password = String(req.body.password || '');
  if (!existingUsers.length && password.length < 12) return fail(res, 400, 'A senha precisa ter ao menos 12 caracteres');
  if (existingUsers.length && !(await bcrypt.compare(password, existingUsers[0].password_hash))) {
    return fail(res, 401, 'Informe a senha da sua conta para aceitar o convite');
  }
  const connection = await db().getConnection();
  try {
    await connection.beginTransaction();
    let userId = existingUsers[0]?.id;
    if (!userId) {
      userId = randomUUID();
      await connection.execute('INSERT INTO users (id,email,password_hash,created_at) VALUES (?,?,?,?)', [userId, invite.email, await bcrypt.hash(password, 12), now()]);
    }
    await connection.execute('INSERT IGNORE INTO memberships (project_id,user_id,role,created_at) VALUES (?,?,?,?)', [invite.project_id, userId, invite.role, now()]);
    await connection.execute('UPDATE invitations SET accepted_at=? WHERE id=? AND accepted_at IS NULL', [now(), invite.id]);
    await connection.commit();
    await issueSession(req, res, userId);
    res.json({ projectId: invite.project_id });
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally { connection.release(); }
}));

app.get('/api/projects/:projectId/structure', requireUser, membership, run(async(req,res)=>{
  const nodes=await readStructure(db(),req.params.projectId);res.json({nodes,revision:structureRevision(nodes)});
}));
app.post('/api/projects/:projectId/structure/edit', requireUser, membership, ownerOnly, run(async(req,res)=>{
  const result=await editStructure(db(),req.params.projectId,req.body);
  updateTopicSummaries(req.params.projectId);res.json(result);
}));
app.post('/api/projects/:projectId/nodes', requireUser, membership, ownerOnly, run(async(req,res)=>{
  const result=await editStructure(db(),req.params.projectId,{action:'create',title:req.body.title,parentId:req.body.parentId},{requireRevision:false});
  updateTopicSummaries(req.params.projectId);res.status(201).json({id:result.nodeId});
}));

const structureRows = async (projectId, connection = db(), lock = false) => {
  const [rows] = await connection.execute(`SELECT id,parent_id,title,sort_order,archived FROM structure_nodes WHERE project_id=?${lock ? ' FOR UPDATE' : ''}`, [projectId]);
  return rows;
};

app.get('/api/projects/:projectId/structure/export', requireUser, membership, run(async (req, res) => {
  const csv = exportStructureCsv(await structureRows(req.params.projectId));
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="estrutura-projeto.csv"');
  res.send(csv);
}));

app.post('/api/projects/:projectId/structure/preview', requireUser, membership, ownerOnly, run(async (req, res) => {
  const plan = planStructureImport(req.body.csv, await structureRows(req.params.projectId));
  res.json({ changes: plan.changes, revision: plan.revision, total: plan.rows.length });
}));

app.post('/api/projects/:projectId/structure/import', requireUser, membership, ownerOnly, run(async (req, res) => {
  const connection = await db().getConnection();
  let changed = 0;
  try {
    await connection.beginTransaction();
    await connection.execute('SELECT id FROM projects WHERE id=? FOR UPDATE',[req.params.projectId]);
    const existing = await structureRows(req.params.projectId, connection, true);
    if (req.body.revision !== structureRevision(existing)) { await connection.rollback(); return fail(res, 409, 'A estrutura mudou. Exporte novamente e revise as alterações antes de importar.'); }
    const plan = planStructureImport(req.body.csv, existing);
    changed = plan.changes.length;
    const ids = new Map(plan.rows.map((row) => [row.code, row.id || randomUUID()]));
    for (const row of plan.rows) if (!row.id) {
      await connection.execute('INSERT INTO structure_nodes (id,project_id,parent_id,title,sort_order,archived,created_at) VALUES (?,?,?,?,?,?,?)',
        [ids.get(row.code), req.params.projectId, row.parentCode ? ids.get(row.parentCode) : null, row.title, row.sortOrder, row.archived, now()]);
    }
    for (const row of plan.rows) if (row.id) {
      await connection.execute('UPDATE structure_nodes SET parent_id=?,title=?,sort_order=?,archived=? WHERE id=? AND project_id=?',
        [row.parentCode ? ids.get(row.parentCode) : null, row.title, row.sortOrder, row.archived, row.id, req.params.projectId]);
    }
    await connection.commit();
  } catch (error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
  if (changed) updateTopicSummaries(req.params.projectId);
  res.json({ changed });
}));

app.patch('/api/projects/:projectId/nodes/:nodeId', requireUser, membership, ownerOnly, run(async(req,res)=>{
  const action=req.body.archived===undefined?'rename':req.body.archived?'remove':'restore';
  await editStructure(db(),req.params.projectId,{action,nodeId:req.params.nodeId,title:req.body.title},{requireRevision:false});
  updateTopicSummaries(req.params.projectId);res.json({ok:true});
}));

const allowedMime = new Set(['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'text/plain', 'text/markdown', 'image/png', 'image/jpeg', 'image/webp']);

async function processSource(sourceId, projectId) {
  const [sourceRows] = await db().execute('SELECT s.*,p.name AS project_name,t.node_id AS target_node_id FROM sources s JOIN projects p ON p.id=s.project_id LEFT JOIN source_targets t ON t.source_id=s.id WHERE s.id=? AND s.project_id=?', [sourceId, projectId]);
  const source = sourceRows[0];
  if(source.analysis_status==='completed')return {extractedCount:0,status:'completed'};
  if(source.kind==='topic_note'){
    const [[conversation]]=await db().execute('SELECT source_id FROM topic_messages WHERE source_id=? AND project_id=?',[sourceId,projectId]);
    if(conversation){await db().execute("UPDATE topic_messages SET state='pending',message='' WHERE source_id=? AND project_id=? AND state='failed'",[sourceId,projectId]);const result=await processTopicConversation(source);if(result.applied)updateTopicSummaries(projectId);return {...result,extractedCount:0};}
  }
  const [[allNodes], [existingItems], contextEntries] = await Promise.all([
    db().execute('SELECT id,parent_id,title FROM structure_nodes WHERE project_id=? AND archived=0', [projectId]),
    db().execute(`SELECT id,node_id,title,summary,location,discipline,supplier,responsible,due_date,status,updated_at,(SELECT e.equipment FROM equipment_items e WHERE e.project_id=items.project_id AND e.item_id=items.id) AS equipment,EXISTS(SELECT 1 FROM item_memory_boundaries b WHERE b.item_id=items.id AND b.project_id=items.project_id) AS corrected FROM items WHERE project_id=?${source.target_node_id ? ' AND node_id=?' : ''} ORDER BY updated_at DESC`, source.target_node_id ? [projectId, source.target_node_id] : [projectId]),
    loadProjectContext(projectId),
  ]);
  const nodeById = new Map(allNodes.map((node) => [node.id, node]));
  const nodes = source.target_node_id ? [] : allNodes;
  if (source.target_node_id) {
    let current = nodeById.get(source.target_node_id);
    const seen = new Set();
    while (current && !seen.has(current.id)) {
      nodes.unshift(current);
      seen.add(current.id);
      current = nodeById.get(current.parent_id);
    }
  }
  try {
    if (source.target_node_id && !nodes.length) throw new Error('O tópico escolhido não está mais disponível');
    const paths=new Map(structurePaths(allNodes).map(n=>[n.id,n.path]));
    const approved=await currentDecisions(db(),projectId,existingItems,paths);
    const references=new Map(approved.flatMap(d=>d.sources.map(s=>[s.id,{title:d.title,summary:d.summary,primary:d.sources[0].id}])));
    for(const item of existingItems)item.report_memory=references.get(item.id);
    let extracted = await extractItems({ source: { projectId, projectName: source.project_name, title: source.title, body: source.body, fileData: source.file_data, contentType: source.content_type, fileName: source.file_name }, nodes, existingItems, preferredNodeId: source.target_node_id, contextEntries });
    if (source.target_node_id && !extracted.length) {
      extracted = [{ existingItemId: '', nodeId: source.target_node_id, title: text(source.body.split(/\r?\n/)[0], 120) || `Atualização em ${nodes.at(-1).title}`, summary: text(source.body, 5000), location: '', discipline: '', supplier: '', responsible: '', status: 'informativo', dueDate: '', attention: false, confidence: 0.5, evidence: text(source.body, 2000) }];
    }
    const connection = await db().getConnection();
    let counts;
    try {
      await connection.beginTransaction();
      counts=await persistSourceEntries(connection,projectId,source,extracted);
      await connection.commit();
    } catch (error) { await connection.rollback(); throw error; }
    finally { connection.release(); }
    if(counts.applied)updateTopicSummaries(projectId);
    return { extractedCount: extracted.length, status: 'completed', counts };
  } catch (error) {
    const status = !process.env.OPENROUTER_API_KEY && !process.env.OPENAI_API_KEY ? 'needs_key' : 'failed';
    await db().execute("UPDATE sources SET analysis_status=?,analysis_error=? WHERE id=? AND analysis_status<>'completed'", [status, error.message.slice(0, 1000), sourceId]);
    return { extractedCount: 0, status, error: error.message };
  }
}

const activeSources = new Map();
let sourceQueue = Promise.resolve();

function startSourceProcessing(sourceId, projectId) {
  if (activeSources.has(sourceId)) return activeSources.get(sourceId);
  const task = sourceQueue.then(async () => {
    await db().execute("UPDATE sources SET analysis_status=?,analysis_error=NULL WHERE id=? AND project_id=? AND analysis_status<>'completed'", ['processing', sourceId, projectId]);
    return processSource(sourceId, projectId);
  }).catch(async (error) => {
    console.error('Falha no processamento da fonte:', error);
    try {
      await db().execute('UPDATE sources SET analysis_status=?,analysis_error=? WHERE id=? AND project_id=?', ['failed', String(error.message || error).slice(0, 1000), sourceId, projectId]);
    } catch (databaseError) { console.error('Falha ao registrar erro da fonte:', databaseError); }
    return { status: 'failed', extractedCount: 0 };
  }).finally(() => activeSources.delete(sourceId));
  activeSources.set(sourceId, task);
  sourceQueue = task.then(() => undefined);
  return task;
}

app.post('/api/projects/:projectId/sources', requireUser, membership, run(async (req, res) => {
  const title = text(req.body.title, 255) || 'Nova informação';
  const body = text(req.body.body, MAX_SOURCE_TEXT + 1);
  if (body.length > MAX_SOURCE_TEXT) return fail(res, 400, 'A mensagem é extensa demais. Divida-a em partes menores.');
  let fileData = null;
  let contentType = null;
  let fileName = null;
  if (req.body.fileData) {
    contentType = text(req.body.contentType, 120);
    fileName = text(req.body.fileName, 255);
    if (!allowedMime.has(contentType)) return fail(res, 400, 'Tipo de arquivo não aceito neste MVP');
    fileData = Buffer.from(String(req.body.fileData), 'base64');
    if (!fileData.length || fileData.length > 5 * 1024 * 1024) return fail(res, 400, 'O arquivo deve ter até 5 MB');
  }
  if (!body && !fileData) return fail(res, 400, 'Cole um texto ou selecione um arquivo');
  const id = randomUUID();
  await db().execute('INSERT INTO sources (id,project_id,author_id,title,kind,body,file_name,content_type,file_data,analysis_status,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
    [id, req.params.projectId, req.user.id, title, fileData ? 'file' : 'text', body, fileName, contentType, fileData, 'pending', now()]);
  if (fileData) {
    void startSourceProcessing(id, req.params.projectId);
    return res.status(202).json({ id, status: 'processing', extractedCount: 0 });
  }
  const analysis = await processSource(id, req.params.projectId);
  res.status(201).json({ id, ...analysis });
}));

app.post('/api/projects/:projectId/nodes/:nodeId/updates', requireUser, membership, run(async (req, res) => {
  const body = text(req.body.body, MAX_SOURCE_TEXT + 1);
  if (!body) return fail(res, 400, 'Escreva a atualização antes de enviar');
  if (body.length > MAX_SOURCE_TEXT) return fail(res, 400, 'A mensagem é extensa demais. Divida-a em partes menores.');
  const [nodes] = await db().execute('SELECT id,title FROM structure_nodes WHERE id=? AND project_id=? AND archived=0', [req.params.nodeId, req.params.projectId]);
  if (!nodes.length) return fail(res, 404, 'Tópico não encontrado');
  const sourceId = randomUUID();
  const connection = await db().getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute('INSERT INTO sources (id,project_id,author_id,title,kind,body,analysis_status,created_at) VALUES (?,?,?,?,?,?,?,?)',
      [sourceId, req.params.projectId, req.user.id, `Atualização: ${nodes[0].title}`.slice(0, 255), 'topic_note', body, 'pending', now()]);
    await connection.execute('INSERT INTO source_targets (source_id,project_id,node_id) VALUES (?,?,?)',
      [sourceId, req.params.projectId, req.params.nodeId]);
    await connection.execute('INSERT INTO topic_messages (source_id,project_id,node_id,state,message,question,changes_json,created_at) VALUES (?,?,?,?,?,?,?,?)',[sourceId,req.params.projectId,req.params.nodeId,'pending','','','{}',now()]);
    await connection.commit();
  } catch (error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
  void startSourceProcessing(sourceId, req.params.projectId);
  res.status(202).json({ id: sourceId, status: 'processing' });
}));

app.get('/api/projects/:projectId/nodes/:nodeId/conversation', requireUser, membership, run(async(req,res)=>{
  const [rows]=await db().execute('SELECT m.*,s.body,s.author_id,u.email AS author FROM topic_messages m JOIN sources s ON s.id=m.source_id LEFT JOIN users u ON u.id=s.author_id WHERE m.project_id=? AND m.node_id=? ORDER BY m.created_at DESC,m.source_id DESC LIMIT 5',[req.params.projectId,req.params.nodeId]);
  res.json({messages:rows.reverse().map(({changes_json,...row})=>{const changes=JSON.parse(changes_json);return {...row,can_undo:row.state==='applied'&&Array.isArray(changes.items)&&changes.items.every(c=>c.before),changes:(changes.items||[]).map(c=>({title:c.title,before:c.before?.consolidated_text||c.before?.summary||'',after:c.after.summary}))};})});
}));
app.post('/api/projects/:projectId/topic-messages/:sourceId/undo', requireUser, membership, run(async(req,res)=>{
  const sql=await db().getConnection();try{await sql.beginTransaction();await undoTopicMessage(sql,req.params.projectId,req.params.sourceId,req.user.id);await sql.commit();}catch(error){await sql.rollback();throw error;}finally{sql.release();}
  updateTopicSummaries(req.params.projectId);res.json({ok:true});
}));

app.post('/api/projects/:projectId/sources/:sourceId/reprocess', requireUser, membership, run(async (req, res) => {
  const [rows] = await db().execute('SELECT id,analysis_status FROM sources WHERE id=? AND project_id=?', [req.params.sourceId, req.params.projectId]);
  if (!rows.length) return fail(res, 404, 'Fonte não encontrada');
  if (rows[0].analysis_status === 'completed') return fail(res, 409, 'Esta fonte já foi analisada');
  if (activeSources.has(req.params.sourceId)) return res.json({ status: 'processing' });
  void startSourceProcessing(req.params.sourceId, req.params.projectId);
  res.json({ status: 'processing' });
}));

app.get('/api/projects/:projectId/sources/:sourceId/file', requireUser, membership, run(async (req, res) => {
  const [rows] = await db().execute('SELECT file_name,content_type,file_data FROM sources WHERE id=? AND project_id=?', [req.params.sourceId, req.params.projectId]);
  if (!rows.length || !rows[0].file_data) return fail(res, 404, 'Arquivo não encontrado');
  res.setHeader('Content-Type', rows[0].content_type);
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(rows[0].file_name)}`);
  res.send(rows[0].file_data);
}));

app.post('/api/projects/:projectId/items', requireUser, membership, run(async (req, res) => {
  const title = text(req.body.title, 255);
  if (!title) return fail(res, 400, 'Informe o assunto');
  const summary = text(req.body.summary, 5000);
  let nodeId = req.body.nodeId || null;
  let classification = 'chosen';
  const [nodes] = await db().execute('SELECT id,parent_id,title FROM structure_nodes WHERE project_id=? AND archived=0', [req.params.projectId]);
  if (nodeId) {
    if (!nodes.some(n=>n.id===nodeId)) return fail(res, 400, 'Categoria inválida');
  } else {
    classification = 'needs_confirmation';
    if (nodes.length && (process.env.OPENROUTER_API_KEY || process.env.OPENAI_API_KEY)) {
      try {
        const projectContext = await projectContextWindow(req.params.projectId, `${title} ${summary} ${req.body.location || ''} ${req.body.discipline || ''}`);
        const result = await classifyNode({ title, summary, location: text(req.body.location, 160), discipline: text(req.body.discipline, 160), nodes, projectContext });
        if (result.nodeId) {
          nodeId = result.nodeId;
          classification = 'automatic';
        }
      } catch (error) {
        console.error('Falha ao classificar registro manual:', error);
      }
    }
  }
  let location=text(req.body.location,160);
  if(nodeId){
    const scope=contextCheck(structurePaths(nodes).find(n=>n.id===nodeId),buildStationRegistry(nodes),{title,location},null,summary);
    if(scope.warning&&classification==='automatic'){
      nodeId=null;
      classification='needs_confirmation';
    }else if(!scope.warning&&!location)location=scope.location;
  }
  const sourceId = randomUUID();
  const itemId = randomUUID();
  const stamp = now();
  const connection = await db().getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute('INSERT INTO sources (id,project_id,author_id,title,kind,body,analysis_status,created_at) VALUES (?,?,?,?,?,?,?,?)',
      [sourceId, req.params.projectId, req.user.id, `Registro manual: ${title}`, 'manual', summary, 'manual', stamp]);
    await connection.execute('INSERT INTO items (id,project_id,node_id,title,summary,location,discipline,supplier,responsible,status,due_date,attention,confidence,latest_source_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      [itemId, req.params.projectId, nodeId, title, summary, location, text(req.body.discipline, 160), text(req.body.supplier, 160), text(req.body.responsible, 160), ['pendente','em_andamento','bloqueado','concluido','informativo'].includes(req.body.status) ? req.body.status : 'pendente', /^\d{4}-\d{2}-\d{2}$/.test(req.body.dueDate) ? req.body.dueDate : '', Number(Boolean(req.body.attention)), 1, sourceId, stamp, stamp]);
    await connection.execute('INSERT INTO item_updates (id,item_id,source_id,author_id,summary,evidence,previous_status,new_status,created_at) VALUES (?,?,?,?,?,?,?,?,?)',
      [randomUUID(), itemId, sourceId, req.user.id, summary, summary, null, req.body.status || 'pendente', stamp]);
    await connection.commit();
    updateTopicSummaries(req.params.projectId);
    res.status(201).json({ id: itemId, classification });
  } catch (error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
}));

app.patch('/api/projects/:projectId/items/:itemId/category', requireUser, membership, run(async (req, res) => {
  const nodeId = text(req.body.nodeId, 36);
  if (!nodeId) return fail(res, 400, 'Escolha um tópico');
  const [[items], [nodes]] = await Promise.all([
    db().execute('SELECT id,node_id FROM items WHERE id=? AND project_id=?', [req.params.itemId, req.params.projectId]),
    db().execute('SELECT id FROM structure_nodes WHERE id=? AND project_id=? AND archived=0', [nodeId, req.params.projectId]),
  ]);
  if (!items.length) return fail(res, 404, 'Assunto não encontrado');
  if (!nodes.length) return fail(res, 400, 'Tópico inválido');
  const connection = await db().getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute('UPDATE items SET node_id=?,updated_at=? WHERE id=? AND project_id=?', [nodeId, now(), req.params.itemId, req.params.projectId]);
    await lockOrganization(connection, req.params.projectId, req.params.itemId, false, nodeId !== items[0].node_id);
    await connection.commit();
  } catch (error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
  updateTopicSummaries(req.params.projectId);
  res.json({ ok: true });
}));

app.get('/api/projects/:projectId/sources/:sourceId/review', requireUser, membership, run(async (req, res) => {
  const [sources] = await db().execute('SELECT id FROM sources WHERE id=? AND project_id=?', [req.params.sourceId, req.params.projectId]);
  if (!sources.length) return fail(res, 404, 'Fonte não encontrada');
  const [rows] = await db().execute(`SELECT i.id,i.node_id,i.title,i.summary,i.location,i.discipline,i.supplier,i.responsible,i.status,i.due_date,i.attention,i.confidence,i.latest_source_id,i.created_at,i.updated_at,
      u.id AS update_id,u.summary AS source_summary,u.evidence AS source_evidence,u.created_at AS source_update_at
    FROM item_updates u JOIN items i ON i.id=u.item_id
    WHERE u.source_id=? AND i.project_id=? ORDER BY u.created_at,u.id`, [req.params.sourceId, req.params.projectId]);
  const byItem = new Map();
  for (const row of rows) {
    if (!byItem.has(row.id)) byItem.set(row.id, { item: { id: row.id, node_id: row.node_id, title: row.title, summary: row.summary, location: row.location, discipline: row.discipline, supplier: row.supplier, responsible: row.responsible, status: row.status, due_date: row.due_date, attention: row.attention, confidence: row.confidence, created_at: row.created_at, updated_at: row.updated_at }, excerpts: [] });
    byItem.get(row.id).excerpts.push({ id: row.update_id, summary: row.source_summary, evidence: row.source_evidence, created_at: row.source_update_at });
  }
  const [observations]=await db().execute(`SELECT o.id,o.item_id,o.decision,o.reason,o.fact_date,o.created_at,o.entry_json,i.summary AS current_summary,i.updated_at AS expected_updated_at FROM source_observations o JOIN items i ON i.id=o.item_id AND i.project_id=o.project_id WHERE o.project_id=? AND o.source_id=? ORDER BY o.created_at,o.id`,[req.params.projectId,req.params.sourceId]);
  res.json({ entries: [...byItem.values()], observations:observations.map(({entry_json,...row})=>{
    const {title,summary,evidence,before}=JSON.parse(entry_json);
    return {...row,title,summary,evidence,previous_summary:before?.summary};
  }) });
}));

app.post('/api/projects/:projectId/observations/:observationId/resolve', requireUser, membership, run(async(req,res)=>{
  if(!['accept','keep'].includes(req.body.action))return fail(res,400,'Escolha confirmar a atualização ou manter a situação atual.');
  const sql=await db().getConnection();
  try {
    await sql.beginTransaction();
    await sql.execute('SELECT id FROM projects WHERE id=? FOR UPDATE',[req.params.projectId]);
    const [[row]]=await sql.execute('SELECT * FROM source_observations WHERE id=? AND project_id=? FOR UPDATE',[req.params.observationId,req.params.projectId]);
    if(!row){await sql.rollback();return fail(res,404,'Registro não encontrado.');}
    if(!['review','historical'].includes(row.decision)){await sql.rollback();return fail(res,409,'Esse registro já foi resolvido. Atualize a tela.');}
    const [[old]]=await sql.execute('SELECT * FROM items WHERE id=? AND project_id=? FOR UPDATE',[row.item_id,req.params.projectId]);
    if(!old||old.updated_at!==req.body.expectedUpdatedAt){await sql.rollback();return fail(res,409,'O assunto mudou. Atualize a revisão antes de confirmar.');}
    if(req.body.action==='accept'){
      const entry=JSON.parse(row.entry_json);
      if(entry.nodeId){const [[node]]=await sql.execute('SELECT id FROM structure_nodes WHERE id=? AND project_id=? AND archived=0',[entry.nodeId,req.params.projectId]);if(!node)entry.nodeId=old.node_id;}
      await writeCurrentItem(sql,req.params.projectId,{id:row.source_id,author_id:req.user.id},entry,old);
    }
    await sql.execute('UPDATE source_observations SET decision=?,resolved_by=?,resolved_at=? WHERE id=? AND project_id=?',[req.body.action==='accept'?'confirmed':'kept',req.user.id,now(),row.id,req.params.projectId]);
    await sql.commit();
    if(req.body.action==='accept')updateTopicSummaries(req.params.projectId);
    res.json({ok:true});
  }catch(error){await sql.rollback();throw error;}finally{sql.release();}
}));

app.patch('/api/projects/:projectId/items/organize', requireUser, membership, run(async (req, res) => {
  const changes = req.body.changes;
  if (!Array.isArray(changes) || !changes.length || changes.length > 500) return fail(res, 400, 'Envie de 1 a 500 assuntos por vez');
  if (changes.some((change) => !change || typeof change !== 'object')) return fail(res, 400, 'Há assuntos inválidos na revisão');
  if (new Set(changes.map((change) => change.id)).size !== changes.length) return fail(res, 400, 'Há assuntos repetidos na revisão');
  const ids = changes.map((change) => text(change.id, 36));
  if (ids.some((id) => !id) || new Set(ids).size !== ids.length) return fail(res, 400, 'Há assuntos inválidos ou repetidos na revisão');
  const [items] = await db().execute(`SELECT id,node_id,title,updated_at FROM items WHERE project_id=? AND id IN (${ids.map(() => '?').join(',')})`, [req.params.projectId, ...ids]);
  if (items.length !== ids.length) return fail(res, 404, 'Um dos assuntos não foi encontrado');
  const existing = new Map(items.map((item) => [item.id, item]));
  const [nodes] = await db().execute('SELECT id FROM structure_nodes WHERE project_id=? AND archived=0', [req.params.projectId]);
  const validNodes = new Set(nodes.map((node) => node.id));
  const cleaned = [];
  for (const change of changes) {
    const id = text(change.id, 36);
    const title = text(change.title, 255);
    const nodeId = change.nodeId ? text(change.nodeId, 36) : null;
    if (!title || title.length < 3) return fail(res, 400, 'Cada assunto precisa de um título com pelo menos 3 caracteres');
    if (nodeId && !validNodes.has(nodeId) && existing.get(id).node_id !== nodeId) return fail(res, 400, 'Um dos tópicos escolhidos não existe mais');
    if (!change.expectedUpdatedAt || existing.get(id).updated_at !== change.expectedUpdatedAt) return fail(res, 409, 'Um assunto mudou durante a revisão. Atualize a lista antes de salvar.');
    cleaned.push({ id, title, nodeId, expectedUpdatedAt: change.expectedUpdatedAt, lockTitle: title !== existing.get(id).title, lockNode: nodeId !== existing.get(id).node_id });
  }
  const connection = await db().getConnection();
  try {
    await connection.beginTransaction();
    for (const change of cleaned) {
      const stamp = new Date(Math.max(Date.now(), Date.parse(change.expectedUpdatedAt) + 1)).toISOString();
      const [result] = await connection.execute('UPDATE items SET title=?,node_id=?,updated_at=? WHERE id=? AND project_id=? AND updated_at=?',
        [change.title, change.nodeId, stamp, change.id, req.params.projectId, change.expectedUpdatedAt]);
      if (result.affectedRows !== 1) { const error = new Error('Um assunto mudou durante a revisão. Atualize a lista antes de salvar.'); error.status = 409; throw error; }
      await lockOrganization(connection, req.params.projectId, change.id, change.lockTitle, change.lockNode);
    }
    await connection.commit();
    updateTopicSummaries(req.params.projectId);
    res.json({ ok: true, updated: cleaned.length });
  } catch (error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
}));

app.post('/api/projects/:projectId/items/:itemId/category/suggest', requireUser, membership, run(async (req, res) => {
  const [[items], [nodes]] = await Promise.all([
    db().execute('SELECT id,node_id,title,summary,location,discipline FROM items WHERE id=? AND project_id=?', [req.params.itemId, req.params.projectId]),
    db().execute('SELECT id,parent_id,title FROM structure_nodes WHERE project_id=? AND archived=0', [req.params.projectId]),
  ]);
  if (!items.length) return fail(res, 404, 'Assunto não encontrado');
  if (!nodes.length) return fail(res, 400, 'Crie um tópico na estrutura antes de classificar');
  const projectContext = await projectContextWindow(req.params.projectId, `${items[0].title} ${items[0].summary} ${items[0].location} ${items[0].discipline}`);
  const result = await classifyNode({ ...items[0], nodes, projectContext });
  if (!result.nodeId) return res.json({ classification: 'needs_confirmation' });
  const [locks] = await db().execute('SELECT node_locked FROM item_organization WHERE item_id=? AND project_id=?', [req.params.itemId, req.params.projectId]);
  if (locks[0]?.node_locked) return res.json({ classification: 'manual' });
  await db().execute('UPDATE items SET node_id=? WHERE id=? AND project_id=?', [result.nodeId, req.params.itemId, req.params.projectId]);
  updateTopicSummaries(req.params.projectId);
  res.json({ classification: 'automatic' });
}));

app.patch('/api/projects/:projectId/items/:itemId', requireUser, membership, run(async (req, res) => {
  const [rows] = await db().execute('SELECT * FROM items WHERE id=? AND project_id=?', [req.params.itemId, req.params.projectId]);
  if (!rows.length) return fail(res, 404, 'Assunto não encontrado');
  const old = rows[0];
  const status = ['pendente','em_andamento','bloqueado','concluido','informativo'].includes(req.body.status) ? req.body.status : old.status;
  const summary = req.body.summary === undefined ? old.summary : text(req.body.summary, 5000);
  const responsible = req.body.responsible === undefined ? old.responsible : text(req.body.responsible, 160);
  const supplier = req.body.supplier === undefined ? old.supplier : text(req.body.supplier, 160);
  const dueDate = req.body.dueDate === undefined ? old.due_date : (/^\d{4}-\d{2}-\d{2}$/.test(req.body.dueDate) ? req.body.dueDate : '');
  const attention = req.body.attention === undefined ? old.attention : Number(Boolean(req.body.attention));
  const nodeId = req.body.nodeId === undefined ? old.node_id : text(req.body.nodeId, 36) || null;
  if (nodeId) {
    const [nodes] = await db().execute('SELECT id FROM structure_nodes WHERE id=? AND project_id=? AND archived=0', [nodeId, req.params.projectId]);
    if (!nodes.length) return fail(res, 400, 'Tópico inválido');
  }
  const stamp = now();
  const connection = await db().getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute('UPDATE items SET node_id=?,summary=?,responsible=?,supplier=?,status=?,due_date=?,attention=?,updated_at=? WHERE id=?', [nodeId, summary, responsible, supplier, status, dueDate, attention, stamp, old.id]);
    await lockOrganization(connection, req.params.projectId, old.id, false, nodeId !== old.node_id);
    await connection.execute('INSERT INTO item_updates (id,item_id,source_id,author_id,summary,evidence,previous_status,new_status,created_at) VALUES (?,?,?,?,?,?,?,?,?)',
      [randomUUID(), old.id, null, req.user.id, text(req.body.note, 2000) || 'Atualização manual', '', old.status, status, stamp]);
    await connection.commit();
    updateTopicSummaries(req.params.projectId);
    res.json({ ok: true });
  } catch (error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
}));

app.get('/api/projects/:projectId/items/:itemId/updates', requireUser, membership, run(async (req, res) => {
  const [items] = await db().execute('SELECT id FROM items WHERE id=? AND project_id=?', [req.params.itemId, req.params.projectId]);
  if (!items.length) return fail(res, 404, 'Assunto não encontrado');
  const [updates] = await db().execute('SELECT u.*,s.title AS source_title,a.email AS author_email FROM item_updates u LEFT JOIN sources s ON s.id=u.source_id LEFT JOIN users a ON a.id=u.author_id WHERE u.item_id=? ORDER BY u.created_at DESC,u.id DESC', [req.params.itemId]);
  res.json({ updates });
}));

app.get('/api/projects/:projectId/reconciliation',requireUser,membership,run(async(req,res)=>{
  res.json(await inspectReport(db(),req.params.projectId));
}));
const reviewRequests=new Set();
app.post('/api/projects/:projectId/reconciliation/preview',requireUser,membership,run(async(req,res)=>{
  if(reviewRequests.has(req.user.id)||reviewRequests.size>=3)return fail(res,429,'Aguarde a análise em andamento.');
  reviewRequests.add(req.user.id);
  try{
    const records=await previewSources(db(),req.params.projectId,req.body?.sources);
    if(!process.env.OPENROUTER_API_KEY&&!process.env.OPENAI_API_KEY)return fail(res,503,'IA indisponível. Você pode revisar manualmente.');
    try{res.json(await suggestReportText(records));}
    catch{return fail(res,502,'Não foi possível gerar a sugestão. O texto foi preservado.');}
  }finally{reviewRequests.delete(req.user.id);}
}));
app.post('/api/projects/:projectId/reconciliation',requireUser,membership,run(async(req,res)=>{
  res.json(await decide(db(),req.params.projectId,req.user.id,req.body));
}));

app.get('/api/projects/:projectId/history', requireUser, membership, run(async (req, res) => {
  const [updates] = await db().execute(`SELECT u.id,u.item_id,u.summary,u.evidence,u.created_at,
      s.title AS source_title,a.email AS author_email
    FROM item_updates u JOIN items i ON i.id=u.item_id
    LEFT JOIN sources s ON s.id=u.source_id
    LEFT JOIN users a ON a.id=u.author_id
    WHERE i.project_id=? ORDER BY u.item_id,u.created_at DESC,u.id DESC`, [req.params.projectId]);
  res.json({ updates });
}));

app.get('/health', async (_req, res) => {
  try { await db().query('SELECT 1'); res.json({ ok: true }); }
  catch { res.status(503).json({ ok: false }); }
});

const root = dirname(fileURLToPath(import.meta.url));
app.use(express.static(join(root, '..', 'dist'), { index: false }));
app.get('*', (_req, res) => res.sendFile(join(root, '..', 'dist', 'index.html')));
app.use((error, _req, res, _next) => {
  console.error(error);
  if (error.type === 'entity.too.large') return fail(res, 413, 'Arquivo ou mensagem muito grande');
  if (error.status === 409) return fail(res, 409, error.message);
  if (error.structureValidation && [400,404].includes(error.status)) return fail(res,error.status,error.message);
  return fail(res, 500, 'Não foi possível concluir a operação');
});

if (!reportOnly) {
await initializeDatabase();
if(process.env.OPENROUTER_API_KEY||process.env.OPENAI_API_KEY){
  const recovered=await recoverIncompleteTopicSummaries(db());
  if(recovered)console.info('Sínteses incompletas reagendadas:',recovered);
}
const [unfinishedSources] = await db().execute("SELECT id,project_id FROM sources WHERE analysis_status IN ('pending','processing') ORDER BY created_at");
for (const source of unfinishedSources) void startSourceProcessing(source.id, source.project_id);
const [unfinishedSummaries] = await db().execute("SELECT DISTINCT project_id FROM topic_summaries WHERE analysis_status IN ('pending','processing') OR (analysis_status='failed' AND analysis_error LIKE '%Data too long for column%')");
for (const project of unfinishedSummaries) updateTopicSummaries(project.project_id);
void resumeExecutiveSummaries().catch((error) => console.error('Falha ao retomar resumos executivos:', error));
}
const port = Number(process.env.PORT || 10000);
app.listen(port, process.env.HOST || '0.0.0.0', () => console.log(`Organizador disponível na porta ${port}`));
