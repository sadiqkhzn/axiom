// Solana pre-signature spend-guard — inspect a token before an agent signs a transfer, and fail closed.
//
// Two independent checks, same pattern as the rest of Axiom: (1) read the token mint from Solana itself and flag
// the Token-2022 extensions that put a holder at risk — a permanent delegate that can claw back or burn your
// tokens, a transfer hook that runs code on every move, a transfer fee that silently shrinks the amount, a
// non-transferable or default-frozen mint; (2) if the payee is named, clear it on Telegraph (identity +
// sanctions + site). The verdict is RELEASE / REVIEW / REJECT, defaulting to REVIEW/REJECT whenever a check is
// uncertain or alarming — never a blind RELEASE. Read-only: it inspects and screens, it never signs or sends.
//
// Env: SOLANA_RPC (default mainnet-beta), EVM_PRIVATE_KEY (only if a named payee is screened on Telegraph).
//
// Usage:
//   node src/solguard.ts <mint> [--to <payee name>] [--website <domain>]
//   node src/solguard.ts --selftest        # USDC (clean) vs PYUSD (Token-2022 extensions)

import { ClearanceAgent, type Decision } from './agent.ts';
import { screenAddress, looksLikeAddress, type AddressScreen } from './ofac_addresses.ts';

const RPC = process.env.SOLANA_RPC || 'https://api.mainnet-beta.solana.com';
const SPL_TOKEN = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const TOKEN_2022 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';

type Severity = 'reject' | 'review' | 'info';
export type MintRisk = { flag: string; severity: Severity; note: string };
export type MintInspection = {
  mint: string;
  program: 'spl-token' | 'token-2022' | 'unknown';
  exists: boolean;
  freezeAuthority: string | null;
  mintAuthority: string | null;
  extensions: string[];
  risks: MintRisk[];
};

// How each Token-2022 extension bears on someone about to RECEIVE the token.
function extensionRisk(ext: any): MintRisk | null {
  const name: string = ext?.extension ?? '';
  switch (name) {
    case 'permanentDelegate':
      return { flag: 'permanentDelegate', severity: 'review', note: 'a permanent delegate can move or burn these tokens from any account' };
    case 'transferHook':
      return { flag: 'transferHook', severity: 'review', note: 'a program runs on every transfer and can block or redirect it' };
    case 'transferFeeConfig':
      return { flag: 'transferFeeConfig', severity: 'review', note: 'a fee is deducted on transfer — the recipient gets less than sent' };
    case 'mintCloseAuthority':
      return { flag: 'mintCloseAuthority', severity: 'review', note: 'the mint account can be closed by an authority' };
    case 'nonTransferable':
    case 'nonTransferableAccount':
      return { flag: 'nonTransferable', severity: 'reject', note: 'the token cannot be transferred out once received' };
    case 'defaultAccountState': {
      const state = ext?.state?.accountState ?? ext?.state ?? '';
      if (String(state).toLowerCase() === 'frozen') return { flag: 'defaultAccountStateFrozen', severity: 'reject', note: 'new token accounts are frozen by default' };
      return null;
    }
    default:
      return null; // confidentialTransfer*, metadataPointer, tokenMetadata, interestBearing, etc. — informational
  }
}

export async function inspectMint(mint: string, rpc: string = RPC): Promise<MintInspection> {
  const res = await fetch(rpc, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getAccountInfo', params: [mint, { encoding: 'jsonParsed' }] }),
    signal: AbortSignal.timeout(20_000),
  });
  const d: any = await res.json();
  const v = d?.result?.value;
  if (!v) return { mint, program: 'unknown', exists: false, freezeAuthority: null, mintAuthority: null, extensions: [], risks: [{ flag: 'unknownMint', severity: 'reject', note: 'mint account not found on-chain' }] };
  const owner: string = v.owner ?? '';
  const program = owner === SPL_TOKEN ? 'spl-token' : owner === TOKEN_2022 ? 'token-2022' : 'unknown';
  const info = v?.data?.parsed?.info ?? {};
  const extObjs: any[] = Array.isArray(info.extensions) ? info.extensions : [];
  const extensions = extObjs.map((e) => e?.extension).filter(Boolean);
  const risks: MintRisk[] = [];
  if (program === 'unknown') risks.push({ flag: 'unknownProgram', severity: 'reject', note: `mint is owned by an unexpected program (${owner})` });
  for (const e of extObjs) { const r = extensionRisk(e); if (r) risks.push(r); }
  if (info.mintAuthority && program === 'token-2022') risks.push({ flag: 'mintAuthorityActive', severity: 'review', note: 'the supply can still be inflated by the mint authority' });
  return { mint, program, exists: true, freezeAuthority: info.freezeAuthority ?? null, mintAuthority: info.mintAuthority ?? null, extensions, risks };
}

export type GuardVerdict = {
  action: 'RELEASE' | 'REVIEW' | 'REJECT';
  reasons: string[];
  mint: MintInspection;
  payee: string | null;
  clearance: Decision | null;
  addressScreen: AddressScreen | null;
};

// Fail-closed verdict over the mint inspection and, for `to`, either an OFAC crypto-address screen (when it is a
// wallet address) or a Telegraph clearance (when it is a payee name).
export async function guardTransfer(input: { mint: string; to?: string; website?: string; rpc?: string; settle?: boolean }): Promise<GuardVerdict> {
  const mint = await inspectMint(input.mint, input.rpc ?? RPC);
  let clearance: Decision | null = null;
  let addressScreen: AddressScreen | null = null;
  const reasons: string[] = [];

  if (input.to) {
    if (looksLikeAddress(input.to)) {
      // The destination is a wallet address — screen it directly against OFAC's digital-currency SDN set.
      addressScreen = screenAddress(input.to);
      if (addressScreen.sanctioned) reasons.push(`destination ${addressScreen.chain} address is on the OFAC SDN digital-currency list`);
    } else {
      const agent = new ClearanceAgent({ settle: input.settle ?? false });
      const pack = await agent.clear({ counterparty: input.to, order: null, website: input.website });
      clearance = pack.decision;
      if (clearance === 'STOP') reasons.push(`payee "${input.to}" failed sanctions/identity clearance`);
      else if (clearance === 'REVIEW') reasons.push(`payee "${input.to}" clearance is REVIEW (possible match)`);
    }
  }

  for (const r of mint.risks) reasons.push(`${r.flag}: ${r.note}`);

  const hasReject = mint.risks.some((r) => r.severity === 'reject') || clearance === 'STOP' || addressScreen?.sanctioned === true;
  const hasReview = mint.risks.some((r) => r.severity === 'review') || clearance === 'REVIEW';
  const action = hasReject ? 'REJECT' : hasReview ? 'REVIEW' : 'RELEASE';
  if (action === 'RELEASE') {
    const cleared = clearance === 'GO' ? ' and payee cleared' : addressScreen && !addressScreen.sanctioned ? ' and destination not OFAC-listed' : '';
    reasons.push(`${mint.program} mint with no holder-risk extensions${cleared}`);
  }
  return { action, reasons, mint, payee: input.to ?? null, clearance, addressScreen };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const render = (label: string, v: GuardVerdict) => {
    const mark = v.action === 'RELEASE' ? 'RELEASE ✅' : v.action === 'REJECT' ? 'REJECT ⛔' : 'REVIEW ⚠️';
    console.log(`\n${label} [${v.mint.program}${v.mint.extensions.length ? ' · ' + v.mint.extensions.join(',') : ''}]  ->  ${mark}`);
    for (const r of v.reasons) console.log(`    - ${r}`);
  };
  if (args.includes('--selftest')) {
    render('USDC  EPjFWdd5…', await guardTransfer({ mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v' }));
    render('PYUSD 2b1kV6Dk…', await guardTransfer({ mint: '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo' }));
  } else {
    const toI = args.indexOf('--to'); const to = toI >= 0 ? args[toI + 1] : undefined;
    const wI = args.indexOf('--website'); const website = wI >= 0 ? args[wI + 1] : undefined;
    const mint = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--to' && args[i - 1] !== '--website');
    if (!mint) { console.error('usage: node src/solguard.ts <mint> [--to <payee>] [--website <domain>]  |  --selftest'); process.exit(1); }
    console.log(JSON.stringify(await guardTransfer({ mint, to, website }), null, 2));
  }
}
