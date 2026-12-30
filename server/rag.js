import { GoogleGenAI } from '@google/genai';
import { getCached, hashKey, setCached } from './cache.js';

const STOP_WORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'been', 'but', 'by', 'for', 'from',
  'had', 'has', 'have', 'he', 'her', 'his', 'i', 'in', 'is', 'it', 'its', 'of',
  'on', 'or', 'our', 'she', 'that', 'the', 'their', 'them', 'there', 'these',
  'they', 'this', 'to', 'was', 'we', 'were', 'what', 'when', 'where', 'which',
  'who', 'will', 'with', 'you', 'your',
]);

function chunkSingleBlock(clean, { chunkSize = 900, overlap = 160, startIndex = 0, pageNumber = null, fullText = null } = {}) {
  if (!clean) return [];

  const chunks = [];
  let start = 0;
  let index = startIndex;

  while (start < clean.length) {
    let end = Math.min(start + chunkSize, clean.length);

    if (end < clean.length) {
      const slice = clean.slice(start, end);
      const paraBreak = slice.lastIndexOf('\n\n');
      const sentBreak = Math.max(
        slice.lastIndexOf('. '),
        slice.lastIndexOf('? '),
        slice.lastIndexOf('! '),
        slice.lastIndexOf('\n')
      );
      const spaceBreak = slice.lastIndexOf(' ');

      if (paraBreak > chunkSize * 0.45) {
        end = start + paraBreak + 2;
      } else if (sentBreak > chunkSize * 0.45) {
        end = start + sentBreak + 1;
      } else if (spaceBreak > chunkSize * 0.35) {
        end = start + spaceBreak;
      }
    }

    const content = clean.slice(start, end).trim();
    if (content.length > 0) {
      const contentStart = clean.indexOf(content, start);
      let actualStart = contentStart >= 0 ? contentStart : start;
      let actualEnd = actualStart + content.length;

      if (typeof fullText === 'string' && fullText.length > 0) {
        const globalIdx = fullText.indexOf(content);
        if (globalIdx >= 0) {
          actualStart = globalIdx;
          actualEnd = globalIdx + content.length;
        }
      }

      chunks.push({
        chunkIndex: index,
        pageNumber: typeof pageNumber === 'number' ? pageNumber : null,
        content,
        start: actualStart,
        end: actualEnd,
        wordCount: content.split(/\s+/).length,
      });
      index += 1;
    }

    if (end >= clean.length) break;
    const nextStart = end - overlap;
    start = nextStart > start ? nextStart : end;
  }

  return chunks;
}

/**
 * Split document text into overlapping chunks respecting paragraph & sentence boundaries.
 * When `pages` ([{ pageNumber, text }]) is provided, chunks preserve authentic page numbers.
 */
export function chunkText(text, { chunkSize = 900, overlap = 160, pages = null } = {}) {
  const cleanFull = String(text || '').replace(/\r\n/g, '\n').trim();
  if (Array.isArray(pages) && pages.length > 0) {
    const allChunks = [];
    for (const p of pages) {
      const pageClean = String(p?.text || '').replace(/\r\n/g, '\n').trim();
      if (!pageClean) continue;
      const pageNum = typeof p?.pageNumber === 'number' ? p.pageNumber : null;
      const pageChunks = chunkSingleBlock(pageClean, {
        chunkSize,
        overlap,
        startIndex: allChunks.length,
        pageNumber: pageNum,
        fullText: cleanFull,
      });
      allChunks.push(...pageChunks);
    }
    if (allChunks.length > 0) return allChunks;
  }

  if (!cleanFull) return [];
  return chunkSingleBlock(cleanFull, { chunkSize, overlap, startIndex: 0, pageNumber: null });
}

export function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOP_WORDS.has(w));
}

/**
 * Compute normalized term-frequency map for fast local cosine similarity.
 */
export function computeSparseVector(text) {
  const tokens = tokenize(text);
  const counts = {};
  for (const t of tokens) {
    counts[t] = (counts[t] || 0) + 1;
  }
  const norm = Math.sqrt(Object.values(counts).reduce((sum, v) => sum + v * v, 0)) || 1;
  const vec = {};
  for (const [k, v] of Object.entries(counts)) {
    vec[k] = Number((v / norm).toFixed(5));
  }
  return vec;
}

function cosineDense(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length || a.length === 0) {
    return 0;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? dot / denom : 0;
}

function cosineSparse(vecA, vecB) {
  if (!vecA || !vecB || typeof vecA !== 'object' || typeof vecB !== 'object') return 0;
  let dot = 0;
  for (const [k, v] of Object.entries(vecA)) {
    if (vecB[k]) dot += v * vecB[k];
  }
  return dot;
}

/**
 * Try dense embeddings via Gemini text-embedding-004, fall back to local sparse TF vector.
 */
export async function embedTexts(texts, geminiApiKey) {
  if (!texts || texts.length === 0) return { type: 'tfidf', vectors: [] };

  if (geminiApiKey) {
    try {
      const ai = new GoogleGenAI({ apiKey: geminiApiKey });
      const vectors = [];
      for (const text of texts) {
        const snippet = text.slice(0, 8000);
        const cacheKey = hashKey(['gemini', snippet]);
        const cachedVec = await getCached('embedding', cacheKey);
        if (Array.isArray(cachedVec) && cachedVec.length > 0) {
          vectors.push(cachedVec);
          continue;
        }

        const res = await ai.models.embedContent({
          model: 'text-embedding-004',
          contents: snippet,
        });
        const values = res?.embedding?.values || res?.embeddings?.[0]?.values;
        if (!Array.isArray(values) || values.length === 0) {
          throw new Error('Empty embedding vector');
        }
        await setCached('embedding', cacheKey, values);
        vectors.push(values);
      }
      return { type: 'gemini', vectors };
    } catch {
      // Gracefully fall back to local sparse vectors
    }
  }

  return {
    type: 'tfidf',
    vectors: texts.map((t) => computeSparseVector(t)),
  };
}

/**
 * Hybrid retrieval: combines dense/sparse cosine similarity with BM25-style lexical overlap.
 */
export async function retrieveTopChunks({
  query,
  chunks,
  topK = 6,
  geminiApiKey = null,
}) {
  if (!chunks || chunks.length === 0) return [];

  const queryTokens = tokenize(query);
  const querySparse = computeSparseVector(query);
  const cleanQuery = String(query || '').toLowerCase().trim();

  const hasDense = chunks.some((c) => c.embeddingType === 'gemini' && Array.isArray(c.embedding));
  let queryDense = null;
  if (hasDense && geminiApiKey) {
    const embedded = await embedTexts([query], geminiApiKey);
    if (embedded.type === 'gemini' && embedded.vectors[0]) {
      queryDense = embedded.vectors[0];
    }
  }

  const scored = chunks.map((chunk) => {
    const contentLower = chunk.content.toLowerCase();
    const chunkSparse =
      chunk.embeddingType === 'tfidf' && chunk.embedding && !Array.isArray(chunk.embedding)
        ? chunk.embedding
        : computeSparseVector(chunk.content);

    const sparseSim = cosineSparse(querySparse, chunkSparse);
    const denseSim =
      queryDense && chunk.embeddingType === 'gemini' && Array.isArray(chunk.embedding)
        ? Math.max(0, cosineDense(queryDense, chunk.embedding))
        : 0;

    // Lexical term coverage
    let matchedTerms = 0;
    for (const qt of queryTokens) {
      if (contentLower.includes(qt)) matchedTerms += 1;
    }
    const lexicalScore = queryTokens.length > 0 ? matchedTerms / queryTokens.length : 0;
    const phraseBoost = cleanQuery.length > 6 && contentLower.includes(cleanQuery) ? 0.25 : 0;

    const rawScore =
      queryDense && chunk.embeddingType === 'gemini'
        ? denseSim * 0.65 + lexicalScore * 0.25 + sparseSim * 0.1 + phraseBoost
        : sparseSim * 0.55 + lexicalScore * 0.35 + phraseBoost;

    return {
      ...chunk,
      score: Math.min(0.99, Math.max(0, rawScore)),
    };
  });

  scored.sort((a, b) => b.score - a.score);

  // If query is broad and scores are very low, still return top chunks in document order
  const top = scored.slice(0, topK);
  return top.map((c, idx) => ({
    citationIndex: idx + 1,
    documentId: c.documentId || null,
    fileName: c.fileName || 'Document',
    chunkIndex: c.chunkIndex,
    pageNumber: typeof c.pageNumber === 'number' ? c.pageNumber : null,
    start: typeof c.start === 'number' ? c.start : null,
    end: typeof c.end === 'number' ? c.end : null,
    scorePercent: Math.round(Math.min(99, Math.max(0, c.score * 100))),
    content: c.content,
    excerpt: c.content.length > 260 ? `${c.content.slice(0, 260).trim()}…` : c.content,
  }));
}

export function buildRagContextPrompt(retrievedChunks) {
  if (!retrievedChunks || retrievedChunks.length === 0) return '';
  return retrievedChunks
    .map(
      (c) =>
        `[Source ${c.citationIndex} | File: ${c.fileName}${
          typeof c.pageNumber === 'number' ? ` | Page ${c.pageNumber}` : ''
        } | Chunk #${c.chunkIndex + 1}]\n${c.content}`
    )
    .join('\n\n---\n\n');
}
