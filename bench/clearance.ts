// Reproducible demo of the counterparty-clearance agent across all three verdicts, each with the full
// evidence pack and real paid Telegraph calls:
//   - a clean supplier that clears to GO,
//   - a supplier on a trade-restriction list (OFAC CMIC) that is held for REVIEW rather than paid or blocked,
//   - a sanctioned entity on the SDN list that is stopped.
//
//   node bench/clearance.ts            # all cases, settlement off (fast)
//   node bench/clearance.ts --settle   # also settle each spend on Solana via Pay.sh (needs the `pay` tool)
//
// Key is read from the repo-root .env (EVM_PRIVATE_KEY), same as src/direct.ts.

import { ClearanceAgent, renderReport, type ClearanceInput } from '../src/agent.ts';

const CASES: ClearanceInput[] = [
  { counterparty: 'Siemens AG', order: { amountUsd: 250_000, currency: 'USD', description: 'industrial controllers' }, website: 'siemens.com' },
  { counterparty: 'Hangzhou Hikvision Digital Technology', order: { amountUsd: 120_000, currency: 'USD', description: 'IP cameras' } },
  { counterparty: 'Rosoboronexport', order: { amountUsd: 50_000, currency: 'USD', description: 'equipment order' } },
];

async function main() {
  const settle = process.argv.includes('--settle');
  const agent = new ClearanceAgent({ settle });
  for (const c of CASES) {
    const pack = await agent.clear(c);
    console.log('\n' + '='.repeat(72));
    console.log(renderReport(pack));
  }
  console.log('\n' + '='.repeat(72));
  console.log('Each line above is backed by a Telegraph receipt + signal hash anyone can re-verify.');
}

main().catch((e) => { console.error(e); process.exit(1); });
