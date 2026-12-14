"""Centralized application configuration."""

from pathlib import Path

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

from agent_core.levels import Level


class Settings(BaseSettings):
    """Settings loaded from environment variables and `.env`."""

    model_config = SettingsConfigDict(
        env_prefix="AGENT_CORE_",
        env_file=".env",
        extra="ignore",
    )

    debug: bool = False
    interrupt_after_save: bool = False
    model: str | None = "chatgpt:gpt-6.1-terra"
    # How much the agent may do, 0 to 3. See agent_core.levels.
    level: Level = Level.AGENT
    database: Path = Path(".agent-core/workspace.sqlite3")
    # Whether this process checks automations, and how often it looks.
    automations: bool = True
    automation_seconds: float = 2.0

    @field_validator("model")
    @classmethod
    def allow_manual(cls, value: str | None) -> str | None:
        return value or None


def load_settings() -> Settings:
    """Load validated settings for the current environment."""
    return Settings()
