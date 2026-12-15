"""Centralized application configuration."""

from pathlib import Path
from typing import Literal, Self

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

from agent_core.domain.study import session_path
from agent_core.levels import Level

ThinkingEffort = bool | Literal["minimal", "low", "medium", "high", "xhigh", "max"]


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
    # Reasoning/thinking effort; True enables adaptive/provider-default thinking.
    thinking: ThinkingEffort = True
    # Optional fallback model specs tried in order on API/content-filter failures.
    fallback_models: list[str] = Field(default_factory=list)
    # Per-tool execution timeout in seconds.
    tool_timeout: float = Field(default=30.0, gt=0)
    # Opt-in OpenTelemetry/Logfire agent instrumentation (redacts message payloads).
    instrument: bool = False
    # Monty Code Mode execution bounds.
    code_mode_max_tool_calls: int = Field(default=20, ge=1, le=100)
    code_mode_duration_seconds: float = Field(default=15.0, gt=0, le=120)
    # Maximum characters retained per non-card tool return before truncation.
    tool_output_max_chars: int = Field(default=32_000, ge=1_000)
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
