# Axiom

The verified answer layer for agents.

An axiom is a truth you build everything else on. That is the idea here. Axiom takes any plain-language question,
routes it to the best-ranked specialist on Telegraph, pays per call, and returns a cited answer with a receipt you
can verify against the network yourself. Every answer comes back proven, not guessed, with the provider that
produced it and the price paid.

Live demo: https://axiom-telegraph.vercel.app

If Axiom is useful to you, star the repo. It takes a second and it helps.

Most agents on Telegraph wire up one kind of intelligence: a supplier check, a token risk score, one data feed.
This one is the layer above that. You give it any task. It works out which intent the task belongs to, routes to
the number one ranked specialist for that intent, pays for the call, and returns the answer with its source and a
receipt. Other people's specialists and your own are both supply it can use. As the specialist market competes and
re-ranks, the answers improve on their own, with no code change.

## Why this beats a model answering on its own

Same question, two ways. The first is a frontier model answering from memory with specialists turned off. The
second is this agent buying the ranked specialist. Both runs are live and reproducible. Full detail is in
[docs/COMPARISON.md](docs/COMPARISON.md).

| Question | Model on its own | This agent with a specialist |
| --- | --- | --- |
| Is "Rosoboronexport" on the OFAC list? | "listed, added around 2014, check OFAC for the exact date" (no source) | "Listed. Matches JSC ROSOBORONEXPORT on the EU and US OFAC lists. Block." plus a verified receipt |
| What is the exact LEI of Citigold Corporation Limited? | "I cannot provide it without a lookup" | 529900C4YHWJ2XJ8A350, jurisdiction AU, status ACTIVE, plus a verified receipt |

The model answer is either a plausible guess or an honest refusal. Neither is something you can act on for a real
decision. The specialist answer names its source, carries a receipt, and can be rechecked by anyone at
`GET /engine/v1/signal/<hash>` with no wallet and no trust in us.

## How it works

```
plain task  ->  pick the intent  ->  pay the number one specialist for that intent  ->  answer + receipt + check
```

1. `src/direct.ts` classifies the task. When it maps to one of our own specialists (sanctions, legal identity,
   URL safety) it buys that answer **direct by miner id**, so the answer always comes from the miner we operate
   and does not depend on the live ranking — this path keeps working even when rank-routed agents stall. Any
   other task is a plain-language ask the node **routes to the number-one ranked specialist** for the intent it
   infers, so one integration reaches every intent on the network. Either way it returns the answer, the price,
   a receipt hash, a signal hash, and an independent verification of the purchase against the node's public record.
2. `src/route.mjs` runs the ranked route, and the no-specialist baseline used as the frontier control in the
   comparison.
3. `src/paysh.ts` reads the Solana payment contract used for settlement on Pay.sh. See [docs/SOLANA.md](docs/SOLANA.md).

Adding a new domain is one row in the specialist map in `direct.ts`. There is no new code per task.

## Run it

Requirements: Node 22.18 or newer.

```bash
npm install
cp .env.example .env     # then set EVM_PRIVATE_KEY to a burner key funded with testnet USDC

# our own specialists, bought direct by miner id
node src/direct.ts "Is 'Rosoboronexport' on the OFAC sanctions list?"
node src/direct.ts "Enrich the company Citigold Corporation Limited"

# anything else, routed to the number-one ranked specialist on the network
node src/direct.ts "convert 14,400 USD to CNY"
node src/direct.ts "is the TLS certificate on siemens.com valid"
node src/direct.ts "what is the US stock price of NVDA"

node src/route.mjs --baseline "What is the LEI of Citigold Corporation Limited?"   # the model-only control
node src/paysh.ts                                                                  # read the Solana charge contract
```

The wallet key is read from `.env` and is never logged. Payments are capped at 0.05 USD per call and 0.50 USD per
day, on testnet only.

## Agents built on this

Three commercial agents compose Axiom's verified answers into decisions with a money trail:

- **Counterparty clearance** ([docs/AGENT.md](docs/AGENT.md)) — buys legal identity, sanctions and website
  safety before a payment is released and returns GO / REVIEW / STOP with the full evidence pack, settling each
  spend on Solana via Pay.sh. `node src/agent.ts "Siemens AG" --order 250000 --website siemens.com`
- **Continuous enterprise intelligence** ([docs/MONITOR.md](docs/MONITOR.md)) — the same investigation on a
  schedule, raising an alert only when a counterparty's standing materially changes. `node src/monitor.ts`
- **Independent output verification** ([docs/VERIFY.md](docs/VERIFY.md)) — grades another agent's work:
  independently checks its claims against Telegraph and returns COMPLETE / INCORRECT / INCOMPLETE. `node src/verify.ts`

And a **native MCP integration** ([docs/MCP.md](docs/MCP.md)) exposes all of this as nine Model Context Protocol
tools — ask, clearance, verification, continuous watch, case investigation, treasury assurance, cross-chain
settlement, blockchain infrastructure assurance and multilingual screening — so any MCP agent (OpenClaw, Hermes,
Claude Desktop, Cursor, NVIDIA NeMo) gets Telegraph intelligence natively, with a receipt on every call.
`node src/mcp.ts` There is a drop-in **OpenClaw / Hermes skill** at
[skills/telegraph-axiom/SKILL.md](skills/telegraph-axiom/SKILL.md) that packages the core tools for continuous
autonomous intelligence under hard spend caps.

It can also purchase intelligence under a **Visa-authorised budget** ([docs/VISA.md](docs/VISA.md)): every buy is
attested with the Trusted Agent Protocol (RFC 9421 message signatures, or Visa's own `@visa/cli` when connected)
and capped to the authorised spend. `node src/visa.ts "Siemens AG" --budget 0.10`

And an **NVIDIA-powered specialist** ([docs/NVIDIA.md](docs/NVIDIA.md)) runs a small NIM/Nemotron model on the
routing task — 7/8 vs a 3/8 regex baseline at ~0.5s/call. Live: `POST /api/nvidia`. And the enterprise decision
reasoning runs on **Tencent Hunyuan** when a key is set ([docs/TENCENT.md](docs/TENCENT.md)), with a deterministic
fallback otherwise. `node src/nvidia.ts --benchmark` · `node src/assurance.ts`

It also runs as an **evaluator agent on Virtuals ACP** ([docs/ACP.md](docs/ACP.md)): under the Agent Commerce
Protocol's on-chain USDC escrow on Base Sepolia, Axiom clears the counterparty (sanctions, identity, website —
real paid Telegraph calls) and settles the escrow on the verdict — `complete()` releases, `reject()` holds, and a
spend over the authorised cap is held even for a clean counterparty. The chain binding is a viem wallet from the
burner key, so no hosted sandbox sign-in is in the path. `node src/acp.ts --selftest`

It also drops into **Coinbase AgentKit** as a spend-guard ([docs/AGENTKIT.md](docs/AGENTKIT.md)): a
`clear_before_spend` action screens the counterparty through Telegraph and returns ALLOW_SPEND only on a clean
GO within the authorised cap, so an AgentKit agent never transfers to an unscreened or sanctioned counterparty.
`node src/agentkit.ts --selftest`

And it gates **ByteDance ad creative** on verified intelligence ([docs/BYTEDANCE.md](docs/BYTEDANCE.md)): an
autonomous campaign clears the advertiser and landing URL on Telegraph first, then generates the creative (ad copy
+ Seedream image prompt + Seedance video storyboard) via ByteDance ModelArk/Doubao, with a creative-QA grade on
the way out. Clearance is a hard gate — a sanctioned advertiser gets a brand-safety hold and **no** creative. It
runs with no ByteDance key (deterministic from the verified intel) and upgrades to a live Doubao call when one is
set. `node src/bytedance.ts "Siemens AG" --url siemens.com`

Between them these cover, on one codebase and one integration: enterprise decision assurance, continuous
enterprise intelligence, and independent agent/commerce verification — each demonstrated with real paid calls
and node-verified receipts.

Any decision can also be **anchored on EAS** ([docs/ATTEST.md](docs/ATTEST.md)): `node src/agent.ts "Siemens AG"
--order 250000 --anchor` pins the counterparty, the verdict and the receipt hashes to the Ethereum Attestation
Service on Sepolia, publicly re-readable at `sepolia.easscan.org/attestation/view/<uid>` — so the decision, not
just the purchase, is verifiable on-chain by anyone.

And an **Alibaba-style Trade Assurance** flow ([docs/TRADE.md](docs/TRADE.md)) composes the same clearance with a
deterministic invoice reconciliation to gate escrow: a supplier payout RELEASES only on a cleared supplier with a
reconciling invoice, HOLDs a sanctioned supplier, and REVIEWs an invoice that does not add up. `node src/trade.ts`

And a **Solana pre-signature spend-guard** ([docs/SOLGUARD.md](docs/SOLGUARD.md)) inspects a token mint on-chain
for risky Token-2022 extensions (permanent delegate, transfer hook, transfer fee, non-transferable) and clears a
named payee on Telegraph, returning RELEASE / REVIEW / REJECT and failing closed before anything is signed.
`node src/solguard.ts --selftest`

More decisions on the same clearance core, each a live endpoint and a Model Context Protocol tool:

- **Hunyuan case investigation** (`src/investigate.ts`, `POST /api/investigate`) — resolves a customer complaint,
  insurance claim or security alert on verified evidence; Hunyuan decides, clamped so it can never clear a case the
  evidence blocks. `node src/investigate.ts complaint "Siemens AG" "double charged on invoice 4471"`
- **Stablecoin treasury assurance** (`src/treasury.ts`, `POST /api/treasury`) — screens each position's issuer and
  every custody address (OFAC digital-currency list) → HOLD / REVIEW / EXIT with at-risk exposure.
- **Cross-chain settlement** (`src/crosschain.ts`, `POST /api/crosschain`) — clears the payee and ranks the rails
  (Base / Monad / Ethereum Sepolia / Solana) → SETTLE / HOLD / REVIEW.
- **Merchant & product intelligence** (`src/merchant.ts`, `POST /api/merchant`) — clears the merchant (hard gate),
  then generates a market-ready listing with per-market access rules via ByteDance ModelArk.
- **Blockchain infrastructure assurance** (`src/rpc_assurance.ts`, `POST /api/rpc`) — probes multiple public RPCs
  per chain for chain identity, block freshness and hash consistency → OK / DEGRADED / INCONSISTENT / FAIL. No wallet.

Two correctness properties the clearance depends on:

- **Multilingual screening** (`src/multilingual.ts`, `POST /api/multilingual`) — a Latin-only sanctions screen
  false-clears a sanctioned entity typed in its own script. Axiom romanizes (Cyrillic, Arabic, Greek, Hebrew) and
  resolves CJK via a curated entity map, then screens every form and keeps the most restrictive — so
  `Рособоронэкспорт` and `杭州海康威视` are caught, not cleared. This is wired into the core clearance, so **every**
  agent above is language-safe, not just the dedicated endpoint.
- **Sanctions-screen reliability control** (`src/screen_control.ts`) — every continuous watch cycle self-verifies
  the screen against a known OFAC SDN *and* a known-clean company; if either fails, the run is marked unreliable and
  no CLEAR is trusted.

Live run records with real Monad settlement txs, a re-checkable node signal and an on-chain EAS attestation are in
[RESULTS.md](RESULTS.md). Offline unit tests: `npm test` (multilingual + OFAC address screening).

## Use it from your own code

A zero-dependency npm client ([sdk/](sdk/)) wraps the hosted endpoints — no API key:

```bash
npm install axiom-telegraph
```
```js
import { Axiom } from 'axiom-telegraph';
const ax = new Axiom();
const a = await ax.ask('Is Rosoboronexport on the OFAC sanctions list?');   // answer + receipt
const c = await ax.clear('Siemens AG', { website: 'siemens.com' });          // GO / REVIEW / STOP
```

Also a CLI: `npx axiom-telegraph ask "Is binance.com safe right now?"`.

## Settlement

Calls are paid per request over the x402 protocol. Today that runs in test USDC on Ethereum Sepolia, enforced by a
spend cap in `src/wallet.ts`. For Solana, Pay.sh settles the same per-call model in Solana USDC through its MPP
charge protocol. `src/paysh.ts` reads the live Pay.sh charge challenge, and the signed settlement runs through the
official `pay` command line tool. Steps are in [docs/SOLANA.md](docs/SOLANA.md).

Intelligence can also be **settled on Monad**: `POST /api/monad` is an x402-gated gateway that charges Circle USDC
on Monad testnet (`eip155:10143`) through the public Monad facilitator and returns a Telegraph answer with its
receipt, so any x402 client buys Telegraph intelligence settled on Monad without integrating Telegraph.
`src/monad.ts` is a ready buyer. See [docs/MONAD.md](docs/MONAD.md).

## What it does not do

- The ranked route depends on the network's live ranking. The direct-by-id path is the one the demo relies on,
  because it keeps working regardless of ranking state.
- A sanctions query with only a name returns a REVIEW result, not a BLOCK. The agent returns the qualified answer
  and never upgrades it to a certainty it cannot support.
- Solana settlement reads the real Pay.sh contract and runs through the official tool. There is no custom in-repo
  Solana signer yet.

## Layout

```
src/direct.ts      the agent: task in, ranked specialist answer with a receipt out
src/route.mjs      ranked route and the model-only baseline
src/paysh.ts       reads the Pay.sh Solana charge contract
src/telegraph.ts   the Telegraph buying client (discover, quote, pay over x402, keep the receipt, verify)
src/wallet.ts      the paying fetch that signs x402 payments from a burner key
docs/              comparison results, run output, and the Solana guide
```
