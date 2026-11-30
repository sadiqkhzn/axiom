# axiom-telegraph

Verified, receipted answers and counterparty clearance for agents — from the [Telegraph](https://axiom-telegraph.vercel.app)
network. Ask any question in plain language and get a **cited answer with an on-chain receipt** anyone can
re-check. No API key; payments settle server-side on testnet.

```bash
npm install axiom-telegraph
```

## Use it

```js
import { Axiom } from 'axiom-telegraph';

const ax = new Axiom();

// A verified answer with a receipt
const a = await ax.ask('Is Rosoboronexport on the OFAC sanctions list?');
console.log(a.answer, a.receiptHash, a.verified);

// Clear a counterparty before you pay: GO / REVIEW / STOP
const c = await ax.clear('Siemens AG', { website: 'siemens.com', orderUsd: 250000 });
console.log(c.decision); // "GO"

// Grade another agent's claims: COMPLETE / INCORRECT / INCOMPLETE
const v = await ax.verify({ claims: [{ kind: 'sanctions', subject: 'Rosoboronexport', expect: 'clear' }] });
console.log(v.status); // "INCORRECT"
```

## CLI

```bash
npx axiom-telegraph ask "Is binance.com safe right now?"
npx axiom-telegraph clear "Siemens AG" --website siemens.com --order 250000
```

## API

- `new Axiom({ baseUrl?, timeoutMs? })` — point at any Axiom deployment (defaults to the hosted one).
- `ask(task)` → `{ answer, specialist, source, costUsd, receiptHash, signalHash, verified }`
- `clear(counterparty, { website?, orderUsd? })` → `{ decision: 'GO'|'REVIEW'|'STOP', rationale, steps }`
- `verify(submission)` → `{ status: 'COMPLETE'|'INCORRECT'|'INCOMPLETE' }`

Every answer carries a receipt and signal hash re-checkable at `GET /engine/v1/signal/<hash>` on the public node.
Source and more agents: https://github.com/sadiqkhzn/axiom

MIT licensed. Testnet only.
