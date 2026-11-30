# Telegraph intelligence, settled on Monad (x402)

This covers the whole Monad track on one codebase:

- **#13 x402 Settlement Integration** — the gateway below: pay on Monad, get Telegraph intelligence with a receipt.
- **#14 Autonomous Financial Intelligence** (`src/finance.ts`) — a standing watch that buys FX / price metrics
  *through* the Monad gateway (so every intelligence payment settles on Monad), reads the number from each
  verified answer, and flags moves past a threshold. `node src/finance.ts`
- **#15 Machine-Operated Intelligence Business** (`src/business.ts`) — the gateway run as a business: it sells
  each answer at a $0.02 markup over the ~$0.01 Telegraph cost, settles the sale on Monad, and books a
  revenue / cost / margin ledger over recurring jobs. A demo batch settled 3/3 on-chain for a 50% operating
  margin ($0.06 revenue − $0.03 cost). `node src/business.ts`

Monad use case #13 — a reusable x402 settlement integration. A caller pays **$0.01 in Circle USDC on Monad
testnet** (`eip155:10143`, EIP-3009) and gets a Telegraph specialist answer back with its node-verified receipt.
The gateway does the Telegraph purchase itself, so any x402 client can buy Telegraph intelligence settled on
Monad **without integrating Telegraph at all**.

- **Network:** Monad testnet `eip155:10143`
- **Token:** Circle USDC `0x534b2f3A21130d7a60830c2Df862319e593943A3` (6 decimals, EIP-3009, EIP-712 domain `USDC` v2)
- **Facilitator:** `https://x402-facilitator.molandak.org` (public; verifies, settles, and **covers gas**, so the payer needs only USDC, not MON)
- **Scheme:** `exact` (EIP-3009 `transferWithAuthorization`)

## Endpoint — `POST /api/monad`

```
POST https://axiom-telegraph.vercel.app/api/monad
{ "task": "Is Rosoboronexport on the OFAC sanctions list?" }
```

- **Unpaid** → `HTTP 402` with a `payment-required` header carrying the Monad USDC charge:
  ```json
  { "x402Version": 2, "accepts": [ { "scheme": "exact", "network": "eip155:10143", "amount": "10000",
    "asset": "0x534b2f3A21130d7a60830c2Df862319e593943A3", "payTo": "0x…", "maxTimeoutSeconds": 300,
    "extra": { "name": "USDC", "version": "2" } } ] }
  ```
- **Paid** (x402 payment header present) → the facilitator verifies and settles the payment on Monad, the gateway
  buys the answer from a Telegraph specialist, and returns it with its Telegraph receipt + signal hash and the
  Monad settlement.

The gateway is built on the x402 SDK's own resource server (`@x402/core/server` + `@x402/evm/exact/server`),
so the 402 it emits and the payment it accepts match any standard x402 client byte-for-byte.

## Reusable buyer — `src/monad.ts`

```bash
# pays the Monad charge automatically with a funded testnet wallet, returns the Telegraph answer
node src/monad.ts "Is Rosoboronexport on the OFAC sanctions list?"
```

`monadPayingFetch(key)` is a drop-in `fetch` that signs the Monad USDC payment (via `@x402/fetch` +
`ExactEvmScheme`), capped at 0.10 USDC per call and to the Monad testnet USDC only. Other developers can reuse it
to settle any Monad x402 charge, Telegraph or not.

## Status — verified end-to-end (testnet only)

A full paid run has been completed on Monad testnet:

- Client paid $0.01 Circle USDC on Monad over x402; the facilitator settled it on-chain (and covered gas).
- **Monad settlement tx:** [`0xc2e8682e765c91951ed6c8f45bd33ded956533e7f78b009f8b54fd6e3be32b92`](https://testnet.monadexplorer.com/tx/0xc2e8682e765c91951ed6c8f45bd33ded956533e7f78b009f8b54fd6e3be32b92)
  — status success, block 84,079,738, Circle USDC on `eip155:10143`.
- The gateway then bought the answer from Telegraph miner `731002` and returned it with
  **Telegraph receipt** `0xdbb78fc42429a6e096b278949b9c45ae239cb3530268acf6e8f1f82ef8408c14` and
  **signal** `0x0d4da7d407a01f967bc3342a59d9e52c9f7abbd04dedc2c6f659d50c56b3d42c` (node-verified),
  answering "Listed — Rosoboronexport matches JSC ROSOBORONEXPORT on the EU and US OFAC lists. Block."

Reproduce: fund a wallet with Monad testnet USDC from the **Circle faucet** (`https://faucet.circle.com`,
USDC + Monad Testnet; 20 USDC per 2 hours; web UI, reCAPTCHA-gated — no programmatic faucet), then run
`node src/monad.ts "<task>"`. The facilitator covers gas, so no MON is required. No real money: Monad
**testnet** USDC throughout.
