# Axiom — live run records

Real paid runs on testnet, each answer carrying a node-verified receipt and signal hash anyone can re-check at
`GET https://devnode.telegraphprotocol.com/engine/v1/signal/<hash>` — no wallet, no trust in us. Recorded
2026-11-30 (UTC).

---

## 1. Recurring intelligence business (Monad #15 · Virtuals #56)

`src/business.ts` runs recurring customer jobs: for each it settles the customer payment in Circle USDC on **Monad
testnet** (`eip155:10143`, x402/EIP-3009), buys the answer from a Telegraph specialist, keeps the margin, and books
the job in a ledger. Real intelligence consumption and real on-chain settlement on every job.

**Ledger (one batch):** 3/3 jobs settled · revenue $0.06 · cost $0.03 · **operating margin $0.03 (50.0%)**.

**A settled job (on-chain evidence):**

| Field | Value |
|-------|-------|
| Job | "Is Rosoboronexport on the OFAC sanctions list?" |
| Answer | Listed — matches "JSC ROSOBORONEXPORT" on the EU consolidated list and the US OFAC list |
| Monad settlement tx | `0x0a2360daa2d4b33a8f112d0db61a46b435cb3135a1b259a247c0575b7632502a` (Monad testnet `eip155:10143`) |
| Telegraph receipt | `0xfc1bc89abab90501a0c217e87951365ed8b0621ab7fc1a38f4e32ec8b5e3a845` |
| Independently verified | ✅ true |
| Economics | revenue $0.02 − cost $0.01 = margin $0.01 |

> Settlement is best-effort and per-job; a transient settlement failure on one job is retried, never faked — the
> ledger only books jobs that actually settled.

**Verify it yourself, right now** — a paid answer from the same sanctions specialist (miner `731002`), whose
**signal resolves live on the public node**:

```
GET https://devnode.telegraphprotocol.com/engine/v1/signal/0x49bbbd9ee53a402eb15a1fc1078a7a57487ceeaccde5634b3ace6fe3e1ae32a6
→ 200 OK   (receipt 0x8136c7d34bb16a99806e1960cb05ba457ad41f93b36765f789c41095fff57a5b, verified)
```

Reproduce: `node src/business.ts` (or pass your own tasks: `node src/business.ts "task one" "task two"`).

---

## 2. Continuous enterprise intelligence (Tencent #02 · Autonomous watch #20/#21)

`src/monitor.ts` runs a standing watch over a set of counterparties. Each cycle re-screens every name through the
clearance engine (identity + sanctions + website, real paid calls with receipts), compares to the last cycle, and
**raises an alert only when something material changes** — state is persisted between cycles.

**Cycle 1 (baseline)** — 3 counterparties, 8 node-verified receipts:
- Siemens AG → `GO` · 3 receipts
- Hangzhou Hikvision Digital Technology → `REVIEW` · 2 receipts (possible OFAC name match, not certain)
- Rosoboronexport → `STOP` · 2 receipts (listed, EU + US OFAC)
- **Alerts: 2** — both counterparties enter the watch carrying risk.

**Cycle 2 (same inputs)** — identical screen:
- **No material change this cycle — nothing to escalate.**

That is the whole point: the watch pays for intelligence every cycle but only interrupts a human when the risk
picture actually changes. Reproduce: `node src/monitor.ts` (run it repeatedly to watch over time).

---

## 3. On-chain decision attestation (EAS · Ethereum Sepolia)

A clearance decision can be anchored on the **Ethereum Attestation Service** so the verdict itself is a public,
tamper-evident on-chain record — not just a log line. Live attestation of a **STOP** on a sanctioned counterparty:

| Field | Value |
|-------|-------|
| Decision | Rosoboronexport → **STOP** (listed, EU + US OFAC) on a $250k order |
| EAS attestation | [`sepolia.easscan.org/attestation/view/0x4777afe9…404cc9`](https://sepolia.easscan.org/attestation/view/0x4777afe9acb9e4c0401d8596764e3857db6873f80f7f40fce44e22bf39404cc9) |
| UID | `0x4777afe9acb9e4c0401d8596764e3857db6873f80f7f40fce44e22bf39404cc9` |
| On-chain tx | `0x16762a7d4acd566d402c23bbede3bb863e663fe3999764728bb4114dfe259aad` |
| Attester | `0x8d1a7ca01fC8Fa84000A7c7A1cF9e01f644A84B7` · revoked: false |

Confirmed on-chain via the EAS Sepolia GraphQL API. Reproduce: `node src/agent.ts "Rosoboronexport" --order 250000 --anchor`.

---

## 4. Multilingual screening — catching what a Latin-only screen clears (Tencent #32)

A sanctions screen that only matches Latin script **false-clears** a sanctioned entity typed in its native script.
Axiom romanizes the name first and screens every form, keeping the most restrictive result.

| Input (native script) | Latin-only screen | Axiom (romanize + entity map) |
|-----------------------|-------------------|-------------------------------|
| `Рособоронэкспорт` (Rosoboronexport, RU) | Clear ❌ | **BLOCK** ✅ (→ `Rosoboronexport`) |
| `Гарантекс` (Garantex, RU — OFAC SDN) | Clear ❌ | **BLOCK** ✅ (→ `Garantex`) |
| `杭州海康威视数字技术` (Hikvision, CN) | Clear ❌ | **REVIEW** ✅ (→ `Hangzhou Hikvision`, flagged not cleared) |
| `Лукойл` / `华为技术` (Lukoil / Huawei) | Clear | resolved to listed English entity before screening |

Scripts covered: Cyrillic, Arabic, Greek, Hebrew (transliterated) + CJK via a curated entity map (Hikvision, Huawei,
ZTE, SMIC, Lukoil, Rosneft, Sovcomflot, Gazprom, Sberbank, …). **This is wired into the core clearance**, so *every*
engine — `/api/investigate`, `/api/treasury`, `/api/crosschain`, `/api/merchant`, the watch — is language-safe, not
just `/api/multilingual`. Verified live: `POST /api/crosschain {"payee":"Рособоронэкспорт"}` → **HOLD** (counterparty STOP).

Reproduce: `node src/multilingual.ts "杭州海康威视数字技术"` or `POST /api/multilingual {"name":"Гарантекс"}`.

## 5. Sanctions-screen reliability control

Every continuous watch cycle self-verifies the screen against two controls before trusting any result:
a known OFAC SDN (**Garantex** — must be flagged) and a known-clean company (**Boliden AB** — must be cleared).
If either fails, the run is marked unreliable and no CLEAR is trusted. Verified passing: `node src/screen_control.ts`.

## Tests

`npm test` → **8/8 passing** (offline: multilingual romanization, OFAC address screening across chains, including
that the 2025-delisted Tornado router correctly reads clear). `node --test tests/*.test.ts`.

## How to verify any receipt

Every paid answer resolves on the public node with no wallet — use the **signal hash**:

```
GET https://devnode.telegraphprotocol.com/engine/v1/signal/<signal-hash>
```

Testnet only (Monad testnet, Ethereum/Base Sepolia, test USDC). No real money moves.
