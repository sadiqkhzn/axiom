// Monad #13 — the reusable BUYER side: pay for Telegraph intelligence settled on Monad testnet over x402.
//
// Any agent can point this at the Monad gateway (apisrc/monad.ts → /api/monad) and get a Telegraph answer,
// paying $0.01 in Circle USDC on Monad testnet (eip155:10143, EIP-3009). The public Monad facilitator settles
// the payment and covers gas, so the caller needs only testnet USDC, not MON. This is the same x402 client the
// rest of Axiom uses (wallet.ts), registered for Monad.
//
// Usage:
//   node src/monad.ts "Is Rosoboronexport on the OFAC sanctions list?"
//   MONAD_GATEWAY=https://axiom-telegraph.vercel.app/api/monad node src/monad.ts "convert 100 USD to EUR"

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { x402Client } from '@x402/core/client';
import { ExactEvmScheme } from '@x402/evm';
import { wrapFetchWithPayment } from '@x402/fetch';
import { privateKeyToAccount } from 'viem/accounts';

export const MONAD_NETWORK = 'eip155:10143';
export const MONAD_USDC = '0x534b2f3A21130d7a60830c2Df862319e593943A3';

// A fetch that automatically pays an x402 Monad charge with the given burner key. Caps the per-payment amount
// so a misbehaving endpoint cannot ask for more than a demo call's worth.
export function monadPayingFetch(privateKey: string): typeof fetch {
  if (!/^0x[0-9a-fA-F]{64}$/.test(privateKey)) throw new Error('key must be 0x followed by 64 hex characters');
  const account = privateKeyToAccount(privateKey as `0x${string}`);
  const client = new x402Client();
  client.register(MONAD_NETWORK, new ExactEvmScheme(account));
  // Only ever sign Monad testnet USDC, and never more than 0.10 USDC per call.
  client.setSpendControls({ allowedAssets: [{ network: MONAD_NETWORK, asset: MONAD_USDC }], maxAmountPerPayment: '100000' });
  return wrapFetchWithPayment(fetch, client);
}

function loadKey(): string {
  if (process.env.EVM_PRIVATE_KEY) return process.env.EVM_PRIVATE_KEY;
  const m = readFileSync(fileURLToPath(new URL('../.env', import.meta.url)), 'utf8').match(/^EVM_PRIVATE_KEY=(.+)$/m);
  if (!m) throw new Error('EVM_PRIVATE_KEY not found in .env');
  return m[1]!.trim();
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const task = process.argv.slice(2).join(' ').trim() || 'Is Rosoboronexport on the OFAC sanctions list?';
  const url = process.env.MONAD_GATEWAY || 'https://axiom-telegraph.vercel.app/api/monad';
  const pay = monadPayingFetch(loadKey());
  const res = await pay(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ task }) });
  console.log(`HTTP ${res.status}`);
  console.log(await res.text());
}
