# blood-gate

A crash-safe harness for AI agent actions, written in [Blood](https://blood-lang.org). Early work: the rules, their checker and the browser demo are done; the durable log and MCP proxy are not built yet. It uses fake money only and is not a payment service.

`core/rules.blood` holds one function, `core.step`, that decides what may happen next to a refund. The checker explores that same function, the browser demo runs it, and the proxy will too.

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

The second command prints the verdict for the protected agent, then the shortest path to a double payment with each protection turned off.

A `Proved` result covers this model only: one refund and at most two failures. It does not yet cover a payment still in flight, a tool with no idempotency key and no lookup, or facts that change after approval.

## Run the demo

```sh
blood build web --target wasm32-unknown-unknown --emit cdylib --release -o web/gate.wasm
python3 -m http.server 8137 --bind 127.0.0.1 --directory web
```

Open <http://127.0.0.1:8137>. Two agents get the same refund while you kill the server, drop the bank's reply, approve late or trigger a retry storm. Below that, the bug map shows every situation the rules allow, up to a double payment, with the verdict and shortest path from the checker. The `web` folder needs only a static file host once `gate.wasm` is built.

The retry storm injects three failures. The checker explores at most two, so the storm is a demonstration and not part of the proof.

## Check the toolchain

```sh
blood run hello.main
mkdir -p build
blood build hello --target wasm32-unknown-unknown --emit cdylib --release -o build/hello.wasm
python3 -m http.server 8137 --bind 127.0.0.1
```

Open <http://127.0.0.1:8137/hello/>. It should say that Blood proved 2 situations.
