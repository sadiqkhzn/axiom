// src/rpc_assurance.ts
var CHAINS = [
  {
    id: "eth-sepolia",
    name: "Ethereum Sepolia",
    chainId: 11155111,
    blockSeconds: 12,
    rpcs: ["https://ethereum-sepolia-rpc.publicnode.com", "https://1rpc.io/sepolia", "https://rpc.sepolia.org", "https://sepolia.drpc.org"]
  },
  {
    id: "base-sepolia",
    name: "Base Sepolia",
    chainId: 84532,
    blockSeconds: 2,
    rpcs: ["https://base-sepolia-rpc.publicnode.com", "https://sepolia.base.org"]
  }
];
async function rpcCall(url, method, params) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.timeout(12e3)
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const d = await res.json();
  if (d.error) throw new Error(d.error.message || "rpc error");
  return d.result;
}
async function assessChain(cfg) {
  const base = await Promise.all(cfg.rpcs.map(async (rpc) => {
    const notes = [];
    try {
      const [cidHex, bnHex] = await Promise.all([rpcCall(rpc, "eth_chainId", []), rpcCall(rpc, "eth_blockNumber", [])]);
      const chainId = parseInt(cidHex, 16);
      const latestBlock = parseInt(bnHex, 16);
      const blk = await rpcCall(rpc, "eth_getBlockByNumber", [bnHex, false]);
      const latestTs = blk?.timestamp ? parseInt(blk.timestamp, 16) : null;
      const ageSeconds = latestTs ? Math.max(0, Math.floor(Date.now() / 1e3) - latestTs) : null;
      if (chainId !== cfg.chainId) notes.push(`wrong chain: reports ${chainId}, expected ${cfg.chainId}`);
      return { rpc, reachable: true, chainId, latestBlock, latestTs, ageSeconds, hashAtTarget: null, verdict: "OK", notes };
    } catch (e) {
      notes.push(`unreachable: ${e.message}`);
      return { rpc, reachable: false, chainId: null, latestBlock: null, latestTs: null, ageSeconds: null, hashAtTarget: null, verdict: "FAIL", notes };
    }
  }));
  const heights = base.filter((p) => p.reachable && p.latestBlock != null).map((p) => p.latestBlock);
  const consensusBlock = heights.length ? Math.max(...heights) : null;
  const targetBlock = consensusBlock != null ? consensusBlock - 5 : null;
  if (targetBlock != null) {
    const targetHex = "0x" + targetBlock.toString(16);
    await Promise.all(base.map(async (p) => {
      if (!p.reachable) return;
      try {
        const blk = await rpcCall(p.rpc, "eth_getBlockByNumber", [targetHex, false]);
        p.hashAtTarget = blk?.hash ?? null;
      } catch {
        p.notes.push("could not read target block");
      }
    }));
  }
  const hashes = base.filter((p) => p.hashAtTarget).map((p) => p.hashAtTarget);
  const majorityHashAtTarget = hashes.length ? [...new Set(hashes)].map((h) => ({ h, n: hashes.filter((x) => x === h).length })).sort((a, b) => b.n - a.n)[0].h : null;
  for (const p of base) {
    if (!p.reachable) {
      p.verdict = "FAIL";
      continue;
    }
    if (p.chainId !== cfg.chainId) {
      p.verdict = "FAIL";
      continue;
    }
    if (majorityHashAtTarget && p.hashAtTarget && p.hashAtTarget !== majorityHashAtTarget) {
      p.verdict = "INCONSISTENT";
      p.notes.push("block hash disagrees with the majority at the same height");
      continue;
    }
    const behind = consensusBlock != null && p.latestBlock != null ? consensusBlock - p.latestBlock : 0;
    const staleAfter = cfg.blockSeconds * 20 + 30;
    if (behind > 15) {
      p.verdict = "DEGRADED";
      p.notes.push(`behind consensus by ${behind} blocks`);
    } else if (p.ageSeconds != null && p.ageSeconds > staleAfter) {
      p.verdict = "DEGRADED";
      p.notes.push(`stale: latest block is ${p.ageSeconds}s old`);
    } else p.verdict = "OK";
  }
  const healthy = base.filter((p) => p.verdict === "OK").length;
  const bad = base.filter((p) => p.verdict !== "OK");
  const summary = bad.length === 0 ? `All ${base.length} RPC endpoints healthy and consistent at block ${consensusBlock}.` : `${healthy}/${base.length} healthy. Issues: ${bad.map((p) => `${new URL(p.rpc).host} (${p.verdict})`).join(", ")}.`;
  return { chain: cfg.name, chainId: cfg.chainId, consensusBlock, majorityHashAtTarget, targetBlock, probes: base, healthy, total: base.length, summary };
}
function renderAssurance(a) {
  const L = [];
  L.push(`Blockchain infrastructure assurance \u2014 ${a.chain} (chainId ${a.chainId})`);
  L.push(`Consensus block ${a.consensusBlock ?? "n/a"} \xB7 hash-checked at block ${a.targetBlock ?? "n/a"}`);
  for (const p of a.probes) {
    const mark = p.verdict === "OK" ? "OK \u2705" : p.verdict === "FAIL" ? "FAIL \u26D4" : p.verdict === "INCONSISTENT" ? "INCONSISTENT \u26D4" : "DEGRADED \u26A0\uFE0F";
    L.push(`  ${mark}  ${new URL(p.rpc).host}${p.latestBlock != null ? ` \xB7 block ${p.latestBlock}` : ""}${p.ageSeconds != null ? ` \xB7 ${p.ageSeconds}s old` : ""}`);
    for (const n of p.notes) L.push(`         ${n}`);
  }
  L.push(`  ${a.summary}`);
  return L.join("\n");
}
async function assessAll(ids) {
  const chains = ids && ids.length ? CHAINS.filter((c) => ids.includes(c.id)) : CHAINS;
  return Promise.all(chains.map(assessChain));
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const ids = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  for (const a of await assessAll(ids)) {
    console.log("\n" + "=".repeat(72));
    console.log(renderAssurance(a));
  }
}

// apisrc/rpc.ts
var config = { maxDuration: 30 };
var PER_IP_PER_DAY = 60;
var hits = /* @__PURE__ */ new Map();
function overLimit(ip) {
  const day = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
  const h = hits.get(ip);
  if (!h || h.day !== day) {
    hits.set(ip, { day, n: 1 });
    return false;
  }
  if (h.n >= PER_IP_PER_DAY) return true;
  h.n += 1;
  return false;
}
async function handler(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "anon";
  if (overLimit(ip)) {
    res.status(429).json({ error: "daily limit reached for this IP, try again tomorrow" });
    return;
  }
  try {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const ids = Array.isArray(body.chains) ? body.chains.map((c) => String(c)) : void 0;
    const results = await assessAll(ids);
    res.status(200).json({ chains: results, generatedAt: (/* @__PURE__ */ new Date()).toISOString() });
  } catch (e) {
    res.status(200).json({ error: `the assessment did not complete: ${e.message}` });
  }
}
export {
  config,
  handler as default
};
