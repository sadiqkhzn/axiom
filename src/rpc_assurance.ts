// P2P.org use case #49 — Institutional Blockchain Infrastructure Assurance.
//
// Institutional applications depend on RPC providers being correct, fresh and consistent. This engine independently
// evaluates the blockchain infrastructure itself: it queries several public RPC endpoints for the same chain and
// checks what an institution actually relies on — chain identity, block freshness, and data correctness (do
// independent providers return the SAME block hash for the same height?). An endpoint that is unreachable, stale,
// on the wrong chain, or disagreeing on a block hash is flagged, with a consensus view across the healthy ones.
//
// This is real: it runs against live public RPCs over JSON-RPC, no key and no Telegraph spend. The same discrepancy
// report is what a ranked Telegraph provider would be scored against — this engine is the measurable truth source.
//
//   OK           — reachable, right chain, fresh, agrees with the majority block hash
//   DEGRADED     — reachable but behind consensus or stale
//   INCONSISTENT — returns a different block hash than the majority at the same height (a correctness failure)
//   FAIL         — unreachable, errored, or reporting the wrong chain
//
// Usage:
//   node src/rpc_assurance.ts                 # assess the built-in Ethereum Sepolia + Base Sepolia RPC sets
//   node src/rpc_assurance.ts eth-sepolia

type ChainConfig = { id: string; name: string; chainId: number; blockSeconds: number; rpcs: string[] };

const CHAINS: ChainConfig[] = [
  {
    id: 'eth-sepolia', name: 'Ethereum Sepolia', chainId: 11155111, blockSeconds: 12,
    rpcs: ['https://ethereum-sepolia-rpc.publicnode.com', 'https://1rpc.io/sepolia', 'https://rpc.sepolia.org', 'https://sepolia.drpc.org'],
  },
  {
    id: 'base-sepolia', name: 'Base Sepolia', chainId: 84532, blockSeconds: 2,
    rpcs: ['https://base-sepolia-rpc.publicnode.com', 'https://sepolia.base.org'],
  },
];

async function rpcCall(url: string, method: string, params: unknown[]): Promise<any> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const d: any = await res.json();
  if (d.error) throw new Error(d.error.message || 'rpc error');
  return d.result;
}

type Probe = {
  rpc: string;
  reachable: boolean;
  chainId: number | null;
  latestBlock: number | null;
  latestTs: number | null;
  ageSeconds: number | null;
  hashAtTarget: string | null;
  verdict: 'OK' | 'DEGRADED' | 'INCONSISTENT' | 'FAIL';
  notes: string[];
};

export type ChainAssurance = {
  chain: string;
  chainId: number;
  consensusBlock: number | null;
  majorityHashAtTarget: string | null;
  targetBlock: number | null;
  probes: Probe[];
  healthy: number;
  total: number;
  summary: string;
};

export async function assessChain(cfg: ChainConfig): Promise<ChainAssurance> {
  // 1) Probe each RPC: chainId, latest block number + timestamp.
  const base: Probe[] = await Promise.all(cfg.rpcs.map(async (rpc): Promise<Probe> => {
    const notes: string[] = [];
    try {
      const [cidHex, bnHex] = await Promise.all([rpcCall(rpc, 'eth_chainId', []), rpcCall(rpc, 'eth_blockNumber', [])]);
      const chainId = parseInt(cidHex, 16);
      const latestBlock = parseInt(bnHex, 16);
      const blk = await rpcCall(rpc, 'eth_getBlockByNumber', [bnHex, false]);
      const latestTs = blk?.timestamp ? parseInt(blk.timestamp, 16) : null;
      const ageSeconds = latestTs ? Math.max(0, Math.floor(Date.now() / 1000) - latestTs) : null;
      if (chainId !== cfg.chainId) notes.push(`wrong chain: reports ${chainId}, expected ${cfg.chainId}`);
      return { rpc, reachable: true, chainId, latestBlock, latestTs, ageSeconds, hashAtTarget: null, verdict: 'OK', notes };
    } catch (e) {
      notes.push(`unreachable: ${(e as Error).message}`);
      return { rpc, reachable: false, chainId: null, latestBlock: null, latestTs: null, ageSeconds: null, hashAtTarget: null, verdict: 'FAIL', notes };
    }
  }));

  // 2) Consensus height = the max block a majority has reached; target a few blocks back so every healthy RPC has it.
  const heights = base.filter((p) => p.reachable && p.latestBlock != null).map((p) => p.latestBlock!);
  const consensusBlock = heights.length ? Math.max(...heights) : null;
  const targetBlock = consensusBlock != null ? consensusBlock - 5 : null;

  // 3) Correctness: every reachable RPC must return the SAME block hash for the target height.
  if (targetBlock != null) {
    const targetHex = '0x' + targetBlock.toString(16);
    await Promise.all(base.map(async (p) => {
      if (!p.reachable) return;
      try {
        const blk = await rpcCall(p.rpc, 'eth_getBlockByNumber', [targetHex, false]);
        p.hashAtTarget = blk?.hash ?? null;
      } catch { p.notes.push('could not read target block'); }
    }));
  }
  const hashes = base.filter((p) => p.hashAtTarget).map((p) => p.hashAtTarget!);
  const majorityHashAtTarget = hashes.length
    ? [...new Set(hashes)].map((h) => ({ h, n: hashes.filter((x) => x === h).length })).sort((a, b) => b.n - a.n)[0]!.h
    : null;

  // 4) Final verdict per RPC.
  for (const p of base) {
    if (!p.reachable) { p.verdict = 'FAIL'; continue; }
    if (p.chainId !== cfg.chainId) { p.verdict = 'FAIL'; continue; }
    if (majorityHashAtTarget && p.hashAtTarget && p.hashAtTarget !== majorityHashAtTarget) {
      p.verdict = 'INCONSISTENT';
      p.notes.push('block hash disagrees with the majority at the same height');
      continue;
    }
    const behind = consensusBlock != null && p.latestBlock != null ? consensusBlock - p.latestBlock : 0;
    const staleAfter = cfg.blockSeconds * 20 + 30; // generous: ~20 blocks + buffer
    if (behind > 15) { p.verdict = 'DEGRADED'; p.notes.push(`behind consensus by ${behind} blocks`); }
    else if (p.ageSeconds != null && p.ageSeconds > staleAfter) { p.verdict = 'DEGRADED'; p.notes.push(`stale: latest block is ${p.ageSeconds}s old`); }
    else p.verdict = 'OK';
  }

  const healthy = base.filter((p) => p.verdict === 'OK').length;
  const bad = base.filter((p) => p.verdict !== 'OK');
  const summary = bad.length === 0
    ? `All ${base.length} RPC endpoints healthy and consistent at block ${consensusBlock}.`
    : `${healthy}/${base.length} healthy. Issues: ${bad.map((p) => `${new URL(p.rpc).host} (${p.verdict})`).join(', ')}.`;
  return { chain: cfg.name, chainId: cfg.chainId, consensusBlock, majorityHashAtTarget, targetBlock, probes: base, healthy, total: base.length, summary };
}

export function renderAssurance(a: ChainAssurance): string {
  const L: string[] = [];
  L.push(`Blockchain infrastructure assurance — ${a.chain} (chainId ${a.chainId})`);
  L.push(`Consensus block ${a.consensusBlock ?? 'n/a'} · hash-checked at block ${a.targetBlock ?? 'n/a'}`);
  for (const p of a.probes) {
    const mark = p.verdict === 'OK' ? 'OK ✅' : p.verdict === 'FAIL' ? 'FAIL ⛔' : p.verdict === 'INCONSISTENT' ? 'INCONSISTENT ⛔' : 'DEGRADED ⚠️';
    L.push(`  ${mark}  ${new URL(p.rpc).host}${p.latestBlock != null ? ` · block ${p.latestBlock}` : ''}${p.ageSeconds != null ? ` · ${p.ageSeconds}s old` : ''}`);
    for (const n of p.notes) L.push(`         ${n}`);
  }
  L.push(`  ${a.summary}`);
  return L.join('\n');
}

export async function assessAll(ids?: string[]): Promise<ChainAssurance[]> {
  const chains = ids && ids.length ? CHAINS.filter((c) => ids.includes(c.id)) : CHAINS;
  return Promise.all(chains.map(assessChain));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const ids = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  for (const a of await assessAll(ids)) {
    console.log('\n' + '='.repeat(72));
    console.log(renderAssurance(a));
  }
}
