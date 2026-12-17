# College Study Material Chatbot

A production-ready, RAG (Retrieval-Augmented Generation) web application built with **FastAPI**, **LangChain**, **ChromaDB**, **Google Gemini**, and **React (Vite + Tailwind CSS)**. Students can upload lecture PDFs, DOCX handouts, and TXT notes, ask context-grounded questions with real-time streaming and inline page citations, and trigger one-click exam prep tools.

---

## Features

- **Multi-File Upload & Document Library:** Drag-and-drop PDF, DOCX, and TXT files (up to 20MB per file) with status badges (`Processing`, `Ready`, `Error`), deletion, and single-document or full-library chat filtering.
- **Grounded RAG Q&A with Citations:** Uses LangChain `RecursiveCharacterTextSplitter`, vector similarity retrieval in persisted ChromaDB, and strict academic prompt templates returning inline citations (`[Filename, p. X]`) and refusing to hallucinate when notes don't cover a topic.
- **One-Click Study Actions:**
  - **Summarize:** Key Concepts, Important Definitions, Formulas & Key Points, and Quick Bullet Takeaways.
  - **Exam Prep Mode:** 5 Short-Answer Questions with model answers, 5 MCQs with Answer Key & Explanations, and *Explain Like I'm 5* (`ELI5`).
- **Modern Student Chat UX:** Real-time Server-Sent Events (SSE) streaming, Markdown tables, syntax-highlighted code blocks with copy buttons, KaTeX LaTeX math rendering, copy-to-clipboard on AI answers, dark/light mode toggle, Clear Chat, and responsive mobile drawer.
- **Swappable AI Providers:** Defaults to Google Gemini (`gemini-2.5-flash` + `models/text-embedding-004`) with built-in OpenAI and Groq fallbacks configurable via `.env`.

---

## Project Structure

```text
college-study-chatbot/
├── backend/
│   ├── main.py              # FastAPI app, CORS, SSE streaming & REST endpoints
│   ├── rag_pipeline.py      # LangChain loaders, splitter, ChromaDB abstraction, RAG service
│   ├── prompts.py           # Strict grounding, citation & study-action prompt templates
│   ├── config.py            # Pydantic Settings loaded from .env
│   ├── requirements.txt     # Python dependencies
│   ├── .env.example         # Backend environment template
│   └── Dockerfile           # Production container for Render / Railway
├── frontend/
│   ├── src/
│   │   ├── api/client.js
│   │   ├── components/
│   │   │   ├── Sidebar.jsx
│   │   │   ├── FileUploader.jsx
│   │   │   ├── StudyActions.jsx
│   │   │   ├── ChatWindow.jsx
│   │   │   └── MessageBubble.jsx
│   │   ├── App.jsx
│   │   ├── main.jsx
│   │   └── index.css
│   ├── package.json
│   └── .env.example
├── docker-compose.yml
└── README.md
```

---

## 1. Get a Free API Key

### Google Gemini (Recommended Default — Free Tier Available)
1. Go to [Google AI Studio](https://aistudio.google.com/apikey).
2. Sign in with your Google account and click **Create API key**.
3. Copy the generated key to use as `GOOGLE_API_KEY` in `backend/.env`.

*(Optional alternatives: set `LLM_PROVIDER=openai` with `OPENAI_API_KEY`, or `LLM_PROVIDER=groq` with `GROQ_API_KEY` from [console.groq.com](https://console.groq.com) alongside Gemini/OpenAI embeddings.)*

---

## 2. Run Locally

### Prerequisites
- Python 3.11+
- Node.js 18+ (or 20+)

### Step A — Start the Backend (FastAPI)

```bash
cd backend
python -m venv .venv
```

Activate the virtual environment:
- **Windows (PowerShell):** `.\.venv\Scripts\Activate.ps1`
- **macOS / Linux:** `source .venv/bin/activate`

Install dependencies and configure `.env`:

```bash
pip install -r requirements.txt
cp .env.example .env
```

Edit `backend/.env` and set your `GOOGLE_API_KEY`:

```env
GOOGLE_API_KEY=your_actual_gemini_api_key
ALLOWED_ORIGINS=http://localhost:5173,http://127.0.0.1:5173
```

Run the API server:

```bash
uvicorn main:app --reload --host 0.0.0.0 --port 8000
```

Verify at `http://localhost:8000/health`.

### Step B — Start the Frontend (React + Vite)

Open a second terminal:

```bash
cd frontend
npm install
cp .env.example .env
npm run dev
```

Open `http://localhost:5173` in your browser.

### Optional: Run Everything with Docker Compose

1. Create `backend/.env` from `backend/.env.example` and add your `GOOGLE_API_KEY`.
2. From the project root:

```bash
docker compose up --build
```

---

## 3. Cloud Deployment Guide

### Deploy Backend on Render (or Railway)

#### Option A: Render
1. Push this repository to GitHub.
2. In the [Render Dashboard](https://dashboard.render.com/), click **New + -> Web Service** and select your repo.
3. Configure:
   - **Root Directory:** `backend`
   - **Runtime:** `Docker` (uses `backend/Dockerfile`)
   - **Disk (Recommended for persistence):** Mount a persistent disk at `/app/data` so ChromaDB vectors and document metadata survive redeploys.
4. Add **Environment Variables**:
   - `ENVIRONMENT=production`
   - `GOOGLE_API_KEY=your_actual_gemini_api_key`
   - `LLM_PROVIDER=gemini`
   - `EMBEDDING_PROVIDER=gemini`
   - `ALLOWED_ORIGINS=https://your-vercel-app.vercel.app` (update after deploying Vercel)
   - `CHROMA_PERSIST_DIR=/app/data/chroma_db`
   - `METADATA_FILE=/app/data/documents_metadata.json`
   - `UPLOAD_TEMP_DIR=/app/data/tmp_uploads`
5. Deploy and copy your live backend URL (e.g. `https://college-study-chatbot-api.onrender.com`), then verify `https://<your-backend-url>/health`.

#### Option B: Railway
1. Create a new project in [Railway](https://railway.app/) from your GitHub repo.
2. Set the service **Root Directory** to `backend` (Railway auto-detects `backend/Dockerfile`).
3. Attach a **Volume** mounted at `/app/data`.
4. Add the same environment variables listed above (`GOOGLE_API_KEY`, `ALLOWED_ORIGINS`, etc.).
5. Generate a public domain in Railway Networking settings.

---

### Deploy Frontend on Vercel

1. Go to [Vercel](https://vercel.com/) and click **Add New... -> Project**, importing your GitHub repository.
2. Configure Project Settings:
   - **Framework Preset:** `Vite`
   - **Root Directory:** `frontend`
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
3. Add Environment Variable:
   - `VITE_API_BASE_URL=https://your-backend-url.onrender.com` *(no trailing slash)*
4. Click **Deploy**.
5. Copy your production Vercel URL (e.g., `https://study-chatbot.vercel.app`) and add it to `ALLOWED_ORIGINS` in your Render/Railway backend environment variables, then redeploy/restart the backend so CORS permits requests from your live frontend.

---

## API Reference

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/health` | Service health check, vector store status, and active providers |
| `POST` | `/api/upload` | Multipart upload (`.pdf`, `.docx`, `.txt`, max 20MB), chunking & Chroma indexing |
| `GET` | `/api/documents` | List all uploaded documents and status metadata |
| `DELETE` | `/api/documents/{doc_id}` | Remove document vectors and metadata |
| `POST` | `/api/chat` | SSE streaming RAG Q&A with `{ question, doc_id, chat_history }` |
| `POST` | `/api/study-action` | Generate `summarize`, `short_qa`, `mcq`, or `eli5` study output |
