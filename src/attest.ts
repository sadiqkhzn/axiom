// EAS attestation anchoring — pin an Axiom decision to the Ethereum Attestation Service on Sepolia so anyone
// can verify it on easscan with no trust in us. A receipt proves the Telegraph purchase happened; an EAS
// attestation pins the *decision we reached from it* (the counterparty, the GO/REVIEW/STOP verdict, the receipt
// hashes) as a signed, on-chain, publicly re-readable record at https://sepolia.easscan.org/attestation/view/<uid>.
//
// viem only — no EAS SDK. The schema UID is deterministic (keccak256 of schema+resolver+revocable), so the
// schema self-registers on first use and is reused afterwards.
//
// Env: EVM_PRIVATE_KEY (burner, needs a little Sepolia ETH for gas).
//
// Usage:
//   node src/attest.ts "Siemens AG" GO 0xreceipt1,0xreceipt2   # anchor one decision, print the easscan URL

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  createPublicClient, createWalletClient, http, keccak256, encodePacked, encodeAbiParameters,
  parseAbiParameters, decodeEventLog, zeroAddress, type Address, type Hex,
} from 'viem';
import { sepolia } from 'viem/chains';
import { privateKeyToAccount } from 'viem/accounts';

const EAS: Address = '0xC2679fBD37d54388Ce493F1DB75320D236e1815e';
const REGISTRY: Address = '0x0a7E2Ff54e76B8E6659aedc9103FB21c038050D0';
const SCHEMA = 'string subject,string decision,string receipts,uint64 timestamp';
const RESOLVER: Address = zeroAddress;
const REVOCABLE = true;
const ZERO32: Hex = '0x0000000000000000000000000000000000000000000000000000000000000000';

const REGISTRY_ABI = [
  { type: 'function', name: 'getSchema', stateMutability: 'view', inputs: [{ name: 'uid', type: 'bytes32' }], outputs: [{ type: 'tuple', components: [{ name: 'uid', type: 'bytes32' }, { name: 'resolver', type: 'address' }, { name: 'revocable', type: 'bool' }, { name: 'schema', type: 'string' }] }] },
  { type: 'function', name: 'register', stateMutability: 'nonpayable', inputs: [{ name: 'schema', type: 'string' }, { name: 'resolver', type: 'address' }, { name: 'revocable', type: 'bool' }], outputs: [{ type: 'bytes32' }] },
] as const;

const EAS_ABI = [
  { type: 'function', name: 'attest', stateMutability: 'payable', inputs: [{ name: 'request', type: 'tuple', components: [{ name: 'schema', type: 'bytes32' }, { name: 'data', type: 'tuple', components: [{ name: 'recipient', type: 'address' }, { name: 'expirationTime', type: 'uint64' }, { name: 'revocable', type: 'bool' }, { name: 'refUID', type: 'bytes32' }, { name: 'data', type: 'bytes' }, { name: 'value', type: 'uint256' }] }] }], outputs: [{ type: 'bytes32' }] },
  { type: 'event', name: 'Attested', inputs: [{ name: 'recipient', type: 'address', indexed: true }, { name: 'attester', type: 'address', indexed: true }, { name: 'uid', type: 'bytes32', indexed: false }, { name: 'schemaUID', type: 'bytes32', indexed: true }] },
] as const;

function loadKey(): Hex {
  let k = process.env.EVM_PRIVATE_KEY;
  if (!k) {
    const m = readFileSync(fileURLToPath(new URL('../.env', import.meta.url)), 'utf8').match(/^EVM_PRIVATE_KEY=(.+)$/m);
    if (!m) throw new Error('EVM_PRIVATE_KEY not set');
    k = m[1]!.trim().replace(/^["']|["']$/g, '');
  }
  return (k.startsWith('0x') ? k : `0x${k}`) as Hex;
}

const account = privateKeyToAccount(loadKey());
const pub = createPublicClient({ chain: sepolia, transport: http() });
const wallet = createWalletClient({ account, chain: sepolia, transport: http() });

// Deterministic schema UID (same formula the SchemaRegistry uses).
export const SCHEMA_UID: Hex = keccak256(encodePacked(['string', 'address', 'bool'], [SCHEMA, RESOLVER, REVOCABLE]));

async function ensureSchema(): Promise<void> {
  const s = (await pub.readContract({ address: REGISTRY, abi: REGISTRY_ABI, functionName: 'getSchema', args: [SCHEMA_UID] })) as { schema: string };
  if (s?.schema && s.schema.length > 0) return; // already registered
  const hash = await wallet.writeContract({ address: REGISTRY, abi: REGISTRY_ABI, functionName: 'register', args: [SCHEMA, RESOLVER, REVOCABLE] });
  await pub.waitForTransactionReceipt({ hash });
}

export type Anchor = { uid: Hex; url: string; txHash: Hex; schemaUID: Hex };

// Anchor one decision on EAS and return the UID + its public easscan URL.
export async function anchorDecision(input: { subject: string; decision: string; receipts?: string[] }): Promise<Anchor> {
  await ensureSchema();
  const data = encodeAbiParameters(
    parseAbiParameters('string subject,string decision,string receipts,uint64 timestamp'),
    [input.subject, input.decision, (input.receipts ?? []).join(','), BigInt(Math.floor(Date.now() / 1000))],
  );
  const txHash = await wallet.writeContract({
    address: EAS, abi: EAS_ABI, functionName: 'attest',
    args: [{ schema: SCHEMA_UID, data: { recipient: zeroAddress, expirationTime: 0n, revocable: REVOCABLE, refUID: ZERO32, data, value: 0n } }],
  });
  const receipt = await pub.waitForTransactionReceipt({ hash: txHash });
  let uid: Hex = ZERO32;
  for (const log of receipt.logs) {
    try {
      const d = decodeEventLog({ abi: EAS_ABI, data: log.data, topics: log.topics });
      if (d.eventName === 'Attested') { uid = (d.args as { uid: Hex }).uid; break; }
    } catch { /* not the Attested event */ }
  }
  return { uid, url: `https://sepolia.easscan.org/attestation/view/${uid}`, txHash, schemaUID: SCHEMA_UID };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [subject = 'Siemens AG', decision = 'GO', receiptsCsv = ''] = process.argv.slice(2);
  const a = await anchorDecision({ subject, decision, receipts: receiptsCsv ? receiptsCsv.split(',') : [] });
  console.log(JSON.stringify(a, null, 2));
}
