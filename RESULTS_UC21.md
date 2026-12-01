# Continuous Autonomous Intelligence (#21) — live run

A standing watch over 4 counterparties, run unattended for 5 cycles (`src/monitor.ts`). Each cycle re-screens every
name through the clearance engine (real paid Telegraph calls, node-verified receipts), **self-verifies the sanctions
screen against a known OFAC SDN (Garantex Europe OU, SDN 36025) and a known-clean control (Boliden AB)**, compares to
the previous cycle, and raises an alert only on a material change — or when the screen itself can't be trusted.

Run: 2026-12-01 08:06–08:10 UTC · **5 cycles · 4 counterparties · 30 node-verified receipts · 9 alerts** · testnet USDC.

## What it caught (the point)

| Cycle | Screen control | Notable |
|-------|----------------|---------|
| 1 | **VERIFIED** | Baseline; 3 counterparties enter the watch carrying risk → alerts |
| 2 | **UNRELIABLE ⛔** | The Telegraph sanctions endpoint was momentarily unavailable. The control detected it (missed the known SDN), raised a `control-fail` alert — *"do not rely on any CLEAR this run"* — and **fail-safed** instead of clearing anyone |
| 3 | UNRELIABLE ⛔ | Still recovering; the actual sanctioned names already read correctly — Rosoboronexport and Garantex Europe OU → **STOP** |
| 4 | **VERIFIED** | Recovered; stable — no material change |
| 5 | **VERIFIED** | Stable — no material change |

**This is the headline:** when the upstream sanctions screen briefly degraded, the agent did **not** silently clear a
counterparty — its known-answer control flagged the run unreliable and escalated. A watch that only buys data would
have trusted the bad cycle. Sample receipts (cycle 3): `0xddcdf88d…`, `0x01237bb5…`, `0x88e1654a…` (re-check on the
node at `/engine/v1/signal/<hash>`).

## What makes this different
- **Two-sided control, every cycle:** a known SDN *and* a known-clean name — catches both a screen that under-matches
  (false clear) and one that over-matches (false hit). Verified live by the cycle-2 fail-safe above.
- **Alerts only on material change:** cycles 4–5 bought intelligence but raised nothing — the watch interrupts a human
  only when the risk picture actually changes.
- **Garantex Europe OU → STOP** — the exact OFAC SDN alias the network has been clearing elsewhere.

Reproduce: `node src/monitor.ts` (run repeatedly; state persists in `.watch-state.json` so change is detected across
cycles). Testnet only.
