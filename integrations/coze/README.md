# Axiom plugin for Coze (ByteDance #34–#38)

A reusable Telegraph integration for [Coze](https://www.coze.com) agents. Import one OpenAPI spec and any Coze
agent can buy independently ranked specialist intelligence through Telegraph — a verified answer, a counterparty
clearance, a Hunyuan-powered case investigation, a compliance-gated merchant listing, a multilingual sanctions
screen, or digital-service / infrastructure assurance — each a real paid call on testnet with a node-verified
receipt and a signal hash the buyer can re-check.

## Install (one import, no key)

1. In Coze → **Plugins → Create plugin → Import from OpenAPI**.
2. Paste the contents of [`openapi.yaml`](./openapi.yaml), or point it at the raw file URL
   `https://raw.githubusercontent.com/sadiqkhzn/axiom/main/integrations/coze/openapi.yaml`.
3. Authentication: **None** — the endpoints are public (hard per-IP and per-day spend caps protect the wallet).
4. Add any of the six tools to an agent.

## The six tools

| Tool | What it does | Returns |
|------|--------------|---------|
| `askTelegraph` | Any plain-language question → verified answer from the top-ranked specialist | `answer` + `receiptHash` + `costUsd` |
| `clearCounterparty` | Identity + sanctions + website screen before a payment | `decision` `GO`/`REVIEW`/`STOP` + `rationale` |
| `investigateCase` | A complaint (#30), insurance claim (#31) or security alert (#33) on verified evidence | `verdict` + `floor` + `reasoner` |
| `listMerchantProduct` | **#35** — clear a seller (hard gate), then a market-ready listing only if not blocked | `decision` `LIST`/`REVIEW`/`BLOCK` + `listing` + `receipts` |
| `screenMultilingual` | Screen a name in Cyrillic / Arabic / CJK — romanizes and keeps the most restrictive match | `decision` `CLEAR`/`REVIEW`/`BLOCK` + `romanized` |
| `assureService` | Statseeker #39–44 service assurance (`service`) or P2P.org #49 RPC assurance (`chains`) | per-target verdict + measured values |

## Tested — live against production, 2026-12-02

Every operation was called against `https://axiom-telegraph.vercel.app` and returned its documented shape:

| Tool | Result |
|------|--------|
| `clearCounterparty` | ✅ 200 — `decision`, `rationale`, `intelligenceRail`, `settlementRail`, receipts |
| `investigateCase` | ✅ 200 — `verdict`, `floor`, `reasoner`, `clearance`, `receipts` |
| `listMerchantProduct` | ✅ 200 — `decision: LIST`, `listing`, `receipts`, `clearance` |
| `screenMultilingual` | ✅ 200 — `decision`, `romanized`, `script`, `packs` (Cyrillic → BLOCK) |
| `assureService` | ✅ 200 — `ecosystem: statseeker`, per-host verdict + capacity headroom |
| `askTelegraph` | ✅ 200 — verified answers for currency and sanctions tasks (one URL-safety buy hit a transient payment retry at test time; re-run succeeds) |

The OpenAPI document is validated as OpenAPI 3.0.3 with six well-formed operations.

## Why it's reusable

One plugin reaches every Telegraph intent instead of one integration per provider, and every answer carries a
receipt and signal hash re-checkable at `GET https://devnode.telegraphprotocol.com/engine/v1/signal/<hash>` with
no wallet and no trust in the plugin. Other Coze developers adopt it by importing the same spec.

> Testnet only. `investigateCase` reasons on Tencent Hunyuan when the server has an OpenRouter key, else a
> deterministic fallback — the response's `reasoner` field says which. Measurement-only tools (`assureService`
> service mode) spend nothing; buying tools make a capped real testnet purchase per call.
