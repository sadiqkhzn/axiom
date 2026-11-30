// Coinbase AgentKit spend-guard — clear a counterparty through Telegraph before AgentKit moves money.
//
// AgentKit agents can send ERC-20 transfers and native sends from a wallet. This exposes a custom AgentKit
// action, `clear_before_spend`, that an agent (or a policy) calls first: it buys legal identity + sanctions +
// (optional) website safety from Telegraph, each with a receipt, composes a GO / REVIEW / STOP verdict, and
// returns ALLOW only on a clean GO within an authorised cap. Register it alongside the wallet/erc20 providers
// and gate the transfer on its verdict, so capital never leaves on an unscreened or sanctioned counterparty.
//
// Env: EVM_PRIVATE_KEY (burner, for the Telegraph x402 payments). Caps are enforced in src/wallet.ts.
//
// Usage:
//   node src/agentkit.ts --selftest                              # clean vs blocked counterparty
//   node src/agentkit.ts "Rosoboronexport" --usd 250             # one guard decision
//
// Wire into AgentKit:
//   import { telegraphSpendGuardProvider } from './agentkit.ts';
//   const agentKit = await AgentKit.from({ walletProvider, actionProviders: [..., await telegraphSpendGuardProvider()] });

import { z } from 'zod';
import { ClearanceAgent, type Decision, type EvidencePack } from './agent.ts';
import { screenAddress, looksLikeAddress } from './ofac_addresses.ts';
// @coinbase/agentkit is loaded lazily inside telegraphSpendGuardProvider() so this module (and the core
// spendGuard below) load with no AgentKit dependency — AgentKit pulls in @solana/kit, whose exports map
// trips Node's native TypeScript loader, though it resolves fine under an AgentKit app's bundler.

const DEFAULT_CAP_USD = 500;

export type GuardResult = {
  allowed: boolean;
  action: 'ALLOW_SPEND' | 'BLOCK_SPEND';
  decision: Decision;
  reason: string;
  counterparty: string;
  amountUsd: number;
  withinCap: boolean;
  to?: string;
  evidence: EvidencePack;
};

// The core decision an AgentKit action (or any policy layer) calls before a transfer.
export async function spendGuard(input: {
  counterparty: string;
  amountUsd: number;
  website?: string;
  to?: string;
  capUsd?: number;
  settle?: boolean;
}): Promise<GuardResult> {
  const capUsd = input.capUsd ?? DEFAULT_CAP_USD;
  const agent = new ClearanceAgent({ settle: input.settle ?? false });
  const evidence = await agent.clear({
    counterparty: input.counterparty,
    order: { amountUsd: input.amountUsd, currency: 'USD' },
    website: input.website,
  });
  const withinCap = input.amountUsd <= capUsd;
  // If a destination wallet address is given, screen it directly against OFAC's digital-currency SDN set.
  const addrSanctioned = input.to && looksLikeAddress(input.to) ? screenAddress(input.to).sanctioned : false;
  const allowed = evidence.decision === 'GO' && withinCap && !addrSanctioned;
  const reason = addrSanctioned
    ? `Destination address is on the OFAC SDN digital-currency list — blocked.`
    : allowed
      ? `Clearance GO within $${capUsd} cap — spend allowed.`
      : !withinCap
        ? `Spend $${input.amountUsd} exceeds authorised cap $${capUsd} — blocked.`
        : `Clearance ${evidence.decision} — spend blocked.`;
  return {
    allowed,
    action: allowed ? 'ALLOW_SPEND' : 'BLOCK_SPEND',
    decision: evidence.decision,
    reason,
    counterparty: input.counterparty,
    amountUsd: input.amountUsd,
    withinCap,
    to: input.to,
    evidence,
  };
}

const guardSchema = z.object({
  counterparty: z.string().describe('The payee legal name to screen (not the wallet address).'),
  amountUsd: z.number().describe('The spend amount in USD, checked against the authorised cap.'),
  website: z.string().optional().describe('The counterparty website, if known, for site-safety screening.'),
  to: z.string().optional().describe('The destination wallet address, recorded for the audit trail.'),
});

// A Coinbase AgentKit custom action provider. Add it to AgentKit.from({ actionProviders: [...] }); the agent
// then has a `clear_before_spend` tool whose JSON verdict gates the subsequent transfer/erc20 action.
// Async because AgentKit is imported lazily (see the note at the top of the file).
export async function telegraphSpendGuardProvider() {
  const { customActionProvider } = await import('@coinbase/agentkit');
  return customActionProvider({
    name: 'clear_before_spend',
    description:
      'Screen a counterparty through Telegraph (legal identity, sanctions, website safety) BEFORE sending funds. '
      + 'Returns a JSON verdict with action ALLOW_SPEND or BLOCK_SPEND and a GO/REVIEW/STOP decision backed by '
      + 'receipts. Call this first and only transfer when action is ALLOW_SPEND.',
    schema: guardSchema,
    invoke: async (args: z.infer<typeof guardSchema>) => {
      const r = await spendGuard({
        counterparty: args.counterparty,
        amountUsd: args.amountUsd,
        website: args.website,
        to: args.to,
      });
      return JSON.stringify({
        action: r.action,
        decision: r.decision,
        reason: r.reason,
        counterparty: r.counterparty,
        amountUsd: r.amountUsd,
        receipts: r.evidence.steps.filter((s) => s.receiptHash).map((s) => ({ key: s.key, receiptHash: s.receiptHash, verified: s.verified })),
      });
    },
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  if (args.includes('--selftest')) {
    for (const c of [
      { counterparty: 'Siemens AG', amountUsd: 250, website: 'siemens.com' },
      { counterparty: 'Rosoboronexport', amountUsd: 250 },
      { counterparty: 'Siemens AG', amountUsd: 999_999 },
    ]) {
      const r = await spendGuard(c);
      console.log(`${c.counterparty}  $${c.amountUsd}  ->  clearance ${r.decision}  ->  ${r.action}`);
      console.log(`    ${r.reason}`);
    }
  } else {
    const usdI = args.indexOf('--usd');
    const amountUsd = usdI >= 0 ? Number(args[usdI + 1]) : 250;
    const siteI = args.indexOf('--website');
    const website = siteI >= 0 ? args[siteI + 1] : undefined;
    const counterparty = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--usd' && args[i - 1] !== '--website').join(' ').trim() || 'Rosoboronexport';
    console.log(JSON.stringify(await spendGuard({ counterparty, amountUsd, website }), null, 2));
  }
}
