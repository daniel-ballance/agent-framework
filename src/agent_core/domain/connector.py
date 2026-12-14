"""Boundary to a loopback purchasing service. No imports from its implementation."""

import atexit
import json
import os
import socket
import subprocess
import sys
import threading
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel, Field, TypeAdapter, ValidationError

from agent_core.domain.contracts import Contract

_children: dict[Path, tuple[subprocess.Popen[str], int]] = {}
_lock = threading.Lock()


def stop_service(path: Path) -> None:
    with _lock:
        if child := _children.pop(path, None):
            process, _ = child
            assert process.stdin
            process.stdin.close()
            process.wait(timeout=5)


def endpoint(path: Path) -> int:
    if (configured := os.getenv("AGENT_CORE_CONTRACTS_PORT")) is not None:
        return int(configured)
    with _lock:
        child = _children.get(path)
        if child and child[0].poll() is None:
            return child[1]
        process = subprocess.Popen(
            [
                sys.executable,
                "-m",
                "agent_core.domain.contract_service",
                str(path.with_name(path.name + ".purchasing")),
                "0",
            ],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            text=True,
        )
        assert process.stdout
        line = process.stdout.readline()
        process.stdout.close()
        if not line.strip().isdigit():
            raise ValueError("Purchasing could not start. Check the practice database.")
        port = int(line)
        _children[path] = (process, port)
        atexit.register(stop_service, path)
        return port


class Page(BaseModel):
    rows: list[Contract] = Field(max_length=3)
    more: bool


type Result = int | Literal["changed", "unsent"]


class Refused(ValueError):
    """The service explicitly refused the call before any write."""


class Connector:
    def __init__(self, path: Path):
        self.path = path

    def rpc(self, account: str, op: str, **args: Any) -> dict[str, Any]:
        payload = json.dumps(dict(account=account, op=op, **args))
        try:
            with socket.create_connection(
                ("127.0.0.1", endpoint(self.path)), timeout=2
            ) as sock:
                sock.sendall(payload.encode() + b"\n")
                with sock.makefile("rb") as stream:
                    response = json.loads(stream.readline(65536))
        except (OSError, ValueError) as exc:
            raise ValueError(
                "Purchasing didn't reply. Check receipts before sending again."
            ) from exc
        if not isinstance(response, dict):
            raise ValueError("Purchasing returned an unreadable reply.")
        if "error" in response:
            raise Refused(str(response["error"]))
        return response

    def search(self, query: str = "", offset: int = 0) -> Page:
        try:
            return Page.model_validate(
                self.rpc("reader", "search", query=query, offset=offset)
            )
        except ValidationError as exc:
            raise ValueError("Purchasing returned an unreadable contract.") from exc

    def lookup(self, key: str) -> Contract:
        for row in self.search(key).rows:
            if row.id == key:
                return row
        raise ValueError("This contract is unavailable. Refresh the list.")

    def decisions(self, versions: dict[str, int], *, send: bool) -> dict[str, Result]:
        data = self.rpc(
            "buyer" if send else "reader",
            "submit" if send else "check",
            versions=versions,
        )
        results = TypeAdapter(dict[str, Result]).validate_python(data.get("results"))
        if results.keys() != versions.keys():
            raise ValueError("Missing receipts. Check before sending again.")
        return results
