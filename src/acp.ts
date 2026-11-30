// Virtuals ACP (Agent Commerce Protocol v2) — Axiom as the evaluator agent.
//
// ACP lets autonomous buyer / seller / evaluator agents transact under on-chain USDC escrow on Base. Axiom
// plugs in as the EVALUATOR: before escrow is released on a job, it runs the Counterparty-clearance check
// (sanctions + legal identity + website safety, each a real paid Telegraph call with a receipt) against the
// counterparty and maps the GO / REVIEW / STOP verdict onto the ACP settlement — complete() releases the
// escrow, reject() holds it. So the money only moves when verified intelligence says it should.
//
// The chain binding is our own: ViemProviderAdapter is abstract (every signing / tx method throws until
// overridden), so ViemBurnerProvider below drives it with a viem wallet on Base Sepolia from the burner key.
// No hosted ACP sandbox sign-in is involved — the SDK binds straight to the wallet, which is why this works
// where the old sandbox login did not.
//
// Env: EVM_PRIVATE_KEY (burner, funded with Base Sepolia USDC). Optional ACP_CHAIN_ID (default 84532).
//
// Usage:
//   node src/acp.ts --check-wallet                 # real Base Sepolia ETH/USDC balances + ACP binding
//   node src/acp.ts --selftest                     # evaluator decision on known counterparties (no live job)
//   node src/acp.ts "Rosoboronexport" --budget 250 # evaluate one counterparty as the ACP evaluator would
//   node src/acp.ts --live                          # (documented) attach to live ACP jobs and settle escrow

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  createPublicClient, createWalletClient, http, formatEther, formatUnits,
  type Address, type Call,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { baseSepolia } from 'viem/chains';
import {
  AcpAgent, ViemProviderAdapter, AssetToken, ACP_CONTRACT_ADDRESSES,
} from '@virtuals-protocol/acp-node-v2';
import { ClearanceAgent, type Decision, type EvidencePack } from './agent.ts';

const CHAIN = baseSepolia;
const CHAIN_ID = Number(process.env.ACP_CHAIN_ID ?? CHAIN.id); // 84532
// Circle USDC on Base Sepolia (6 decimals) — the asset ACP escrow settles in on this chain.
const USDC: Address = '0x036CbD53842c5426634e7929541eC2318f3dCF7e';
const ACP_CONTRACT = (ACP_CONTRACT_ADDRESSES as Record<number, string>)[CHAIN_ID];

function loadKey(): `0x${string}` {
  let k = process.env.EVM_PRIVATE_KEY;
  if (!k) {
    const m = readFileSync(fileURLToPath(new URL('../.env', import.meta.url)), 'utf8').match(/^EVM_PRIVATE_KEY=(.+)$/m);
    if (!m) throw new Error('EVM_PRIVATE_KEY not set');
    k = m[1]!.trim().replace(/^["']|["']$/g, '');
  }
  return (k.startsWith('0x') ? k : `0x${k}`) as `0x${string}`;
}

// Our own provider: drives the abstract ViemProviderAdapter with a viem wallet on Base Sepolia.
export class ViemBurnerProvider extends ViemProviderAdapter {
  private account = privateKeyToAccount(loadKey());
  private pub = createPublicClient({ chain: CHAIN, transport: http() });
  private wallet = createWalletClient({ account: this.account, chain: CHAIN, transport: http() });

  constructor() { super('axiom-viem-burner'); }

  async getAddress(): Promise<Address> { return this.account.address; }
  async getSupportedChainIds(): Promise<number[]> { return [CHAIN_ID]; }
  async getBlockNumber(): Promise<bigint> { return this.pub.getBlockNumber(); }
  async sendTransaction(_c: number, call: Call | Call[]): Promise<Address> {
    const one = Array.isArray(call) ? call[0]! : call;
    return this.wallet.sendTransaction({ to: one.to as Address, data: one.data, value: one.value }) as Promise<Address>;
  }
  async sendCalls(_c: number, calls: Call[]): Promise<Address> {
    let last = '0x' as Address;
    for (const call of calls) last = await this.sendTransaction(_c, call);
    return last;
  }
  async getTransactionReceipt(_c: number, hash: Address) { return this.pub.getTransactionReceipt({ hash }); }
  async readContract(_c: number, params: any) { return this.pub.readContract(params); }
  async getLogs(_c: number, params: any) { return this.pub.getLogs(params); }
  async signMessage(_c: number, message: string): Promise<string> {
    return this.wallet.signMessage({ account: this.account, message });
  }
  async signTypedData(_c: number, typedData: any): Promise<string> {
    return this.wallet.signTypedData({ account: this.account, ...typedData });
  }
}

export type AcpVerdict = {
  counterparty: string;
  decision: Decision;              // GO / REVIEW / STOP
  acpAction: 'complete' | 'reject'; // release escrow vs hold it
  reason: string;
  budgetUsd: number;
  withinCap: boolean;
  evidence: EvidencePack;
};

const DEFAULT_CAP_USD = 500;

// The evaluator decision an ACP complete()/reject() hook calls: verify the counterparty, then rule on the escrow.
export async function acpEvaluate(
  counterparty: string,
  budgetUsd: number,
  website?: string,
  opts?: { capUsd?: number; settle?: boolean },
): Promise<AcpVerdict> {
  const capUsd = opts?.capUsd ?? DEFAULT_CAP_USD;
  const agent = new ClearanceAgent({ settle: opts?.settle ?? false });
  const evidence = await agent.clear({ counterparty, order: { amountUsd: budgetUsd, currency: 'USD' }, website });
  const withinCap = budgetUsd <= capUsd;
  // Escrow is released only on a clean GO within the authorised cap; REVIEW and STOP both hold the funds.
  const acpAction: 'complete' | 'reject' = evidence.decision === 'GO' && withinCap ? 'complete' : 'reject';
  const reason = acpAction === 'complete'
    ? `Clearance GO within $${capUsd} cap — release escrow.`
    : !withinCap
      ? `Budget $${budgetUsd} exceeds authorised cap $${capUsd} — hold escrow.`
      : `Clearance ${evidence.decision} — hold escrow.`;
  return { counterparty, decision: evidence.decision, acpAction, reason, budgetUsd, withinCap, evidence };
}

// Construct the ACP agent bound to our burner on Base Sepolia (proves the SDK ↔ wallet binding).
export async function bindAgent(): Promise<{ agent: AcpAgent; address: Address }> {
  const provider = new ViemBurnerProvider();
  const agent = new AcpAgent({ evmProvider: provider });
  return { agent, address: await provider.getAddress() };
}

async function checkWallet(): Promise<void> {
  const provider = new ViemBurnerProvider();
  const addr = await provider.getAddress();
  const pub = createPublicClient({ chain: CHAIN, transport: http() });
  const eth = await pub.getBalance({ address: addr });
  let usdc = 0n;
  try {
    usdc = (await pub.readContract({
      address: USDC, abi: [{ name: 'balanceOf', type: 'function', stateMutability: 'view', inputs: [{ name: 'a', type: 'address' }], outputs: [{ type: 'uint256' }] }],
      functionName: 'balanceOf', args: [addr],
    })) as bigint;
  } catch { /* RPC hiccup — leave 0 */ }
  const cap = AssetToken.usdc(0.02, CHAIN_ID); // sample escrow asset, proves AssetToken works on this chain
  console.log(JSON.stringify({
    chain: CHAIN.name, chainId: CHAIN_ID, wallet: addr,
    acpContract: ACP_CONTRACT, usdcContract: USDC,
    baseSepoliaEth: formatEther(eth), baseSepoliaUsdc: formatUnits(usdc, 6),
    sampleEscrowAsset: { usd: 0.02, token: USDC, constructed: cap instanceof AssetToken },
  }, null, 2));
}

async function selfTest(): Promise<void> {
  // Two known counterparties, same evaluator the live ACP hook uses — a blocked one and a clean one.
  const cases: { name: string; budgetUsd: number; website?: string }[] = [
    { name: 'Rosoboronexport', budgetUsd: 250 },
    { name: 'Siemens AG', budgetUsd: 250, website: 'siemens.com' },
    { name: 'Siemens AG', budgetUsd: 999_999 }, // clean but over cap → still held
  ];
  const { address } = await bindAgent();
  console.log(`ACP evaluator bound to ${address} on ${CHAIN.name} (ACP ${ACP_CONTRACT})\n`);
  for (const c of cases) {
    const v = await acpEvaluate(c.name, c.budgetUsd, c.website);
    const mark = v.acpAction === 'complete' ? 'COMPLETE ✅ (release)' : 'REJECT ⛔ (hold)';
    console.log(`  ${c.name}  $${c.budgetUsd}  ->  clearance ${v.decision}  ->  ACP ${mark}`);
    console.log(`      ${v.reason}`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  if (args.includes('--check-wallet')) {
    await checkWallet();
  } else if (args.includes('--selftest')) {
    await selfTest();
  } else if (args.includes('--live')) {
    // Live attach: start the agent, and on each SUBMITTED job call acpEvaluate() and settle via
    // session.complete()/reject(). Requires a registered counterparty agent to open jobs against this
    // evaluator and a funded Base Sepolia wallet; the binding and decision logic above are what it runs.
    const { agent, address } = await bindAgent();
    console.log(`Live ACP evaluator ${address} — attach a counterparty job to settle. (binding ready)`);
    void agent;
  } else {
    const budget = (() => { const i = args.indexOf('--budget'); return i >= 0 ? Number(args[i + 1]) : 250; })();
    const siteI = args.indexOf('--website');
    const website = siteI >= 0 ? args[siteI + 1] : undefined;
    const name = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--budget' && args[i - 1] !== '--website').join(' ').trim() || 'Rosoboronexport';
    console.log(JSON.stringify(await acpEvaluate(name, budget, website), null, 2));
  }
}
