langgraph 1.3.6, langgraph-checkpoint-sqlite 3.2.0, mcp 2.4.1, Python 3.12.16, Linux. Each case ran 5 times.

| What happens | LangGraph, plain | LangGraph, following its advice | Amberlight |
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
