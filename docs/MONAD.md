# Telegraph intelligence, settled on Monad (x402)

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

## Status (honest, testnet only)

- The **402 challenge, verification and settlement** path is wired against the **public Monad facilitator** and
  verified end-to-end for the challenge (the exact Monad USDC `accepts` is emitted, confirmed locally and live).
- A completed **paid** run needs the payer wallet funded with Monad testnet USDC from the **Circle faucet**
  (`https://faucet.circle.com`, select USDC + Monad Testnet; one request per 2 hours; web UI only — there is no
  programmatic faucet). The facilitator covers gas, so no MON is required. Once funded, `node src/monad.ts`
  completes the settlement and records it.
- No real money: Monad **testnet** USDC throughout.
