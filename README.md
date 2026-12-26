# blood-gate

A crash-safe harness for AI agent actions, written in [Blood](https://blood-lang.org). Early work: the rules and their checker are done; the browser demo, durable log and MCP proxy are not built yet. It uses fake money only and is not a payment service.

`core/rules.blood` holds one function, `core.step`, that decides what may happen next to a refund. The checker explores that same function, and the demo and proxy will run it.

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

## Check the toolchain

```sh
blood run hello.main
mkdir -p build
blood build hello --target wasm32-unknown-unknown --emit cdylib --release -o build/hello.wasm
python3 -m http.server 8137 --bind 127.0.0.1
```

Open <http://127.0.0.1:8137/hello/>. It should say that Blood proved 2 situations.
