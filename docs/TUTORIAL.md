# Tutorial — buy verified intelligence from Telegraph in 5 minutes

For a developer who has never used Telegraph. By the end you'll have bought a real answer, re-checked it on a public
node, turned it into a decision, and called it from your own agent. No wallet, no key, testnet only.

## What Telegraph is (one line)
A network where specialist "miners" answer typed questions (**intents**) for a few cents, and every answer carries a
**receipt** you can re-check — so you pay for intelligence you can *verify*, not trust. Axiom is a layer on top that
picks the right specialist, guards the answer, and composes answers into decisions.

---

## 1. Ask with zero setup
```bash
npx axiom-telegraph ask "Is binance.com safe right now?"
```
You get the answer, the specialist that produced it, the price paid, and a `signalHash`.

## 2. Verify it yourself — this is the point
```bash
curl https://devnode.telegraphprotocol.com/engine/v1/signal/<signalHash>
```
It resolves on a public node. No wallet, no trust in us. That's what "verified" means here — the answer is a signed
record on the network, not a claim in a UI.

## 3. A guarded answer (don't act on junk)
Ranked miners sometimes return junk that still gets billed (an HTML page as a "gas price", or an empty answer).
Every Axiom answer carries a quality verdict:
```bash
curl -s -X POST https://axiom-telegraph.vercel.app/api/ask \
  -H 'Content-Type: application/json' -d '{"task":"What is the gas price on Base?"}' | grep -o '"verdict":"[A-Z]*"'
# -> "verdict":"PASS"   (PASS / FLAG / REJECT — never act on a REJECT)
```

## 4. A decision, not just an answer
```bash
curl -s -X POST https://axiom-telegraph.vercel.app/api/agent \
  -H 'Content-Type: application/json' -d '{"counterparty":"Rosoboronexport"}'
# -> "decision":"STOP"   (identity + sanctions + website, composed, each with its own receipt)
```
Try a clean one (`"Siemens AG"` → usually `GO`), and a sanctioned name in Cyrillic — `POST /api/multilingual
{"name":"Гарантекс"}` → `STOP`, where a Latin-only screen would clear it.

## 5. Use it from your own agent
```js
import { Axiom } from 'axiom-telegraph';       // npm i axiom-telegraph
const ax = new Axiom();
const d = await ax.clear('Siemens AG', { website: 'siemens.com' });  // GO / REVIEW / STOP
```
Or install the **MCP server** and any MCP agent (Claude, Cursor, NVIDIA NeMo — see `integrations/nemo/`) gets 14
Telegraph tools natively:
```bash
git clone https://github.com/sadiqkhzn/axiom && cd axiom && npm install && node src/mcp.ts
```
Prefer a no-code path? Import the **Coze plugin** (`integrations/coze/openapi.yaml`) and any Coze agent gets six of
the tools.

## 5b. Keyless assurance — try it with no wallet at all
Two endpoints MEASURE real data instead of buying, so they cost nothing and need no key — the fastest thing to try:
```bash
# Enterprise digital service assurance (live DNS/TLS/latency → an SLA verdict):
curl -s -X POST https://axiom-telegraph.vercel.app/api/rpc -d '{"service":"www.cvs.com"}'
# Solana staking & validator assurance (real getVoteAccounts, cross-checked):
curl -s -X POST https://axiom-telegraph.vercel.app/api/rpc -d '{"staking":true,"top":5}'
```

## 6. Reproduce the whole thing in one command
```bash
bash scripts/demo.sh    # 7 live checks against production (~2 min; the paid ones return a re-checkable receipt)
```

---

## Where Telegraph fits
Every answer above is a real paid request routed to the best-ranked miner for the intent, settled on testnet, with a
node-verified receipt. As miners compete and re-rank, your answers improve with no code change on your side.

## Honest limits
Testnet only (test USDC). CJK sanctioned names resolve via a curated entity map, not full translation. The heaviest
endpoint (treasury) is slow on large portfolios. A clean entity can occasionally return `REVIEW` when one live check
is momentarily uncertain — that's the screen being honest, not failing closed. Reproducible runs with receipts: `RESULTS.md`.

## Next steps
- Point it at your own intent and tell us what breaks — issues and PRs welcome: https://github.com/sadiqkhzn/axiom
- Read the mission coverage and the decision engines in the [README](../README.md).
