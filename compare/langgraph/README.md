# The same failures with LangGraph and blood-gate

An agent asks to refund an order, a person approves it, and something breaks. How often does the shop act?

langgraph 1.3.6, langgraph-checkpoint-sqlite 3.2.0, mcp 2.4.1, Python 3.12.16, Linux. Each case ran 5 times.

| What happens | LangGraph, plain | LangGraph, following its advice | blood-gate |
| --- | --- | --- | --- |
| Nothing goes wrong | right | right | right |
| The person says no | right | right | right |
| The agent is killed and restarts while it waits | right | right | right |
| The agent dies after the shop paid, before the answer arrives | **WRONG: done 2 times** | right | right |
| The shop pays, but its answer is lost | **WRONG: done 2 times** | right | right |
| The same with no retry policy, and the failed run is resumed | **WRONG: done 2 times** | right | right |
| A colleague refunds the order before the approval | **WRONG: done 2 times** | right | right |
| The agent asks for the same refund again in a new conversation | **WRONG: done 2 times** | right | right |
| The person approves again after it is done | right | right | right |
| Voucher (no key, no lookup): the agent dies after the shop sent it | **WRONG: done 2 times** | right, and asks a person to check | right, and asks a person to check |
| Voucher (no key, no lookup): the agent dies before the shop sent it | right | not done, and asks a person to check | not done, and asks a person to check |

The full steps of every run are in [results/raw.jsonl](results/raw.jsonl). "Right" means the shop acted exactly once, or not at all when the person said no.

## How to read this

**LangGraph does what its documentation says.** A node that did not finish runs again, and the documentation warns that a payment inside it can then happen twice: "Application code must make those effects idempotent" ([Retry boundaries and idempotency](https://docs.langchain.com/oss/python/langgraph/fault-tolerance#retry-boundaries-and-idempotency)). The plain agent ignores that warning. It shows what can happen if you add approval, saved state and retries and stop there, not a bug in LangGraph.

**Following the advice fixes every case.** The second agent makes its key from the order number, and [looks at the order again after the wait](https://docs.langchain.com/oss/python/langgraph/interrupts#side-effects-called-before-interrupt-must-be-idempotent). For the voucher, it treats a missing answer as unknown and asks a person. It acts the same number of times as blood-gate in every row.

**The difference is where the work sits.** With LangGraph you write these checks yourself for each tool. The voucher check in `graphs.py` is our own way of following the advice. LangGraph's documentation suggests an error handler or a separate worker for such tools. With blood-gate you describe each tool in a settings file, and a tool you did not describe waits for a person. The agent's code stays the same.

**Without a key or a lookup, no one can be right every time.** After a crash nobody can know whether the voucher went out. Sending it again is wrong if it did. Stopping to ask a person is needless if it did not. The last two rows show both.

**In one case the approval matters too.** When the agent asks again in a new conversation, the test's person approves the second request without noticing the first. blood-gate returns the saved result and does not ask. It does so for 10 minutes by default. What happens later is not tested here.

## What was compared

- **LangGraph, plain:** `interrupt()` for approval, SQLite checkpoints with `durability="sync"`, and `RetryPolicy()` with its default settings. LangGraph retries only if you ask for it. Without it, a lost answer makes the run fail after one refund, and resuming that run refunds again. One row tests this.
- **LangGraph, following its advice:** the same, plus a key made from saved state and a fresh lookup. The voucher tool has no retry policy. Before it is called, a saved task notes which process started it, so a resumed run knows that it does not know.
- **blood-gate:** an ordinary MCP client whose server command is `blood-gate`, with [gate.json](gate.json). That file tells it about the same key and lookup.

All three call the same fake shop from `shop/` through the official MCP client, and wait one second for an answer (blood-gate normally waits 30). "Dies" means the agent and everything it started are killed with SIGKILL. LangGraph then resumes the same thread, and the blood-gate agent makes the same call again. No language model is involved: the requests are fixed. The code is in [graphs.py](graphs.py), [gated.py](gated.py) and [compare.py](compare.py).

This covers one version of LangGraph on one computer. It does not compare speed, other databases, LangGraph's hosted server or anything else LangGraph does.

## Run it yourself

You need Linux, [uv](https://docs.astral.sh/uv/) and the setup from the [main README](../../README.md). From the root of the repository:

```sh
mkdir -p build
blood build gate --release -o build/blood-gate
blood build shop --release -o build/shop
uv venv --python 3.12 build/compare
uv pip install --python build/compare -r compare/langgraph/requirements.txt
build/compare/bin/python compare/langgraph/compare.py build/blood-gate build/shop build/results
```

It takes about a minute on 16 cores and prints the table above. Add a number at the end to change how often each case runs.
