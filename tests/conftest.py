"""Make the suite opt out of model requests, including subscription adapters."""

from collections.abc import Iterator

import pytest
from pydantic_ai.models import override_allow_model_requests


@pytest.fixture(autouse=True)
def offline_models() -> Iterator[None]:
    with override_allow_model_requests(False):
        yield
