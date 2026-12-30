<p align="center">
  <img src="docs/briefai-logo.svg" alt="BriefAI logo" width="360">
</p>

# BriefAI

BriefAI turns documents into summaries and answers questions using their contents.

**Live demo:** Not deployed yet. Add the public URL here when one is available.

## Features

- Upload PDF, DOCX, TXT, and Markdown files, or paste text.
- Create executive, bullet point, or detailed summaries in short, medium, or long lengths.
- Ask follow-up questions about the current document or saved documents.
- Save documents and summaries to an account, then browse or delete history.
- Export summaries as PDF, Markdown, or plain text.
- Review your understanding with teach-back feedback and track weak topics.
- Use Groq or Gemini when configured; automatic mode falls back to local extractive summaries and keyword-based retrieval.

## Tech stack

React 19, Vite, Tailwind CSS 4, Node.js, Express, SQLite, Groq, and Google Gemini. Gemini can also create dense text embeddings; retrieval falls back to local sparse term vectors.

## How it works

```mermaid
flowchart LR
    U[Upload or paste] --> E[Text extraction]
    E --> C[Chunking]
    C --> DB[(SQLite)]
    Q[User question] --> R[Retrieval]
    DB --> R
    R --> L[LLM answer]
    E --> S[LLM summary]
    L --> UI[Result in the app]
    S --> UI
```

## Local setup

Use Node.js 22 or newer. From the project folder, run these PowerShell commands:

```powershell
npm run install:all
Copy-Item .env.example .env
# Edit .env and add GROQ_API_KEY or GEMINI_API_KEY for AI-provider responses.
npm run dev
```

Open `http://localhost:5173`. The API runs at `http://localhost:5000`. With no provider key, the app uses its local extractive and keyword-based fallbacks.

Environment variables:

- `AI_PROVIDER`: `auto`, `groq`, `gemini`, or `extractive`. Defaults to `auto`.
- `GROQ_API_KEY` and `GEMINI_API_KEY`: provider credentials. At least one is needed for LLM summaries and answers.
- `GROQ_MODEL` and `GEMINI_MODEL`: optional model names.
- `PORT`, `CLIENT_ORIGIN`: server port and allowed frontend origin.
- `AUTH_SECRET` (or `JWT_SECRET`) and `JWT_REFRESH_SECRET`: set long random values for deployments. A random access secret is generated at startup if omitted.
- `DEMO_PASSWORD`: optional. When set, enables the `demo@briefai.app` demo account.
- `DB_PATH`: optional SQLite file path. The default is `server/data/briefai.db`.
- `REDIS_URL`: optional Redis cache connection.
- `RATE_LIMIT_MAX`, `RATE_LIMIT_WINDOW_MIN`, `AUTH_RATE_LIMIT_MAX`: request limits.

To build and start the production app locally:

```powershell
npm run build
npm start
```

## Project layout

```text
client/             React interface and Vite configuration
  src/components/   Upload, summary, chat, account, and study panels
server/             Express API, extraction, AI calls, retrieval, and SQLite
docs/               Logo and space for project screenshots
.env.example        Placeholder environment configuration
render.yaml         Render service configuration
```

## Screenshots

Add screenshots of the upload screen, a generated summary, and document Q&A to `docs/screenshots/`. No screenshots are included yet.

## Limitations and next steps

- AI-generated results require a working provider key and provider access. The local fallback is extractive and can miss context.
- The local database is SQLite; production deployments need persistent disk storage or another durable database to retain data across restarts.
- Dense embeddings use Gemini; without them, retrieval uses local term matching.
- Add automated tests and screenshots before calling the project release-ready.
