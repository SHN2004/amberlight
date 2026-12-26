# blood-gate

A crash-safe harness for AI agent actions, written in [Blood](https://blood-lang.org). Early work: the rules, their checker, the browser demo and the durable log are done; the MCP proxy is not built yet. It uses fake money only and is not a payment service.

> At most one payment, provided the tool accepts an idempotency key or can reliably report whether the action happened. Otherwise blood-gate stops and asks a person.

`core/rules.blood` holds one function, `core.step`, that decides what may happen next to a refund. The checker explores that same function, the browser demo and the durable log run it, and the proxy will too.

## Set up

Linux x86-64 or arm64, or macOS 15+ on arm64. You need Git, Clang 16 or newer with the wasm32 target, `wasm-ld`, and Python 3 to serve the test page. Tested with Clang 23 on Linux x86-64.

This project is pinned to **Blood 0.0.23**:

```sh
curl -fsSLO https://raw.githubusercontent.com/anomalyco/blood/v0.0.23/tools/install/install.sh
sh install.sh --version 0.0.23
export PATH="$HOME/.blood/bin:$PATH"
```

Then, in your clone of this repository, download the one dependency (Blood's own `verify` package):

```sh
blood pkg fetch
```

## Check the rules

```sh
blood test
blood run checker.main
```

The second command prints the verdict for an agent inside the harness, then the shortest path to a double payment with each protection turned off. After that come payments that are delayed and arrive later, for tools with and without an idempotency key.

The checker prints `Proved` when it has explored every situation. That covers this model only: one refund and at most two failures. It does not yet cover an order that changes between the last check and the payment, or a request that is denied, cancelled or expired.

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
