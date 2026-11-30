# Telegraph MCP server — native integration for any agent

A [Model Context Protocol](https://modelcontextprotocol.io) server that drops Telegraph intelligence into any
MCP client — **OpenClaw, Hermes**, Claude Desktop, Cursor, and others. Install it once and the agent can buy
specialist intelligence, clear a counterparty, verify another agent's work, and run a standing watch — each a
real paid Telegraph call with a node-verified receipt — **without integrating Telegraph itself**. This is the
reusable native integration behind the OpenClaw & Hermes use cases: install (#19), independent task verification
(#20), and continuous autonomous intelligence (#21).

## Tools

| Tool | What it does |
|---|---|
| `telegraph_ask` | Buy a verified answer to any plain-language question from the top-ranked specialist. |
| `telegraph_clearance` | Investigate a counterparty (identity + sanctions + website) → GO / REVIEW / STOP. |
| `telegraph_verify` | Independently grade another agent's claims → COMPLETE / INCORRECT / INCOMPLETE. |
| `telegraph_watch` | One cycle of a standing counterparty watch; call repeatedly to monitor over time. |

Every tool returns the answer with its Telegraph receipt + signal hash, re-checkable by anyone at
`GET /engine/v1/signal/<hash>`.

## Install

Add to your MCP client's config (Claude Desktop / Cursor / OpenClaw / Hermes):

```json
{
  "mcpServers": {
    "telegraph": {
      "command": "node",
      "args": ["/absolute/path/to/axiom/src/mcp.ts"],
      "env": { "EVM_PRIVATE_KEY": "0x<burner key funded with testnet USDC>" }
    }
  }
}
```

Requires Node 22.18+. The key pays per call in test USDC (capped at $0.05/call, $0.50/day in `src/direct.ts`);
use a burner funded from a testnet faucet, never a real-money key.

## Verify it

```bash
# list the tools over stdio
printf '%s\n' \
  '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"t","version":"1"}}}' \
  '{"jsonrpc":"2.0","method":"notifications/initialized"}' \
  '{"jsonrpc":"2.0","id":2,"method":"tools/list"}' | node src/mcp.ts
```

Returns `telegraph_ask`, `telegraph_clearance`, `telegraph_verify`, `telegraph_watch`. A live
`telegraph_ask` call returns a node-verified answer (confirmed end-to-end against miner `731002`).
