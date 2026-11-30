# Alibaba-style Trade Assurance

A buyer funds escrow against a purchase order; the funds release to the supplier only when **two independent
checks** pass:

1. **Supplier clearance** — legal identity + sanctions + site safety on Telegraph (each a paid call with a
   receipt) → GO / REVIEW / STOP.
2. **Invoice reconciliation** — a deterministic arithmetic check that every line total (`quantity × unitPrice`),
   the subtotal, and the grand total (`subtotal + tax + shipping`) add up to the cent.

The escrow action follows from both: **RELEASE** only on a cleared supplier with a reconciling invoice; **HOLD**
on a sanctioned/failed supplier; **REVIEW** on a clean supplier whose invoice does not add up (the arithmetic, not
the counterparty, is the problem). The verdict can be anchored on EAS (`--anchor`) so the trade decision is
publicly re-readable on-chain.

- **Env:** `EVM_PRIVATE_KEY` (Telegraph x402; plus Sepolia gas with `--anchor`). Testnet only.

## Run it

```bash
node src/trade.ts            # demo: clean, arithmetic-mismatch, sanctioned supplier
node src/trade.ts --anchor   # same, and anchor each verdict on EAS
```

Verified with real clearance calls:

```
Siemens AG       PO $48000  -> clearance GO,   invoice reconciles -> escrow RELEASE
Siemens AG       PO $48000  -> clearance GO,   invoice MISMATCH   -> escrow REVIEW   (20x1800 = 36000, not 40000)
Rosoboronexport  PO $48000  -> clearance STOP, invoice reconciles -> escrow HOLD
```

`tradeAssurance(deal, { anchor })` and `reconcile(invoice)` are exported for use in an escrow workflow — the same
clearance that powers counterparty screening, now gating supplier payouts.
