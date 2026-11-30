# Coinbase AgentKit spend-guard

A Coinbase AgentKit agent can send ERC-20 and native transfers from its wallet. Axiom adds a custom AgentKit
action, **`clear_before_spend`**, that the agent calls first: it screens the counterparty through Telegraph
(legal identity + sanctions + optional website safety, each a real paid call with a receipt), composes a
GO / REVIEW / STOP verdict, and returns **ALLOW_SPEND** only on a clean GO within an authorised cap. Gate the
transfer on that verdict and capital never leaves on an unscreened or sanctioned counterparty.

- **Env:** `EVM_PRIVATE_KEY` (burner, for the Telegraph x402 payments). Caps enforced in `src/wallet.ts`.
- A destination wallet address is also screened against OFAC's digital-currency SDN set (EVM/Solana/Bitcoin) — a sanctioned `to` is an immediate block.
- **SDK:** `@coinbase/agentkit` (`customActionProvider`), loaded lazily so the core guard runs without it.

## Run it

```bash
node src/agentkit.ts --selftest              # clean vs blocked counterparty, plus the cap
node src/agentkit.ts "Rosoboronexport" --usd 250
```

Verified with real paid calls:

```
Siemens AG       $250     -> clearance GO   -> ALLOW_SPEND
Rosoboronexport  $250     -> clearance STOP -> BLOCK_SPEND
Siemens AG       $999999  -> clearance GO   -> BLOCK_SPEND   # over the authorised cap
```

## Wire it into AgentKit

```ts
import { telegraphSpendGuardProvider } from './agentkit.ts';

const agentKit = await AgentKit.from({
  walletProvider,
  actionProviders: [
    walletActionProvider(),
    erc20ActionProvider(),
    await telegraphSpendGuardProvider(),   // adds the clear_before_spend tool
  ],
});
```

The agent then has a `clear_before_spend` tool whose JSON verdict (`action: ALLOW_SPEND | BLOCK_SPEND`, the
GO/REVIEW/STOP decision, and the receipt hashes) gates the subsequent transfer. `spendGuard()` is also exported
directly for a non-AgentKit policy layer. Testnet only; every screen is a receipted Telegraph purchase.
