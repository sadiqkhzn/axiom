# Visa-authorised intelligence purchasing

Visa use case #10 — an agent purchases specialist intelligence from Telegraph under an **authorised budget**, with
every purchase **attested by the Trusted Agent Protocol (TAP)**.

TAP is Visa's agent-identity layer, built on [RFC 9421 HTTP Message Signatures](https://www.rfc-editor.org/rfc/rfc9421).
It proves *which agent, under what authority* made a request — it does **not** move money; settlement of the
intelligence stays on Telegraph's x402 rail (test USDC). This module signs every purchase that way, enforces the
budget before each buy, and attaches a fresh idempotency key per purchase.

- **If Visa's `@visa/cli` is connected** on the machine (`visa connect`, owner-approved in the browser), it uses the
  real `visa-tool attest_http_request` for the attestation.
- **Otherwise** it produces the equivalent RFC 9421 Ed25519 signature itself (stable agent `keyid`), so the flow is
  real and verifiable with or without a Visa account. The agent key lives in `.visa-agent.json` (git-ignored).

The real-money `visa-tool pay` rail is never called.

## Run it

```bash
node src/visa.ts "Siemens AG" --budget 0.10        # clear a supplier within an authorised budget
node src/visa.ts "Rosoboronexport" --budget 0.05
```

## What it produces

```
Visa-authorised intelligence purchase — Rosoboronexport
Authority: TAP via RFC 9421 HTTP Message Signatures (TAP standard) · budget $0.10

  ✓ Legal identity — $0.01
      TAP rfc9421 keyid axiom-agent-5e66933ffbca9aa4 · sig sig1=:lfAaO30c…  · idem 5060e894
      Telegraph receipt 0x1729b8ea…
  ✓ Sanctions screen — $0.01
      TAP rfc9421 … · Telegraph receipt 0x5c3ad3bd… · node-verified
  ✓ Website safety — $0.01 …

Spent $0.03 of $0.10 authorised ($0.07 left).
Result: STOP — Rosoboronexport matched a sanctions list.
```

Each purchase carries both pieces of evidence the use case asks for: a **TAP authorisation** (the signature + the
agent's keyid + an idempotency key) and a **Telegraph intelligence receipt** (re-checkable at
`GET /engine/v1/signal/<hash>`). The agent completes the commercially valuable task — a go/stop decision on a
counterparty — by purchasing several independently-ranked intelligences within the budget it was authorised to spend.

## Verified autonomous procurement (#12)

`src/procure.ts` puts the authorisation to work end to end: investigate a merchant before paying, authorise the
payment under TAP only if it clears, and independently verify delivery afterwards.

```bash
node src/procure.ts                              # demo: one blocked merchant + one completed & verified
node src/procure.ts "Siemens AG" --order 250000
```

```
Verified autonomous procurement — Rosoboronexport · order $50,000
Outcome: BLOCKED_PRE_PROCUREMENT
   … Sanctions screen — Listed. Matches "JSC ROSOBORONEXPORT" on the EU and US OFAC lists. Block.
Payment of $50,000 to Rosoboronexport was BLOCKED before procurement — the investigation returned STOP.

Verified autonomous procurement — Siemens AG · order $250,000
Outcome: DELIVERED_AND_VERIFIED
  1) Pre-payment investigation → GO (registered LEI, clear, site safe)
  2) Authorised payment — TAP rfc9421 · keyid axiom-agent-… · idem 14620533
  3) Post-delivery verification → COMPLETE (delivered as the registered entity)
```

An unsuitable purchase is prevented, an appropriate one is completed under an authorised payment, and the
deliverable is independently assessed — each step backed by a Telegraph receipt.

## Autonomous paid commercial work (#11)

`src/commercial.ts` runs the agent as a paid service: it accepts due-diligence jobs at a fixed price, buys the
intelligence to complete each under a TAP authorisation, verifies the work, delivers the report, and books a P&L.

```bash
node src/commercial.ts --price 0.50
```

```
Autonomous paid commercial work — counterparty due-diligence service
  • Siemens AG: decision REVIEW, delivered COMPLETE   — revenue $0.50 − intelligence $0.02 = profit $0.48
  • Rosoboronexport: decision STOP, delivered INCORRECT — revenue $0.50 − intelligence $0.02 = profit $0.48
P&L over 2 jobs: revenue $1.00 · cost $0.04 · profit $0.96 (96.0% margin) — profitable
```

The economics are explicit: what the customer pays, what the intelligence costs, and whether the service runs at
a profit — each job authorised under TAP with its own idempotency key.

## Upgrading to the real Visa rail

Run `visa connect` (needs a Visa account; the owner approves in the browser). `src/visa.ts` then automatically uses
`visa-tool attest_http_request` for the TAP attestation instead of the local RFC 9421 signer — no code change. It
still never calls the real-money `pay` rail.
