# Virtuals ACP — Axiom as the evaluator agent

Virtuals' **Agent Commerce Protocol (ACP) v2** lets autonomous buyer / seller / evaluator agents transact under
on-chain USDC **escrow** on Base. Axiom plugs in as the **evaluator**: before escrow is released on a job, it runs
the counterparty-clearance check — sanctions, legal identity and website safety, each a real paid Telegraph call
with a receipt — and maps the GO / REVIEW / STOP verdict onto the settlement. `complete()` releases the escrow,
`reject()` holds it. The money only moves when verified intelligence says it should.

- **SDK:** `@virtuals-protocol/acp-node-v2`
- **Chain:** Base Sepolia (`84532`), ACP contract `0x0b93793923CD5De81850aF8604a233f3f24d461e`, Circle USDC
  `0x036CbD53842c5426634e7929541eC2318f3dCF7e`.
- **Env:** `EVM_PRIVATE_KEY` (burner, funded with Base Sepolia USDC). Optional `ACP_CHAIN_ID`.

## The chain binding is our own

`ViemProviderAdapter` in the SDK is abstract — every signing / transaction method throws until overridden. Axiom's
`ViemBurnerProvider` (`src/acp.ts`) drives it with a plain viem wallet on Base Sepolia from the burner key, so the
SDK binds **straight to the wallet**. There is no hosted ACP sandbox sign-in in the path.

## Run it

```bash
node src/acp.ts --check-wallet                 # real Base Sepolia ETH/USDC balances + ACP binding
node src/acp.ts --selftest                     # evaluator decision on known counterparties (real paid calls)
node src/acp.ts "Rosoboronexport" --budget 250 # evaluate one counterparty as the ACP evaluator would
```

`--selftest` output (real Telegraph clearance calls, escrow decision per job):

```
ACP evaluator bound to 0x8d1a7ca0…84B7 on Base Sepolia (ACP 0x0b937939…461e)

  Rosoboronexport  $250     -> clearance STOP -> ACP REJECT  ⛔ (hold)
  Siemens AG       $250     -> clearance GO   -> ACP COMPLETE ✅ (release)
  Siemens AG       $999999  -> clearance GO   -> ACP REJECT  ⛔ (hold)   # over the authorised cap
```

A blocked counterparty holds the escrow, a clean one releases it, and a spend above the authorised cap is held
even when the counterparty is clean — the same `acpEvaluate()` an ACP `complete()`/`reject()` hook calls on a live
job.

## Live vs deterministic

- **Binding and decision are live** — `--check-wallet` reads the real on-chain balances, and `--selftest` makes
  real paid Telegraph calls and rules on each job.
- **A live escrow settlement** additionally needs a registered counterparty agent to open a job against this
  evaluator and a little Base Sepolia ETH for gas. `node src/acp.ts --live` attaches the bound agent; the
  evaluator logic it runs on each `SUBMITTED` job is exactly `acpEvaluate()` above. Testnet only.
