import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { DatabaseSync } from 'node:sqlite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DEFAULT_DB_DIR = path.resolve(__dirname, 'data');
const DB_PATH = process.env.DB_PATH
  ? path.resolve(process.env.DB_PATH)
  : path.join(DEFAULT_DB_DIR, 'briefai.db');

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'member',
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS summaries (
    id TEXT PRIMARY KEY,
    user_email TEXT NOT NULL,
    title TEXT NOT NULL,
    file_name TEXT NOT NULL,
    style TEXT NOT NULL,
    length TEXT NOT NULL,
    tldr TEXT,
    result_json TEXT NOT NULL,
    source_text TEXT,
    original_words INTEGER DEFAULT 0,
    summary_words INTEGER DEFAULT 0,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_email) REFERENCES users(email) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_summaries_user_created
    ON summaries(user_email, created_at DESC);

  CREATE TABLE IF NOT EXISTS chat_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    summary_id TEXT NOT NULL,
    user_email TEXT NOT NULL,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    citations_json TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (summary_id) REFERENCES summaries(id) ON DELETE CASCADE,
    FOREIGN KEY (user_email) REFERENCES users(email) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_chat_summary_id
    ON chat_messages(summary_id, id ASC);

  CREATE TABLE IF NOT EXISTS documents (
    id TEXT PRIMARY KEY,
    user_email TEXT NOT NULL,
    file_name TEXT NOT NULL,
    file_type TEXT NOT NULL DEFAULT 'TEXT',
    word_count INTEGER DEFAULT 0,
    char_count INTEGER DEFAULT 0,
    chunk_count INTEGER DEFAULT 0,
    content_text TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_email) REFERENCES users(email) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_documents_user_created
    ON documents(user_email, created_at DESC);

  CREATE TABLE IF NOT EXISTS document_chunks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    document_id TEXT NOT NULL,
    user_email TEXT NOT NULL,
    chunk_index INTEGER NOT NULL,
    page_number INTEGER,
    content TEXT NOT NULL,
    embedding_json TEXT NOT NULL,
    embedding_type TEXT NOT NULL DEFAULT 'tfidf',
    word_count INTEGER DEFAULT 0,
    created_at TEXT NOT NULL,
    FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE,
    FOREIGN KEY (user_email) REFERENCES users(email) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_chunks_doc
    ON document_chunks(document_id, chunk_index ASC);

  CREATE INDEX IF NOT EXISTS idx_chunks_user
    ON document_chunks(user_email);

  CREATE TABLE IF NOT EXISTS revoked_tokens (
    jti TEXT PRIMARY KEY,
    expires_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS ai_cache (
    cache_key TEXT PRIMARY KEY,
    namespace TEXT NOT NULL,
    value_json TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_ai_cache_ns_exp
    ON ai_cache(namespace, expires_at);

  CREATE TABLE IF NOT EXISTS weak_topics (
    id TEXT PRIMARY KEY,
    user_email TEXT NOT NULL,
    file_name TEXT NOT NULL,
    topic TEXT NOT NULL,
    missed_point TEXT NOT NULL,
    excerpt TEXT,
    mastered INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_email) REFERENCES users(email) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_weak_topics_user
    ON weak_topics(user_email, mastered, created_at DESC);

  CREATE TABLE IF NOT EXISTS refresh_tokens (
    token_hash TEXT PRIMARY KEY,
    user_email TEXT NOT NULL,
    jti TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_email) REFERENCES users(email) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user
    ON refresh_tokens(user_email, expires_at);
`);

// Safe migration for existing chat_messages tables created before citations_json
try {
  const cols = db.prepare("PRAGMA table_info('chat_messages')").all();
  if (!cols.some((c) => c.name === 'citations_json')) {
    db.exec('ALTER TABLE chat_messages ADD COLUMN citations_json TEXT');
  }
} catch {
  // Ignore if already migrated
}

// Safe migration for existing document_chunks tables created before page_number
try {
  const chunkCols = db.prepare("PRAGMA table_info('document_chunks')").all();
  if (!chunkCols.some((c) => c.name === 'page_number')) {
    db.exec('ALTER TABLE document_chunks ADD COLUMN page_number INTEGER');
  }
} catch {
  // Ignore if already migrated
}

const stmtGetUser = db.prepare(
  'SELECT id, email, name, role, password_hash AS passwordHash, created_at AS createdAt FROM users WHERE email = ?'
);
const stmtInsertUser = db.prepare(
  'INSERT INTO users (email, name, role, password_hash, created_at) VALUES (?, ?, ?, ?, ?)'
);
const stmtSeedUser = db.prepare(
  'INSERT OR IGNORE INTO users (email, name, role, password_hash, created_at) VALUES (?, ?, ?, ?, ?)'
);

const stmtInsertSummary = db.prepare(`
  INSERT INTO summaries (
    id, user_email, title, file_name, style, length, tldr,
    result_json, source_text, original_words, summary_words, created_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`);

const stmtListSummaries = db.prepare(`
  SELECT id, user_email AS userEmail, title, file_name AS fileName, style, length, tldr,
         result_json AS resultJson, source_text AS sourceText,
         original_words AS originalWords, summary_words AS summaryWords,
         created_at AS createdAt
  FROM summaries
  WHERE user_email = ?
  ORDER BY created_at DESC
  LIMIT ?
`);

const stmtGetSummary = db.prepare(`
  SELECT id, user_email AS userEmail, title, file_name AS fileName, style, length, tldr,
         result_json AS resultJson, source_text AS sourceText,
         original_words AS originalWords, summary_words AS summaryWords,
         created_at AS createdAt
  FROM summaries
  WHERE id = ? AND user_email = ?
`);

const stmtDeleteSummary = db.prepare(
  'DELETE FROM summaries WHERE id = ? AND user_email = ?'
);

const stmtClearSummaries = db.prepare(
  'DELETE FROM summaries WHERE user_email = ?'
);

const stmtListChat = db.prepare(`
  SELECT id, role, content, citations_json AS citationsJson, created_at AS createdAt
  FROM chat_messages
  WHERE summary_id = ? AND user_email = ?
  ORDER BY id ASC
`);

const stmtInsertChat = db.prepare(`
  INSERT INTO chat_messages (summary_id, user_email, role, content, citations_json, created_at)
  VALUES (?, ?, ?, ?, ?, ?)
`);

const stmtClearChat = db.prepare(
  'DELETE FROM chat_messages WHERE summary_id = ? AND user_email = ?'
);

const stmtInsertDoc = db.prepare(`
  INSERT INTO documents (
    id, user_email, file_name, file_type, word_count, char_count, chunk_count, content_text, created_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
`);

const stmtInsertChunk = db.prepare(`
  INSERT INTO document_chunks (
    document_id, user_email, chunk_index, page_number, content, embedding_json, embedding_type, word_count, created_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
`);

const stmtListDocs = db.prepare(`
  SELECT id, file_name AS fileName, file_type AS fileType, word_count AS wordCount,
         char_count AS charCount, chunk_count AS chunkCount, created_at AS createdAt
  FROM documents
  WHERE user_email = ?
  ORDER BY created_at DESC
`);

const stmtDeleteDoc = db.prepare(
  'DELETE FROM documents WHERE id = ? AND user_email = ?'
);

const stmtListChunksByUser = db.prepare(`
  SELECT c.id, c.document_id AS documentId, d.file_name AS fileName,
         c.chunk_index AS chunkIndex, c.page_number AS pageNumber, c.content, c.embedding_json AS embeddingJson,
         c.embedding_type AS embeddingType, c.word_count AS wordCount
  FROM document_chunks c
  JOIN documents d ON d.id = c.document_id
  WHERE c.user_email = ?
  ORDER BY d.created_at DESC, c.chunk_index ASC
`);

const stmtListChunksByDoc = db.prepare(`
  SELECT c.id, c.document_id AS documentId, d.file_name AS fileName,
         c.chunk_index AS chunkIndex, c.page_number AS pageNumber, c.content, c.embedding_json AS embeddingJson,
         c.embedding_type AS embeddingType, c.word_count AS wordCount
  FROM document_chunks c
  JOIN documents d ON d.id = c.document_id
  WHERE c.document_id = ? AND c.user_email = ?
  ORDER BY c.chunk_index ASC
`);

export function getUserByEmail(email) {
  return stmtGetUser.get(String(email || '').trim().toLowerCase()) || null;
}

export function createUser({ email, name, role = 'member', passwordHash }) {
  const normalized = String(email || '').trim().toLowerCase();
  const createdAt = new Date().toISOString();
  stmtInsertUser.run(normalized, name, role, passwordHash, createdAt);
  return { email: normalized, name, role, createdAt };
}

export function seedDemoUser({ email, name, role = 'demo', passwordHash }) {
  const normalized = String(email || '').trim().toLowerCase();
  stmtSeedUser.run(normalized, name, role, passwordHash, new Date().toISOString());
}

export function saveSummary({ id, userEmail, result, sourceText = '', fileName = 'Document' }) {
  const createdAt = new Date().toISOString();
  const meta = result?.meta || {};
  stmtInsertSummary.run(
    id,
    userEmail,
    result?.title || fileName || 'Document Summary',
    fileName || meta.fileName || 'Document',
    meta.style || 'executive',
    meta.length || 'medium',
    result?.tldr || '',
    JSON.stringify(result),
    String(sourceText || '').slice(0, 60000),
    Number(meta.originalWords) || 0,
    Number(meta.summaryWords) || 0,
    createdAt
  );
  return {
    id,
    createdAt,
    fileName: fileName || meta.fileName || 'Document',
    result,
    sourceText: String(sourceText || '').slice(0, 60000),
  };
}

export function listSummariesByUser(userEmail, limit = 50) {
  const rows = stmtListSummaries.all(userEmail, limit);
  return rows.map((row) => {
    let parsedResult = null;
    try {
      parsedResult = JSON.parse(row.resultJson);
    } catch {
      parsedResult = { title: row.title, tldr: row.tldr, summary: '', meta: {} };
    }
    return {
      id: row.id,
      createdAt: row.createdAt,
      fileName: row.fileName,
      sourceText: row.sourceText || '',
      result: parsedResult,
    };
  });
}

export function getSummaryById(id, userEmail) {
  const row = stmtGetSummary.get(id, userEmail);
  if (!row) return null;
  let parsedResult = null;
  try {
    parsedResult = JSON.parse(row.resultJson);
  } catch {
    parsedResult = { title: row.title, tldr: row.tldr, summary: '', meta: {} };
  }
  const chatMessages = stmtListChat.all(id, userEmail).map((m) => {
    let citations = [];
    if (m.citationsJson) {
      try {
        citations = JSON.parse(m.citationsJson);
      } catch {
        citations = [];
      }
    }
    return {
      id: m.id,
      role: m.role,
      content: m.content,
      citations,
      createdAt: m.createdAt,
    };
  });
  return {
    id: row.id,
    createdAt: row.createdAt,
    fileName: row.fileName,
    sourceText: row.sourceText || '',
    result: parsedResult,
    chatMessages,
  };
}

export function deleteSummary(id, userEmail) {
  const info = stmtDeleteSummary.run(id, userEmail);
  return info.changes > 0;
}

export function clearSummariesByUser(userEmail) {
  const info = stmtClearSummaries.run(userEmail);
  return info.changes;
}

export function addChatMessage({ summaryId, userEmail, role, content, citations = [] }) {
  const summary = stmtGetSummary.get(summaryId, userEmail);
  if (!summary) return false;
  stmtInsertChat.run(
    summaryId,
    userEmail,
    role,
    content,
    citations?.length ? JSON.stringify(citations) : null,
    new Date().toISOString()
  );
  return true;
}

export function clearChatMessages(summaryId, userEmail) {
  const info = stmtClearChat.run(summaryId, userEmail);
  return info.changes;
}

export function saveRagDocument({
  id,
  userEmail,
  fileName,
  fileType = 'TEXT',
  contentText,
  chunks,
  embeddingType = 'tfidf',
  vectors = [],
}) {
  const createdAt = new Date().toISOString();
  const wordCount = contentText.trim() ? contentText.trim().split(/\s+/).length : 0;

  db.exec('BEGIN');
  try {
    stmtInsertDoc.run(
      id,
      userEmail,
      fileName,
      fileType,
      wordCount,
      contentText.length,
      chunks.length,
      contentText.slice(0, 300000),
      createdAt
    );

    for (let i = 0; i < chunks.length; i++) {
      const c = chunks[i];
      const vec = vectors[i] || {};
      stmtInsertChunk.run(
        id,
        userEmail,
        c.chunkIndex,
        typeof c.pageNumber === 'number' ? c.pageNumber : null,
        c.content,
        JSON.stringify(vec),
        embeddingType,
        c.wordCount || 0,
        createdAt
      );
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return {
    id,
    fileName,
    fileType,
    wordCount,
    charCount: contentText.length,
    chunkCount: chunks.length,
    createdAt,
  };
}

export function listRagDocuments(userEmail) {
  return stmtListDocs.all(userEmail);
}

export function deleteRagDocument(id, userEmail) {
  const info = stmtDeleteDoc.run(id, userEmail);
  return info.changes > 0;
}

export function getRagChunks(userEmail, documentId = null) {
  const rows = documentId
    ? stmtListChunksByDoc.all(documentId, userEmail)
    : stmtListChunksByUser.all(userEmail);

  return rows.map((r) => {
    let embedding = {};
    try {
      embedding = JSON.parse(r.embeddingJson);
    } catch {
      embedding = {};
    }
    return {
      id: r.id,
      documentId: r.documentId,
      fileName: r.fileName,
      chunkIndex: r.chunkIndex,
      pageNumber: typeof r.pageNumber === 'number' ? r.pageNumber : null,
      content: r.content,
      embedding,
      embeddingType: r.embeddingType,
      wordCount: r.wordCount,
    };
  });
}

export function getDbPath() {
  return DB_PATH;
}

// ---------------- JWT Revocation ----------------
const stmtRevokeToken = db.prepare(
  'INSERT OR REPLACE INTO revoked_tokens (jti, expires_at) VALUES (?, ?)'
);
const stmtIsTokenRevoked = db.prepare(
  'SELECT jti FROM revoked_tokens WHERE jti = ? AND expires_at > ?'
);
const stmtPruneRevokedTokens = db.prepare(
  'DELETE FROM revoked_tokens WHERE expires_at <= ?'
);

export function revokeJwtToken(jti, expiresAtMs) {
  if (!jti) return;
  stmtPruneRevokedTokens.run(Date.now());
  stmtRevokeToken.run(jti, Number(expiresAtMs) || Date.now() + 7 * 24 * 60 * 60 * 1000);
}

export function isJwtTokenRevoked(jti) {
  if (!jti) return false;
  return Boolean(stmtIsTokenRevoked.get(jti, Date.now()));
}

// ---------------- Persistent SQLite AI Cache ----------------
const stmtGetCache = db.prepare(
  'SELECT value_json AS valueJson, expires_at AS expiresAt FROM ai_cache WHERE cache_key = ?'
);
const stmtSetCache = db.prepare(
  'INSERT OR REPLACE INTO ai_cache (cache_key, namespace, value_json, expires_at, created_at) VALUES (?, ?, ?, ?, ?)'
);
const stmtDeleteCacheKey = db.prepare('DELETE FROM ai_cache WHERE cache_key = ?');
const stmtDeleteCachePrefix = db.prepare('DELETE FROM ai_cache WHERE cache_key LIKE ?');
const stmtClearCacheAll = db.prepare('DELETE FROM ai_cache');
const stmtCountCache = db.prepare('SELECT COUNT(*) AS count FROM ai_cache WHERE expires_at > ?');

export function getDbCache(cacheKey) {
  const row = stmtGetCache.get(cacheKey);
  if (!row) return null;
  if (Date.now() > row.expiresAt) {
    stmtDeleteCacheKey.run(cacheKey);
    return null;
  }
  try {
    return JSON.parse(row.valueJson);
  } catch {
    return null;
  }
}

export function setDbCache(cacheKey, namespace, value, ttlMs) {
  const expiresAt = Date.now() + ttlMs;
  stmtSetCache.run(cacheKey, namespace, JSON.stringify(value), expiresAt, new Date().toISOString());
}

export function deleteDbCacheByPrefix(prefix) {
  stmtDeleteCachePrefix.run(`${prefix}%`);
}

export function clearDbCache() {
  stmtClearCacheAll.run();
}

export function countDbCache() {
  return stmtCountCache.get(Date.now())?.count || 0;
}

// Safe migration for existing weak_topics tables
try {
  const wtCols = db.prepare("PRAGMA table_info('weak_topics')").all();
  const wtNames = new Set(wtCols.map((c) => c.name));
  if (wtNames.size > 0) {
    if (!wtNames.has('file_name')) {
      db.exec("ALTER TABLE weak_topics ADD COLUMN file_name TEXT NOT NULL DEFAULT 'Document'");
    }
    if (!wtNames.has('topic')) {
      db.exec("ALTER TABLE weak_topics ADD COLUMN topic TEXT NOT NULL DEFAULT 'General'");
    }
    if (!wtNames.has('missed_point')) {
      db.exec("ALTER TABLE weak_topics ADD COLUMN missed_point TEXT NOT NULL DEFAULT ''");
    }
    if (!wtNames.has('excerpt')) {
      db.exec("ALTER TABLE weak_topics ADD COLUMN excerpt TEXT");
    }
    if (!wtNames.has('mastered')) {
      db.exec("ALTER TABLE weak_topics ADD COLUMN mastered INTEGER NOT NULL DEFAULT 0");
    }
    if (!wtNames.has('created_at')) {
      db.exec("ALTER TABLE weak_topics ADD COLUMN created_at TEXT NOT NULL DEFAULT ''");
    }
  }
} catch {
  // Ignore if already migrated
}

// ---------------- Weak Topics (Active Recall Tracking) ----------------
const stmtInsertWeakTopic = db.prepare(`
  INSERT INTO weak_topics (id, user_email, file_name, topic, missed_point, excerpt, mastered, created_at)
  VALUES (?, ?, ?, ?, ?, ?, 0, ?)
`);

const stmtListWeakTopics = db.prepare(`
  SELECT id, file_name AS fileName, topic, missed_point AS missedPoint, excerpt,
         mastered, created_at AS createdAt
  FROM weak_topics
  WHERE user_email = ? AND mastered = 0
  ORDER BY created_at DESC
  LIMIT ?
`);

const stmtMarkWeakTopicMastered = db.prepare(
  'UPDATE weak_topics SET mastered = 1 WHERE id = ? AND user_email = ?'
);

const stmtDeleteWeakTopic = db.prepare(
  'DELETE FROM weak_topics WHERE id = ? AND user_email = ?'
);

export function addWeakTopic({ id, userEmail, fileName, topic, missedPoint, excerpt = '' }) {
  stmtInsertWeakTopic.run(
    id,
    userEmail,
    String(fileName || 'Document').slice(0, 180),
    String(topic || 'General').slice(0, 120),
    String(missedPoint || '').slice(0, 500),
    String(excerpt || '').slice(0, 400),
    new Date().toISOString()
  );
}

export function listWeakTopics(userEmail, limit = 30) {
  return stmtListWeakTopics.all(userEmail, limit);
}

export function markWeakTopicMastered(id, userEmail) {
  const info = stmtMarkWeakTopicMastered.run(id, userEmail);
  return info.changes > 0;
}

export function deleteWeakTopic(id, userEmail) {
  const info = stmtDeleteWeakTopic.run(id, userEmail);
  return info.changes > 0;
}

// ---------------- Pagination Helpers ----------------
const stmtListSummariesPaged = db.prepare(`
  SELECT id, user_email AS userEmail, title, file_name AS fileName, style, length, tldr,
         result_json AS resultJson, source_text AS sourceText,
         original_words AS originalWords, summary_words AS summaryWords,
         created_at AS createdAt
  FROM summaries
  WHERE user_email = ?
  ORDER BY created_at DESC
  LIMIT ? OFFSET ?
`);
const stmtCountSummaries = db.prepare(
  'SELECT COUNT(*) AS total FROM summaries WHERE user_email = ?'
);

const stmtListDocsPaged = db.prepare(`
  SELECT id, file_name AS fileName, file_type AS fileType, word_count AS wordCount,
         char_count AS charCount, chunk_count AS chunkCount, created_at AS createdAt
  FROM documents
  WHERE user_email = ?
  ORDER BY created_at DESC
  LIMIT ? OFFSET ?
`);
const stmtCountDocs = db.prepare(
  'SELECT COUNT(*) AS total FROM documents WHERE user_email = ?'
);

const stmtListWeakTopicsPaged = db.prepare(`
  SELECT id, file_name AS fileName, topic, missed_point AS missedPoint, excerpt,
         mastered, created_at AS createdAt
  FROM weak_topics
  WHERE user_email = ? AND mastered = 0
  ORDER BY created_at DESC
  LIMIT ? OFFSET ?
`);
const stmtCountWeakTopics = db.prepare(
  'SELECT COUNT(*) AS total FROM weak_topics WHERE user_email = ? AND mastered = 0'
);

function buildPagination(page, limit, total) {
  const totalPages = Math.max(1, Math.ceil(total / limit));
  return {
    page,
    limit,
    total,
    totalPages,
    hasMore: page < totalPages,
  };
}

export function listSummariesPaginated(userEmail, { page = 1, limit = 20 } = {}) {
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 20));
  const safePage = Math.max(1, Number(page) || 1);
  const offset = (safePage - 1) * safeLimit;
  const total = stmtCountSummaries.get(userEmail)?.total || 0;
  const rows = stmtListSummariesPaged.all(userEmail, safeLimit, offset);
  const items = rows.map((row) => {
    let parsedResult = null;
    try {
      parsedResult = JSON.parse(row.resultJson);
    } catch {
      parsedResult = { title: row.title, tldr: row.tldr, summary: '', meta: {} };
    }
    return {
      id: row.id,
      createdAt: row.createdAt,
      fileName: row.fileName,
      sourceText: row.sourceText || '',
      result: parsedResult,
    };
  });
  return { items, pagination: buildPagination(safePage, safeLimit, total) };
}

export function listRagDocumentsPaginated(userEmail, { page = 1, limit = 25 } = {}) {
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 25));
  const safePage = Math.max(1, Number(page) || 1);
  const offset = (safePage - 1) * safeLimit;
  const total = stmtCountDocs.get(userEmail)?.total || 0;
  const documents = stmtListDocsPaged.all(userEmail, safeLimit, offset);
  return { documents, pagination: buildPagination(safePage, safeLimit, total) };
}

export function listWeakTopicsPaginated(userEmail, { page = 1, limit = 30 } = {}) {
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 30));
  const safePage = Math.max(1, Number(page) || 1);
  const offset = (safePage - 1) * safeLimit;
  const total = stmtCountWeakTopics.get(userEmail)?.total || 0;
  const topics = stmtListWeakTopicsPaged.all(userEmail, safeLimit, offset);
  return { topics, pagination: buildPagination(safePage, safeLimit, total) };
}

// ---------------- Refresh Tokens ----------------
const stmtSaveRefreshToken = db.prepare(`
  INSERT OR REPLACE INTO refresh_tokens (token_hash, user_email, jti, expires_at, created_at)
  VALUES (?, ?, ?, ?, ?)
`);
const stmtGetRefreshToken = db.prepare(`
  SELECT token_hash AS tokenHash, user_email AS userEmail, jti, expires_at AS expiresAt
  FROM refresh_tokens
  WHERE token_hash = ? AND expires_at > ?
`);
const stmtDeleteRefreshToken = db.prepare(
  'DELETE FROM refresh_tokens WHERE token_hash = ?'
);
const stmtDeleteRefreshTokensForUser = db.prepare(
  'DELETE FROM refresh_tokens WHERE user_email = ?'
);
const stmtPruneRefreshTokens = db.prepare(
  'DELETE FROM refresh_tokens WHERE expires_at <= ?'
);

export function saveRefreshToken({ tokenHash, userEmail, jti, expiresAtMs }) {
  stmtPruneRefreshTokens.run(Date.now());
  stmtSaveRefreshToken.run(
    tokenHash,
    userEmail,
    jti,
    Number(expiresAtMs),
    new Date().toISOString()
  );
}

export function getRefreshToken(tokenHash) {
  return stmtGetRefreshToken.get(tokenHash, Date.now()) || null;
}

export function deleteRefreshToken(tokenHash) {
  stmtDeleteRefreshToken.run(tokenHash);
}

export function deleteRefreshTokensForUser(userEmail) {
  stmtDeleteRefreshTokensForUser.run(userEmail);
}
