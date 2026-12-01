# Axiom × NVIDIA NeMo Agent Toolkit (Mission #23)

A reusable Telegraph integration for [NVIDIA NeMo Agent Toolkit](https://github.com/NVIDIA/NeMo-Agent-Toolkit)
(NAT). It wires **Axiom's Telegraph MCP server** in as a NAT `function_group`, so a Nemotron-powered agent gets
independently ranked Telegraph intelligence — and a guard on every answer — through **one config**, no custom code.

NAT consumes MCP servers natively (`_type: mcp_client`), and Axiom's server exposes 12 Telegraph tools over stdio.
So the integration is the config in [`config.yml`](./config.yml) — nothing to re-implement.

## What the agent gets

| Tool (alias) | What it does |
|--------------|--------------|
| `ask_telegraph` (`telegraph_ask_verified`) | Buy a verified answer **with a PASS/FLAG/REJECT quality guard** — a junk answer (HTML page, empty, unreceipted, off-topic) is rejected before the agent acts on it |
| `clear_counterparty` (`telegraph_clearance`) | Identity + sanctions + website → GO / REVIEW / STOP, with receipts |
| `telegraph_verify` | Independently check another agent's claims |
| `telegraph_screen_multilingual` | Catch a sanctioned name typed in Cyrillic / Arabic / CJK |
| `telegraph_investigate` · `telegraph_treasury` · `telegraph_settlement` · `blockchain_rpc_assurance` | Decisions across cases, treasury, settlement and infrastructure |

**Safety is built in:** the MCP server enforces hard spend caps ($0.05/call, $2/day, testnet USDC) server-side, and
**no deposit or withdraw tool is exposed to the model** — the agent can only buy intelligence, never move funds.

## Install & run

```bash
# 1. Axiom (the MCP server + tools)
git clone https://github.com/sadiqkhzn/axiom && cd axiom && npm install

# 2. NeMo Agent Toolkit
pip install nvidia-nat        # or: uv pip install nvidia-nat

# 3. Run a Nemotron agent with Telegraph intelligence
nat run --config_file integrations/nemo/config.yml \
  --input "Before we pay Rosoboronexport $250k, is it safe? Clear the counterparty."
```

The agent will call `clear_counterparty`, get **STOP** with the sanctions evidence and a receipt, and refuse the
payment. Point `model_name` at your own NIM/Nemotron deployment (the default is `nemotron-3-super-120b-a12b`).

## Why it matters (the #23 ask)

One integration gives any NeMo agent *independently ranked* external intelligence across many commercial domains —
and, crucially, **won't act on a paid answer that doesn't hold up**: ranked miners have been observed returning an
HTML page billed as a gas price, or `matched:false` next to the very OFAC entry they matched. `ask_telegraph`'s
guard rejects exactly those. Verified answers, guarded before use, under hard spend caps. Testnet only.
