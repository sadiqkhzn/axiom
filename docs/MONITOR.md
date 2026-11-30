# Continuous enterprise intelligence

An ongoing watch over a business's suppliers and counterparties. It is the clearance agent on a schedule:
each cycle re-investigates every name on the watch through Telegraph — legal identity, sanctions and website
safety, each a real paid call with a node-verified receipt and signal hash — reaches a GO / REVIEW / STOP
decision, and **raises an alert only when something material changes**: a counterparty newly carries risk, its
standing worsens, or it clears. Think of it as something a cloud platform could offer enterprise customers as a
standing intelligence service, rather than a one-off check.

It reuses the clearance engine in `src/agent.ts` exactly; there is nothing new to trust. State is persisted
between runs (`.watch-state.json`, git-ignored), so change is detected across cycles — a scheduler (cron, a
platform job) runs a cycle on an interval and only the changes surface.

## Run it

```bash
# one cycle over a default supplier watch
node src/monitor.ts

# one cycle over your own counterparties
node src/monitor.ts "Siemens AG" "Acme Trading Ltd"
```

Run it again to detect change. A counterparty that turns sanctioned or loses its active registration between
cycles moves (for example GO → STOP) and is escalated with the evidence; everything unchanged stays quiet.

## Example — first cycle establishes the baseline and flags standing risk

```
Continuous enterprise intelligence — 3 counterparties watched · cycle 2026-11-30T…
  ✓ Siemens AG: GO · 3 node-verified receipts
  ⚠️ Hangzhou Hikvision Digital Technology: REVIEW · 2 node-verified receipts
  ⛔ Rosoboronexport: STOP · 2 node-verified receipts

ALERTS (2) — escalate to a human:
  • [new-risk] Hangzhou Hikvision Digital Technology enters the watch at REVIEW — Sanctions screen:
    Possible match on the OFAC CMIC trade-restriction list. Review before acting.
  • [new-risk] Rosoboronexport enters the watch at STOP — Sanctions screen: Listed. Matches
    "JSC ROSOBORONEXPORT" on the EU and US OFAC lists. Block.
```

A second cycle with nothing changed reports `No material change this cycle — nothing to escalate.` Only a
real change raises a new alert, so the signal stays meaningful when the watch is large.

## Evidence

Every line is backed by the same Telegraph receipt and signal hash as a single clearance, re-checkable by
anyone at `GET /engine/v1/signal/<hash>`. Settlement is off by default for a monitor — it reads and alerts,
it does not move money.
