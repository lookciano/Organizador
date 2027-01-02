import mysql from 'mysql2/promise';
import bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { migrateStationTitles } from './station-migration.mjs';

let pool;
let activeDatabase;

function connectionOptions(includeDatabase = true) {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL não configurada');
  const url = new URL(process.env.DATABASE_URL);
  const requested = activeDatabase || decodeURIComponent(url.pathname.slice(1));
  const database = process.env.REPORT_ONLY === 'true' && ['', 'sys', 'mysql', 'information_schema', 'performance_schema'].includes(requested.toLowerCase())
    ? 'organizador' : requested;
  return {
    host: url.hostname,
    port: Number(url.port || 4000),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    ...(includeDatabase ? { database } : {}),
    ssl: { minVersion: 'TLSv1.2', rejectUnauthorized: true },
    timezone: 'Z',
  };
}

export function db() {
  if (!pool) {
    pool = mysql.createPool({
      ...connectionOptions(),
      waitForConnections: true,
      connectionLimit: 10,
      enableKeepAlive: true,
    });
  }
  return pool;
}

async function prepareDatabase() {
  const selected = connectionOptions().database.toLowerCase();
  if (!['', 'sys', 'mysql', 'information_schema', 'performance_schema'].includes(selected)) return;
  const connection = await mysql.createConnection(connectionOptions(false));
  try {
    await connection.query('CREATE DATABASE IF NOT EXISTS `organizador`');
    activeDatabase = 'organizador';
  } finally {
    await connection.end();
  }
}

const schema = [
  `CREATE TABLE IF NOT EXISTS report_decisions (
    id VARCHAR(36) PRIMARY KEY,project_id VARCHAR(36) NOT NULL,author_id VARCHAR(36) NOT NULL,
    payload LONGTEXT NOT NULL,created_at VARCHAR(30) NOT NULL,undone_at VARCHAR(30),undone_by VARCHAR(36),
    INDEX(project_id,undone_at)
  )`,
  `CREATE TABLE IF NOT EXISTS equipment_items (
    project_id VARCHAR(36) NOT NULL,item_id VARCHAR(36) NOT NULL,equipment VARCHAR(210) NOT NULL,
    PRIMARY KEY(project_id,item_id), INDEX by_equipment(project_id,equipment)
  )`,
  `CREATE TABLE IF NOT EXISTS item_links (
    project_id VARCHAR(36) NOT NULL,origin_id VARCHAR(36) NOT NULL,target_id VARCHAR(36) NOT NULL,
    kind VARCHAR(20) NOT NULL,snapshot LONGTEXT,shared_version VARCHAR(30),shared_at VARCHAR(30),shared_by VARCHAR(36),
    PRIMARY KEY(project_id,origin_id,target_id), INDEX incoming(project_id,target_id)
  )`,
  `CREATE TABLE IF NOT EXISTS topic_messages (
    source_id VARCHAR(36) PRIMARY KEY, project_id VARCHAR(36) NOT NULL, node_id VARCHAR(36) NOT NULL,
    state VARCHAR(20) NOT NULL, message TEXT NOT NULL, question TEXT NOT NULL,
    changes_json LONGTEXT NOT NULL, created_at VARCHAR(30) NOT NULL, undone_at VARCHAR(30), undone_by VARCHAR(36),
    INDEX(project_id,node_id,created_at)
  )`,
  `CREATE TABLE IF NOT EXISTS item_memory_boundaries (
    item_id VARCHAR(36) PRIMARY KEY, project_id VARCHAR(36) NOT NULL, cutoff_at VARCHAR(30) NOT NULL,
    canonical_text LONGTEXT NOT NULL, source_id VARCHAR(36) NOT NULL, INDEX(project_id)
  )`,
  `CREATE TABLE IF NOT EXISTS topic_presentation (
    node_id VARCHAR(36) PRIMARY KEY, project_id VARCHAR(36) NOT NULL, style VARCHAR(30) NOT NULL,
    updated_at VARCHAR(30) NOT NULL, INDEX(project_id)
  )`,
  `CREATE TABLE IF NOT EXISTS source_observations (
    id VARCHAR(36) PRIMARY KEY, project_id VARCHAR(36) NOT NULL, source_id VARCHAR(36) NOT NULL,
    item_id VARCHAR(36) NOT NULL, entry_json LONGTEXT NOT NULL, decision VARCHAR(20) NOT NULL,
    reason TEXT NOT NULL, fact_date VARCHAR(10) NOT NULL DEFAULT '', created_at VARCHAR(30) NOT NULL,
    resolved_by VARCHAR(36), resolved_at VARCHAR(30), INDEX(project_id,source_id), INDEX(project_id,item_id)
  )`,
  `CREATE TABLE IF NOT EXISTS item_fact_dates (
    item_id VARCHAR(36) PRIMARY KEY, project_id VARCHAR(36) NOT NULL, fact_date VARCHAR(10) NOT NULL,
    item_updated_at VARCHAR(30) NOT NULL, INDEX(project_id)
  )`,
  `CREATE TABLE IF NOT EXISTS knowledge_analyses (
    id VARCHAR(36) PRIMARY KEY, project_id VARCHAR(36) NOT NULL, user_id VARCHAR(36) NOT NULL,
    state VARCHAR(20) NOT NULL, question TEXT NOT NULL, history_json LONGTEXT NOT NULL,
    options_json TEXT NOT NULL, progress_json LONGTEXT NOT NULL, result_json LONGTEXT,
    lease_token VARCHAR(36), lease_until VARCHAR(30), created_at VARCHAR(30) NOT NULL,
    updated_at VARCHAR(30) NOT NULL, INDEX (project_id,user_id,created_at), INDEX (state,lease_until)
  )`,
  `CREATE TABLE IF NOT EXISTS knowledge_analysis_chunks (
    analysis_id VARCHAR(36) NOT NULL, sequence_number INT NOT NULL,
    source_json TEXT NOT NULL, body LONGTEXT NOT NULL, reviewed TINYINT NOT NULL DEFAULT 0,
    findings_json LONGTEXT, PRIMARY KEY (analysis_id,sequence_number), INDEX (analysis_id,reviewed)
  )`,
  `CREATE TABLE IF NOT EXISTS chatask_connections (
    session_hash CHAR(64) PRIMARY KEY, user_id VARCHAR(36) NOT NULL,
    account_id BIGINT NOT NULL, account_name VARCHAR(320) NOT NULL,
    encrypted_token TEXT NOT NULL, INDEX (user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS chatask_project_rooms (
    project_id VARCHAR(36) PRIMARY KEY, room_id BIGINT NOT NULL,
    room_name VARCHAR(255) NOT NULL, UNIQUE KEY chatask_room_unique (room_id)
  )`,
  `CREATE TABLE IF NOT EXISTS chatask_operations (
    id VARCHAR(36) PRIMARY KEY, project_id VARCHAR(36) NOT NULL,
    user_id VARCHAR(36) NOT NULL, room_id BIGINT NOT NULL,
    state VARCHAR(20) NOT NULL, created_at VARCHAR(30) NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS second_brain_tasks (
    id VARCHAR(36) PRIMARY KEY, project_id VARCHAR(36) NOT NULL,
    item_id VARCHAR(36), title VARCHAR(255) NOT NULL,
    description TEXT NOT NULL, responsible VARCHAR(160) NOT NULL DEFAULT '',
    due_date VARCHAR(10) NOT NULL DEFAULT '', status VARCHAR(30) NOT NULL DEFAULT 'pendente',
    created_by VARCHAR(36) NOT NULL, created_at VARCHAR(30) NOT NULL,
    updated_at VARCHAR(30) NOT NULL, INDEX (project_id), INDEX (item_id),
    INDEX (due_date), INDEX (status)
  )`,
 
  `CREATE TABLE IF NOT EXISTS users (
    id VARCHAR(36) PRIMARY KEY, email VARCHAR(320) NOT NULL UNIQUE,
    password_hash VARCHAR(100) NOT NULL, created_at VARCHAR(30) NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token_hash CHAR(64) PRIMARY KEY, user_id VARCHAR(36) NOT NULL,
    expires_at VARCHAR(30) NOT NULL, INDEX (user_id), INDEX (expires_at)
  )`,
  `CREATE TABLE IF NOT EXISTS projects (
    id VARCHAR(36) PRIMARY KEY, name VARCHAR(200) NOT NULL,
    description TEXT NOT NULL, created_by VARCHAR(36) NOT NULL,
    created_at VARCHAR(30) NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS project_context_entries (
    id VARCHAR(36) PRIMARY KEY, project_id VARCHAR(36) NOT NULL,
    author_id VARCHAR(36) NOT NULL, title VARCHAR(255) NOT NULL,
    body LONGTEXT NOT NULL, extracted_text LONGTEXT NOT NULL,
    file_name VARCHAR(255), content_type VARCHAR(120), file_data LONGBLOB,
    archived TINYINT NOT NULL DEFAULT 0, created_at VARCHAR(30) NOT NULL,
    INDEX (project_id), INDEX (created_at)
  )`,
  `CREATE TABLE IF NOT EXISTS memberships (
    project_id VARCHAR(36) NOT NULL, user_id VARCHAR(36) NOT NULL,
    role VARCHAR(20) NOT NULL, created_at VARCHAR(30) NOT NULL,
    PRIMARY KEY (project_id, user_id), INDEX (user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS invitations (
    id VARCHAR(36) PRIMARY KEY, project_id VARCHAR(36) NOT NULL,
    email VARCHAR(320) NOT NULL, role VARCHAR(20) NOT NULL,
    token_hash CHAR(64) NOT NULL UNIQUE, invited_by VARCHAR(36) NOT NULL,
    expires_at VARCHAR(30) NOT NULL, accepted_at VARCHAR(30),
    created_at VARCHAR(30) NOT NULL, INDEX (project_id), INDEX (email)
  )`,
  `CREATE TABLE IF NOT EXISTS structure_nodes (
    id VARCHAR(36) PRIMARY KEY, project_id VARCHAR(36) NOT NULL,
    parent_id VARCHAR(36), title VARCHAR(255) NOT NULL,
    sort_order INT NOT NULL, archived TINYINT NOT NULL DEFAULT 0,
    created_at VARCHAR(30) NOT NULL, INDEX (project_id), INDEX (parent_id)
  )`,
  `CREATE TABLE IF NOT EXISTS sources (
    id VARCHAR(36) PRIMARY KEY, project_id VARCHAR(36) NOT NULL,
    author_id VARCHAR(36) NOT NULL, title VARCHAR(255) NOT NULL,
    kind VARCHAR(20) NOT NULL, body LONGTEXT,
    file_name VARCHAR(255), content_type VARCHAR(120), file_data LONGBLOB,
    analysis_status VARCHAR(30) NOT NULL, analysis_error TEXT,
    created_at VARCHAR(30) NOT NULL, INDEX (project_id), INDEX (created_at)
  )`,
  `CREATE TABLE IF NOT EXISTS source_targets (
    source_id VARCHAR(36) PRIMARY KEY, project_id VARCHAR(36) NOT NULL,
    node_id VARCHAR(36) NOT NULL, INDEX (project_id), INDEX (node_id)
  )`,
  `CREATE TABLE IF NOT EXISTS items (
    id VARCHAR(36) PRIMARY KEY, project_id VARCHAR(36) NOT NULL,
    node_id VARCHAR(36), title VARCHAR(255) NOT NULL,
    summary TEXT NOT NULL, location VARCHAR(160) NOT NULL DEFAULT '',
    discipline VARCHAR(160) NOT NULL DEFAULT '', supplier VARCHAR(160) NOT NULL DEFAULT '',
    responsible VARCHAR(160) NOT NULL DEFAULT '', status VARCHAR(30) NOT NULL,
    due_date VARCHAR(10) NOT NULL DEFAULT '', attention TINYINT NOT NULL DEFAULT 0,
    confidence DECIMAL(3,2) NOT NULL DEFAULT 0, latest_source_id VARCHAR(36),
    created_at VARCHAR(30) NOT NULL, updated_at VARCHAR(30) NOT NULL,
    INDEX (project_id), INDEX (node_id), INDEX (status), INDEX (updated_at)
  )`,
  `CREATE TABLE IF NOT EXISTS item_updates (
    id VARCHAR(36) PRIMARY KEY, item_id VARCHAR(36) NOT NULL,
    source_id VARCHAR(36), author_id VARCHAR(36),
    summary TEXT NOT NULL, evidence TEXT NOT NULL,
    previous_status VARCHAR(30), new_status VARCHAR(30) NOT NULL,
    created_at VARCHAR(30) NOT NULL, INDEX (item_id), INDEX (source_id)
  )`,
  `CREATE TABLE IF NOT EXISTS item_organization (
    item_id VARCHAR(36) PRIMARY KEY, project_id VARCHAR(36) NOT NULL,
    title_locked TINYINT NOT NULL DEFAULT 0,
    node_locked TINYINT NOT NULL DEFAULT 0,
    updated_at VARCHAR(30) NOT NULL, INDEX (project_id)
  )`,
  `CREATE TABLE IF NOT EXISTS topic_summaries (
    node_id VARCHAR(36) PRIMARY KEY, project_id VARCHAR(36) NOT NULL,
    revision CHAR(64) NOT NULL, summary LONGTEXT NOT NULL,
    state_json LONGTEXT NULL,
    important_change TEXT NOT NULL, analysis_status VARCHAR(30) NOT NULL,
    analysis_error TEXT, generated_at VARCHAR(30),
    INDEX (project_id), INDEX (analysis_status)
  )`,
  `CREATE TABLE IF NOT EXISTS topic_summary_history (
    node_id VARCHAR(36) NOT NULL, project_id VARCHAR(36) NOT NULL,
    revision CHAR(64) NOT NULL, summary LONGTEXT NOT NULL,
    important_change TEXT NOT NULL, generated_at VARCHAR(30) NOT NULL,
    PRIMARY KEY (node_id, revision), INDEX (project_id), INDEX (generated_at)
  )`,
  `CREATE TABLE IF NOT EXISTS topic_summary_progress (
    node_id VARCHAR(36) PRIMARY KEY, project_id VARCHAR(36) NOT NULL,
    revision CHAR(64) NOT NULL, completed_count INT NOT NULL,
    result_json LONGTEXT NOT NULL, updated_at VARCHAR(30) NOT NULL,
    INDEX (project_id)
  )`,
  `CREATE TABLE IF NOT EXISTS topic_executive_summaries (
    node_id VARCHAR(36) PRIMARY KEY, project_id VARCHAR(36) NOT NULL,
    source_hash CHAR(64) NOT NULL, summary LONGTEXT NOT NULL,
    section_state_json LONGTEXT NULL,
    analysis_status VARCHAR(30) NOT NULL, analysis_error TEXT,
    generated_at VARCHAR(30), INDEX (project_id), INDEX (analysis_status)
  )`,
  `CREATE TABLE IF NOT EXISTS app_migrations (
    project_id VARCHAR(36) NOT NULL, migration_key VARCHAR(100) NOT NULL,
    applied_at VARCHAR(30) NOT NULL, PRIMARY KEY (project_id, migration_key)
  )`,
];

async function addCommissioningStations(connection) {
  const template = JSON.parse(await readFile(new URL('../estrutura-inicial.json', import.meta.url), 'utf8'));
  const section = template.secoes.find((node) => node.titulo === 'Startup e Comissionamento');
  const stationNames = section?.filhos.find((node) => node.titulo === 'Startup das Subestações')?.filhos.map((node) => node.titulo) || [];
  const [projects] = await connection.execute('SELECT id FROM projects');
  for (const project of projects) {
    const [rows] = await connection.execute('SELECT id,parent_id,title FROM structure_nodes WHERE project_id=? AND archived=0', [project.id]);
    const parents = rows.filter((node) => node.title === 'Startup e Comissionamento');
    const target = rows.find((node) => node.title === 'Startup das Subestações' && parents.some((parent) => parent.id === node.parent_id));
    if (!target) continue;
    await connection.beginTransaction();
    try {
      const [marker] = await connection.execute('INSERT IGNORE INTO app_migrations (project_id,migration_key,applied_at) VALUES (?,?,?)', [project.id, 'commissioning_stations_v1', new Date().toISOString()]);
      if (marker.affectedRows) {
        const existing = new Set(rows.filter((node) => node.parent_id === target.id).map((node) => node.title.toLocaleLowerCase('pt-BR')));
        let order = rows.filter((node) => node.parent_id === target.id).length;
        for (const title of stationNames) if (!existing.has(title.toLocaleLowerCase('pt-BR'))) {
          await connection.execute('INSERT INTO structure_nodes (id,project_id,parent_id,title,sort_order,archived,created_at) VALUES (?,?,?,?,?,?,?)',
            [randomUUID(), project.id, target.id, title, order++, 0, new Date().toISOString()]);
        }
      }
      await connection.commit();
    } catch (error) { await connection.rollback(); throw error; }
  }
}

export async function initializeDatabase() {
  await prepareDatabase();
  const connection = await db().getConnection();
  try {
    for (const statement of schema) await connection.query(statement);
    for (const table of ['topic_summaries', 'topic_summary_history']) {
      const [columns] = await connection.execute('SELECT DATA_TYPE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=?', [table, 'summary']);
      if (columns[0]?.DATA_TYPE?.toLowerCase() !== 'longtext') await connection.query(`ALTER TABLE \`${table}\` MODIFY COLUMN summary LONGTEXT NOT NULL`);
    }
    const [stateColumns] = await connection.execute("SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='topic_summaries' AND COLUMN_NAME='state_json'");
    if (!stateColumns.length) await connection.query('ALTER TABLE topic_summaries ADD COLUMN state_json LONGTEXT NULL');
    const [executiveStateColumns] = await connection.execute("SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='topic_executive_summaries' AND COLUMN_NAME='section_state_json'");
    if (!executiveStateColumns.length) await connection.query('ALTER TABLE topic_executive_summaries ADD COLUMN section_state_json LONGTEXT NULL');
    await addCommissioningStations(connection);
    // Padroniza os títulos das subestações (nome canônico do edital) e cria as folhas
    // de Pilões III. Roda uma vez por projeto, registrado em app_migrations.
    await migrateStationTitles(connection);
    const email = process.env.BOOTSTRAP_EMAIL?.trim().toLowerCase();
    const password = process.env.BOOTSTRAP_PASSWORD;
    if (!email || !password || password.length < 12) {
      throw new Error('Configure BOOTSTRAP_EMAIL e BOOTSTRAP_PASSWORD com ao menos 12 caracteres');
    }
    const [users] = await connection.execute('SELECT id FROM users WHERE email = ?', [email]);
    if (!users.length) {
      await connection.execute('INSERT INTO users (id,email,password_hash,created_at) VALUES (?,?,?,?)',
        [randomUUID(), email, await bcrypt.hash(password, 12), new Date().toISOString()]);
    }
  } finally {
    connection.release();
  }
}

export async function createProject(name, description, ownerId, withTemplate, structureProjectId = null) {
  const connection = await db().getConnection();
  const projectId = randomUUID();
  const now = new Date().toISOString();
  try {
    await connection.beginTransaction();
    await connection.execute('INSERT INTO projects (id,name,description,created_by,created_at) VALUES (?,?,?,?,?)',
      [projectId, name, description, ownerId, now]);
    await connection.execute('INSERT INTO memberships (project_id,user_id,role,created_at) VALUES (?,?,?,?)',
      [projectId, ownerId, 'owner', now]);
    if (structureProjectId) {
      const [[access]] = await connection.execute('SELECT project_id FROM memberships WHERE project_id=? AND user_id=?',[structureProjectId,ownerId]);
      if(!access) throw Object.assign(new Error('Projeto de origem não autorizado'),{status:403});
      const [nodes] = await connection.execute('SELECT id,parent_id,title,sort_order FROM structure_nodes WHERE project_id=? AND archived=0 ORDER BY sort_order,id',[structureProjectId]);
      const ids = new Map(nodes.map(n=>[n.id,randomUUID()]));
      for(const node of nodes) {
        if(node.parent_id && !ids.has(node.parent_id)) throw Object.assign(new Error('A estrutura de origem possui um tópico ativo dentro de um tópico arquivado. Revise a estrutura antes de copiar.'),{status:409});
        await connection.execute('INSERT INTO structure_nodes (id,project_id,parent_id,title,sort_order,archived,created_at) VALUES (?,?,?,?,?,?,?)',[ids.get(node.id),projectId,node.parent_id?ids.get(node.parent_id):null,node.title,node.sort_order,0,now]);
      }
    } else if (withTemplate) {
      const template = JSON.parse(await readFile(new URL('../estrutura-inicial.json', import.meta.url), 'utf8'));
      async function insertNodes(nodes, parentId = null) {
        for (let index = 0; index < nodes.length; index++) {
          const node = nodes[index];
          const id = randomUUID();
          await connection.execute('INSERT INTO structure_nodes (id,project_id,parent_id,title,sort_order,archived,created_at) VALUES (?,?,?,?,?,?,?)',
            [id, projectId, parentId, node.titulo, index, 0, now]);
          await insertNodes(node.filhos || [], id);
        }
      }
      await insertNodes(template.secoes);
    }
    await connection.commit();
    return projectId;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}
