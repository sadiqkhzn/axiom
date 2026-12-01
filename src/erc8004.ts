// Ethereum use case #50 — ERC-8004 agent identity bound to Telegraph intelligence.
//
// #50 asks to connect ERC-8004 ("Trustless Agents") agent identities and capability metadata with Telegraph's
// specialist intelligence, paid over x402. This builds Axiom's on-chain agent identity (an A2A/ERC-8004 AgentCard
// keyed by the agent's Ethereum address) and binds each purchased answer to that identity with a real signature —
// so a buyer can verify WHICH agent identity bought the intelligence, and re-check the answer's receipt on the
// node. The binding is signed by the agent's key (recoverable to the agent address), not just asserted.
//
// Usage:
//   node src/erc8004.ts                 # print the AgentCard + a signed binding example
//   node src/erc8004.ts card            # print just the AgentCard JSON (serve at /.well-known/agent-card.json)

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { privateKeyToAccount } from 'viem/accounts';

const DOMAIN = 'axiom-telegraph.vercel.app';

function loadKey(): `0x${string}` {
  const k = process.env.EVM_PRIVATE_KEY ?? readFileSync(fileURLToPath(new URL('../.env', import.meta.url)), 'utf8').match(/^EVM_PRIVATE_KEY=(.+)$/m)?.[1]?.trim();
  if (!k) throw new Error('EVM_PRIVATE_KEY not set');
  return (k.startsWith('0x') ? k : `0x${k}`) as `0x${string}`;
}

export function agentAddress(): `0x${string}` {
  return privateKeyToAccount(loadKey()).address;
}

// The ERC-8004 / A2A AgentCard: the agent's identity + the intelligence capabilities it offers, keyed by its
// Ethereum address. Served off-chain (e.g. /.well-known/agent-card.json) and referenced by an on-chain
// IdentityRegistry registration (agentId -> agentDomain + agentAddress).
export function agentCard() {
  return {
    name: 'Axiom',
    description: 'The verified answer layer for agents: buys ranked Telegraph intelligence and returns decisions with re-checkable receipts.',
    url: `https://${DOMAIN}`,
    version: '1.0.0',
    registrations: [{ agentId: `did:web:${DOMAIN}`, agentAddress: agentAddress(), agentDomain: DOMAIN }],
    capabilities: { x402Payments: true, streaming: false },
    trustModels: ['feedback', 'inference-validation'],
    skills: [
      { id: 'ask', name: 'Verified answer', description: 'Any question → a cited answer with a node-verified receipt and a PASS/FLAG/REJECT quality guard.', endpoint: `https://${DOMAIN}/api/ask` },
      { id: 'clear', name: 'Counterparty clearance', description: 'Identity + sanctions + website → GO / REVIEW / STOP, each with a receipt.', endpoint: `https://${DOMAIN}/api/agent` },
      { id: 'multilingual', name: 'Multilingual sanctions screen', description: 'Catch a sanctioned name in Cyrillic / Arabic / CJK.', endpoint: `https://${DOMAIN}/api/multilingual` },
      { id: 'treasury', name: 'Stablecoin treasury assurance', description: 'HOLD / REVIEW / EXIT with at-risk exposure.', endpoint: `https://${DOMAIN}/api/treasury` },
    ],
  };
}

export type ReceiptBinding = {
  agent: `0x${string}`;
  agentId: string;
  task: string;
  signalHash: string;
  receiptHash: string | null;
  issuedAt: string;
  signature: `0x${string}`; // signs the binding; recoverable to `agent`
};

// Bind a purchased answer to this agent identity with a real signature over {agent, signalHash, receiptHash, task,
// issuedAt}. Anyone can recover the signer and confirm it is the agent address in the AgentCard, then re-check the
// signalHash on the node — ERC-8004 identity + x402 receipt, verifiable end to end.
export async function bindReceipt(input: { task: string; signalHash: string; receiptHash?: string | null }): Promise<ReceiptBinding> {
  const account = privateKeyToAccount(loadKey());
  const issuedAt = new Date().toISOString();
  const agentId = `did:web:${DOMAIN}`;
  const message = JSON.stringify({ agent: account.address, agentId, task: input.task, signalHash: input.signalHash, receiptHash: input.receiptHash ?? null, issuedAt });
  const signature = await account.signMessage({ message });
  return { agent: account.address, agentId, task: input.task, signalHash: input.signalHash, receiptHash: input.receiptHash ?? null, issuedAt, signature };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (process.argv[2] === 'card') {
    console.log(JSON.stringify(agentCard(), null, 2));
  } else {
    console.log('ERC-8004 agent identity:', agentAddress());
    console.log('\nAgentCard:\n' + JSON.stringify(agentCard(), null, 2));
    const b = await bindReceipt({ task: 'Is Rosoboronexport on the OFAC sanctions list?', signalHash: '0x49bbbd9ee53a402eb15a1fc1078a7a57487ceeaccde5634b3ace6fe3e1ae32a6', receiptHash: '0x8136c7d34bb16a99806e1960cb05ba457ad41f93b36765f789c41095fff57a5b' });
    console.log('\nSigned receipt binding (ERC-8004 identity ↔ Telegraph intelligence):\n' + JSON.stringify(b, null, 2));
  }
}
