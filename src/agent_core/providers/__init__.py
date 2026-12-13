"""Backend-only subscription selection. Native Pydantic AI names pass through."""

from pydantic_ai.exceptions import UserError
from pydantic_ai.models import Model

from agent_core.providers.cli import PROGRAMS, SubscriptionModel


def resolve_model(spec: str) -> Model | str:
    """Keep subscription routes separate from metered API provider names."""
    prefix, separator, name = spec.partition(":")
    if prefix not in PROGRAMS and prefix != "chatgpt":
        return spec
    if not separator or not name.strip() or name.startswith("-"):
        raise UserError(f"Expected {prefix}:<model>")
    if prefix == "chatgpt":
        return f"openai-codex:{name}"
    return SubscriptionModel(prefix, name)
