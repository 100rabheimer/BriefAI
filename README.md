<p align="center">
  <img src="docs/briefai-logo.svg" alt="BriefAI logo" width="360">
</p>

<h3 align="center">Upload any document. Understand it.</h3>

<p align="center">
  Summaries, answers from your own files, and teach-back feedback to check what you learned.
</p>

<p align="center">
  <a href="https://briefai-nk97.onrender.com"><img src="https://img.shields.io/badge/Live_demo-Open_BriefAI-1D4F91?style=for-the-badge" alt="Open the live demo"></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/React_19-20232A?style=flat-square&logo=react&logoColor=61DAFB" alt="React 19">
  <img src="https://img.shields.io/badge/Vite-646CFF?style=flat-square&logo=vite&logoColor=white" alt="Vite">
  <img src="https://img.shields.io/badge/Tailwind_CSS_4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white" alt="Tailwind CSS 4">
  <img src="https://img.shields.io/badge/Node.js-5FA04E?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node.js">
  <img src="https://img.shields.io/badge/Express-000000?style=flat-square&logo=express&logoColor=white" alt="Express">
  <img src="https://img.shields.io/badge/SQLite-003B57?style=flat-square&logo=sqlite&logoColor=white" alt="SQLite">
  <img src="https://img.shields.io/badge/Google_Gemini-8E75B2?style=flat-square&logo=googlegemini&logoColor=white" alt="Google Gemini">
  <img src="https://img.shields.io/badge/Groq-F55036?style=flat-square" alt="Groq">
  <img src="https://img.shields.io/badge/Render-000000?style=flat-square&logo=render&logoColor=white" alt="Render">
</p>

<p align="center">
  <strong>Live on Render:</strong> <a href="https://briefai-nk97.onrender.com">https://briefai-nk97.onrender.com</a>
</p>

<p align="center">
  <a href="#why-briefai">Why BriefAI</a> ·
  <a href="#what-you-can-do">Features</a> ·
  <a href="#how-it-works">Architecture</a> ·
  <a href="#quick-start">Quick start</a>
</p>

---

## Why BriefAI

Long notes, reports and chapters take time to read, and reading alone does not show whether you understood them. BriefAI takes you through three steps:

| 1. Upload | 2. Understand | 3. Prove it |
| :---: | :---: | :---: |
| Add a file or paste text | Read a summary and ask questions | Explain it back and see what you missed |

## Preview

<p align="center">
  <img src="C:\Users\shaur\Downloads\1798672128081_image.png" alt="A document next to its executive summary" width="100%">
</p>

| Sign in | Workspace |
| :---: | :---: |
| <img src="C:\Users\shaur\Downloads\1798672128081_image.png" alt="Sign-in page"> | <img src="C:\Users\shaur\Downloads\1798672128081_image.png" alt="Empty workspace with upload area"> |


## What you can do

| Feature | Details |
| --- | --- |
| **Add documents** | Upload PDF, DOCX, TXT or Markdown, or paste text |
| **Summarize** | Executive, bullet point or detailed, in short, medium or long |
| **Ask questions** | About the current document or your saved documents |
| **Teach back** | Explain a topic in your words, get feedback and track weak topics |
| **Keep history** | Save, browse and delete documents and summaries in your account |
| **Export** | PDF, Markdown or plain text |
| **Fallback mode** | Local extractive summaries and keyword search without an AI provider |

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

Gemini can create dense text embeddings. Without them, retrieval uses local sparse term vectors.

## Quick start

You need Node.js 22 or newer. These commands are for PowerShell:

```powershell
git clone https://github.com/100rabheimer/BriefAI.git
cd BriefAI
npm run install:all
Copy-Item .env.example .env
# Add GROQ_API_KEY or GEMINI_API_KEY to .env
npm run dev
```

Open `http://localhost:5173`. The API runs at `http://localhost:5000`.

To build and run the production app:

```powershell
npm run build
npm start
```

<details>
<summary><strong>Environment variables</strong></summary>

| Variable | Purpose |
| --- | --- |
| `AI_PROVIDER` | `auto` (default), `groq`, `gemini` or `extractive` |
| `GROQ_API_KEY`, `GEMINI_API_KEY` | At least one is needed for AI summaries and answers |
| `GROQ_MODEL`, `GEMINI_MODEL` | Optional model names |
| `PORT`, `CLIENT_ORIGIN` | Server port and allowed frontend origin |
| `AUTH_SECRET` or `JWT_SECRET`, `JWT_REFRESH_SECRET` | Use long random values when deployed |
| `DEMO_PASSWORD` | Optional; enables the `demo@briefai.app` account |
| `DB_PATH` | SQLite file path, default `server/data/briefai.db` |
| `REDIS_URL` | Optional Redis cache |
| `RATE_LIMIT_MAX`, `RATE_LIMIT_WINDOW_MIN`, `AUTH_RATE_LIMIT_MAX` | Request limits |

</details>

## Project layout

```text
client/             React interface and Vite configuration
  src/components/   Upload, summary, chat, account and study panels
server/             Express API, extraction, AI calls, retrieval and SQLite
docs/               Logo and screenshots
.env.example        Placeholder environment configuration
render.yaml         Render service configuration
```

---

<p align="center">
  Built by <a href="https://github.com/100rabheimer">Saurabh</a><br>
  If BriefAI helps you, give the repository a star.
</p>
