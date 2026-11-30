# Independent output verification

The clearance agent makes a decision; this verifies someone else's. Given another agent's task and the claims
it submitted, it independently checks each consequential claim against Telegraph intelligence — each a real paid
call with a node-verified receipt and signal hash — flags any claim that is contradicted or cannot be supported,
notes any required check the agent skipped, and returns **COMPLETE / INCORRECT / INCOMPLETE** with the evidence.

It is the reusable verification capability behind two use cases: deciding whether an enterprise agent did its job
correctly and completely, and deciding whether a purchased agent-commerce job was actually fulfilled before the
work is accepted.

## Run it

```bash
node src/verify.ts   # the three-case demo
```

## What it tells apart

```
Independent verification — Agent cleared "Siemens AG" for a $250k payment
Verdict: COMPLETE ✅
✓ identity · Siemens AG    claimed: registered active entity · independently: W38RGI023J3WT1HWRP32 (confirmed)
✓ sanctions · Siemens AG   claimed: not on any sanctions list · independently: clear (confirmed)

Independent verification — Agent cleared "Rosoboronexport" as safe to pay
Verdict: INCORRECT ⛔
⛔ sanctions · Rosoboronexport  claimed: clear · independently: sanctioned (contradicted)

Independent verification — Agent approved a payment on an identity check alone
Verdict: INCOMPLETE ⚠️
✓ identity · Siemens AG   (confirmed)
⚠️ required sanctions check not present in the submission
```

- **INCORRECT** when a consequential claim is contradicted by the independent check (the agent said "clear",
  the OFAC/EU lists say "sanctioned").
- **INCOMPLETE** when a required check is missing, or a claim can't be independently supported.
- **COMPLETE** only when every consequential claim is independently confirmed, each with a receipt.

Every line is backed by the same Telegraph receipt + signal hash as any other Axiom answer, re-checkable at
`GET /engine/v1/signal/<hash>`. The verifier buys only the intelligence it needs to check the claims, and
reports what it spent.
