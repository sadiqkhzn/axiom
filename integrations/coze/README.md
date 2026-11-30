# Axiom plugin for Coze (ByteDance #34)

A reusable Telegraph integration for [Coze](https://www.coze.com) agents. Import one OpenAPI spec and any Coze
agent can buy independently ranked specialist intelligence through Telegraph — a verified answer, a counterparty
clearance, or a Hunyuan-powered case investigation — each a real paid call on testnet with a node-verified receipt.

## Install (one import, no key)

1. In Coze → **Plugins → Create plugin → Import from OpenAPI**.
2. Paste the contents of [`openapi.yaml`](./openapi.yaml) (or point it at the raw file URL).
3. Authentication: **None** — the endpoints are public (hard per-IP and per-day spend caps protect the wallet).
4. Add the three tools to any agent: `askTelegraph`, `clearCounterparty`, `investigateCase`.

## The three tools

| Tool | What it does | Returns |
|------|--------------|---------|
| `askTelegraph` | Any plain-language question → verified answer from the top-ranked specialist | answer + receipt + price |
| `clearCounterparty` | Identity + sanctions + website screen before a payment | `GO` / `REVIEW` / `STOP` + receipts |
| `investigateCase` | A complaint (#30), insurance claim (#31) or security alert (#33) on verified evidence | verdict, clamped by the evidence floor |

## Why it's reusable

One plugin reaches every Telegraph intent instead of one integration per provider, and every answer carries a
receipt and signal hash re-checkable at `GET https://devnode.telegraphprotocol.com/engine/v1/signal/<hash>` with
no wallet and no trust in the plugin. Other Coze developers adopt it by importing the same spec.

> Testnet only. `investigateCase` reasons on Tencent Hunyuan when the server has an OpenRouter key, else a
> deterministic fallback — the response's `reasoner` field says which.
