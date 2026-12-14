"""Typed records supplied to both workshop implementations."""

from datetime import date

from pydantic import BaseModel

TODAY = date(2027, 4, 1)


class Contract(BaseModel):
    id: str
    supplier: str
    annual: int
    owner: str | None
    renewal: date
    notice: int
    version: int
    number: int | None = None


class Finding(BaseModel):
    contract: Contract
    deadline: date
    due: bool
    exception: str | None
    evidence: str
