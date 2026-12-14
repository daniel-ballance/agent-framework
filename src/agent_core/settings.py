"""Centralized application configuration."""

from pathlib import Path
from typing import Self

from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

from agent_core.domain.study import session_path
from agent_core.levels import Level


class Settings(BaseSettings):
    """Settings loaded from environment variables and `.env`."""

    model_config = SettingsConfigDict(
        env_prefix="AGENT_CORE_",
        env_file=".env",
        extra="ignore",
    )

    study: int | None = None
    debug: bool = False
    interrupt_after_save: bool = False
    model: str | None = "chatgpt:gpt-6.1-terra"
    # How much the agent may do, 0 to 3. See agent_core.levels.
    level: Level = Level.AGENT
    database: Path = Path(".agent-core/workspace.sqlite3")
    # Whether this process checks automations, and how often it looks.
    automations: bool = True
    automation_seconds: float = 2.0

    @model_validator(mode="after")
    def isolate_study(self) -> Self:
        if self.study is not None:
            self.database = session_path(self.study)
            self.model = "demo"
            self.automations = False
            self.interrupt_after_save = False
        return self

    @field_validator("model")
    @classmethod
    def allow_manual(cls, value: str | None) -> str | None:
        return value or None


def load_settings() -> Settings:
    """Load validated settings for the current environment."""
    return Settings()
