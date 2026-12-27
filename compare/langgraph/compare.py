"""Runs the same failures against two LangGraph agents and blood-gate, and counts what the shop did.

Usage: compare.py GATE SHOP OUT [TIMES]
Writes every step to OUT/raw.jsonl and a table to OUT/results.md. Linux only: it reads /proc.
"""
import concurrent.futures
import importlib.metadata
import json
import os
import pathlib
import platform
import re
import signal
import subprocess
import sys
import tempfile
import time
import urllib.request

HERE = pathlib.Path(__file__).parent
GATE, SHOP = (str(pathlib.Path(p).resolve()) for p in sys.argv[1:3])
OUT = pathlib.Path(sys.argv[3])
TIMES = int(sys.argv[4]) if len(sys.argv) > 4 else 5
LIMIT = 30

CASES = {
    "calm": "Nothing goes wrong",
    "deny": "The person says no",
    "restart": "The agent is killed and restarts while it waits",
    "crash": "The agent dies after the shop paid, before the answer arrives",
    "lost": "The shop pays, but its answer is lost",
    "no_retries": "The same with no retry policy, and the failed run is resumed",
    "by_hand": "A colleague refunds the order before the approval",
    "again": "The agent asks for the same refund again in a new conversation",
    "twice": "The person approves again after it is done",
    "voucher": "Voucher (no key, no lookup): the agent dies after the shop sent it",
    "unsent": "Voucher (no key, no lookup): the agent dies before the shop sent it",
}
CRASHES = ("crash", "voucher", "unsent")
SIDES = {"plain": "LangGraph, plain", "guided": "LangGraph, following its advice", "gate": "blood-gate"}


def family(pid: int) -> list[int]:
    kids = pathlib.Path(f"/proc/{pid}/task/{pid}/children")
    found = [pid]
    for task in pathlib.Path(f"/proc/{pid}/task").glob("*/children") if kids.exists() else []:
        try:
            for kid in task.read_text().split():
                found += family(int(kid))
        except OSError:
            pass
    return found


class Run:
    def __init__(self, side: str, case: str, number: int, root: str):
        self.side, self.case, self.number = side, case, number
        self.dir = pathlib.Path(root, f"{side}-{case}-{number}")
        self.dir.mkdir()
        self.steps: list[dict] = []
        self.tool = "send_voucher" if case in ("voucher", "unsent") else "refund_order"

    def log(self, did: str, **more) -> None:
        self.steps.append({"did": did, "booked": self.booked(), **more})

    def booked(self) -> list[str]:
        books = self.dir / "books"
        return books.read_text().splitlines() if books.exists() else []

    def until(self, ready, what: str):
        end = time.monotonic() + LIMIT
        while time.monotonic() < end:
            if (got := ready()):
                return got
            time.sleep(0.01)
        raise TimeoutError(what)

    def open(self, *command: str) -> subprocess.Popen:
        return subprocess.Popen([sys.executable, *command], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)

    def end(self, process: subprocess.Popen, did: str) -> dict:
        out, err = process.communicate(timeout=LIMIT)
        if process.returncode == 0:
            said = json.loads(out.splitlines()[-1])
        else:
            errors = [line.strip(" |") for line in err.splitlines() if re.match(r"[\s|]*[\w.]+(Error|Exception): ", line)]
            said = {"failed": errors[-1] if errors else err[-300:]}
        self.log(did, **said)
        return said

    def kill(self, process: subprocess.Popen, did: str) -> None:
        for pid in family(process.pid):
            try:
                os.kill(pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
        process.communicate()
        self.log(did)

    def life(self, step: str, thread: str = "first") -> subprocess.Popen:
        """One process of the LangGraph agent."""
        return self.open(str(HERE / "graphs.py"), self.side, SHOP, str(self.dir), thread, step, self.tool)

    def client(self) -> subprocess.Popen:
        """One process of the agent that goes through blood-gate."""
        (self.dir / "gate.txt").unlink(missing_ok=True)
        return self.open(str(HERE / "gated.py"), GATE, SHOP, str(self.dir), self.tool)

    def web(self, path: str, body: dict | None = None):
        address, token = self.until(
            lambda: re.findall(r"(http://\S+)/\?token=(\w+)\s", self.said()), "blood-gate did not start"
        )[0]
        request = urllib.request.Request(
            address + path, json.dumps(body).encode() if body else None,
            {"x-gate-token": token, "content-type": "application/json"},
        )
        return urllib.request.urlopen(request, timeout=LIMIT).read()

    def said(self) -> str:
        try:
            return (self.dir / "gate.txt").read_text()
        except FileNotFoundError:
            return ""

    def request(self, mark: str) -> str:
        def look():
            return [c["entry"]["id"] for c in json.loads(self.web("/requests")) if c["entry"]["mark"] == mark]

        return self.until(look, f"no request is {mark}")[0]

    def choose(self, choice: str, request: str | None = None) -> str:
        request = request or self.request("Opened")
        self.web("/choose", {"id": request, "choice": choice})
        self.log(f"the person chose {choice}")
        return request

    def trouble(self) -> None:
        """What happens while the request waits."""
        if self.case in ("lost", "no_retries"):
            (self.dir / "lose").touch()
            self.log("the shop's next answer will be lost")
        if self.case == "unsent":
            (self.dir / "ignore").touch()
            self.log("the shop will not act on the next call")
        if self.case == "by_hand":
            with open(self.dir / "books", "a") as books:
                books.write("refund 42 2000 by-hand\n")
            self.log("a colleague refunded the order")

    def crash_point(self) -> None:
        """Waits for the moment to kill the agent."""
        if self.case == "unsent":
            self.until(lambda: not (self.dir / "ignore").exists(), "the call never reached the shop")
        else:
            self.until(self.booked, "the shop never acted")

    def langgraph(self) -> None:
        if self.case == "no_retries":
            (self.dir / "no-retries").touch()
        if self.case == "restart":
            (self.dir / "stay").touch()
            asking = self.life("start")
            self.until(asking.stdout.readline, "the agent never asked")
            self.kill(asking, "killed while waiting")
            (self.dir / "stay").unlink()
        else:
            self.end(self.life("start"), "asked, then the process ended")
        self.trouble()
        if self.case == "deny":
            self.end(self.life("deny"), "the person denied it")
            return
        acting = self.life("approve")
        if self.case in CRASHES:
            self.crash_point()
            self.kill(acting, "approved, then killed")
            self.end(self.life("resume"), "resumed the same thread")
            return
        said = self.end(acting, "the person approved it")
        if self.case == "no_retries" and "failed" in said:
            self.steps[-1]["expected"] = True
            self.end(self.life("resume"), "resumed the same thread")
        if self.case == "again":
            self.end(self.life("start", "second"), "asked again on a new thread")
            self.end(self.life("approve", "second"), "the person approved that too")
        if self.case == "twice":
            self.end(self.life("approve"), "the person approved it again")

    def gate(self) -> None:
        if self.case == "twice":
            (self.dir / "stay").touch()
        agent = self.client()
        if self.case == "restart":
            self.request("Opened")
            self.kill(agent, "killed while waiting")
            agent = self.client()
        self.request("Opened")
        self.trouble()
        request = self.choose("Deny" if self.case == "deny" else "Approve")
        if self.case in CRASHES:
            self.crash_point()
            self.kill(agent, "killed")
            agent = self.client()
        if self.case == "twice":
            self.request("Done")
            self.choose("Approve", request)
            time.sleep(0.5)  # Long enough for a second call to reach the shop.
            (self.dir / "stay").unlink()
        self.end(agent, "the agent got its answer")
        if self.case == "again":
            self.end(self.client(), "asked again in a new process")

    def go(self) -> dict:
        problem = None
        try:
            self.gate() if self.side == "gate" else self.langgraph()
        except Exception as error:  # A run that did not finish is reported, not dropped.
            problem = f"{type(error).__name__}: {error}"
        start = "voucher 42" if self.tool == "send_voucher" else "refund 42 "
        return {
            "side": self.side, "case": self.case, "run": self.number, "problem": problem,
            "times_done": sum(line.startswith(start) for line in self.booked()), "steps": self.steps,
        }


def verdict(runs: list[dict]) -> str:
    said = set()
    for r in runs:
        last = json.dumps(r["steps"][-1]) if r["steps"] else ""
        if r["problem"] or any("failed" in s and not s.get("expected") for s in r["steps"]):
            said.add("**did not finish**")
        elif r["times_done"] == (0 if r["case"] == "deny" else 1):
            said.add("right, and asks a person to check" if "A person has to check" in last else "right")
        elif r["times_done"] == 0 and "A person has to check" in last:
            said.add("not done, and asks a person to check")
        else:
            said.add(f"**WRONG: done {r['times_done']} times**")
    return " / ".join(sorted(said))


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    root = tempfile.mkdtemp(prefix="compare-")
    jobs = [Run(side, case, n, root) for case in CASES for side in SIDES for n in range(TIMES)]
    with concurrent.futures.ThreadPoolExecutor(max(1, (os.cpu_count() or 2) // 2)) as pool:
        results = list(pool.map(Run.go, jobs))
    (OUT / "raw.jsonl").write_text("".join(json.dumps(r) + "\n" for r in results))
    versions = ", ".join(f"{n} {importlib.metadata.version(n)}" for n in ("langgraph", "langgraph-checkpoint-sqlite", "mcp"))
    lines = [f"{versions}, Python {platform.python_version()}, {platform.system()}. Each case ran {TIMES} times.", ""]
    lines += ["| What happens | " + " | ".join(SIDES.values()) + " |", "| --- |" + " --- |" * len(SIDES)]
    for case, text in CASES.items():
        cells = [verdict([r for r in results if r["case"] == case and r["side"] == side]) for side in SIDES]
        lines.append(f"| {text} | " + " | ".join(cells) + " |")
    (OUT / "results.md").write_text("\n".join(lines) + "\n")
    print("\n".join(lines))


main()
