"""Application configuration loaded from environment variables."""

from functools import lru_cache
from pathlib import Path
from typing import List, Literal

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Centralized settings for the College Study Material Chatbot backend."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # App metadata
    app_name: str = "College Study Material Chatbot API"
    app_version: str = "1.0.0"
    environment: Literal["development", "production", "test"] = "development"
    log_level: str = "INFO"

    # Server & CORS
    host: str = "0.0.0.0"
    port: int = 8000
    allowed_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    # AI Provider configuration (easily swappable via .env)
    llm_provider: Literal["gemini", "openai", "groq"] = "gemini"
    embedding_provider: Literal["gemini", "openai"] = "gemini"

    # Google Gemini
    google_api_key: str = ""
    gemini_model: str = "gemini-2.0-flash"
    gemini_embedding_model: str = "gemini-embedding-001"

    # Optional OpenAI fallback
    openai_api_key: str = ""
    openai_model: str = "gpt-4o-mini"
    openai_embedding_model: str = "text-embedding-3-small"

    # Optional Groq fallback (LLM only; pair with Gemini or OpenAI embeddings)
    groq_api_key: str = ""
    groq_model: str = "llama-3.3-70b-versatile"

    # LLM tuning
    llm_temperature: float = Field(default=0.2, ge=0.0, le=1.0)
    max_output_tokens: int = Field(default=2048, ge=128, le=8192)

    # RAG & Chunking
    chunk_size: int = Field(default=1000, ge=200, le=4000)
    chunk_overlap: int = Field(default=200, ge=0, le=1000)
    retrieval_k: int = Field(default=6, ge=1, le=20)
    study_action_k: int = Field(default=14, ge=4, le=30)

    # Storage & Uploads
    vector_store_backend: Literal["chroma"] = "chroma"
    chroma_persist_dir: str = "./data/chroma_db"
    chroma_collection_name: str = "study_materials"
    metadata_file: str = "./data/documents_metadata.json"
    upload_temp_dir: str = "./data/tmp_uploads"
    max_file_size_mb: int = 20

    @property
    def max_file_size_bytes(self) -> int:
        return self.max_file_size_mb * 1024 * 1024

    @property
    def cors_origins(self) -> List[str]:
        origins = [o.strip() for o in self.allowed_origins.split(",") if o.strip()]
        return origins or ["http://localhost:5173"]

    def ensure_directories(self) -> None:
        """Ensure local persistence directories exist."""
        Path(self.chroma_persist_dir).mkdir(parents=True, exist_ok=True)
        Path(self.metadata_file).parent.mkdir(parents=True, exist_ok=True)
        Path(self.upload_temp_dir).mkdir(parents=True, exist_ok=True)


@lru_cache()
def get_settings() -> Settings:
    settings = Settings()
    settings.ensure_directories()
    return settings
