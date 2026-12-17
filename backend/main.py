"""FastAPI application for the College Study Material Chatbot."""

from __future__ import annotations

import json
import logging
from contextlib import asynccontextmanager
from functools import lru_cache
from typing import Any, Dict, List, Literal, Optional

from fastapi import Depends, FastAPI, File, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from config import Settings, get_settings
from rag_pipeline import RAGPipelineError, StudyMaterialRAGService

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
)
logger = logging.getLogger(__name__)


@lru_cache()
def get_rag_service() -> StudyMaterialRAGService:
    return StudyMaterialRAGService(get_settings())


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings = get_settings()
    settings.ensure_directories()
    get_rag_service()
    logger.info(
        "Started %s (llm=%s, embeddings=%s)",
        settings.app_name,
        settings.llm_provider,
        settings.embedding_provider,
    )
    yield


settings = get_settings()

app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    description="RAG-powered study assistant for college notes (PDF, DOCX, TXT).",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------------------------------------------------------------------------
# Global Exception Handler for RAGPipelineError
# ---------------------------------------------------------------------------
@app.exception_handler(RAGPipelineError)
async def rag_pipeline_exception_handler(_request: Request, exc: RAGPipelineError):
    return JSONResponse(
        status_code=exc.status_code,
        content={"detail": exc.message},
    )


# ---------------------------------------------------------------------------
# Pydantic Schemas
# ---------------------------------------------------------------------------
class ChatMessageInput(BaseModel):
    role: Literal["user", "assistant", "human", "ai"]
    content: str = Field(..., min_length=1, max_length=12000)


class ChatRequest(BaseModel):
    question: str = Field(..., min_length=1, max_length=4000)
    doc_id: Optional[str] = Field(default=None)
    chat_history: List[ChatMessageInput] = Field(default_factory=list)


class StudyActionRequest(BaseModel):
    doc_id: Optional[str] = Field(default=None)
    action: Literal["summarize", "mcq", "short_qa", "eli5"]


class SourceCitation(BaseModel):
    filename: str
    page: int
    snippet: str


class DocumentRecord(BaseModel):
    doc_id: str
    filename: str
    file_type: str
    file_size: int
    page_count: int
    chunk_count: int
    status: Literal["processing", "ready", "error"]
    error_message: Optional[str] = None
    created_at: str


class UploadResponse(BaseModel):
    documents: List[DocumentRecord]
    errors: List[Dict[str, str]] = Field(default_factory=list)


class StudyActionResponse(BaseModel):
    action: Literal["summarize", "mcq", "short_qa", "eli5"]
    doc_id: Optional[str] = None
    scope_label: str
    content: str
    sources: List[SourceCitation] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------
@app.get("/health", tags=["Monitoring"])
async def health_check(
    rag_service: StudyMaterialRAGService = Depends(get_rag_service),
) -> Dict[str, Any]:
    """Deployment health check endpoint."""
    return rag_service.health()


@app.post("/api/upload", response_model=UploadResponse, tags=["Documents"])
async def upload_documents(
    files: Optional[List[UploadFile]] = File(default=None),
    file: Optional[UploadFile] = File(default=None),
    rag_service: StudyMaterialRAGService = Depends(get_rag_service),
) -> UploadResponse:
    """Upload one or more PDF, DOCX, or TXT files and index them into ChromaDB."""
    incoming: List[UploadFile] = []
    if files:
        incoming.extend(files)
    if file:
        incoming.append(file)

    if not incoming:
        raise HTTPException(
            status_code=400,
            detail="No files were provided. Attach one or more PDF, DOCX, or TXT files.",
        )

    uploaded_records: List[DocumentRecord] = []
    errors: List[Dict[str, str]] = []

    for upload in incoming:
        filename = upload.filename or "unnamed_document"
        try:
            raw_bytes = await upload.read()
            record = await run_in_threadpool(
                rag_service.ingest_file,
                raw_bytes,
                filename,
            )
            uploaded_records.append(DocumentRecord(**record))
        except RAGPipelineError as exc:
            # For single-file uploads, surface the exact HTTP error code & message directly
            if len(incoming) == 1:
                raise
            errors.append({"filename": filename, "error": exc.message})
        except Exception as exc:
            logger.exception("Unexpected upload failure for %s", filename)
            if len(incoming) == 1:
                raise HTTPException(
                    status_code=500,
                    detail=f"Unexpected error processing '{filename}': {str(exc)[:200]}",
                )
            errors.append({"filename": filename, "error": str(exc)[:200]})
        finally:
            await upload.close()

    if not uploaded_records and errors:
        raise HTTPException(status_code=422, detail=errors[0]["error"])

    return UploadResponse(documents=uploaded_records, errors=errors)


@app.get("/api/documents", response_model=List[DocumentRecord], tags=["Documents"])
async def list_documents(
    rag_service: StudyMaterialRAGService = Depends(get_rag_service),
) -> List[DocumentRecord]:
    """List all indexed documents and their metadata."""
    return [DocumentRecord(**doc) for doc in rag_service.list_documents()]


@app.delete("/api/documents/{doc_id}", tags=["Documents"])
async def delete_document(
    doc_id: str,
    rag_service: StudyMaterialRAGService = Depends(get_rag_service),
) -> Dict[str, str]:
    """Delete a document's vectors from ChromaDB and remove its metadata."""
    await run_in_threadpool(rag_service.delete_document, doc_id)
    return {"status": "deleted", "doc_id": doc_id}


def _sse_event(event_name: str, payload: Dict[str, Any]) -> str:
    return f"event: {event_name}\ndata: {json.dumps(payload)}\n\n"


@app.post("/api/chat", tags=["Chat"])
async def chat_stream(
    payload: ChatRequest,
    rag_service: StudyMaterialRAGService = Depends(get_rag_service),
) -> StreamingResponse:
    """Stream a grounded RAG answer and source citations using Server-Sent Events (SSE)."""
    question = payload.question.strip()
    if not question:
        raise HTTPException(status_code=400, detail="Question cannot be empty.")

    history = [msg.model_dump() for msg in payload.chat_history]

    async def event_generator():
        sources_cache: List[Dict[str, Any]] = []
        try:
            async for kind, data in rag_service.stream_chat(
                question=question,
                doc_id=payload.doc_id or None,
                chat_history=history,
            ):
                if kind == "sources":
                    sources_cache = data
                    yield _sse_event("sources", {"sources": sources_cache})
                elif kind == "token":
                    yield _sse_event("token", {"content": data})
                elif kind == "done":
                    yield _sse_event("done", {"sources": sources_cache, "done": True})
        except RAGPipelineError as exc:
            yield _sse_event(
                "error",
                {"error": exc.message, "status_code": exc.status_code},
            )
        except Exception as exc:
            logger.exception("Unhandled streaming error")
            yield _sse_event(
                "error",
                {"error": f"Streaming error: {str(exc)[:250]}", "status_code": 500},
            )

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@app.post("/api/study-action", response_model=StudyActionResponse, tags=["Study Actions"])
async def study_action(
    payload: StudyActionRequest,
    rag_service: StudyMaterialRAGService = Depends(get_rag_service),
) -> StudyActionResponse:
    """Run one-click study actions (summarize, mcq, short_qa, eli5)."""
    result = await rag_service.run_study_action(
        action=payload.action,
        doc_id=payload.doc_id or None,
    )
    return StudyActionResponse(**result)


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(
        "main:app",
        host=settings.host,
        port=settings.port,
        reload=(settings.environment == "development"),
    )
