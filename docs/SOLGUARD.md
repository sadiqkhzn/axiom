# Solana pre-signature spend-guard

Before an agent signs a Solana transfer, inspect what it is about to touch and fail closed. Two independent
checks, in the Axiom pattern:

1. **Token-2022 mint inspection (from Solana itself).** Read the mint and flag the extensions that put a *holder*
   at risk: a **permanent delegate** (can move or burn your tokens from any account), a **transfer hook** (runs a
   program on every transfer and can block or redirect it), a **transfer fee** (silently shrinks the amount), a
   **non-transferable** or **default-frozen** mint. Deterministic, keyless, read-only.
2. **Payee screen.** If `to` is a **wallet address**, screen it directly against OFAC's digital-currency SDN set
   (EVM, Solana and Bitcoin addresses OFAC publishes) — a sanctioned destination is an immediate REJECT. If `to`
   is a **name**, clear it on Telegraph instead — legal identity + sanctions + site safety → GO / REVIEW / STOP,
   each with a receipt.

The verdict is **RELEASE / REVIEW / REJECT**, defaulting to REVIEW or REJECT whenever a check is uncertain or
alarming — never a blind RELEASE. It inspects and screens; it never signs or sends.

- **Env:** `SOLANA_RPC` (default mainnet-beta), `EVM_PRIVATE_KEY` (only when a named payee is screened).

## Run it

```bash
node src/solguard.ts --selftest                                  # USDC (clean) vs PYUSD (Token-2022 extensions)
node src/solguard.ts <mint> --to "Supplier Co" --website sup.com  # mint risk + payee clearance
```

Verified live:

```
USDC  EPjFWdd5…  [spl-token]            -> RELEASE   (no holder-risk extensions)
PYUSD 2b1kV6Dk…  [token-2022]           -> REVIEW    (permanentDelegate, transferHook, transferFeeConfig, mintAuthority active)
USDC  + payee Rosoboronexport           -> REJECT    (payee failed sanctions clearance)
USDC  + to 0x0330…e54a (OFAC SDN addr)  -> REJECT    (destination on the OFAC digital-currency SDN list)
```

`inspectMint(mint)` and `guardTransfer({ mint, to?, website? })` are exported. A legitimate Token-2022 token (PYUSD
carries a permanent delegate and transfer hook by design) returns REVIEW, not REJECT — the spender is told what
powers the mint has, rather than having a payment silently cleared.
