import { createRequire } from 'module';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import express from 'express';
import cors from 'cors';
import multer from 'multer';
import mammoth from 'mammoth';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { GoogleGenAI, Type } from '@google/genai';
import {
  addChatMessage,
  addWeakTopic,
  clearChatMessages,
  clearSummariesByUser,
  createUser,
  deleteRagDocument,
  deleteRefreshToken,
  deleteRefreshTokensForUser,
  deleteSummary,
  deleteWeakTopic,
  getDbPath,
  getRagChunks,
  getRefreshToken,
  getSummaryById,
  getUserByEmail,
  isJwtTokenRevoked,
  listRagDocumentsPaginated,
  listSummariesPaginated,
  listWeakTopics,
  listWeakTopicsPaginated,
  markWeakTopicMastered,
  revokeJwtToken,
  saveRagDocument,
  saveRefreshToken,
  saveSummary,
  seedDemoUser,
} from './db.js';
import {
  clearAllCache,
  getCacheStats,
  getCached,
  hashKey,
  invalidateCachePrefix,
  setCached,
} from './cache.js';
import {
  createAuthMiddleware,
  createRateLimiter,
  errorHandler,
  requestLogger,
} from './middleware.js';
import {
  buildRagContextPrompt,
  chunkText,
  embedTexts,
  retrieveTopChunks,
} from './rag.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load .env from project root first, then allow server/.env to override
dotenv.config({ path: path.resolve(__dirname, '../.env') });
dotenv.config({ path: path.resolve(__dirname, '.env'), override: true });

// Import pdf-parse implementation directly to avoid its known test-file bug in v1.1.1
const require = createRequire(import.meta.url);
const pdfParse = require('pdf-parse/lib/pdf-parse.js');

const app = express();
const PORT = Number(process.env.PORT) || 5000;
const DEFAULT_PROVIDER = (process.env.AI_PROVIDER || 'auto').toLowerCase();
const DEFAULT_GROQ_MODEL = process.env.GROQ_MODEL || 'openai/gpt-oss-120b';
const DEFAULT_GEMINI_MODEL =
  process.env.GEMINI_MODEL && process.env.GEMINI_MODEL !== 'gemini-2.5-flash'
    ? process.env.GEMINI_MODEL
    : 'gemini-3.5-flash-lite';
const ALLOWED_ORIGIN = process.env.CLIENT_ORIGIN || 'http://localhost:5173';
const MAX_FILE_SIZE_BYTES = 20 * 1024 * 1024; // 20 MB
const MAX_DOCUMENT_CHARS = 300_000; // ~50k words for Gemini
const MAX_GROQ_CHARS = 16_500; // ~4,200 tokens, safely under Groq free tier 8,000 TPM limit (input + output)
const RATE_LIMIT_MAX = Number(process.env.RATE_LIMIT_MAX) || 30;
const RATE_LIMIT_WINDOW_MS = (Number(process.env.RATE_LIMIT_WINDOW_MIN) || 10) * 60 * 1000;

app.set('trust proxy', 1);

app.use(
  cors({
    origin: [ALLOWED_ORIGIN, 'http://localhost:5173', 'http://127.0.0.1:5173'],
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Gemini-Api-Key', 'X-Groq-Api-Key'],
  })
);
app.use(express.json({ limit: '15mb' }));
app.use(requestLogger);

const aiRateLimiter = createRateLimiter({
  max: RATE_LIMIT_MAX,
  windowMs: RATE_LIMIT_WINDOW_MS,
  keyPrefix: 'ai',
  message: `Rate limit reached (${RATE_LIMIT_MAX} AI requests per ${Math.round(
    RATE_LIMIT_WINDOW_MS / 60000
  )} min). Please wait a moment and try again.`,
});

const authRateLimiter = createRateLimiter({
  max: Number(process.env.AUTH_RATE_LIMIT_MAX) || 25,
  windowMs: 10 * 60 * 1000,
  keyPrefix: 'auth',
  message: 'Too many authentication attempts. Please wait a few minutes and try again.',
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE_BYTES },
});

function isRealKey(val) {
  if (!val || typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('your_') && trimmed.endsWith('_here')) return false;
  return true;
}

function getEnvGroqKey() {
  const key = process.env.GROQ_API_KEY || process.env.GROK_API || '';
  return isRealKey(key) ? key.trim() : null;
}

function getEnvGeminiKey() {
  const key = process.env.GEMINI_API_KEY || '';
  return isRealKey(key) ? key.trim() : null;
}

function resolveGroqKey(req) {
  const headerKey = req.headers['x-groq-api-key'];
  if (isRealKey(headerKey)) return headerKey.trim();
  return getEnvGroqKey();
}

function resolveGeminiKey(req) {
  const headerKey = req.headers['x-gemini-api-key'];
  if (isRealKey(headerKey)) return headerKey.trim();
  return getEnvGeminiKey();
}

function countWords(text) {
  if (!text || typeof text !== 'string') return 0;
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

function estimateReadingMinutes(wordCount) {
  if (wordCount <= 0) return 0;
  return Math.max(1, Math.round(wordCount / 220));
}

function cleanText(text) {
  return String(text || '')
    .replace(/\r\n/g, '\n')
    .replace(/\u0000/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{4,}/g, '\n\n\n')
    .trim();
}

function truncateDocument(text, maxChars = MAX_DOCUMENT_CHARS) {
  if (text.length <= maxChars) {
    return { text, truncated: false };
  }
  return {
    text: text.slice(0, maxChars),
    truncated: true,
  };
}

function parseProviderError(error, providerName) {
  let rawMessage = error?.message || `Unexpected error communicating with ${providerName}.`;
  let parsedCode = error?.status;

  if (typeof rawMessage === 'string' && rawMessage.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(rawMessage);
      if (parsed?.error?.message) rawMessage = parsed.error.message;
      if (parsed?.error?.code) parsedCode = Number(parsed.error.code) || parsedCode;
    } catch {
      // Keep raw message
    }
  }

  const lower = rawMessage.toLowerCase();

  // Log full provider details on the server only; never expose provider names or keys to users
  console.warn(`[${providerName}] error (${parsedCode || 500}): ${rawMessage}`);

  if (parsedCode === 403 && lower.includes('free tier is not available')) {
    return {
      status: 503,
      error:
        'Vision processing for scanned PDFs and photos is currently unavailable. Try uploading a text-based PDF, Word file, or pasting the text.',
    };
  }
  if (parsedCode === 401 || lower.includes('api key not valid') || lower.includes('invalid api key') || lower.includes('api_key_invalid')) {
    return {
      status: 503,
      error: 'The AI service is temporarily unavailable. Please try again later.',
    };
  }
  if (parsedCode === 429 || lower.includes('quota') || lower.includes('rate limit') || lower.includes('resource_exhausted')) {
    return {
      status: 429,
      error: 'Too many requests right now. Please wait a moment and try again.',
    };
  }
  return {
    status: parsedCode || 500,
    error: 'Could not process this document right now. Please try again.',
  };
}

function buildSummarySchema() {
  return {
    type: Type.OBJECT,
    properties: {
      title: {
        type: Type.STRING,
        description: 'A clear, concise title describing the document.',
      },
      tldr: {
        type: Type.STRING,
        description: 'A crisp 1 to 2 sentence high-level takeaway summarizing the entire document.',
      },
      summary: {
        type: Type.STRING,
        description:
          'The main summary formatted cleanly in Markdown matching the requested style and length.',
      },
      keyTakeaways: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: '4 to 7 distinct, high-value key takeaways or action items.',
      },
      keywords: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: '6 to 12 concise keywords, entities, or core themes.',
      },
      suggestedQuestions: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description:
          '3 insightful follow-up questions a reader might ask about this document in Q&A.',
      },
    },
    required: ['title', 'tldr', 'summary', 'keyTakeaways', 'keywords', 'suggestedQuestions'],
  };
}

function parseJsonResponse(rawText) {
  const trimmed = String(rawText || '').trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced) {
      return JSON.parse(fenced[1].trim());
    }
    const firstBrace = trimmed.indexOf('{');
    const lastBrace = trimmed.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
    }
    throw new Error('Could not parse structured JSON returned by the AI model.');
  }
}

const STYLE_INSTRUCTIONS = {
  executive:
    'Write an authoritative, cohesive Executive Summary in clean Markdown paragraphs with brief subheadings where helpful (e.g., Context, Core Findings, Implications / Next Steps).',
  bullet:
    'Write a scannable Bullet-Point Summary in clean Markdown using bold lead-ins and concise nested bullets grouped logically by theme or section.',
  detailed:
    'Write a thorough, well-structured Detailed Summary in clean Markdown preserving key arguments, data points, dates, metrics, methodologies, and nuanced conclusions across clear sections.',
  teacher:
    'Act as a friendly Hinglish teacher: explain this document in warm, conversational Hinglish (Roman script, like a helpful friend teaching you step by step) while keeping all technical terms, definitions, formulas, and key English phrases in English.',
};

const LENGTH_INSTRUCTIONS = {
  short: 'Target approximately 120–180 words for the main summary. Be extremely concise.',
  medium: 'Target approximately 250–400 words for the main summary. Balance brevity and completeness.',
  long: 'Target approximately 500–800 words for the main summary. Cover all major sections thoroughly.',
};

// ---------------- Built-in Offline Extractive Fallback ----------------
const STOPWORDS = new Set([
  'the', 'be', 'to', 'of', 'and', 'a', 'in', 'that', 'have', 'i', 'it', 'for', 'not', 'on',
  'with', 'he', 'as', 'you', 'do', 'at', 'this', 'but', 'his', 'by', 'from', 'they', 'we',
  'say', 'her', 'she', 'or', 'an', 'will', 'my', 'one', 'all', 'would', 'there', 'their',
  'what', 'so', 'up', 'out', 'if', 'about', 'who', 'get', 'which', 'go', 'me', 'when',
  'make', 'can', 'like', 'time', 'no', 'just', 'him', 'know', 'take', 'into', 'your',
  'some', 'could', 'them', 'see', 'other', 'than', 'then', 'now', 'only', 'come', 'its',
  'over', 'also', 'back', 'after', 'use', 'two', 'how', 'our', 'work', 'first', 'well',
  'way', 'even', 'new', 'want', 'because', 'any', 'these', 'give', 'most', 'us', 'is',
  'are', 'was', 'were', 'been', 'being', 'has', 'had', 'may', 'might', 'shall', 'should',
  'must', 'can', 'using', 'used', 'based', 'including', 'within', 'across', 'between',
]);

function splitSentences(text) {
  return cleanText(text)
    .replace(/\n+/g, '. ')
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.replace(/^#+\s*/, '').replace(/\s+/g, ' ').trim())
    .filter((s) => s.length >= 25);
}

function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w) && !/^\d+$/.test(w));
}

function buildWordFreq(text) {
  const freq = new Map();
  for (const w of tokenize(text)) {
    freq.set(w, (freq.get(w) || 0) + 1);
  }
  return freq;
}

function summarizeExtractive({ text, fileName, style, length }) {
  const sentences = splitSentences(text);
  const freq = buildWordFreq(text);
  const topKeywords = [...freq.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([w]) => w.charAt(0).toUpperCase() + w.slice(1));

  if (sentences.length === 0) {
    return {
      title: fileName || 'Document Summary',
      tldr: cleanText(text).slice(0, 220),
      summary: cleanText(text),
      keyTakeaways: [cleanText(text).slice(0, 160)],
      keywords: topKeywords,
      suggestedQuestions: [
        'What is the main purpose of this document?',
        'What are the key facts or numbers mentioned?',
        'What next steps or conclusions are listed?',
      ],
    };
  }

  const scored = sentences.map((sentence, idx) => {
    const tokens = tokenize(sentence);
    const score = tokens.reduce((acc, t) => acc + (freq.get(t) || 0), 0) / Math.max(4, tokens.length);
    const positionBoost = idx < 3 ? 1.25 : 1.0;
    const digitBoost = /\d/.test(sentence) ? 1.15 : 1.0;
    return { sentence, idx, score: score * positionBoost * digitBoost };
  });

  const targetCount =
    length === 'short' ? Math.min(4, sentences.length) : length === 'long' ? Math.min(12, sentences.length) : Math.min(7, sentences.length);

  const selected = [...scored]
    .sort((a, b) => b.score - a.score)
    .slice(0, targetCount)
    .sort((a, b) => a.idx - b.idx);

  const tldrSentences = [...scored]
    .sort((a, b) => b.score - a.score)
    .slice(0, 2)
    .sort((a, b) => a.idx - b.idx)
    .map((s) => s.sentence);

  let summary = '';
  if (style === 'bullet') {
    summary = selected.map((s) => `- ${s.sentence}`).join('\n');
  } else if (style === 'detailed') {
    const chunks = [];
    for (let i = 0; i < selected.length; i += 3) {
      chunks.push(selected.slice(i, i + 3).map((s) => s.sentence).join(' '));
    }
    summary = chunks.map((c, idx) => `### Section ${idx + 1}\n${c}`).join('\n\n');
  } else {
    summary = selected.map((s) => s.sentence).join(' ');
  }

  const keyTakeaways = [...scored]
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.min(5, sentences.length))
    .map((s) => s.sentence);

  const cleanTitle = String(fileName || 'Document Summary')
    .replace(/\.[^/.]+$/, '')
    .replace(/[_-]+/g, ' ')
    .trim();

  return {
    title: cleanTitle || 'Document Summary',
    tldr: tldrSentences.join(' '),
    summary,
    keyTakeaways,
    keywords: topKeywords,
    suggestedQuestions: [
      `What does the document say about ${topKeywords[0] || 'the main topic'}?`,
      'What numbers, dates, or achievements are mentioned?',
      'What are the key takeaways or conclusions?',
    ],
  };
}

function answerExtractive({ text, question }) {
  const sentences = splitSentences(text);
  const qTokens = new Set(tokenize(question));
  if (sentences.length === 0) {
    return 'I could not find this in the provided document.';
  }

  const scored = sentences
    .map((sentence) => {
      const sTokens = tokenize(sentence);
      let overlap = 0;
      for (const t of sTokens) {
        if (qTokens.has(t)) overlap += 1;
      }
      return { sentence, overlap };
    })
    .filter((s) => s.overlap > 0)
    .sort((a, b) => b.overlap - a.overlap)
    .slice(0, 4);

  if (scored.length === 0) {
    return 'I could not find a direct match for that question in the document while running in Offline Mode. Try switching to Groq or Gemini in Settings for deeper reasoning.';
  }

  return `Based on matching excerpts from the document:\n\n${scored
    .map((s) => `- ${s.sentence}`)
    .join('\n')}`;
}

// ---------------- Provider Clients ----------------
function fitTextEvenlyForGroq(text, maxChars = MAX_GROQ_CHARS) {
  if (text.length <= maxChars) {
    return { text, sampled: false };
  }
  // Sample evenly across 8 slices of the document so all pages/sections are represented within Groq's 8k TPM limit
  const numSlices = 8;
  const sliceLen = Math.floor(text.length / numSlices);
  const perSliceBudget = Math.floor((maxChars - 250) / numSlices);
  const parts = [];

  for (let i = 0; i < numSlices; i++) {
    const start = i * sliceLen;
    const chunk = text.slice(start, start + perSliceBudget).trim();
    if (chunk) {
      parts.push(`[Part ${i + 1}/${numSlices}]\n${chunk}`);
    }
  }

  return {
    text: parts.join('\n\n...\n\n'),
    sampled: true,
  };
}

function selectRelevantContextForGroq(text, question, maxChars = MAX_GROQ_CHARS) {
  if (text.length <= maxChars) {
    return text;
  }
  // Split into ~1,200-char paragraphs/blocks and pick intro + highest keyword-overlap blocks for the question
  const blocks = [];
  const step = 1200;
  for (let i = 0; i < text.length; i += step) {
    blocks.push({ idx: blocks.length, text: text.slice(i, i + step) });
  }

  const qTokens = new Set(tokenize(question));
  const scored = blocks.map((b) => {
    const tokens = tokenize(b.text);
    let hits = 0;
    for (const t of tokens) {
      if (qTokens.has(t)) hits += 1;
    }
    return { ...b, hits };
  });

  const chosen = new Map();
  // Always keep opening block for context
  if (blocks[0]) chosen.set(0, blocks[0].text);

  const topBlocks = [...scored].sort((a, b) => b.hits - a.hits);
  let total = chosen.get(0)?.length || 0;

  for (const b of topBlocks) {
    if (chosen.has(b.idx)) continue;
    if (total + b.text.length + 20 > maxChars) break;
    chosen.set(b.idx, b.text);
    total += b.text.length + 20;
  }

  return [...chosen.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, content]) => content)
    .join('\n\n...\n\n');
}

async function callGroqChatCompletion(apiKey, bodyPayload) {
  const candidateModels = [...new Set([DEFAULT_GROQ_MODEL, 'openai/gpt-oss-20b'])];
  let lastErr = null;

  for (const model of candidateModels) {
    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ ...bodyPayload, model }),
    });

    if (response.ok) {
      const data = await response.json();
      return { data, model };
    }

    const errBody = await response.text();
    const err = new Error(errBody || `Groq HTTP ${response.status}`);
    err.status = response.status;
    lastErr = err;

    // Retry on fallback model for rate limits (429), payload limits (413), or missing model (404)
    if (response.status !== 429 && response.status !== 413 && response.status !== 404) {
      throw err;
    }
  }

  throw lastErr;
}

async function summarizeWithGroq({ apiKey, text, fileName, style, length, focus }) {
  const { text: docText, sampled } = fitTextEvenlyForGroq(text, MAX_GROQ_CHARS);
  const styleGuide = STYLE_INSTRUCTIONS[style] || STYLE_INSTRUCTIONS.executive;
  const lengthGuide = LENGTH_INSTRUCTIONS[length] || LENGTH_INSTRUCTIONS.medium;
  const focusClause = focus.trim()
    ? `\nAdditional reader focus / instruction: "${focus.trim()}"`
    : '';

  const systemPrompt = `You are an expert research analyst and technical editor.
Analyze the provided document thoroughly and return ONLY a valid JSON object matching this exact schema:
{
  "title": "A clear, concise title describing the document",
  "tldr": "A crisp 1 to 2 sentence high-level summary",
  "summary": "The main summary formatted cleanly in Markdown",
  "keyTakeaways": ["4 to 7 distinct, high-value key takeaways"],
  "keywords": ["6 to 12 concise keywords, entities, or core themes"],
  "suggestedQuestions": ["3 insightful follow-up questions a reader might ask"]
}
Strictly ground every claim in the document. Do not invent facts or numbers.`;

  const userPrompt = `Document name: "${fileName}"
Style: ${styleGuide}
Length: ${lengthGuide}${focusClause}

---
DOCUMENT CONTENT:
${docText}
---`;

  const { data, model: usedModel } = await callGroqChatCompletion(apiKey, {
    temperature: 0.2,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
  });

  const content = data?.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error('Groq returned an empty response.');
  }
  const parsed = parseJsonResponse(content);
  return {
    parsed,
    truncated: sampled,
    model: usedModel,
    provider: 'groq',
  };
}

async function chatWithGroq({ apiKey, text, fileName, history, question }) {
  const docText = selectRelevantContextForGroq(text, question, MAX_GROQ_CHARS);
  const systemPrompt = `You are a precise, helpful document Q&A assistant. Answer the user's questions strictly using information from the provided document ("${fileName}").
Rules:
1. If the user asks about a specific topic not present in the document, clearly say: "I could not find this in the provided document." Do not fabricate details.
2. If the user asks a broad or open-ended question (like "teach me" or "explain this"), give a clear, structured mini-lesson covering the main topics in the document and offer follow-up topics to explore.
3. Quote or reference specific points, numbers, or sections when helpful.
4. Keep answers clear, concise, and formatted in clean Markdown.

DOCUMENT CONTENT:
---
${docText}
---`;

  const safeHistory = Array.isArray(history) ? history.slice(-4) : [];
  const messages = [
    { role: 'system', content: systemPrompt },
    ...safeHistory
      .filter((m) => m?.content)
      .map((m) => ({
        role: m.role === 'assistant' ? 'assistant' : 'user',
        content: String(m.content).slice(0, 800),
      })),
    { role: 'user', content: question },
  ];

  const { data, model: usedModel } = await callGroqChatCompletion(apiKey, {
    temperature: 0.2,
    messages,
  });

    return {
      answer: data?.choices?.[0]?.message?.content || 'I could not generate a response.',
      model: usedModel,
      provider: 'groq',
    };
}

function classifyDocumentCategory({ text = '', fileName = '' }) {
  const sample = `${fileName}\n${text.slice(0, 6000)}`.toLowerCase();

  if (
    /\b(agreement|contract|hereby|indemnif|liability|termination|governing law|confidentiality|nda|terms of service|warranty|party a|party b|clause)\b/.test(
      sample
    )
  ) {
    return {
      category: 'agreement',
      label: 'Agreement / Policy',
      quickActions: [
        {
          id: 'dates-risks',
          label: 'Dates and risks',
          prompt:
            'List all important dates, deadlines, renewal terms, obligations, and potential risks or penalties in this agreement.',
        },
        {
          id: 'key-obligations',
          label: 'Key obligations',
          prompt: 'Summarize the main obligations and rights of each party in plain words.',
        },
      ],
    };
  }

  if (
    /\b(abstract|methodology|experiment|hypothesis|dataset|baseline|et al\.|references|arxiv|p-value|ablation|conclusion)\b/.test(
      sample
    )
  ) {
    return {
      category: 'research',
      label: 'Research paper',
      quickActions: [
        {
          id: 'simple-method',
          label: 'Explain method simply',
          prompt:
            'Explain the core method, architecture, or experiment in simple terms with an intuitive example.',
        },
        {
          id: 'results-limits',
          label: 'Results and limits',
          prompt: 'What are the main findings, metrics, and limitations reported in this paper?',
        },
      ],
    };
  }

  if (
    /\b(unit|chapter|lecture|syllabus|definition|theorem|algorithm|example|exam|notes|module|semester|course|marks)\b/.test(
      sample
    )
  ) {
    return {
      category: 'notes',
      label: 'Study notes',
      quickActions: [
        {
          id: 'exam-questions',
          label: 'Exam questions (2 & 5 marks)',
          prompt:
            'Generate likely exam questions from these notes: 4 short 2-mark questions with brief answers, and 3 detailed 5-mark questions with key points.',
        },
        {
          id: 'key-definitions',
          label: 'Key definitions',
          prompt: 'List the most important definitions, formulas, and concepts to remember from these notes.',
        },
      ],
    };
  }

  return {
    category: 'general',
    label: 'Document',
    quickActions: [
      {
        id: 'key-takeaways',
        label: 'Key takeaways',
        prompt: 'What are the most important facts, dates, and action items in this document?',
      },
      {
        id: 'explain-simply',
        label: 'Explain simply',
        prompt: 'Explain the main idea of this document in simple, everyday words.',
      },
    ],
  };
}

async function evaluateTeachBack({
  groqKey,
  geminiKey,
  text,
  pdfBase64,
  imageBase64,
  imageMimeType,
  fileName,
  topic,
  explanation,
}) {
  const docText = truncateDocument(text, MAX_DOCUMENT_CHARS).text;
  const prompt = `You are a supportive, accurate study coach.
The user read "${fileName}"${topic ? ` (focusing on "${topic}")` : ''} and wrote this explanation in their own words:
"""
${explanation}
"""

Compare the user's explanation strictly against the source document.
Return ONLY valid JSON with this exact schema:
{
  "topic": "Short 2-5 word topic name",
  "score": 0 to 100 integer,
  "verdict": "1-2 sentence encouraging feedback summary",
  "correctPoints": ["What the user got right (2-5 concise items)"],
  "missedPoints": [
    {
      "point": "Important point missed, incomplete, or inaccurate",
      "proofQuote": "Exact short verbatim quote (8-25 words) from the document proving it, or empty string if visual"
    }
  ]
}`;

  if (groqKey && docText.length > 0) {
    try {
      const relevant = selectRelevantContextForGroq(docText, `${topic} ${explanation}`, MAX_GROQ_CHARS);
      const { data } = await callGroqChatCompletion(groqKey, {
        temperature: 0.2,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: 'Return only valid JSON matching the requested schema.' },
          { role: 'user', content: `${prompt}\n\nDOCUMENT:\n${relevant}` },
        ],
      });
      const raw = data?.choices?.[0]?.message?.content;
      if (raw) return parseJsonResponse(raw);
    } catch (err) {
      console.warn('Teach-back Groq fallback:', err?.message);
    }
  }

  if (geminiKey) {
    const ai = new GoogleGenAI({ apiKey: geminiKey });
    const parts = [];
    if (imageBase64 && imageMimeType) {
      parts.push({ inlineData: { mimeType: imageMimeType, data: imageBase64 } });
      parts.push({ text: prompt });
    } else if (pdfBase64 && docText.length < 40) {
      parts.push({ inlineData: { mimeType: 'application/pdf', data: pdfBase64 } });
      parts.push({ text: prompt });
    } else {
      parts.push({ text: `${prompt}\n\nDOCUMENT:\n${docText}` });
    }
    const response = await ai.models.generateContent({
      model: DEFAULT_GEMINI_MODEL,
      contents: [{ role: 'user', parts }],
      config: { responseMimeType: 'application/json', temperature: 0.2 },
    });
    return parseJsonResponse(response.text);
  }

  // Local keyword-overlap fallback
  const docWords = new Set(splitSentences(docText).join(' ').toLowerCase().split(/\W+/).filter((w) => w.length > 4));
  const expWords = new Set(explanation.toLowerCase().split(/\W+/).filter((w) => w.length > 4));
  const matched = [...expWords].filter((w) => docWords.has(w));
  const score = Math.min(90, Math.max(25, Math.round((matched.length / Math.max(6, Math.min(docWords.size, 20))) * 100)));
  return {
    topic: topic || fileName || 'Document review',
    score,
    verdict: 'Checked your explanation against key terms in the document.',
    correctPoints: matched.length ? [`Covered key terms: ${matched.slice(0, 6).join(', ')}`] : ['Attempted an explanation in your own words.'],
    missedPoints: [],
  };
}

async function summarizeWithGemini({
  apiKey,
  text,
  pdfBase64,
  imageBase64,
  imageMimeType,
  fileName,
  style,
  length,
  focus,
}) {
  const ai = new GoogleGenAI({ apiKey });
  const { text: docText, truncated } = truncateDocument(text, MAX_DOCUMENT_CHARS);
  const styleGuide = STYLE_INSTRUCTIONS[style] || STYLE_INSTRUCTIONS.executive;
  const lengthGuide = LENGTH_INSTRUCTIONS[length] || LENGTH_INSTRUCTIONS.medium;
  const focusClause = focus.trim()
    ? `\nAdditional reader focus / instruction: "${focus.trim()}"`
    : '';

  const promptText = `You are an expert research analyst and technical editor.
Analyze the provided document ("${fileName}") thoroughly and produce a structured summary strictly grounded in the source content. If it is a photo, handwritten note, diagram, or scanned page, read all visible text, tables, and visual structure carefully. Do not invent facts, numbers, or claims absent from the source.

Formatting instructions:
- Style: ${styleGuide}
- Length: ${lengthGuide}${focusClause}
- Output must strictly follow the JSON schema provided.
- Write clearly, accurately, and insightfully.`;

  const parts = [];
  if (imageBase64 && imageMimeType) {
    parts.push({ inlineData: { mimeType: imageMimeType, data: imageBase64 } });
    parts.push({ text: promptText });
  } else if (pdfBase64 && docText.length < 40) {
    parts.push({ inlineData: { mimeType: 'application/pdf', data: pdfBase64 } });
    parts.push({ text: promptText });
  } else {
    parts.push({ text: `${promptText}\n\n---\nDOCUMENT CONTENT:\n${docText}\n---` });
  }

  const response = await ai.models.generateContent({
    model: DEFAULT_GEMINI_MODEL,
    contents: [{ role: 'user', parts }],
    config: {
      responseMimeType: 'application/json',
      responseSchema: buildSummarySchema(),
      temperature: 0.2,
    },
  });

  const parsed = parseJsonResponse(response.text);
  return {
    parsed,
    truncated,
    model: DEFAULT_GEMINI_MODEL,
    provider: 'gemini',
  };
}

async function chatWithGemini({
  apiKey,
  text,
  pdfBase64,
  imageBase64,
  imageMimeType,
  fileName,
  history,
  question,
}) {
  const ai = new GoogleGenAI({ apiKey });
  const { text: docText } = truncateDocument(text, MAX_DOCUMENT_CHARS);

  const systemInstruction = `You are a precise document Q&A assistant. Answer the user's questions strictly using information from the provided document or image ("${fileName}").
Rules:
1. If the source does not contain the answer, clearly say: "I could not find this in the provided document." Do not fabricate details.
2. If the user asks a broad question (like "teach me" or "explain this"), walk through the main concepts visible in the source.
3. Quote or reference specific points, numbers, or visual details when helpful.
4. Keep answers clear, concise, and formatted in clean Markdown.`;

  const docParts = [];
  if (imageBase64 && imageMimeType) {
    docParts.push({ inlineData: { mimeType: imageMimeType, data: imageBase64 } });
    docParts.push({ text: `Here is the image/photo "${fileName}". Answer my questions strictly based on what is shown.` });
  } else if (pdfBase64 && docText.length < 40) {
    docParts.push({ inlineData: { mimeType: 'application/pdf', data: pdfBase64 } });
    docParts.push({ text: `Here is the document "${fileName}". Acknowledge briefly and answer my questions strictly from it.` });
  } else {
    docParts.push({ text: `Here is the document "${fileName}":\n\n---\n${docText}\n---\n\nPlease answer my questions based strictly on this document.` });
  }

  const safeHistory = Array.isArray(history) ? history.slice(-12) : [];
  const contents = [
    { role: 'user', parts: docParts },
    { role: 'model', parts: [{ text: `I have read "${fileName}". Ask me anything about it.` }] },
    ...safeHistory
      .filter((m) => m?.content)
      .map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: String(m.content) }],
      })),
    { role: 'user', parts: [{ text: question }] },
  ];

  const response = await ai.models.generateContent({
    model: DEFAULT_GEMINI_MODEL,
    contents,
    config: { systemInstruction, temperature: 0.2 },
  });

  return {
    answer: response.text || 'I could not generate a response.',
    model: DEFAULT_GEMINI_MODEL,
    provider: 'gemini',
  };
}

// ---------------- Authentication (bcrypt + Access/Refresh JWT + SQLite Revocation) ----------------
const AUTH_SECRET = process.env.JWT_SECRET || process.env.AUTH_SECRET || crypto.randomBytes(32).toString('hex');
const REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || `${AUTH_SECRET}:refresh`;
const JWT_ACCESS_EXPIRES_IN = process.env.JWT_ACCESS_EXPIRES_IN || process.env.JWT_EXPIRES_IN || '15m';
const JWT_REFRESH_EXPIRES_IN = process.env.JWT_REFRESH_EXPIRES_IN || '7d';
const JWT_ISSUER = 'briefai';

function hashPassword(password) {
  return bcrypt.hashSync(String(password), 10);
}

function verifyPassword(password, storedHash) {
  const hashStr = String(storedHash || '');
  if (hashStr.startsWith('$2a$') || hashStr.startsWith('$2b$') || hashStr.startsWith('$2y$')) {
    return bcrypt.compareSync(String(password), hashStr);
  }
  // Backward-compatible verification for legacy scrypt hashes
  const [salt, originalHex] = hashStr.split(':');
  if (!salt || !originalHex) return false;
  const derived = crypto.scryptSync(String(password), salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

function hashToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken || '')).digest('hex');
}

function issueTokenPair(user) {
  const accessJti = crypto.randomUUID();
  const refreshJti = crypto.randomUUID();

  const token = jwt.sign(
    {
      name: user.name,
      role: user.role || 'member',
      type: 'access',
      jti: accessJti,
    },
    AUTH_SECRET,
    {
      algorithm: 'HS256',
      issuer: JWT_ISSUER,
      subject: user.email,
      expiresIn: JWT_ACCESS_EXPIRES_IN,
    }
  );

  const refreshToken = jwt.sign(
    {
      type: 'refresh',
      jti: refreshJti,
    },
    REFRESH_SECRET,
    {
      algorithm: 'HS256',
      issuer: JWT_ISSUER,
      subject: user.email,
      expiresIn: JWT_REFRESH_EXPIRES_IN,
    }
  );

  const decodedRefresh = jwt.decode(refreshToken);
  const expiresAtMs = decodedRefresh?.exp
    ? decodedRefresh.exp * 1000
    : Date.now() + 7 * 24 * 60 * 60 * 1000;

  saveRefreshToken({
    tokenHash: hashToken(refreshToken),
    userEmail: user.email,
    jti: refreshJti,
    expiresAtMs,
  });

  return { token, refreshToken };
}

function verifyAuthToken(token) {
  if (!token || typeof token !== 'string') return null;
  try {
    const payload = jwt.verify(token, AUTH_SECRET, {
      algorithms: ['HS256'],
      issuer: JWT_ISSUER,
    });
    if (!payload?.sub || (payload.type && payload.type !== 'access') || isJwtTokenRevoked(payload.jti)) {
      return null;
    }
    return {
      email: payload.sub,
      name: payload.name,
      role: payload.role,
      jti: payload.jti,
      expMs: payload.exp ? payload.exp * 1000 : Date.now() + 15 * 60 * 1000,
    };
  } catch {
    return null;
  }
}

function verifyRefreshJwt(rawRefreshToken) {
  if (!rawRefreshToken || typeof rawRefreshToken !== 'string') return null;
  try {
    const payload = jwt.verify(rawRefreshToken, REFRESH_SECRET, {
      algorithms: ['HS256'],
      issuer: JWT_ISSUER,
    });
    if (!payload?.sub || payload.type !== 'refresh') return null;
    const tokenHash = hashToken(rawRefreshToken);
    const stored = getRefreshToken(tokenHash);
    if (!stored || stored.userEmail !== payload.sub) return null;
    return { email: payload.sub, tokenHash, jti: payload.jti };
  } catch {
    return null;
  }
}

// Seed the demo account only when an operator provides its password.
const demoPassword = process.env.DEMO_PASSWORD;
if (demoPassword) {
  seedDemoUser({
    email: 'demo@briefai.app',
    name: 'Demo User',
    role: 'demo',
    passwordHash: hashPassword(demoPassword),
  });
}

const { getAuthUser, requireAuth } = createAuthMiddleware(verifyAuthToken);

// ---------------- API Routes ----------------
app.post('/api/auth/register', authRateLimiter, (req, res) => {
  const name = String(req.body?.name || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');

  if (name.length < 2) {
    return res.status(400).json({ error: 'Please enter your full name (at least 2 characters).' });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  }
  if (getUserByEmail(email)) {
    return res.status(409).json({ error: 'An account with this email already exists. Please sign in.' });
  }

  const user = createUser({
    email,
    name,
    role: 'member',
    passwordHash: hashPassword(password),
  });

  const { token, refreshToken } = issueTokenPair(user);
  return res.status(201).json({
    token,
    refreshToken,
    user: { email: user.email, name: user.name, role: user.role },
  });
});

app.post('/api/auth/login', authRateLimiter, (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');

  if (!email || !password) {
    return res.status(400).json({ error: 'Please enter both email and password.' });
  }

  const user = getUserByEmail(email);
  if (!user || !verifyPassword(password, user.passwordHash)) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }

  const { token, refreshToken } = issueTokenPair(user);
  return res.json({
    token,
    refreshToken,
    user: { email: user.email, name: user.name, role: user.role },
  });
});

app.post('/api/auth/demo', authRateLimiter, (req, res) => {
  const demo = getUserByEmail('demo@briefai.app');
  if (!demo) {
    return res.status(404).json({ error: 'Demo access is not configured.' });
  }
  const { token, refreshToken } = issueTokenPair(demo);
  return res.json({
    token,
    refreshToken,
    user: { email: demo.email, name: demo.name, role: demo.role },
  });
});

app.get('/api/auth/me', (req, res) => {
  const tokenUser = getAuthUser(req);
  if (!tokenUser) {
    return res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
  }
  const dbUser = getUserByEmail(tokenUser.email);
  if (!dbUser) {
    return res.status(401).json({ error: 'Account no longer exists. Please sign in again.' });
  }
  return res.json({
    user: { email: dbUser.email, name: dbUser.name, role: dbUser.role },
  });
});

app.post('/api/auth/refresh', (req, res) => {
  const rawRefresh = String(req.body?.refreshToken || '').trim();
  if (rawRefresh) {
    const verified = verifyRefreshJwt(rawRefresh);
    if (!verified) {
      return res.status(401).json({ error: 'Refresh token expired or invalid. Please sign in again.' });
    }
    const dbUser = getUserByEmail(verified.email);
    if (!dbUser) {
      return res.status(401).json({ error: 'Account no longer exists.' });
    }
    deleteRefreshToken(verified.tokenHash);
    const { token, refreshToken } = issueTokenPair(dbUser);
    return res.json({
      token,
      refreshToken,
      user: { email: dbUser.email, name: dbUser.name, role: dbUser.role },
    });
  }

  // Fallback for callers without refreshToken: rotate active access token
  const tokenUser = getAuthUser(req);
  if (!tokenUser) {
    return res.status(401).json({ error: 'Authentication required. Please sign in.' });
  }
  const dbUser = getUserByEmail(tokenUser.email);
  if (!dbUser) {
    return res.status(401).json({ error: 'Account no longer exists.' });
  }
  if (tokenUser.jti) {
    revokeJwtToken(tokenUser.jti, tokenUser.expMs);
  }
  const { token, refreshToken } = issueTokenPair(dbUser);
  return res.json({
    token,
    refreshToken,
    user: { email: dbUser.email, name: dbUser.name, role: dbUser.role },
  });
});

app.post('/api/auth/logout', (req, res) => {
  const tokenUser = getAuthUser(req);
  if (tokenUser?.jti) {
    revokeJwtToken(tokenUser.jti, tokenUser.expMs);
  }
  const rawRefresh = String(req.body?.refreshToken || '').trim();
  if (rawRefresh) {
    deleteRefreshToken(hashToken(rawRefresh));
  } else if (tokenUser?.email) {
    deleteRefreshTokensForUser(tokenUser.email);
  }
  return res.json({ ok: true });
});

// ---------------- Cache Management Endpoints ----------------
app.get('/api/cache/stats', requireAuth, async (req, res) => {
  const stats = await getCacheStats();
  return res.json({ stats });
});

app.delete('/api/cache', requireAuth, async (req, res) => {
  await clearAllCache();
  const stats = await getCacheStats();
  return res.json({ ok: true, stats });
});

// ---------------- History & Chat Persistence Routes (SQLite, Paginated) ----------------
app.get('/api/history', requireAuth, (req, res) => {
  const page = Number(req.query.page) || 1;
  const limit = Number(req.query.limit) || 20;
  const { items, pagination } = listSummariesPaginated(req.user.email, { page, limit });
  return res.json({ items, pagination });
});

app.get('/api/history/:id', requireAuth, (req, res) => {
  const item = getSummaryById(req.params.id, req.user.email);
  if (!item) {
    return res.status(404).json({ error: 'Summary not found.' });
  }
  return res.json({ item });
});

app.delete('/api/history/:id', requireAuth, (req, res) => {
  const deleted = deleteSummary(req.params.id, req.user.email);
  if (!deleted) {
    return res.status(404).json({ error: 'Summary not found.' });
  }
  return res.json({ ok: true });
});

app.delete('/api/history', requireAuth, (req, res) => {
  clearSummariesByUser(req.user.email);
  return res.json({ ok: true });
});

app.delete('/api/history/:id/chat', requireAuth, (req, res) => {
  clearChatMessages(req.params.id, req.user.email);
  return res.json({ ok: true });
});

// ---------------- Weak Topics & Teach-Back Endpoints ----------------
app.get('/api/weak-topics', requireAuth, (req, res) => {
  const page = Number(req.query.page) || 1;
  const limit = Number(req.query.limit) || 30;
  const { topics, pagination } = listWeakTopicsPaginated(req.user.email, { page, limit });
  return res.json({ topics, pagination });
});

app.patch('/api/weak-topics/:id/master', requireAuth, (req, res) => {
  const updated = markWeakTopicMastered(req.params.id, req.user.email);
  if (!updated) {
    return res.status(404).json({ error: 'Topic not found.' });
  }
  return res.json({ ok: true });
});

app.delete('/api/weak-topics/:id', requireAuth, (req, res) => {
  const deleted = deleteWeakTopic(req.params.id, req.user.email);
  if (!deleted) {
    return res.status(404).json({ error: 'Topic not found.' });
  }
  return res.json({ ok: true });
});

app.post('/api/teach-back', requireAuth, aiRateLimiter, async (req, res) => {
  try {
    const {
      text = '',
      pdfBase64 = null,
      imageBase64 = null,
      imageMimeType = null,
      fileName = 'Document',
      topic = '',
      explanation = '',
    } = req.body || {};

    const cleanExplanation = String(explanation || '').trim();
    const cleanedText = cleanText(text);
    if (cleanExplanation.length < 15) {
      return res.status(400).json({ error: 'Write at least a sentence or two explaining the topic in your own words.' });
    }
    if (!cleanedText && !pdfBase64 && !imageBase64) {
      return res.status(400).json({ error: 'Upload or paste a document first.' });
    }

    const evaluation = await evaluateTeachBack({
      groqKey: resolveGroqKey(req),
      geminiKey: resolveGeminiKey(req),
      text: cleanedText,
      pdfBase64,
      imageBase64,
      imageMimeType,
      fileName,
      topic: String(topic || '').trim(),
      explanation: cleanExplanation,
    });

    const normalizedMissed = (Array.isArray(evaluation?.missedPoints) ? evaluation.missedPoints : []).map((m) => {
      const pointText = typeof m === 'string' ? m : m?.point || '';
      const quote = typeof m === 'object' ? String(m?.proofQuote || '').trim() : '';
      let start = null;
      let end = null;
      if (quote && cleanedText) {
        const idx = cleanedText.toLowerCase().indexOf(quote.toLowerCase());
        if (idx >= 0) {
          start = idx;
          end = idx + quote.length;
        }
      }
      return { point: pointText, proofQuote: quote, start, end };
    });

    const topicLabel = evaluation?.topic || topic || fileName || 'General';
    for (const m of normalizedMissed.slice(0, 3)) {
      if (m.point) {
        addWeakTopic({
          id: crypto.randomUUID(),
          userEmail: req.user.email,
          fileName,
          topic: topicLabel,
          missedPoint: m.point,
          excerpt: m.proofQuote || '',
        });
      }
    }

    return res.json({
      topic: topicLabel,
      score: Math.min(100, Math.max(0, Number(evaluation?.score) || 0)),
      verdict: evaluation?.verdict || '',
      correctPoints: Array.isArray(evaluation?.correctPoints) ? evaluation.correctPoints : [],
      missedPoints: normalizedMissed,
      weakTopics: listWeakTopics(req.user.email, 30),
    });
  } catch (error) {
    console.error('Teach-back error:', error);
    return res.status(500).json({ error: 'Could not evaluate your explanation right now. Please try again.' });
  }
});

// ---------------- RAG Knowledge Base Endpoints ----------------
app.get('/api/rag/documents', requireAuth, (req, res) => {
  const page = Number(req.query.page) || 1;
  const limit = Number(req.query.limit) || 25;
  const { documents, pagination } = listRagDocumentsPaginated(req.user.email, { page, limit });
  return res.json({ documents, pagination });
});

app.post('/api/rag/ingest', requireAuth, async (req, res) => {
  try {
    const { text = '', fileName = 'Document', fileType = 'TEXT' } = req.body || {};
    const cleaned = cleanText(text);
    if (cleaned.length < 20) {
      return res.status(400).json({ error: 'Document text is too short to index into the Knowledge Base.' });
    }

    const chunks = chunkText(cleaned, { chunkSize: 900, overlap: 160 });
    const geminiKey = resolveGeminiKey(req);
    const { type: embeddingType, vectors } = await embedTexts(
      chunks.map((c) => c.content),
      geminiKey
    );

    const doc = saveRagDocument({
      id: crypto.randomUUID(),
      userEmail: req.user.email,
      fileName: String(fileName || 'Document').slice(0, 180),
      fileType: String(fileType || 'TEXT').slice(0, 20),
      contentText: cleaned,
      chunks,
      embeddingType,
      vectors,
    });

    await invalidateCachePrefix('rag', `${req.user.email}:`);
    return res.status(201).json({ document: doc });
  } catch (error) {
    console.error('RAG ingest error:', error);
    return res.status(500).json({ error: error?.message || 'Failed to index document.' });
  }
});

app.delete('/api/rag/documents/:id', requireAuth, async (req, res) => {
  const deleted = deleteRagDocument(req.params.id, req.user.email);
  if (!deleted) {
    return res.status(404).json({ error: 'Indexed document not found.' });
  }
  await invalidateCachePrefix('rag', `${req.user.email}:`);
  return res.json({ ok: true });
});

function filterEffectiveCitations(answer, citations = []) {
  const lower = String(answer || '').toLowerCase();
  if (
    lower.includes('could not find this in the provided') ||
    lower.includes('not find this in the document') ||
    lower.includes('not mentioned in the provided') ||
    lower.includes('no relevant information')
  ) {
    return [];
  }
  return citations.filter((c) => Number(c.scorePercent) >= 10);
}

app.post('/api/rag/query', requireAuth, aiRateLimiter, async (req, res) => {
  try {
    const {
      question = '',
      documentId = null,
      history = [],
      summaryId = null,
    } = req.body || {};

    const cleanQuestion = String(question || '').trim();
    if (!cleanQuestion) {
      return res.status(400).json({ error: 'Please enter a question.' });
    }

    const allChunks = getRagChunks(req.user.email, documentId || null);
    if (allChunks.length === 0) {
      return res.status(400).json({
        error: 'Your Knowledge Base has no indexed documents yet. Index a document first.',
      });
    }

    const ragCacheKey = `${req.user.email}:${hashKey([
      documentId || 'all',
      allChunks.length,
      cleanQuestion.toLowerCase(),
      history.length,
    ])}`;
    const cachedRag = await getCached('rag', ragCacheKey);
    if (cachedRag) {
      persistChatTurn(req, summaryId, cleanQuestion, cachedRag.answer, cachedRag.citations);
      return res.json({ ...cachedRag, cached: true });
    }

    const geminiKey = resolveGeminiKey(req);
    const groqKey = resolveGroqKey(req);

    const retrieved = await retrieveTopChunks({
      query: cleanQuestion,
      chunks: allChunks,
      topK: 6,
      geminiApiKey: geminiKey,
    });

    const ragContext = buildRagContextPrompt(retrieved);
    const citations = retrieved.map((c) => ({
      index: c.citationIndex,
      documentId: c.documentId,
      fileName: c.fileName,
      chunkIndex: c.chunkIndex,
      scorePercent: c.scorePercent,
      excerpt: c.excerpt,
    }));

    const ragPromptQuestion = `${cleanQuestion}\n\nCite relevant sources inline using [Source N] when answering from the retrieved excerpts.`;

    let answer = '';
    if (groqKey) {
      try {
        const ans = await chatWithGroq({
          apiKey: groqKey,
          text: ragContext,
          fileName: documentId ? retrieved[0]?.fileName || 'Document' : 'Knowledge Base',
          history,
          question: ragPromptQuestion,
        });
        answer = ans.answer;
      } catch (err) {
        console.warn('RAG Groq fallback:', err?.message);
      }
    }

    if (!answer && geminiKey) {
      try {
        const ans = await chatWithGemini({
          apiKey: geminiKey,
          text: ragContext,
          pdfBase64: null,
          imageBase64: null,
          imageMimeType: null,
          fileName: documentId ? retrieved[0]?.fileName || 'Document' : 'Knowledge Base',
          history,
          question: ragPromptQuestion,
        });
        answer = ans.answer;
      } catch (err) {
        console.warn('RAG Gemini fallback:', err?.message);
      }
    }

    if (!answer) {
      answer = answerExtractive({ text: ragContext, question: cleanQuestion });
    }

    const finalCitations = filterEffectiveCitations(answer, citations);
    await setCached('rag', ragCacheKey, { answer, citations: finalCitations }, 6 * 60 * 60 * 1000);
    persistChatTurn(req, summaryId, cleanQuestion, answer, finalCitations);
    return res.json({ answer, citations: finalCitations, cached: false });
  } catch (error) {
    console.error('RAG query error:', error);
    return res.status(500).json({ error: error?.message || 'Failed to query Knowledge Base.' });
  }
});

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    defaultProvider: DEFAULT_PROVIDER,
    groqModel: DEFAULT_GROQ_MODEL,
    geminiModel: DEFAULT_GEMINI_MODEL,
    hasEnvGroqKey: Boolean(getEnvGroqKey()),
    hasEnvGeminiKey: Boolean(getEnvGeminiKey()),
    hasEnvApiKey: Boolean(getEnvGroqKey() || getEnvGeminiKey()),
  });
});

function classifyDocumentNature({ textLength, hasImage, isScannedPdf }) {
  if (hasImage) {
    return {
      nature: 'image',
      routingReason: 'Photo / Image → Gemini Vision',
      preferredOrder: ['gemini'],
      isVisual: true,
    };
  }
  if (isScannedPdf) {
    return {
      nature: 'scanned_pdf',
      routingReason: 'Scanned PDF → Gemini Multimodal',
      preferredOrder: ['gemini'],
      isVisual: true,
    };
  }
  if (textLength > MAX_GROQ_CHARS) {
    return {
      nature: 'long_text',
      routingReason: 'Long Document → Groq Multi-Part Sampling',
      preferredOrder: ['groq', 'gemini'],
      isVisual: false,
    };
  }
  return {
    nature: 'standard_text',
    routingReason: 'Text Document → Groq Fast Reasoning',
    preferredOrder: ['groq', 'gemini'],
    isVisual: false,
  };
}

app.post('/api/extract', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        error: 'No file uploaded. Please attach a PDF, DOCX, TXT, MD, or Image (PNG/JPG/WEBP) file.',
      });
    }

    const { originalname, mimetype, buffer, size } = req.file;
    const ext = path.extname(originalname || '').toLowerCase();

    let extractedText = '';
    let pageCount = null;
    let fileType = ext.replace('.', '').toUpperCase() || 'FILE';
    let pdfBase64 = null;
    let imageBase64 = null;
    let imageMimeType = null;
    let isScannedPdf = false;
    let isImage = false;

    const IMAGE_MIME_MAP = {
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.webp': 'image/webp',
    };

    if (IMAGE_MIME_MAP[ext] || (mimetype && mimetype.startsWith('image/'))) {
      isImage = true;
      fileType = ext ? ext.replace('.', '').toUpperCase() : 'IMAGE';
      imageMimeType = IMAGE_MIME_MAP[ext] || mimetype || 'image/jpeg';
      imageBase64 = buffer.toString('base64');
    } else if (ext === '.pdf' || mimetype === 'application/pdf') {
      fileType = 'PDF';
      try {
        const parsed = await pdfParse(buffer);
        extractedText = cleanText(parsed?.text || '');
        pageCount = parsed?.numpages || null;
      } catch (pdfErr) {
        console.warn('pdf-parse fallback triggered:', pdfErr?.message);
        extractedText = '';
      }

      if (extractedText.length < 40) {
        isScannedPdf = true;
        pdfBase64 = buffer.toString('base64');
      }
    } else if (
      ext === '.docx' ||
      mimetype === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    ) {
      fileType = 'DOCX';
      const result = await mammoth.extractRawText({ buffer });
      extractedText = cleanText(result?.value || '');
    } else if (ext === '.txt' || ext === '.md' || ext === '.markdown' || mimetype?.startsWith('text/')) {
      fileType = ext === '.md' || ext === '.markdown' ? 'MD' : 'TXT';
      extractedText = cleanText(buffer.toString('utf-8'));
    } else {
      return res.status(400).json({
        error: `Unsupported file type "${ext || mimetype}". Please upload a PDF, DOCX, TXT, MD, or Image (PNG/JPG/WEBP).`,
      });
    }

    if (!extractedText && !isScannedPdf && !isImage) {
      return res.status(400).json({
        error: 'The uploaded document appears to be empty or contains no readable text.',
      });
    }

    const { text: safeText, truncated } = truncateDocument(extractedText);
    const wordCount = countWords(safeText);
    const routing = classifyDocumentNature({
      textLength: safeText.length,
      hasImage: isImage,
      isScannedPdf,
    });
    const docCategory = classifyDocumentCategory({ text: safeText, fileName: originalname });

    return res.json({
      fileName: originalname,
      fileType,
      fileSize: size,
      pageCount,
      text: safeText,
      wordCount,
      charCount: safeText.length,
      readingMinutes: estimateReadingMinutes(wordCount),
      truncated,
      isScannedPdf,
      isImage,
      pdfBase64,
      imageBase64,
      imageMimeType,
      documentNature: routing.nature,
      routingReason: routing.routingReason,
      docCategory: docCategory.category,
      docCategoryLabel: docCategory.label,
      quickActions: docCategory.quickActions,
    });
  } catch (error) {
    console.error('Extract error:', error);
    return res.status(500).json({
      error: error?.message || 'Failed to extract text from the uploaded file.',
    });
  }
});

app.post('/api/summarize', aiRateLimiter, async (req, res) => {
  try {
    const {
      text = '',
      pdfBase64 = null,
      imageBase64 = null,
      imageMimeType = null,
      fileName = 'Document',
      style = 'executive',
      length = 'medium',
      focus = '',
      provider: requestedProvider = DEFAULT_PROVIDER,
    } = req.body || {};

    const provider = String(requestedProvider || 'auto').toLowerCase();
    const cleanedText = cleanText(text);
    const hasPdf = typeof pdfBase64 === 'string' && pdfBase64.length > 0;
    const hasImage = typeof imageBase64 === 'string' && imageBase64.length > 0;
    const isScannedPdf = hasPdf && cleanedText.length < 40;
    const routing = classifyDocumentNature({
      textLength: cleanedText.length,
      hasImage,
      isScannedPdf,
    });

    if (!cleanedText && !hasPdf && !hasImage) {
      return res.status(400).json({ error: 'Please upload a document or paste text to summarize.' });
    }

    const summaryCacheKey = hashKey([
      cleanedText,
      hasPdf ? `${pdfBase64.slice(0, 4096)}:${pdfBase64.length}` : '',
      hasImage ? `${imageBase64.slice(0, 4096)}:${imageBase64.length}` : '',
      style,
      length,
      focus,
    ]);
    const cachedSummary = await getCached('summary', summaryCacheKey);
    if (cachedSummary) {
      const authedUser = getAuthUser(req);
      const summaryId = authedUser ? crypto.randomUUID() : null;
      const cachedPayload = {
        ...cachedSummary,
        meta: {
          ...cachedSummary.meta,
          summaryId,
          fileName,
          cached: true,
          generatedAt: new Date().toISOString(),
        },
      };

      if (authedUser && summaryId) {
        try {
          saveSummary({
            id: summaryId,
            userEmail: authedUser.email,
            result: cachedPayload,
            sourceText: cleanedText,
            fileName,
          });
        } catch {
          // Ignore DB save warning
        }
      }
      return res.json(cachedPayload);
    }

    const groqKey = resolveGroqKey(req);
    const geminiKey = resolveGeminiKey(req);

    let result = null;
    let fallbackNotice = null;
    const errors = [];

    const runGroq = async () => {
      if (!groqKey) throw new Error('Groq API key not configured.');
      if (routing.isVisual) {
        throw new Error('Photos and scanned PDFs require Gemini Vision/Multimodal.');
      }
      return summarizeWithGroq({ apiKey: groqKey, text: cleanedText, fileName, style, length, focus });
    };

    const runGemini = async () => {
      if (!geminiKey) throw new Error('Gemini API key not configured.');
      return summarizeWithGemini({
        apiKey: geminiKey,
        text: cleanedText,
        pdfBase64,
        imageBase64,
        imageMimeType,
        fileName,
        style,
        length,
        focus,
      });
    };

    if (provider === 'extractive') {
      if (routing.isVisual) {
        return res.status(400).json({
          error: 'Offline mode needs extractable text. Photos and scanned PDFs require Gemini Vision.',
        });
      }
      result = {
        parsed: summarizeExtractive({ text: cleanedText, fileName, style, length }),
        truncated: false,
        model: 'local-extractive',
        provider: 'extractive',
      };
    } else if (provider === 'groq') {
      try {
        result = await runGroq();
      } catch (err) {
        const mapped = parseProviderError(err, 'Groq');
        return res.status(mapped.status).json({ error: mapped.error });
      }
    } else if (provider === 'gemini') {
      try {
        result = await runGemini();
      } catch (err) {
        const mapped = parseProviderError(err, 'Gemini');
        return res.status(mapped.status).json({ error: mapped.error });
      }
    } else {
      // SMART AUTO routing based on document nature
      for (const candidate of routing.preferredOrder) {
        if (candidate === 'groq' && !groqKey) continue;
        if (candidate === 'gemini' && !geminiKey) continue;
        try {
          result = candidate === 'groq' ? await runGroq() : await runGemini();
          break;
        } catch (err) {
          const mapped = parseProviderError(err, candidate === 'groq' ? 'Groq' : 'Gemini');
          console.warn(`Auto fallback: ${candidate} failed (${mapped.status}): ${mapped.error}`);
          errors.push(mapped.error);
        }
      }

      if (!result) {
        if (routing.isVisual) {
          return res.status(502).json({
            error:
              errors[0] ||
              'Vision processing for scanned PDFs and photos is currently unavailable. Try a text-based PDF, Word file, or paste the text.',
          });
        }
        result = {
          parsed: summarizeExtractive({ text: cleanedText, fileName, style, length }),
          truncated: false,
          model: 'local-extractive',
          provider: 'extractive',
        };
        fallbackNotice = 'Generated using built-in local summarization.';
      }
    }

    const originalWords = countWords(cleanedText);
    const summaryWords = countWords(result.parsed.summary || '');
    const compressionPercent =
      originalWords > 0 ? Math.max(0, Math.round((1 - summaryWords / originalWords) * 100)) : null;

    const authedUser = getAuthUser(req);
    const summaryId = authedUser ? crypto.randomUUID() : null;

    const docCategory = classifyDocumentCategory({ text: cleanedText, fileName });

    const responsePayload = {
      ...result.parsed,
      meta: {
        summaryId,
        fileName,
        style,
        length,
        documentNature: routing.nature,
        docCategory: docCategory.category,
        docCategoryLabel: docCategory.label,
        quickActions: docCategory.quickActions,
        fallbackNotice,
        originalWords,
        summaryWords,
        compressionPercent,
        originalReadingMinutes: estimateReadingMinutes(originalWords),
        summaryReadingMinutes: estimateReadingMinutes(summaryWords),
        timeSavedMinutes: Math.max(
          0,
          estimateReadingMinutes(originalWords) - estimateReadingMinutes(summaryWords)
        ),
        truncated: Boolean(result.truncated),
        generatedAt: new Date().toISOString(),
      },
    };

    await setCached('summary', summaryCacheKey, responsePayload, 24 * 60 * 60 * 1000);

    if (authedUser && summaryId) {
      try {
        saveSummary({
          id: summaryId,
          userEmail: authedUser.email,
          result: responsePayload,
          sourceText: cleanedText,
          fileName,
        });
      } catch (dbErr) {
        console.warn('Could not persist summary to SQLite:', dbErr.message);
      }
    }

    return res.json(responsePayload);
  } catch (error) {
    console.error('Summarize error:', error);
    return res.status(500).json({ error: error?.message || 'Could not generate summary.' });
  }
});

function persistChatTurn(req, summaryId, question, answer, citations = []) {
  const authedUser = getAuthUser(req);
  if (!authedUser || !summaryId || !answer) return;
  try {
    addChatMessage({
      summaryId,
      userEmail: authedUser.email,
      role: 'user',
      content: question,
      citations: [],
    });
    addChatMessage({
      summaryId,
      userEmail: authedUser.email,
      role: 'assistant',
      content: answer,
      citations,
    });
  } catch (dbErr) {
    console.warn('Could not persist chat turn to SQLite:', dbErr.message);
  }
}

app.post('/api/chat', aiRateLimiter, async (req, res) => {
  try {
    const {
      text = '',
      pdfBase64 = null,
      imageBase64 = null,
      imageMimeType = null,
      fileName = 'Document',
      history = [],
      question = '',
      summaryId = null,
      provider: requestedProvider = DEFAULT_PROVIDER,
    } = req.body || {};

    const provider = String(requestedProvider || 'auto').toLowerCase();
    const cleanQuestion = String(question || '').trim();
    const cleanedText = cleanText(text);
    const hasPdf = typeof pdfBase64 === 'string' && pdfBase64.length > 0;
    const hasImage = typeof imageBase64 === 'string' && imageBase64.length > 0;
    const isScannedPdf = hasPdf && cleanedText.length < 40;
    const routing = classifyDocumentNature({
      textLength: cleanedText.length,
      hasImage,
      isScannedPdf,
    });

    if (!cleanQuestion) {
      return res.status(400).json({ error: 'Please enter a question.' });
    }
    if (!cleanedText && !hasPdf && !hasImage) {
      return res.status(400).json({ error: 'No active document found. Upload or paste a document first.' });
    }

    // Handle casual greetings / thanks warmly without burning API TPM quota
    const normalizedMsg = cleanQuestion.toLowerCase().replace(/[^a-z\s]/g, '').trim();
    if (
      /^(thanks|thank you|thanku|thx|ty|ok|okay|cool|nice|great|awesome|got it|appreciate|it was not ques it was appreciation to u)/.test(
        normalizedMsg
      ) ||
      (normalizedMsg.includes('thank') && normalizedMsg.split(/\s+/).length <= 8) ||
      normalizedMsg.includes('appreciation')
    ) {
      return res.json({
        answer:
          "You're very welcome! Glad that helped. Feel free to ask about any other section, concept, or diagram from your document.",
        provider: 'assistant',
        model: 'conversational',
      });
    }

    const groqKey = resolveGroqKey(req);
    const geminiKey = resolveGeminiKey(req);

    if (provider === 'extractive') {
      return res.json({
        answer: answerExtractive({ text: cleanedText, question: cleanQuestion }),
        provider: 'extractive',
        model: 'local-extractive',
      });
    }

    if (provider === 'groq') {
      try {
        const ans = await chatWithGroq({ apiKey: groqKey, text: cleanedText, fileName, history, question: cleanQuestion });
        return res.json(ans);
      } catch (err) {
        const mapped = parseProviderError(err, 'Groq');
        return res.status(mapped.status).json({ error: mapped.error });
      }
    }

    if (provider === 'gemini') {
      try {
        const ans = await chatWithGemini({
          apiKey: geminiKey,
          text: cleanedText,
          pdfBase64,
          imageBase64,
          imageMimeType,
          fileName,
          history,
          question: cleanQuestion,
        });
        return res.json(ans);
      } catch (err) {
        const mapped = parseProviderError(err, 'Gemini');
        return res.status(mapped.status).json({ error: mapped.error });
      }
    }

    // Build RAG context & citations for text documents
    let ragContext = cleanedText;
    let citations = [];
    if (!routing.isVisual && cleanedText.length > 0) {
      const localChunks = chunkText(cleanedText, { chunkSize: 900, overlap: 160 }).map((c) => ({
        ...c,
        fileName,
        embeddingType: 'tfidf',
        embedding: null,
      }));
      if (localChunks.length > 0) {
        const retrieved = await retrieveTopChunks({
          query: cleanQuestion,
          chunks: localChunks,
          topK: 6,
          geminiApiKey: null,
        });
        ragContext = buildRagContextPrompt(retrieved);
        citations = retrieved.map((c) => ({
          index: c.citationIndex,
          documentId: null,
          fileName: c.fileName,
          chunkIndex: c.chunkIndex,
          start: c.start,
          end: c.end,
          scorePercent: c.scorePercent,
          excerpt: c.excerpt,
        }));
      }
    }

    // SMART AUTO routing
    let lastVisualError = null;
    for (const candidate of routing.preferredOrder) {
      if (candidate === 'groq' && (!groqKey || routing.isVisual)) continue;
      if (candidate === 'gemini' && !geminiKey) continue;
      try {
        const ans =
          candidate === 'groq'
            ? await chatWithGroq({ apiKey: groqKey, text: ragContext, fileName, history, question: cleanQuestion })
            : await chatWithGemini({
                apiKey: geminiKey,
                text: routing.isVisual ? cleanedText : ragContext,
                pdfBase64,
                imageBase64,
                imageMimeType,
                fileName,
                history,
                question: cleanQuestion,
              });
        const finalCitations = filterEffectiveCitations(ans.answer, citations);
        persistChatTurn(req, summaryId, cleanQuestion, ans.answer, finalCitations);
        return res.json({ answer: ans.answer, citations: finalCitations });
      } catch (err) {
        const mapped = parseProviderError(err, candidate === 'groq' ? 'Groq' : 'Gemini');
        lastVisualError = mapped.error;
        console.warn(`Auto chat fallback: ${candidate} failed:`, mapped.error);
      }
    }

    if (routing.isVisual) {
      return res.status(502).json({
        error:
          lastVisualError ||
          'Photos and scanned PDFs require BriefAI Vision, which is currently unavailable.',
      });
    }

    const fallbackAnswer = answerExtractive({ text: ragContext, question: cleanQuestion });
    const finalCitations = filterEffectiveCitations(fallbackAnswer, citations);
    persistChatTurn(req, summaryId, cleanQuestion, fallbackAnswer, finalCitations);
    return res.json({ answer: fallbackAnswer, citations: finalCitations });
  } catch (error) {
    console.error('Chat error:', error);
    return res.status(500).json({ error: error?.message || 'Failed to answer your question.' });
  }
});

// Serve built React frontend in single-service production deployment (e.g. Render / Railway)
const clientDistPath = path.resolve(__dirname, '../client/dist');
if (fs.existsSync(clientDistPath)) {
  app.use(express.static(clientDistPath));
  app.get(/^(?!\/api).*/, (req, res) => {
    res.sendFile(path.join(clientDistPath, 'index.html'));
  });
}

// Multer & centralized fallback error handler
app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({
        error: 'File is too large. Please upload a file smaller than 20 MB.',
      });
    }
    return res.status(400).json({ error: err.message });
  }
  return errorHandler(err, req, res, next);
});

app.listen(PORT, () => {
  console.log(`✅ BriefAI server running at http://localhost:${PORT}`);
  console.log(
    `   Provider: ${DEFAULT_PROVIDER} | Groq key: ${getEnvGroqKey() ? 'Configured' : 'Not set'} | Gemini key: ${
      getEnvGeminiKey() ? 'Configured' : 'Not set'
    } | Static UI: ${fs.existsSync(clientDistPath) ? 'Serving client/dist' : 'Dev mode (Vite)'}`
  );
});
