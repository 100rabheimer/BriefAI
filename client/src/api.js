const API_BASE = '/api';
const AUTH_TOKEN_KEY = 'briefai_auth_token';
const REFRESH_TOKEN_KEY = 'briefai_refresh_token';

function getAuthToken() {
  try {
    return localStorage.getItem(AUTH_TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

function getRefreshToken() {
  try {
    return localStorage.getItem(REFRESH_TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

function saveTokens({ token, refreshToken }) {
  try {
    if (token) localStorage.setItem(AUTH_TOKEN_KEY, token);
    if (refreshToken) localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
  } catch {
    // Ignore storage errors
  }
}

function buildHeaders(isJson = true) {
  const headers = {};
  if (isJson) {
    headers['Content-Type'] = 'application/json';
  }
  const token = getAuthToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function handleResponse(res) {
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    throw new Error(data?.error || `Request failed with status ${res.status}`);
  }
  return data;
}

let refreshPromise = null;

async function tryRefreshSession() {
  const refreshToken = getRefreshToken();
  if (!refreshToken) return false;
  if (!refreshPromise) {
    refreshPromise = fetch(`${API_BASE}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    })
      .then(async (res) => {
        if (!res.ok) return false;
        const data = await res.json();
        if (data?.token) {
          saveTokens(data);
          return true;
        }
        return false;
      })
      .catch(() => false)
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

async function apiFetch(url, options = {}, isJson = true) {
  const res = await fetch(url, {
    ...options,
    headers: {
      ...buildHeaders(isJson),
      ...(options.headers || {}),
    },
  });

  if (res.status === 401 && (await tryRefreshSession())) {
    const retryRes = await fetch(url, {
      ...options,
      headers: {
        ...buildHeaders(isJson),
        ...(options.headers || {}),
      },
    });
    return handleResponse(retryRes);
  }

  return handleResponse(res);
}

export async function loginUser({ email, password }) {
  const res = await fetch(`${API_BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const data = await handleResponse(res);
  saveTokens(data);
  return data;
}

export async function registerUser({ name, email, password }) {
  const res = await fetch(`${API_BASE}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, email, password }),
  });
  const data = await handleResponse(res);
  saveTokens(data);
  return data;
}

export async function loginDemoUser() {
  const res = await fetch(`${API_BASE}/auth/demo`, {
    method: 'POST',
  });
  const data = await handleResponse(res);
  saveTokens(data);
  return data;
}

export async function fetchCurrentUser(token) {
  const res = await fetch(`${API_BASE}/auth/me`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 401 && (await tryRefreshSession())) {
    const nextToken = getAuthToken();
    const retryRes = await fetch(`${API_BASE}/auth/me`, {
      headers: { Authorization: `Bearer ${nextToken}` },
    });
    return handleResponse(retryRes);
  }
  return handleResponse(res);
}

export async function logoutUser() {
  const refreshToken = getRefreshToken();
  try {
    const res = await fetch(`${API_BASE}/auth/logout`, {
      method: 'POST',
      headers: buildHeaders(true),
      body: JSON.stringify({ refreshToken }),
    });
    return handleResponse(res);
  } finally {
    try {
      localStorage.removeItem(REFRESH_TOKEN_KEY);
    } catch {
      // Ignore
    }
  }
}

export async function refreshAuthToken() {
  const refreshToken = getRefreshToken();
  const res = await fetch(`${API_BASE}/auth/refresh`, {
    method: 'POST',
    headers: buildHeaders(true),
    body: JSON.stringify({ refreshToken }),
  });
  const data = await handleResponse(res);
  saveTokens(data);
  return data;
}

export async function fetchHistory(page = 1, limit = 50) {
  return apiFetch(`${API_BASE}/history?page=${page}&limit=${limit}`, {}, false);
}

export async function fetchHistoryItem(id) {
  return apiFetch(`${API_BASE}/history/${encodeURIComponent(id)}`, {}, false);
}

export async function deleteHistoryItem(id) {
  return apiFetch(`${API_BASE}/history/${encodeURIComponent(id)}`, { method: 'DELETE' }, false);
}

export async function clearHistory() {
  return apiFetch(`${API_BASE}/history`, { method: 'DELETE' }, false);
}

export async function clearSummaryChat(summaryId) {
  return apiFetch(
    `${API_BASE}/history/${encodeURIComponent(summaryId)}/chat`,
    { method: 'DELETE' },
    false
  );
}

export async function fetchRagDocuments(page = 1, limit = 50) {
  return apiFetch(`${API_BASE}/rag/documents?page=${page}&limit=${limit}`, {}, false);
}

export async function ingestRagDocument({ text, fileName, fileType }) {
  return apiFetch(`${API_BASE}/rag/ingest`, {
    method: 'POST',
    body: JSON.stringify({ text, fileName, fileType }),
  });
}

export async function deleteRagDocument(id) {
  return apiFetch(`${API_BASE}/rag/documents/${encodeURIComponent(id)}`, { method: 'DELETE' }, false);
}

export async function queryRagKnowledgeBase({ question, documentId = null, history = [], summaryId = null }) {
  return apiFetch(`${API_BASE}/rag/query`, {
    method: 'POST',
    body: JSON.stringify({ question, documentId, history, summaryId }),
  });
}

export async function evaluateTeachBack({
  text,
  pdfBase64,
  imageBase64,
  imageMimeType,
  fileName,
  topic,
  explanation,
}) {
  return apiFetch(`${API_BASE}/teach-back`, {
    method: 'POST',
    body: JSON.stringify({
      text,
      pdfBase64,
      imageBase64,
      imageMimeType,
      fileName,
      topic,
      explanation,
    }),
  });
}

export async function fetchWeakTopics(page = 1, limit = 30) {
  return apiFetch(`${API_BASE}/weak-topics?page=${page}&limit=${limit}`, {}, false);
}

export async function markWeakTopicMastered(id) {
  return apiFetch(
    `${API_BASE}/weak-topics/${encodeURIComponent(id)}/master`,
    { method: 'PATCH' },
    false
  );
}

export async function deleteWeakTopic(id) {
  return apiFetch(`${API_BASE}/weak-topics/${encodeURIComponent(id)}`, { method: 'DELETE' }, false);
}

export async function extractDocumentFile(file) {
  const formData = new FormData();
  formData.append('file', file);
  return apiFetch(`${API_BASE}/extract`, { method: 'POST', body: formData }, false);
}

export async function summarizeDocument({
  text,
  pdfBase64,
  imageBase64,
  imageMimeType,
  fileName,
  style,
  length,
  focus,
  provider,
}) {
  return apiFetch(`${API_BASE}/summarize`, {
    method: 'POST',
    body: JSON.stringify({
      text,
      pdfBase64,
      imageBase64,
      imageMimeType,
      fileName,
      style,
      length,
      focus,
      provider,
    }),
  });
}

export async function askDocumentQuestion({
  text,
  pdfBase64,
  imageBase64,
  imageMimeType,
  fileName,
  history,
  question,
  summaryId,
  provider,
}) {
  return apiFetch(`${API_BASE}/chat`, {
    method: 'POST',
    body: JSON.stringify({
      text,
      pdfBase64,
      imageBase64,
      imageMimeType,
      fileName,
      history,
      question,
      summaryId,
      provider,
    }),
  });
}
