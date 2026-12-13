"""Centralized application configuration."""

from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Settings loaded from environment variables and `.env`."""

    model_config = SettingsConfigDict(
        env_prefix="AGENT_CORE_",
        env_file=".env",
        extra="ignore",
    )

    debug: bool = False
    model: str | None = None
    database: Path = Path(".agent-core/workspace.sqlite3")


def load_settings() -> Settings:
    """Load validated settings for the current environment."""
    return Settings()
