"""Standalone fictional purchasing system. Only the Python standard library."""

import json
import socketserver
import sqlite3
import sys
import threading
import time
from contextlib import closing
from pathlib import Path
from typing import Any, override

# Supplier, annual cost, owner, renewal date, days' notice.
SAMPLE = [
    ("Aster Hosting", 18400, "Asha", "2027-05-16", 30),
    ("Birch Logistics", 44600, None, "2027-04-19", 14),
    ("Cedar Supplies", 8400, "Alex", "2027-09-01", 60),
    ("Delta Telecom", 32800, "Bo", "2027-06-12", 60),
    ("Elm Analytics", 98000, "Rosa", "2027-05-30", 30),
    ("Finch Print", 5700, "Mei", "2027-05-28", 14),
    ("Grove Hosting", 12200, "Bo", "2027-04-25", 14),
    ("Harbour Travel", 27100, "Rosa", "2027-08-10", 30),
]


def initialize(path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(path)) as db, db:
        db.executescript("""
        CREATE TABLE IF NOT EXISTS contracts (
          id TEXT PRIMARY KEY, supplier TEXT, annual INTEGER, owner TEXT,
          renewal TEXT, notice INTEGER, version INTEGER DEFAULT 1);
        CREATE TABLE IF NOT EXISTS receipts (
          number INTEGER PRIMARY KEY, id TEXT, version INTEGER, UNIQUE(id, version));
        CREATE TABLE IF NOT EXISTS controls (
          id INTEGER PRIMARY KEY, fault TEXT, buyer INTEGER);
        INSERT OR IGNORE INTO controls VALUES (1, 'normal', 1);
        """)
        db.executemany(
            "INSERT OR IGNORE INTO contracts "
            "(id,supplier,annual,owner,renewal,notice) VALUES (?,?,?,?,?,?)",
            [(f"C{i:02}", *row) for i, row in enumerate(SAMPLE, 1)],
        )


def configure(db: sqlite3.Connection, req: dict[str, Any]) -> dict[str, Any]:
    mode = req["mode"]
    if mode == "reset":
        db.execute("UPDATE controls SET buyer=1,fault='normal'")
        db.execute("DELETE FROM receipts")
        db.executemany(
            "UPDATE contracts SET annual=?,version=version+1 WHERE id=?",
            [(row[1], f"C{i:02}") for i, row in enumerate(SAMPLE, 1)],
        )
    elif mode == "edit":
        db.execute(
            "UPDATE contracts SET annual=annual+500,version=version+1 WHERE id=?",
            (req["id"],),
        )
    elif mode in {"allow", "deny"}:
        db.execute("UPDATE controls SET buyer=?", (int(mode == "allow"),))
    elif mode in {"normal", "offline", "slow", "limit", "interrupt"}:
        db.execute("UPDATE controls SET fault=?", (mode,))
    else:
        return {"error": "Choose a supported exercise."}
    fault, buyer = db.execute("SELECT fault,buyer FROM controls").fetchone()
    return {"fault": fault, "buyer": buyer}


def lookup(db: sqlite3.Connection, req: dict[str, Any]) -> dict[str, Any]:
    query = req.get("query", "").lower().strip()
    offset = req.get("offset", 0)
    cursor = db.execute(
        """
        SELECT c.*,r.number FROM contracts c LEFT JOIN receipts r
        ON c.id=r.id AND c.version=r.version
        WHERE instr(lower(c.supplier || ' ' || c.id || ' ' || coalesce(c.owner,'')),?)
        ORDER BY c.id LIMIT 4 OFFSET ?""",
        (query, offset),
    )
    fields = [col[0] for col in cursor.description]
    rows = cursor.fetchall()
    return {
        "rows": [dict(zip(fields, row, strict=True)) for row in rows[:3]],
        "more": len(rows) > 3,
    }


def submit(db: sqlite3.Connection, req: dict[str, Any], fault: str) -> dict[str, Any]:
    results = {}
    for key, version in req["versions"].items():
        receipt = db.execute(
            "SELECT number FROM receipts WHERE id=? AND version=?", (key, version)
        ).fetchone()
        if receipt:
            results[key] = receipt[0]
        elif not db.execute(
            "SELECT 1 FROM contracts WHERE id=? AND version=?", (key, version)
        ).fetchone():
            results[key] = "changed"
        elif req["op"] == "check":
            results[key] = "unsent"
        else:
            results[key] = db.execute(
                "INSERT INTO receipts (id,version) VALUES (?,?)", (key, version)
            ).lastrowid
            if fault == "interrupt":
                # Commit one row, then drop the connection before returning a receipt.
                db.execute("UPDATE controls SET fault='normal'")
                return {"disconnect": True}
    return {"results": results}


def dispatch(db: sqlite3.Connection, req: dict[str, Any]) -> dict[str, Any]:
    op = req["op"]
    role = req["account"]
    if op == "control" and role == "trainer":
        return configure(db, req)
    fault, buyer = db.execute("SELECT fault,buyer FROM controls").fetchone()
    if fault == "offline":
        return {"error": "Purchasing is offline. Restore the service and try again."}
    if fault == "limit":
        db.execute("UPDATE controls SET fault='normal'")
        return {
            "error": "Purchasing is busy. Wait a moment and try again.",
            "code": 429,
        }
    if role in {"reader", "buyer"}:
        if op == "search":
            return lookup(db, req)
        if op == "check" or (op == "submit" and role == "buyer" and buyer):
            return submit(db, req, fault)
    return {"error": "Purchasing refused this account. Ask the buyer to check access."}


class Handler(socketserver.StreamRequestHandler):
    @override
    def handle(self) -> None:
        assert isinstance(self.server, Purchasing)
        try:
            self.connection.settimeout(3)
            req = json.loads(self.rfile.readline(65536))
            with closing(sqlite3.connect(self.server.path)) as db, db:
                db.execute("BEGIN IMMEDIATE")
                slow = db.execute("SELECT fault FROM controls").fetchone()[0] == "slow"
                response = dispatch(db, req)
            if slow and req["op"] == "search":
                time.sleep(0.8)
        except ValueError, TypeError, KeyError, AttributeError, sqlite3.Error:
            response = {"error": "Purchasing could not process this request."}
        if response.get("disconnect") is not True:
            self.wfile.write(json.dumps(response).encode() + b"\n")


class Purchasing(socketserver.ThreadingTCPServer):
    allow_reuse_address = True

    def __init__(self, path: Path, port: int):
        initialize(path)
        self.path = path
        super().__init__(("127.0.0.1", port), Handler)


def serve(path: Path, port: int) -> None:
    with Purchasing(path, port) as server:
        if not port:

            def stop_on_eof() -> None:
                sys.stdin.buffer.read()
                server.shutdown()

            threading.Thread(target=stop_on_eof, daemon=True).start()
        sys.stdout.write(f"{server.server_address[1]}\n")
        sys.stdout.flush()
        server.serve_forever(poll_interval=0.1)


if __name__ == "__main__":
    serve(Path(sys.argv[1]), int(sys.argv[2]))
