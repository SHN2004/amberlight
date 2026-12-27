"""The same request through Amberlight: an ordinary MCP client that calls one tool.

Usage: gated.py GATE SHOP DIR TOOL
While a file named `stay` is in DIR, the client stays connected after its call.
"""
import asyncio
import json
import pathlib
import sys

from mcp import Client
from mcp.client.stdio import StdioServerParameters, stdio_client

gate, shop, folder, tool = sys.argv[1:]
settings = str(pathlib.Path(__file__).with_name("gate.json"))
arguments = {"order_id": "42"} if tool == "send_voucher" else {"order_id": "42", "amount": 2000}


async def main() -> None:
    server = StdioServerParameters(
        command=gate, args=["--config", settings, "--state", f"{folder}/gate", "--", shop, folder, "300"]
    )
    with open(f"{folder}/gate.txt", "w") as said:
        async with Client(stdio_client(server, errlog=said)) as client:
            result = await client.call_tool(tool, arguments)
            while pathlib.Path(folder, "stay").exists():
                await asyncio.sleep(0.01)
    print(json.dumps({"outcome": " ".join(part.text for part in result.content)}))


asyncio.run(main())
