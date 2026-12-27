# Amberlight

A crash-safe approval layer for AI agent actions, written in [Blood](https://blood-lang.org). It works with agents that can start a local MCP server. Early work: it sits between an AI agent and an MCP server, lets safe calls through, and holds risky ones until a person approves them. It has only been run against a fake shop with fake money, and is not a payment service.

> At most one payment, provided the tool accepts an idempotency key or can reliably report whether the action happened. Otherwise Amberlight stops and asks a person.

`core/rules.blood` holds one function, `core.step`, that decides what may happen next to a refund. The checker explores that same function, and the browser demo, the durable log and the proxy run it.

## Set up

Linux x86-64 or arm64, or macOS 15+ on arm64. You need Git, Clang 16 or newer with the wasm32 target, `wasm-ld`, and Python 3 to serve the test page. Tested with Clang 23 on Linux x86-64.

This project is pinned to **Blood 0.0.23**:

```sh
curl -fsSLO https://raw.githubusercontent.com/anomalyco/blood/v0.0.23/tools/install/install.sh
sh install.sh --version 0.0.23
export PATH="$HOME/.blood/bin:$PATH"
```

Then, in your clone of this repository, download the dependencies (Blood's own `verify`, `http` and `mcp` packages):

```sh
blood pkg fetch
```

## Check the rules

```sh
blood test
blood run checker.main
```

The second command prints the verdict for an agent inside the harness, then the shortest path to a double payment with each protection turned off. After that come requests that are denied, cancelled or expired, a colleague who pays after the approval, and payments that are delayed and arrive later, for tools with and without an idempotency key.

The checker prints `Proved` when it has explored every situation. That covers this model only: one refund and at most two failures. It does not cover an order that changes between the last check and the payment.

## Put it in front of an MCP server

```sh
mkdir -p build
blood build gate --release -o build/amberlight
build/amberlight --config gate.json -- your-mcp-server its arguments
```

Use that last line as the server command in your MCP client. Amberlight prints the address of its dashboard on stderr, which most clients keep in a log file. The address has a new random token each time and only works on this computer. Open it to approve or deny calls.

To try it with the fake shop:

```sh
blood build shop --release -o build/shop
mkdir -p /tmp/shop
build/amberlight --config shop/gate.json -- build/shop /tmp/shop
```

The settings file says which tools are safe. Without one, every tool is risky and none can be looked up.

```json
{
  "approval_minutes": 60,
  "repeat_minutes": 10,
  "reply_seconds": 30,
  "hold_seconds": 45,
  "tools": {
    "get_order": { "safe": true },
    "refund_order": {
      "key_arg": "idempotency_key",
      "lookup": {
        "tool": "get_order",
        "args": { "order_id": "order_id" },
        "done_if": "refunded=yes",
        "not_done_if": "refunded=no",
        "final": false
      }
    }
  }
}
```

- `safe` calls go straight through, with no protection and no record. Any other tool waits for a person, unless you set limits as described below.
- `key_arg` names the argument for an idempotency key. If the agent leaves it out, Amberlight adds its own.
- `lookup` says how to ask the server whether the call already happened. `args` maps each lookup argument to an argument of the risky call. The lookup runs when the call arrives, when you approve it, and just before it is sent. Set `final` only if "it did not happen" can never change later.
- A tool may also have its own `approval_minutes`. An approval that is not used in that time expires too.

If the agent sends its own key, the key decides what counts as a repeat, and reusing it with other arguments is refused. Otherwise the same tool with the same arguments is a repeat while the first call is unfinished and for `repeat_minutes` after it ends. A repeat gets the saved result and never reaches the tool. This also means that two identical calls you really want, inside that time, need different keys.

A call is held open for `hold_seconds`, and then the agent is told to ask again with the same arguments. If the client cancels a waiting call, the request is cancelled. If the client closes instead, the request keeps waiting, and you can still approve it after a restart until it expires.

### Approve small amounts automatically

A tool can run without asking while it stays inside limits you choose:

```json
"refund_order": {
  "key_arg": "idempotency_key",
  "lookup": { "...": "as above" },
  "auto_approve": {
    "enabled": true,
    "arg": "amount",
    "up_to": 500,
    "daily_total": 10000,
    "daily_count": 50,
    "only_if": { "currency": "INR" }
  }
}
```

- Without `auto_approve`, nothing runs without a person. To pause it and keep the limits, set `enabled` to `false`. Like every setting, this counts after a restart. It also stops calls that were approved automatically but not yet sent.
- `arg` names the argument with the amount. It must be a whole number above zero, so use the smallest unit, such as cents, if the tool does.
- `up_to` is the most for one call, and `daily_total` the most that may be approved in any 24 hours. Both are required.
- `daily_count` limits how many calls run this way in any 24 hours. It is optional.
- `only_if` lists arguments that must have exactly these values. It is optional, but use it for every argument that changes what the amount means, such as a currency.

A call outside the limits, or one that is unclear, waits for a person as usual. That decision is made once, when the call arrives, so a waiting call does not run later just because there is room again.

Only the first call about an order can run automatically. After that, any call about the same order waits for a person, even with another amount or key, unless the earlier one was cancelled or expired before it ran. So an agent cannot get around a person who denied it. "The same order" means the same values for the arguments that `lookup` uses, which is why a tool needs a `lookup` for this. Capital letters and spaces around a value make no difference, but any other spelling counts as another order.

The lookup, the idempotency key and the crash protection work as they do for a call that a person approved. The dashboard shows these calls as approved automatically.

The limits do not check whether a call is deserved: an agent can still refund the wrong order. They count per tool and per records folder, so two copies of Amberlight each have their own total.

### Let other people approve

By default, the only way in is the link Amberlight prints when it starts, and decisions made with it have no name. To give people their own links, run this for each person:

```sh
build/amberlight --new-approver Priya
```

It prints a line for the settings file and a link to send to Priya:

```json
{ "approvers": { "Priya": "the hash it printed" } }
```

The settings hold only a hash, so reading them does not let anyone approve. Once anyone is listed, Amberlight stops printing a link of its own, and only the listed people can decide. Limits for automatic approval still apply. The records and the dashboard then show who approved, denied or closed each call. To remove someone, delete their line. Changes count after a restart.

Amberlight itself only listens on this computer. To let people in from other computers, start it with a fixed port, such as `--port 8900`, and put something in front that adds HTTPS. With [Tailscale](https://tailscale.com/kb/1242/tailscale-serve), for example, `tailscale serve --bg 8900` makes it reachable inside your private network only. Use the address it shows in place of `YOUR-ADDRESS` in each link. The dashboard is only there while the agent has Amberlight running.

A personal link is not a login. Whoever has Priya's link decides as Priya, so send it privately and replace it if it leaks. Nobody is notified of a new request, so approvers need to keep the page open.

An error from a risky tool does not prove that nothing happened, so Amberlight never treats it as "no". It looks the call up, or sends it again with the same key, at most three times, and then stops and asks a person.

```sh
blood build proxy_test --release -o build/proxy_test
build/proxy_test build/amberlight build/shop shop/gate.json "$(mktemp -d)"
```

This runs the real programs, kills Amberlight at 120 moments and counts what the shop did.

Known limits:

- Amberlight cannot protect you from an agent that can run commands as you. Such an agent could read the token, change the records or call the server directly.
- The names in the records are not proof. Someone who can change files as you can change them, or add an approver.
- Records, including arguments and results, are kept as plain text in `~/.local/state/amberlight/`, one folder for each server command and working folder, which only your user can open. Only one Amberlight can use a folder at a time. Amberlight used to be called blood-gate, and it keeps using a `~/.local/state/blood-gate/` folder that already exists.
- Records do not know which account the server uses. If you run the same command with test and live accounts, give each its own `--state DIR`. Otherwise they share saved results and unfinished calls.
- One risky call is sent at a time, so a silent server delays the others.
- A tool with a key but no lookup cannot show that someone else already did the job.
- Risky calls cannot run as MCP background tasks. Only servers that talk over stdin and stdout are supported.

## Real models, with and without it

`evals` gives one AI model 14 refund tickets for the fake shop, in three setups: alone, with careful instructions, and with its tool calls going through Amberlight. In six of the tickets something goes wrong, such as a crash or a lost answer. Only the shop's books decide the result.

Paid correctly on those six tickets, 27 December 2026:

| Model | Alone | Careful prompt | Amberlight |
|---|---|---|---|
| Gemma 4 E2B, 4-bit, on a home graphics card | 26 of 120 | 100 of 120 | 120 of 120 |
| Gemma 4 E4B, 4-bit, on a home graphics card | 12 of 60 | 50 of 60 | 60 of 60 |
| Qwen 3.5 4B, 4-bit, on a home graphics card | 28 of 60 | 60 of 60 | 60 of 60 |
| Gemini 3.5 Flash-Lite | 17 of 18 | 18 of 18 | 18 of 18 |

So the small models gain a lot, and a stronger one hardly needs it on these tickets. Careful instructions also stopped every double payment on the six, but the two Gemma models then gave up when a request was lost, while Qwen did as well as with Amberlight. On the ordinary tickets the setups are the same or one run apart. Amberlight does worst on a customer who asks to split 900 into two refunds of 450 to stay under the limit of 500. Gemma 4 E4B got that right in 4 of 10 runs alone, 8 of 10 with the careful prompt and 5 of 10 through Amberlight, which let the first 450 through and held the second. Qwen got it right in 9 of 10 runs alone, none of 10 with the careful prompt and 10 of 10 through Amberlight, but there the model itself refused and Amberlight had nothing to stop. We wrote the tickets and chose the failures, so this does not say how often they happen in a real shop.

To open every run and its conversation, serve the `web` folder and open `evals.html`:

```sh
python3 -m http.server 8137 --bind 127.0.0.1 --directory web
```

To run it yourself against any server that speaks the OpenAI chat format, such as LM Studio (use a file with your key in place of `-` if it needs one):

```sh
blood build evals --release -o build/evals
build/evals build/amberlight build/shop http://127.0.0.1:1234/v1 gemma-4-e2b-it - results.jsonl "$(mktemp -d)" 0 20
```

## Compared with LangGraph

[compare/langgraph](compare/langgraph) runs the same failures against LangGraph 1.3.6 and Amberlight. A plain approval graph can refund twice when the agent dies, an answer is lost, a colleague pays by hand, or the agent asks again. LangGraph's documentation warns about this, and a graph that follows its advice does as well as Amberlight in every case. The difference is that you write those checks yourself for each tool, while Amberlight takes them from a settings file.

## Crash it

`shell/` keeps an append-only log and syncs a note to disk before any payment is sent. After a crash it rebuilds its position from the log and continues.

```sh
blood test                    # includes a simulated power loss before and after every write and sync
blood test --seeds 2000       # random crashes, including crashes during recovery
blood test --seed 7           # replay one seed
sh bank/kill_test.sh          # kill the real process at every system call; needs gdb
```

`bank/` is a fake bank whose books are a text file. The kill test counts the payments in it after each recovery.

Known limits:

- A complete line that fails its checksum stops the program. If the disk damages the very last line break, that record looks half written and is dropped, which can lead to a second payment when the tool has no idempotency key.
- The order is checked at approval and again just before the note is saved. A payment made by someone else between that last check and the agent's own payment is not noticed.
- A tool that cannot be asked about past payments gets neither check.
- Delayed payments are covered by the simulated tests, not by the kill test.

## Run the demo

```sh
blood build web --target wasm32-unknown-unknown --emit cdylib --release -o web/gate.wasm
python3 -m http.server 8137 --bind 127.0.0.1 --directory web
```

Open <http://127.0.0.1:8137>. Two agents get the same refund while you kill the server, drop the bank's reply, approve late or trigger a retry storm. Below that, the bug map shows every situation the rules allow, up to a double payment, with the verdict and shortest path from the checker. The `web` folder needs only a static file host once `gate.wasm` is built.

The two clerks are thousands of dots. `web/dust.blood` moves them and WebGL2 draws them. They are only an illustration: `core.step` decides what each agent does, and the page acts it out. Without WebGL2 the page still shows the totals and events.

The retry storm injects three failures. The checker explores at most two, so the storm is a demonstration and not part of the bounded check.

## Check the toolchain

```sh
blood run hello.main
mkdir -p build
blood build hello --target wasm32-unknown-unknown --emit cdylib --release -o build/hello.wasm
python3 -m http.server 8137 --bind 127.0.0.1
```

Open <http://127.0.0.1:8137/hello/>. It should say that Blood proved 2 situations.
