"""Modular LangChain RAG pipeline with ChromaDB vector-store abstraction."""

from __future__ import annotations

import json
import logging
import shutil
import threading
import uuid
from abc import ABC, abstractmethod
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, AsyncIterator, Dict, List, Literal, Optional, Sequence, Tuple

import chromadb
from chromadb.config import Settings as ChromaSettings
from langchain_chroma import Chroma
from langchain_community.document_loaders import Docx2txtLoader, PyPDFLoader, TextLoader
from langchain_core.documents import Document
from langchain_core.embeddings import Embeddings
from langchain_core.language_models.chat_models import BaseChatModel
from langchain_core.messages import AIMessage, BaseMessage, HumanMessage
from langchain_core.output_parsers import StrOutputParser
from langchain_core.vectorstores import VectorStoreRetriever
from langchain_text_splitters import RecursiveCharacterTextSplitter

from config import Settings, get_settings
from prompts import (
    CONTEXTUALIZE_QUESTION_PROMPT,
    QA_PROMPT,
    STUDY_ACTION_PROMPTS,
)

logger = logging.getLogger(__name__)


# ---------------------------------------------------------------------------
# Custom Exceptions for Clean Error Handling
# ---------------------------------------------------------------------------
class RAGPipelineError(Exception):
    """Base error for RAG pipeline failures."""

    def __init__(self, message: str, status_code: int = 500) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code


class MissingAPIKeyError(RAGPipelineError):
    """Raised when the configured LLM or embedding API key is missing."""

    def __init__(self, provider: str, env_var: str) -> None:
        super().__init__(
            f"Missing API key for '{provider}'. Please set {env_var} in your backend .env file.",
            status_code=503,
        )


class ProviderAuthError(RAGPipelineError):
    """Raised when the AI provider rejects the configured API key."""

    def __init__(self, detail: str) -> None:
        super().__init__(
            f"AI provider authentication failed: {detail}. Please verify your API key in .env.",
            status_code=401,
        )


class RateLimitExceededError(RAGPipelineError):
    """Raised when the AI provider returns a rate-limit or quota error."""

    def __init__(self, detail: str = "") -> None:
        msg = "AI provider rate limit or quota exceeded. Please wait a moment and try again."
        if detail:
            msg = f"{msg} ({detail})"
        super().__init__(msg, status_code=429)


class UnsupportedFileError(RAGPipelineError):
    """Raised for unsupported file extensions or oversized uploads."""

    def __init__(self, message: str, status_code: int = 400) -> None:
        super().__init__(message, status_code=status_code)


class CorruptedFileError(RAGPipelineError):
    """Raised when a PDF, DOCX, or TXT file cannot be parsed."""

    def __init__(self, filename: str, detail: str) -> None:
        super().__init__(
            f"Could not read '{filename}'. The file appears corrupted or invalid ({detail}).",
            status_code=422,
        )


class EmptyDocumentError(RAGPipelineError):
    """Raised when a document yields no extractable text (e.g., scanned PDF)."""

    def __init__(self, filename: str, is_pdf: bool = False) -> None:
        hint = (
            "This PDF appears to be scanned or image-only. Please upload a text-based PDF, DOCX, or TXT file."
            if is_pdf
            else "The uploaded file does not contain any readable text."
        )
        super().__init__(
            f"No extractable text found in '{filename}'. {hint}",
            status_code=422,
        )


class DocumentNotFoundError(RAGPipelineError):
    """Raised when a requested document ID does not exist."""

    def __init__(self, doc_id: str) -> None:
        super().__init__(f"Document '{doc_id}' was not found.", status_code=404)


# ---------------------------------------------------------------------------
# Provider Error Classification Helper
# ---------------------------------------------------------------------------
def classify_provider_exception(exc: Exception) -> RAGPipelineError:
    """Map provider SDK exceptions (Gemini, OpenAI, Groq) to friendly HTTP errors."""
    if isinstance(exc, RAGPipelineError):
        return exc

    msg = str(exc)
    lower = msg.lower()

    if any(
        token in lower
        for token in (
            "429",
            "rate limit",
            "ratelimit",
            "resourceexhausted",
            "resource_exhausted",
            "quota",
            "too many requests",
        )
    ):
        return RateLimitExceededError(msg[:200])

    if any(
        token in lower
        for token in (
            "401",
            "403",
            "api key not valid",
            "invalid api key",
            "invalid_api_key",
            "permission_denied",
            "authentication",
            "unauthorized",
        )
    ):
        return ProviderAuthError(msg[:200])

    return RAGPipelineError(f"AI service error: {msg[:300]}", status_code=502)


# ---------------------------------------------------------------------------
# LLM & Embedding Provider Factories (Swappable via .env)
# ---------------------------------------------------------------------------
def _is_placeholder_key(value: str) -> bool:
    stripped = (value or "").strip()
    return (
        not stripped
        or stripped.startswith("your_")
        or stripped.startswith("sk-your")
        or stripped == "changeme"
    )


def build_embeddings(settings: Settings) -> Embeddings:
    """Instantiate the configured LangChain Embeddings model."""
    provider = settings.embedding_provider

    if provider == "gemini":
        if _is_placeholder_key(settings.google_api_key):
            raise MissingAPIKeyError("gemini", "GOOGLE_API_KEY")
        from langchain_google_genai import GoogleGenerativeAIEmbeddings

        return GoogleGenerativeAIEmbeddings(
            model=settings.gemini_embedding_model,
            google_api_key=settings.google_api_key,
        )

    if provider == "openai":
        if _is_placeholder_key(settings.openai_api_key):
            raise MissingAPIKeyError("openai", "OPENAI_API_KEY")
        from langchain_openai import OpenAIEmbeddings

        return OpenAIEmbeddings(
            model=settings.openai_embedding_model,
            api_key=settings.openai_api_key,
        )

    raise RAGPipelineError(f"Unsupported embedding provider: {provider}", status_code=500)


def build_llm(settings: Settings) -> BaseChatModel:
    """Instantiate the configured LangChain Chat Model."""
    provider = settings.llm_provider

    if provider == "gemini":
        if _is_placeholder_key(settings.google_api_key):
            raise MissingAPIKeyError("gemini", "GOOGLE_API_KEY")
        from langchain_google_genai import ChatGoogleGenerativeAI

        return ChatGoogleGenerativeAI(
            model=settings.gemini_model,
            google_api_key=settings.google_api_key,
            temperature=settings.llm_temperature,
            max_output_tokens=settings.max_output_tokens,
        )

    if provider == "openai":
        if _is_placeholder_key(settings.openai_api_key):
            raise MissingAPIKeyError("openai", "OPENAI_API_KEY")
        from langchain_openai import ChatOpenAI

        return ChatOpenAI(
            model=settings.openai_model,
            api_key=settings.openai_api_key,
            temperature=settings.llm_temperature,
            max_tokens=settings.max_output_tokens,
        )

    if provider == "groq":
        if _is_placeholder_key(settings.groq_api_key):
            raise MissingAPIKeyError("groq", "GROQ_API_KEY")
        from langchain_groq import ChatGroq

        return ChatGroq(
            model=settings.groq_model,
            api_key=settings.groq_api_key,
            temperature=settings.llm_temperature,
            max_tokens=settings.max_output_tokens,
        )

    raise RAGPipelineError(f"Unsupported LLM provider: {provider}", status_code=500)


# ---------------------------------------------------------------------------
# Vector Store Abstraction (ChromaDB default; swappable for Pinecone/FAISS)
# ---------------------------------------------------------------------------
class BaseVectorStore(ABC):
    """Abstract interface so ChromaDB can be swapped for Pinecone or FAISS."""

    @abstractmethod
    def add_documents(self, documents: List[Document]) -> List[str]:
        """Embed and store document chunks."""

    @abstractmethod
    def delete_by_doc_id(self, doc_id: str) -> None:
        """Delete all vector chunks belonging to a document."""

    @abstractmethod
    def get_retriever(
        self, doc_id: Optional[str] = None, k: int = 6
    ) -> VectorStoreRetriever:
        """Return a LangChain retriever optionally filtered to a single document."""

    @abstractmethod
    def similarity_search(
        self, query: str, doc_id: Optional[str] = None, k: int = 6
    ) -> List[Document]:
        """Run similarity search with optional doc_id filter."""

    @abstractmethod
    def sample_chunks(
        self, doc_id: Optional[str] = None, limit: int = 14
    ) -> List[Document]:
        """Retrieve evenly-distributed chunks for whole-document study actions."""

    @abstractmethod
    def health_check(self) -> bool:
        """Verify vector store connectivity."""


class ChromaVectorStore(BaseVectorStore):
    """Persistent local ChromaDB vector store wrapped via LangChain."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._client = chromadb.PersistentClient(
            path=settings.chroma_persist_dir,
            settings=ChromaSettings(anonymized_telemetry=False),
        )
        self._collection_name = settings.chroma_collection_name
        self._store: Optional[Chroma] = None

    def _get_store(self) -> Chroma:
        """Lazily initialize LangChain Chroma so /health works even before API keys are set."""
        if self._store is None:
            embeddings = build_embeddings(self._settings)
            self._store = Chroma(
                client=self._client,
                collection_name=self._collection_name,
                embedding_function=embeddings,
            )
        return self._store

    def add_documents(self, documents: List[Document]) -> List[str]:
        store = self._get_store()
        ids = [str(uuid.uuid4()) for _ in documents]
        return store.add_documents(documents=documents, ids=ids)

    def delete_by_doc_id(self, doc_id: str) -> None:
        collection = self._client.get_or_create_collection(self._collection_name)
        collection.delete(where={"doc_id": doc_id})

    def get_retriever(
        self, doc_id: Optional[str] = None, k: int = 6
    ) -> VectorStoreRetriever:
        store = self._get_store()
        search_kwargs: Dict[str, Any] = {"k": k}
        if doc_id:
            search_kwargs["filter"] = {"doc_id": doc_id}
        return store.as_retriever(search_type="similarity", search_kwargs=search_kwargs)

    def similarity_search(
        self, query: str, doc_id: Optional[str] = None, k: int = 6
    ) -> List[Document]:
        store = self._get_store()
        filter_dict = {"doc_id": doc_id} if doc_id else None
        return store.similarity_search(query=query, k=k, filter=filter_dict)

    def sample_chunks(
        self, doc_id: Optional[str] = None, limit: int = 14
    ) -> List[Document]:
        """Pull evenly-spaced chunks across a document or session for summaries/quizzes."""
        collection = self._client.get_or_create_collection(self._collection_name)
        get_kwargs: Dict[str, Any] = {"include": ["documents", "metadatas"]}
        if doc_id:
            get_kwargs["where"] = {"doc_id": doc_id}
        result = collection.get(**get_kwargs)

        raw_docs = result.get("documents") or []
        raw_metas = result.get("metadatas") or []
        if not raw_docs:
            return []

        paired: List[Document] = []
        for text, meta in zip(raw_docs, raw_metas):
            if text and text.strip():
                paired.append(Document(page_content=text, metadata=meta or {}))

        # Sort deterministically by filename, page, and chunk_index
        paired.sort(
            key=lambda d: (
                str(d.metadata.get("filename", "")),
                int(d.metadata.get("page", 1)),
                int(d.metadata.get("chunk_index", 0)),
            )
        )

        if len(paired) <= limit:
            return paired

        # Evenly sample across the full length of the material
        step = len(paired) / limit
        indices = [min(int(i * step), len(paired) - 1) for i in range(limit)]
        seen = set()
        sampled: List[Document] = []
        for idx in indices:
            if idx not in seen:
                seen.add(idx)
                sampled.append(paired[idx])
        return sampled

    def health_check(self) -> bool:
        self._client.heartbeat()
        return True


def build_vector_store(settings: Settings) -> BaseVectorStore:
    """Factory returning the configured vector store implementation."""
    if settings.vector_store_backend == "chroma":
        return ChromaVectorStore(settings)
    raise RAGPipelineError(
        f"Unsupported vector store backend: {settings.vector_store_backend}",
        status_code=500,
    )


# ---------------------------------------------------------------------------
# Persistent Document Metadata Registry
# ---------------------------------------------------------------------------
class DocumentMetadataStore:
    """Thread-safe JSON persistence for uploaded document status and stats."""

    def __init__(self, metadata_path: str) -> None:
        self._path = Path(metadata_path)
        self._lock = threading.Lock()
        self._path.parent.mkdir(parents=True, exist_ok=True)
        if not self._path.exists():
            self._write_raw({})

    def _read_raw(self) -> Dict[str, Dict[str, Any]]:
        try:
            content = self._path.read_text(encoding="utf-8")
            data = json.loads(content) if content.strip() else {}
            return data if isinstance(data, dict) else {}
        except (OSError, json.JSONDecodeError):
            return {}

    def _write_raw(self, data: Dict[str, Dict[str, Any]]) -> None:
        tmp_path = self._path.with_suffix(".tmp")
        tmp_path.write_text(json.dumps(data, indent=2), encoding="utf-8")
        tmp_path.replace(self._path)

    def upsert(self, record: Dict[str, Any]) -> Dict[str, Any]:
        with self._lock:
            data = self._read_raw()
            data[record["doc_id"]] = record
            self._write_raw(data)
            return record

    def get(self, doc_id: str) -> Optional[Dict[str, Any]]:
        with self._lock:
            return self._read_raw().get(doc_id)

    def list_all(self) -> List[Dict[str, Any]]:
        with self._lock:
            records = list(self._read_raw().values())
        records.sort(key=lambda r: r.get("created_at", ""), reverse=True)
        return records

    def delete(self, doc_id: str) -> bool:
        with self._lock:
            data = self._read_raw()
            if doc_id not in data:
                return False
            del data[doc_id]
            self._write_raw(data)
            return True


# ---------------------------------------------------------------------------
# Document Loading & Chunking Helpers
# ---------------------------------------------------------------------------
ALLOWED_EXTENSIONS = {".pdf", ".docx", ".txt"}


def _load_documents_from_disk(file_path: Path, filename: str) -> Tuple[List[Document], int]:
    """Load PDF, DOCX, or TXT via LangChain document loaders and normalize page metadata."""
    ext = file_path.suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise UnsupportedFileError(
            f"Unsupported file type '{ext}'. Allowed formats: PDF, DOCX, TXT."
        )

    try:
        if ext == ".pdf":
            loader = PyPDFLoader(str(file_path))
            raw_docs = loader.load()
            page_count = max(len(raw_docs), 1)
            normalized: List[Document] = []
            for idx, doc in enumerate(raw_docs):
                text = (doc.page_content or "").strip()
                if not text:
                    continue
                # PyPDFLoader uses 0-based page numbers; convert to 1-based for display
                page_num = int(doc.metadata.get("page", idx)) + 1
                normalized.append(
                    Document(
                        page_content=text,
                        metadata={"filename": filename, "page": page_num},
                    )
                )
            if not normalized:
                raise EmptyDocumentError(filename, is_pdf=True)
            return normalized, page_count

        if ext == ".docx":
            loader = Docx2txtLoader(str(file_path))
            raw_docs = loader.load()
            full_text = "\n\n".join(
                (d.page_content or "").strip() for d in raw_docs if (d.page_content or "").strip()
            )
            if not full_text.strip():
                raise EmptyDocumentError(filename, is_pdf=False)
            return [
                Document(
                    page_content=full_text,
                    metadata={"filename": filename, "page": 1},
                )
            ], 1

        # .txt fallback across common encodings
        loaded_docs: List[Document] = []
        last_err: Optional[Exception] = None
        for encoding in ("utf-8", "utf-8-sig", "cp1252", "latin-1"):
            try:
                loader = TextLoader(str(file_path), encoding=encoding)
                loaded_docs = loader.load()
                break
            except UnicodeDecodeError as exc:
                last_err = exc
        if not loaded_docs and last_err is not None:
            raise CorruptedFileError(filename, "Unsupported text encoding") from last_err

        full_text = "\n\n".join(
            (d.page_content or "").strip() for d in loaded_docs if (d.page_content or "").strip()
        )
        if not full_text.strip():
            raise EmptyDocumentError(filename, is_pdf=False)
        return [
            Document(
                page_content=full_text,
                metadata={"filename": filename, "page": 1},
            )
        ], 1

    except RAGPipelineError:
        raise
    except Exception as exc:
        logger.exception("Failed parsing uploaded document %s", filename)
        raise CorruptedFileError(filename, str(exc)[:180]) from exc


def format_context_for_llm(docs: Sequence[Document]) -> str:
    """Format retrieved chunks with explicit filename and page headers for citation."""
    formatted_parts: List[str] = []
    for idx, doc in enumerate(docs, start=1):
        filename = doc.metadata.get("filename", "Unknown Document")
        page = doc.metadata.get("page", 1)
        content = doc.page_content.strip()
        formatted_parts.append(
            f"--- Excerpt {idx} [Source: {filename}, Page {page}] ---\n{content}"
        )
    return "\n\n".join(formatted_parts)


def extract_unique_sources(docs: Sequence[Document]) -> List[Dict[str, Any]]:
    """Build deduplicated source citation objects for the API and UI."""
    seen: set[Tuple[str, int]] = set()
    citations: List[Dict[str, Any]] = []
    for doc in docs:
        filename = str(doc.metadata.get("filename", "Unknown Document"))
        page = int(doc.metadata.get("page", 1))
        key = (filename, page)
        if key in seen:
            continue
        seen.add(key)
        snippet = " ".join(doc.page_content.strip().split())
        if len(snippet) > 220:
            snippet = snippet[:217].rstrip() + "..."
        citations.append(
            {
                "filename": filename,
                "page": page,
                "snippet": snippet,
            }
        )
    return citations


def _convert_history(chat_history: Sequence[Dict[str, str]]) -> List[BaseMessage]:
    """Convert raw role/content dicts into LangChain message objects (last 10 turns)."""
    messages: List[BaseMessage] = []
    for item in chat_history[-10:]:
        role = (item.get("role") or "").lower()
        content = (item.get("content") or "").strip()
        if not content:
            continue
        if role in ("user", "human"):
            messages.append(HumanMessage(content=content))
        elif role in ("assistant", "ai"):
            messages.append(AIMessage(content=content))
    return messages


# ---------------------------------------------------------------------------
# Main RAG Service Orchestrator
# ---------------------------------------------------------------------------
class StudyMaterialRAGService:
    """High-level coordinator for ingestion, deletion, streaming Q&A, and study actions."""

    def __init__(self, settings: Optional[Settings] = None) -> None:
        self.settings = settings or get_settings()
        self.vector_store = build_vector_store(self.settings)
        self.metadata_store = DocumentMetadataStore(self.settings.metadata_file)
        self.text_splitter = RecursiveCharacterTextSplitter(
            chunk_size=self.settings.chunk_size,
            chunk_overlap=self.settings.chunk_overlap,
            separators=["\n\n", "\n", ". ", "? ", "! ", " ", ""],
            length_function=len,
        )

    def ingest_file(
        self,
        raw_bytes: bytes,
        original_filename: str,
    ) -> Dict[str, Any]:
        """Validate, parse, chunk, embed, and index an uploaded study file."""
        safe_name = Path(original_filename or "document").name
        ext = Path(safe_name).suffix.lower()

        if ext not in ALLOWED_EXTENSIONS:
            raise UnsupportedFileError(
                f"Unsupported file type '{ext}'. Please upload PDF, DOCX, or TXT files."
            )

        if len(raw_bytes) == 0:
            raise EmptyDocumentError(safe_name, is_pdf=(ext == ".pdf"))

        if len(raw_bytes) > self.settings.max_file_size_bytes:
            raise UnsupportedFileError(
                f"'{safe_name}' exceeds the {self.settings.max_file_size_mb}MB file size limit.",
                status_code=413,
            )

        doc_id = str(uuid.uuid4())
        created_at = datetime.now(timezone.utc).isoformat()
        temp_dir = Path(self.settings.upload_temp_dir) / doc_id
        temp_dir.mkdir(parents=True, exist_ok=True)
        temp_file = temp_dir / safe_name

        # Record initial Processing state
        record = {
            "doc_id": doc_id,
            "filename": safe_name,
            "file_type": ext.lstrip("."),
            "file_size": len(raw_bytes),
            "page_count": 0,
            "chunk_count": 0,
            "status": "processing",
            "error_message": None,
            "created_at": created_at,
        }
        self.metadata_store.upsert(record)

        try:
            temp_file.write_bytes(raw_bytes)
            pages, page_count = _load_documents_from_disk(temp_file, safe_name)
            chunks = self.text_splitter.split_documents(pages)
            chunks = [c for c in chunks if c.page_content and c.page_content.strip()]

            if not chunks:
                raise EmptyDocumentError(safe_name, is_pdf=(ext == ".pdf"))

            for idx, chunk in enumerate(chunks):
                chunk.metadata["doc_id"] = doc_id
                chunk.metadata["filename"] = safe_name
                chunk.metadata["page"] = int(chunk.metadata.get("page", 1))
                chunk.metadata["chunk_index"] = idx

            self.vector_store.add_documents(chunks)

            record.update(
                {
                    "page_count": page_count,
                    "chunk_count": len(chunks),
                    "status": "ready",
                    "error_message": None,
                }
            )
            self.metadata_store.upsert(record)
            return record

        except Exception as exc:
            classified = classify_provider_exception(exc)
            # Clean up partial vectors if embedding failed partway
            try:
                self.vector_store.delete_by_doc_id(doc_id)
            except Exception:
                pass
            # Remove failed placeholder from persistent list so the user can retry cleanly,
            # while returning the exact error payload to the client.
            self.metadata_store.delete(doc_id)
            raise classified from exc
        finally:
            shutil.rmtree(temp_dir, ignore_errors=True)

    def list_documents(self) -> List[Dict[str, Any]]:
        return self.metadata_store.list_all()

    def delete_document(self, doc_id: str) -> None:
        existing = self.metadata_store.get(doc_id)
        if not existing:
            raise DocumentNotFoundError(doc_id)
        self.vector_store.delete_by_doc_id(doc_id)
        self.metadata_store.delete(doc_id)

    def _validate_doc_scope(self, doc_id: Optional[str]) -> Optional[Dict[str, Any]]:
        if not doc_id:
            return None
        doc = self.metadata_store.get(doc_id)
        if not doc:
            raise DocumentNotFoundError(doc_id)
        if doc.get("status") != "ready":
            raise RAGPipelineError(
                f"Document '{doc.get('filename')}' is not ready yet (status: {doc.get('status')}).",
                status_code=409,
            )
        return doc

    async def _contextualize_query(
        self,
        question: str,
        lc_history: List[BaseMessage],
        llm: BaseChatModel,
    ) -> str:
        if not lc_history:
            return question
        chain = CONTEXTUALIZE_QUESTION_PROMPT | llm | StrOutputParser()
        reformulated = await chain.ainvoke(
            {"input": question, "chat_history": lc_history}
        )
        return reformulated.strip() or question

    async def stream_chat(
        self,
        question: str,
        doc_id: Optional[str] = None,
        chat_history: Optional[List[Dict[str, str]]] = None,
    ) -> AsyncIterator[Tuple[str, Any]]:
        """Yield ('sources', [...]), ('token', str), ('done', None) or raise RAGPipelineError."""
        self._validate_doc_scope(doc_id)

        ready_docs = [d for d in self.list_documents() if d.get("status") == "ready"]
        if not ready_docs:
            yield ("sources", [])
            yield (
                "token",
                "You haven't uploaded any ready study materials yet. Please upload a PDF, DOCX, or TXT file in the sidebar so I can answer questions grounded in your notes.",
            )
            yield ("done", None)
            return

        llm = build_llm(self.settings)
        lc_history = _convert_history(chat_history or [])

        try:
            search_query = await self._contextualize_query(question, lc_history, llm)
            retriever = self.vector_store.get_retriever(
                doc_id=doc_id, k=self.settings.retrieval_k
            )
            retrieved_docs = await retriever.ainvoke(search_query)
        except Exception as exc:
            raise classify_provider_exception(exc) from exc

        if not retrieved_docs:
            yield ("sources", [])
            yield (
                "token",
                "I couldn't find enough information in your uploaded study materials to answer this question.",
            )
            yield ("done", None)
            return

        sources = extract_unique_sources(retrieved_docs)
        yield ("sources", sources)

        context_text = format_context_for_llm(retrieved_docs)
        qa_chain = QA_PROMPT | llm | StrOutputParser()

        try:
            async for chunk in qa_chain.astream(
                {
                    "context": context_text,
                    "chat_history": lc_history,
                    "input": question,
                }
            ):
                if chunk:
                    yield ("token", chunk)
        except Exception as exc:
            raise classify_provider_exception(exc) from exc

        yield ("done", None)

    async def run_study_action(
        self,
        action: Literal["summarize", "mcq", "short_qa", "eli5"],
        doc_id: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Generate structured summaries, MCQs, short-answer questions, or ELI5 notes."""
        target_doc = self._validate_doc_scope(doc_id)

        ready_docs = [d for d in self.list_documents() if d.get("status") == "ready"]
        if not ready_docs:
            raise RAGPipelineError(
                "Please upload at least one study document before running a study action.",
                status_code=400,
            )

        prompt = STUDY_ACTION_PROMPTS.get(action)
        if prompt is None:
            raise RAGPipelineError(f"Unknown study action: '{action}'.", status_code=400)

        chunks = self.vector_store.sample_chunks(
            doc_id=doc_id, limit=self.settings.study_action_k
        )
        if not chunks:
            raise RAGPipelineError(
                "No indexed content was found for the selected study scope.",
                status_code=404,
            )

        scope_label = (
            f"the document '{target_doc['filename']}'"
            if target_doc
            else f"the full study session ({len(ready_docs)} uploaded documents)"
        )

        llm = build_llm(self.settings)
        chain = prompt | llm | StrOutputParser()

        try:
            output = await chain.ainvoke(
                {
                    "scope_label": scope_label,
                    "context": format_context_for_llm(chunks),
                }
            )
        except Exception as exc:
            raise classify_provider_exception(exc) from exc

        return {
            "action": action,
            "doc_id": doc_id,
            "scope_label": scope_label,
            "content": output.strip(),
            "sources": extract_unique_sources(chunks),
        }

    def health(self) -> Dict[str, Any]:
        vector_ok = False
        try:
            vector_ok = self.vector_store.health_check()
        except Exception as exc:
            logger.warning("Vector store health check failed: %s", exc)

        return {
            "status": "ok" if vector_ok else "degraded",
            "vector_store": "connected" if vector_ok else "error",
            "llm_provider": self.settings.llm_provider,
            "embedding_provider": self.settings.embedding_provider,
            "document_count": len(self.list_documents()),
        }
