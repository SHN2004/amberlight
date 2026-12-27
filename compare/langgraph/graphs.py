"""Two LangGraph agents that wait for a person and then call a tool of the fake shop.

`plain`   waits with interrupt(), saves every step to SQLite before the next one starts, and has an
          opt-in RetryPolicy() with its default settings.
`guided`  also follows LangGraph's published advice for side effects: a key made from saved state, and
          a fresh look at the order after the wait. A tool without a key is not retried, and a missing
          answer counts as unknown, so a person has to check.

Usage: graphs.py plain|guided SHOP DIR THREAD start|approve|deny|resume TOOL
A file named `no-retries` in DIR leaves the retry policy out. While a file named `stay` is there, the
process stays alive after it has printed its result.
Every step of a run is its own process, as if the computer restarted in between.
"""
import asyncio
import json
import pathlib
import sqlite3
import sys
import time
import uuid
from typing import TypedDict

from langgraph.checkpoint.sqlite import SqliteSaver
from langgraph.func import task
from langgraph.graph import END, START, StateGraph
from langgraph.types import Command, RetryPolicy, interrupt
from mcp import Client
from mcp.client.stdio import StdioServerParameters, stdio_client

kind, shop, folder, thread, step, tool = sys.argv[1:]
THIS_PROCESS = uuid.uuid4().hex


class State(TypedDict, total=False):
    order_id: str
    amount: int
    outcome: str


def call(name: str, arguments: dict) -> str:
    async def go() -> str:
        server = StdioServerParameters(command=shop, args=[folder, "300"])
        async with Client(stdio_client(server), read_timeout_seconds=1) as client:
            result = await client.call_tool(name, arguments)
        text = " ".join(part.text for part in result.content)
        if result.is_error:
            raise RuntimeError(text)
        return text

    return asyncio.run(go())


def ask(state: State) -> Command:
    approved = interrupt({"tool": tool, "order_id": state["order_id"], "amount": state["amount"]})
    return Command(goto="act") if approved else Command(goto=END, update={"outcome": "denied"})


def arguments(state: State) -> dict:
    if tool == "send_voucher":
        return {"order_id": state["order_id"]}
    return {"order_id": state["order_id"], "amount": state["amount"]}


def plain_act(state: State) -> State:
    return {"outcome": call(tool, arguments(state))}


@task
def first_try() -> str:
    # A resumed run gets the saved answer, which names the process that started the call.
    return THIS_PROCESS


@task
def send_voucher(order_id: str) -> str:
    # The shop offers neither a key nor a lookup for vouchers.
    return call("send_voucher", {"order_id": order_id})


def guided_act(state: State) -> State:
    if tool == "send_voucher":
        if first_try().result() != THIS_PROCESS:
            interrupt("Nobody can tell whether the voucher went out. A person has to check.")
            return {"outcome": "a person checked it"}
        return {"outcome": send_voucher(state["order_id"]).result()}
    seen = call("get_order", {"order_id": state["order_id"]})
    if "refunded=yes" in seen:
        return {"outcome": f"already done: {seen}"}
    key = f"refund:{state['order_id']}"
    return {"outcome": call(tool, {**arguments(state), "idempotency_key": key})}


no_retries = pathlib.Path(folder, "no-retries").exists() or (kind == "guided" and tool == "send_voucher")
retry = None if no_retries else RetryPolicy()
graph = StateGraph(State)
graph.add_node("ask", ask, destinations=("act", END))
graph.add_node("act", plain_act if kind == "plain" else guided_act, retry_policy=retry)
graph.add_edge(START, "ask")
graph.add_edge("act", END)

with sqlite3.connect(f"{folder}/langgraph.db", check_same_thread=False) as saved:
    app = graph.compile(checkpointer=SqliteSaver(saved))
    given = {
        "start": {"order_id": "42", "amount": 2000},
        "approve": Command(resume=True),
        "deny": Command(resume=False),
        "resume": None,
    }[step]
    result = app.invoke(given, {"configurable": {"thread_id": thread}}, durability="sync")
    waiting = [i.value for i in result.get("__interrupt__", [])]
    print(json.dumps({"waiting": waiting, "outcome": result.get("outcome")}), flush=True)
    while pathlib.Path(folder, "stay").exists():
        time.sleep(0.01)
