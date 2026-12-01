var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __esm = (fn, res, err) => function __init() {
  if (err) throw err[0];
  try {
    return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
  } catch (e) {
    throw err = [e], e;
  }
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// src/telegraph.ts
function decodeBase64Json(header) {
  if (!header) return null;
  try {
    return JSON.parse(Buffer.from(header, "base64").toString("utf8"));
  } catch {
    return null;
  }
}
function quoteFromChallenge(header) {
  const option = decodeBase64Json(header)?.accepts?.find((a) => a.scheme === "exact" && isTestUsdc(a.network, a.asset));
  if (!option || !/^\d+$/.test(String(option.amount)) || !option.asset) return null;
  return { amountUusdc: Number(option.amount), payTo: option.payTo, network: option.network, asset: option.asset };
}
function sameJson(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => sameJson(a[k], b[k]));
}
async function checkPurchase(client, purchase) {
  if (!purchase.signalHash) throw new TelegraphError("NO_SIGNAL", "this purchase has no signal hash to check");
  const record = await client.signal(purchase.signalHash);
  if (!record) return { signalHash: purchase.signalHash, published: false, nodeVerified: null, sameAnswer: null, sameMiner: null, record: null };
  return {
    signalHash: purchase.signalHash,
    published: record.signal_hash === purchase.signalHash,
    nodeVerified: record.verification?.verified ?? null,
    sameAnswer: "response" in record.payload ? sameJson(record.payload.response, purchase.result) : null,
    sameMiner: record.payload.subnet_id ? record.payload.subnet_id === purchase.minerId : null,
    record
  };
}
var BASE_SEPOLIA, ETHEREUM_SEPOLIA, TEST_NETWORKS, TEST_USDC, isTestUsdc, DEFAULT_NODE, TelegraphError, MemorySpendStore, SpendLimiter, isAmount, PaymentGuard, PAID_TIMEOUT_MS, PAYMENT_RETRIES, TelegraphClient;
var init_telegraph = __esm({
  "src/telegraph.ts"() {
    BASE_SEPOLIA = "eip155:84532";
    ETHEREUM_SEPOLIA = "eip155:11155111";
    TEST_NETWORKS = [ETHEREUM_SEPOLIA, BASE_SEPOLIA];
    TEST_USDC = {
      [ETHEREUM_SEPOLIA]: "0xcc194e1a843B658526D0D5C431f670028582Ae17",
      [BASE_SEPOLIA]: "0x036CbD53842c5426634e7929541eC2318f3dCF7e"
    };
    isTestUsdc = (network, asset) => !!asset && TEST_USDC[network]?.toLowerCase() === asset.toLowerCase();
    DEFAULT_NODE = "https://devnode.telegraphprotocol.com";
    TelegraphError = class extends Error {
      code;
      details;
      constructor(code, message, details) {
        super(message);
        this.code = code;
        this.details = details;
      }
    };
    MemorySpendStore = class {
      day = "";
      total = 0;
      roll(day) {
        if (day !== this.day) {
          this.day = day;
          this.total = 0;
        }
      }
      async reserve(day, amount, cap) {
        this.roll(day);
        if (this.total + amount > cap) return false;
        this.total += amount;
        return true;
      }
      async spent(day) {
        this.roll(day);
        return this.total;
      }
    };
    SpendLimiter = class {
      perCall;
      daily;
      now;
      store;
      constructor(options) {
        this.perCall = options.perCallUusdc;
        this.daily = options.dailyUusdc;
        this.now = options.now ?? (() => /* @__PURE__ */ new Date());
        this.store = options.store ?? new MemorySpendStore();
      }
      today() {
        return this.now().toISOString().slice(0, 10);
      }
      validate(amount) {
        if (!isAmount(amount)) throw new TelegraphError("BAD_AMOUNT", `refusing to pay a non-numeric or negative amount (${String(amount)})`);
        if (amount > this.perCall) throw new TelegraphError("OVER_PER_CALL_CAP", `quoted ${amount} uUSDC is over the per-call cap of ${this.perCall}`);
      }
      async fromStore(read) {
        try {
          return await read();
        } catch (error) {
          throw new TelegraphError("SPEND_RECORD_UNAVAILABLE", `the spending record could not be reached, so nothing is paid (${error.message})`);
        }
      }
      // Before asking to pay: refuses early, but binds nothing. Only reserve() counts money.
      async check(amount) {
        this.validate(amount);
        const spent = await this.fromStore(() => this.store.spent(this.today()));
        if (spent + amount > this.daily) throw new TelegraphError("OVER_DAILY_CAP", `quoted ${amount} uUSDC would pass the daily cap of ${this.daily} (spent ${spent})`);
      }
      // Counts the amount against today's cap, or refuses. Called just before a payment is signed.
      async reserve(amount) {
        this.validate(amount);
        const reserved = await this.fromStore(() => this.store.reserve(this.today(), amount, this.daily));
        if (!reserved) throw new TelegraphError("OVER_DAILY_CAP", `quoted ${amount} uUSDC would pass the daily cap of ${this.daily}`);
      }
      async spent() {
        return this.fromStore(() => this.store.spent(this.today()));
      }
    };
    isAmount = (value) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
    PaymentGuard = class {
      limiter;
      expected = null;
      constructor(limiter) {
        this.limiter = limiter;
      }
      expect(quote) {
        this.expected = quote;
      }
      clear() {
        this.expected = null;
      }
      // Returns why the payment must not be signed, or null after counting it against the caps.
      async authorize(terms) {
        const quote = this.expected;
        if (!quote) return "no purchase is in progress";
        if (terms.scheme !== "exact" || !TEST_NETWORKS.includes(terms.network)) return `only exact payments on ${TEST_NETWORKS.join(" or ")} are allowed`;
        if (terms.network !== quote.network) return "network differs from the quote";
        if (!/^\d+$/.test(terms.amount) || Number(terms.amount) !== quote.amountUusdc) return `amount ${terms.amount} differs from the quoted ${quote.amountUusdc}`;
        if (terms.payTo.toLowerCase() !== quote.payTo.toLowerCase()) return "pay-to address differs from the quote";
        if (terms.asset.toLowerCase() !== quote.asset.toLowerCase()) return "asset differs from the quote";
        try {
          await this.limiter.reserve(quote.amountUusdc);
        } catch (error) {
          return error.message;
        }
        return null;
      }
    };
    PAID_TIMEOUT_MS = 45e3;
    PAYMENT_RETRIES = 4;
    TelegraphClient = class {
      node;
      fetchFn;
      payingFetch;
      limiter;
      guard;
      sleep;
      // One payment at a time from this wallet: concurrent x402 payments collide on the nonce.
      queue = Promise.resolve();
      // A paying fetch must come with the PaymentGuard its signer consults (see wallet.ts), or nothing binds what it signs.
      constructor(options) {
        if (options.payingFetch && !options.guard) throw new TelegraphError("NO_GUARD", "a paying fetch needs the PaymentGuard its signer was built with");
        this.guard = options.guard ?? null;
        this.node = (options.nodeUrl ?? DEFAULT_NODE).replace(/\/+$/, "");
        this.fetchFn = options.fetchFn ?? fetch;
        this.payingFetch = options.payingFetch ?? null;
        this.limiter = options.limiter;
        this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
      }
      async getJson(path) {
        const response = await this.fetchFn(`${this.node}${path}`, { signal: AbortSignal.timeout(15e3) });
        if (!response.ok) throw new TelegraphError(`HTTP_${response.status}`, `Telegraph ${path}: HTTP ${response.status}`);
        return await response.json();
      }
      async miners(intent, limit = 50) {
        const body = await this.getJson(`/api/miners?intent=${encodeURIComponent(intent)}&limit=${limit}`);
        return Array.isArray(body) ? body : body.miners;
      }
      async intents() {
        return (await this.getJson("/engine/v1/intents")).intents;
      }
      // The unpaid request costs nothing and returns the price.
      async quote(path, body) {
        const response = await this.fetchFn(`${this.node}${path}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(15e3)
        });
        if (response.status !== 402) throw new TelegraphError("NO_CHALLENGE", `expected a 402 price quote from ${path}, got HTTP ${response.status}`);
        const quote = quoteFromChallenge(response.headers.get("payment-required"));
        if (!quote) throw new TelegraphError("NO_TEST_NETWORK_OPTION", `the challenge from ${path} offers no exact test-USDC payment on a supported test network (${TEST_NETWORKS.join(", ")})`);
        return quote;
      }
      ask(query, context) {
        return this.buy("/engine/v1/ask", context ? { query, context } : { query });
      }
      // Names the intent instead of describing it in words, so the node cannot route the request to another intent family.
      askIntent(intent, params) {
        return this.buy("/engine/v1/ask", { intent, params });
      }
      askMiner(minerId, method, endpoint, payload) {
        return this.buy(`/engine/v1/ask/${encodeURIComponent(minerId)}`, { method, endpoint, payload });
      }
      buy(path, body) {
        const run = this.queue.then(() => this.buyNow(path, body));
        this.queue = run.catch(() => void 0);
        return run;
      }
      async buyNow(path, body) {
        if (!this.payingFetch) throw new TelegraphError("NO_WALLET", "no paying wallet is configured (set the burner wallet key)");
        const quote = await this.quote(path, body);
        await this.limiter.check(quote.amountUusdc);
        const started = Date.now();
        const deadline = AbortSignal.timeout(PAID_TIMEOUT_MS);
        let response = null;
        this.guard.expect(quote);
        try {
          for (let attempt = 0; attempt <= PAYMENT_RETRIES; attempt++) {
            response = await this.payingFetch(`${this.node}${path}`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(body),
              signal: deadline
            });
            if (response.status !== 402 || attempt === PAYMENT_RETRIES) break;
            await this.sleep(Math.floor(Math.min(4e3, 400 * 2 ** attempt) * (0.5 + Math.random() * 0.5)));
          }
        } catch (error) {
          if (error instanceof TelegraphError) throw error;
          throw new TelegraphError("PAYMENT_FAILED", `payment not completed: ${error.message}`);
        } finally {
          this.guard.clear();
        }
        const data = await response.json().catch(() => null);
        if (response.status === 402) throw new TelegraphError("PAYMENT_NOT_ACCEPTED", "payment was not accepted after retries");
        if (response.status === 422) throw new TelegraphError("PREDICTED_TO_FAIL", data?.error ?? "request is predicted to fail", data);
        if (!response.ok || !data) throw new TelegraphError(`HTTP_${response.status}`, data?.error ?? `Telegraph answered HTTP ${response.status}`, data);
        const receipt = decodeBase64Json(response.headers.get("x-telegraph-receipt"));
        const signalHash = data.signal_hash ?? null;
        return {
          minerId: data.miner_id ?? "",
          minerName: data.miner_name ?? "",
          intent: data.intent ?? null,
          endpoint: data.endpoint ?? null,
          reasoning: data.reasoning ?? null,
          result: (signalHash ? await this.recordedAnswer(signalHash) : void 0) ?? data.result ?? null,
          costUsd: data.cost_usd ?? quote.amountUusdc / 1e6,
          durationMs: data.duration_ms ?? Date.now() - started,
          signalHash,
          receipt
        };
      }
      // The answer in the paid reply is a shortened copy (some fields only, an empty list sent as null). The full answer
      // the miner returned is what the node records under the signal hash, and what checkPurchase compares a pack against,
      // so that is the one kept. The lookup is free; if the record is not there yet, the reply's copy is kept instead.
      async recordedAnswer(signalHash) {
        for (let attempt = 0; attempt < 2; attempt++) {
          const record = await this.signal(signalHash).catch(() => null);
          if (record?.signal_hash === signalHash && record.payload && "response" in record.payload) return record.payload.response;
          if (attempt === 0) await this.sleep(1e3);
        }
        return void 0;
      }
      async signal(hash) {
        const response = await this.fetchFn(`${this.node}/engine/v1/signal/${encodeURIComponent(hash)}`, { signal: AbortSignal.timeout(15e3) });
        if (response.status === 404) return null;
        if (!response.ok) throw new TelegraphError(`HTTP_${response.status}`, `signal lookup: HTTP ${response.status}`);
        return await response.json();
      }
    };
  }
});

// src/wallet.ts
import { x402Client } from "@x402/core/client";
import { ExactEvmScheme } from "@x402/evm";
import { wrapFetchWithPayment } from "@x402/fetch";
import { privateKeyToAccount } from "viem/accounts";
function payingFetchFromKey(privateKey, guard) {
  if (!privateKey) throw new TelegraphError("NO_WALLET", "EVM_PRIVATE_KEY is not set");
  if (!/^0x[0-9a-fA-F]{64}$/.test(privateKey)) throw new TelegraphError("BAD_WALLET_KEY", "EVM_PRIVATE_KEY must be 0x followed by 64 hex characters");
  const account = privateKeyToAccount(privateKey);
  const client = new x402Client();
  for (const network of TEST_NETWORKS) client.register(network, new ExactEvmScheme(account));
  client.setSpendControls({ allowedAssets: [{ network: ETHEREUM_SEPOLIA, asset: TEST_USDC[ETHEREUM_SEPOLIA] }] });
  client.onBeforePaymentCreation(async ({ selectedRequirements: terms }) => {
    const reason = await guard.authorize(terms);
    return reason ? { abort: true, reason } : void 0;
  });
  return { fetch: wrapFetchWithPayment(fetch, client), address: account.address };
}
var init_wallet = __esm({
  "src/wallet.ts"() {
    init_telegraph();
  }
});

// src/direct.ts
var direct_exports = {};
__export(direct_exports, {
  classify: () => classify,
  runDirect: () => runDirect
});
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
function classify(task) {
  const t = task.toLowerCase();
  if (/\b(sanction|ofac|sdn|watch\s?list|blocklist|embargo)/.test(t)) return "SANCTIONS_SCREENING_MATCH_GENERAL";
  if (/\bhttps?:\/\/|\b(tls|ssl|certificate|domain safe|url safe|is .* safe)\b/.test(t)) return "URL_SAFE_GENERAL";
  if (/\b(company|entity|lei|legal name|jurisdiction|incorporat|who is .*(ltd|inc|corp|pty)|enrich)\b/.test(t)) return "B2B_IDENTITY_ENRICHMENT_GENERAL";
  return null;
}
function subjectOf(task, intent) {
  if (intent === "URL_SAFE_GENERAL") {
    const u = task.match(/\bhttps?:\/\/\S+/i);
    if (u) return u[0].replace(/[).,?!"'”’]+$/, "");
    const d = task.match(/\b([a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/\S*)?)/i);
    if (d) return `https://${d[1].replace(/[).,?!"'”’]+$/, "")}`;
  }
  const quoted = task.match(/["'“‘]([^"'”’]{2,})["'”’]/);
  if (quoted) return quoted[1].trim();
  const tokens = task.replace(/[?.!,;:]+/g, " ").split(/\s+/).filter(Boolean);
  const isEntity = (w) => {
    const bare = stripEdges(w);
    if (!bare || SUBJECT_STOP.has(bare.toLowerCase())) return false;
    return /^[A-Z]/.test(bare) || /\d/.test(bare);
  };
  let best = [];
  let cur = [];
  for (const w of tokens) {
    if (isEntity(w)) {
      cur.push(stripEdges(w));
      if (cur.length > best.length) best = cur.slice();
    } else cur = [];
  }
  if (best.length) return best.join(" ");
  return task.replace(/^[^A-Za-z0-9]*/, "").replace(
    /\b(please|is|are|was|does|do|did|check|screen|scan|look\s*up|resolve|enrich|verify|tell me about|who\s+is|what\s+is|the\s+company|the\s+entity|company|entity|the|on|in|of|to|for|against|per|any|a|an|exact|lei|ofac|sdn|ofsi|sanctions?|sanctioned|watch\s*list|blocklist|embargo|government|list|name)\b/gi,
    " "
  ).replace(/[?.]+\s*$/, "").replace(/["'“”‘’]/g, "").replace(/\s+/g, " ").trim() || task.trim();
}
function loadKey() {
  if (process.env.EVM_PRIVATE_KEY) return process.env.EVM_PRIVATE_KEY;
  const envPath = fileURLToPath(new URL("../.env", import.meta.url));
  const m = readFileSync(envPath, "utf8").match(/^EVM_PRIVATE_KEY=(.+)$/m);
  if (!m) throw new Error("EVM_PRIVATE_KEY not found in .env (copy .env.example to .env and set it)");
  return m[1].trim();
}
async function runDirect(task, forcedIntent) {
  const t0 = Date.now();
  const mapped = forcedIntent || classify(task);
  const spec = mapped && SPECIALISTS[mapped] ? SPECIALISTS[mapped] : null;
  const route = spec ? "specialist" : "ranked";
  const base = {
    task,
    intent: spec ? mapped : forcedIntent ?? null,
    specialist: spec ? spec.label : "ranked routing",
    route,
    minerId: spec ? spec.minerId : null,
    answer: null,
    costUsd: null,
    receiptHash: null,
    signalHash: null,
    verified: null,
    ms: 0
  };
  const limiter = new SpendLimiter({ perCallUusdc: 5e4, dailyUusdc: 5e5, store: new MemorySpendStore() });
  const guard = new PaymentGuard(limiter);
  const wallet = payingFetchFromKey(loadKey(), guard);
  const client = new TelegraphClient({ payingFetch: wallet.fetch, guard, limiter });
  try {
    const buy = spec ? await client.askMiner(spec.minerId, spec.method, spec.endpoint, { [spec.param]: subjectOf(task, mapped) }) : await client.ask(task);
    let verified = null;
    if (buy.signalHash) {
      const chk = await checkPurchase(client, buy).catch(() => null);
      verified = chk ? chk.published && (chk.nodeVerified ?? false) && (chk.sameAnswer ?? false) : null;
    }
    return {
      task,
      intent: buy.intent ?? base.intent,
      specialist: spec ? spec.label : buy.minerName || "ranked routing",
      route,
      minerId: buy.minerId || base.minerId,
      answer: buy.result,
      costUsd: buy.costUsd,
      receiptHash: buy.receipt?.receipt_hash ?? null,
      signalHash: buy.signalHash,
      verified,
      ms: Date.now() - t0
    };
  } catch (err) {
    return { ...base, ms: Date.now() - t0, error: err.message };
  }
}
var SPECIALISTS, SUBJECT_STOP, stripEdges;
var init_direct = __esm({
  async "src/direct.ts"() {
    init_telegraph();
    init_wallet();
    SPECIALISTS = {
      // endpoint + param are each miner's CANONICAL intent_mapping values (not the public alias), so the node's
      // direct-by-id buy matches what the miner serves.
      SANCTIONS_SCREENING_MATCH_GENERAL: { minerId: "731002", method: "GET", endpoint: "/screen", param: "name", label: "Sanctions screen" },
      B2B_IDENTITY_ENRICHMENT_GENERAL: { minerId: "731005", method: "GET", endpoint: "/enrich", param: "name", label: "B2B identity" },
      URL_SAFE_GENERAL: { minerId: "731006", method: "GET", endpoint: "/url-scan", param: "url", label: "URL/TLS safety" }
    };
    SUBJECT_STOP = new Set(
      "ofac sdn ofsi un eu uk us usa lei tls ssl url ssn vat iban swift bic treasury sanction sanctions sanctioned watchlist watch blocklist blacklist embargo listed company companies entity entities business firm legal jurisdiction incorporated registered exact government a an the is are was were be been do does did can could would should it on in of to for by with from against per and or not any all please check screen screened scan lookup look resolve enrich verify about who what which whose when where why how tell me give show list lists name named".split(
        /\s+/
      )
    );
    stripEdges = (w) => w.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, "");
    if (import.meta.url === `file://${process.argv[1]}`) {
      const args = process.argv.slice(2);
      let forced;
      const ix = args.indexOf("--intent");
      if (ix >= 0) {
        forced = args[ix + 1];
        args.splice(ix, 2);
      }
      const task = args.join(" ").trim();
      if (!task) {
        console.error('usage: node direct.ts [--intent INTENT] "<task>"');
        process.exit(1);
      }
      const out = await runDirect(task, forced);
      console.log(JSON.stringify(out, null, 2));
    }
  }
});

// src/rpc_assurance.ts
var CHAINS = [
  {
    id: "eth-sepolia",
    name: "Ethereum Sepolia",
    chainId: 11155111,
    blockSeconds: 12,
    rpcs: ["https://ethereum-sepolia-rpc.publicnode.com", "https://sepolia.gateway.tenderly.co"]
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

// src/statseeker.ts
import tls from "node:tls";
import { lookup } from "node:dns/promises";
import { fileURLToPath as fileURLToPath2 } from "node:url";
import { readFileSync as readFileSync2 } from "node:fs";
function hasWallet() {
  if (process.env.EVM_PRIVATE_KEY) return true;
  try {
    const envPath = fileURLToPath2(new URL("../.env", import.meta.url));
    return /^EVM_PRIVATE_KEY=.+$/m.test(readFileSync2(envPath, "utf8"));
  } catch {
    return false;
  }
}
var DEFAULT_SLO = { latencyMs: 800, minAvailability: 99, certWarnDays: 30, certRiskDays: 14 };
var PRESETS = {
  walmart: { label: "Walmart", useCase: "#39", host: "www.walmart.com" },
  cvs: { label: "CVS Health", useCase: "#40", host: "www.cvs.com" }
};
async function probeDns(host) {
  const t0 = Date.now();
  try {
    const addrs = await lookup(host, { all: true });
    return { ok: addrs.length > 0, ms: Date.now() - t0, addresses: addrs.map((a) => a.address) };
  } catch (e) {
    return { ok: false, ms: Date.now() - t0, addresses: [], error: e.message };
  }
}
function probeTls(host, port = 443, timeoutMs = 1e4) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    let done = false;
    const finish = (m) => {
      if (!done) {
        done = true;
        resolve(m);
      }
    };
    const socket = tls.connect({ host, port, servername: host, timeout: timeoutMs }, () => {
      const cert = socket.getPeerCertificate();
      const ms = Date.now() - t0;
      const validTo = cert && cert.valid_to ? cert.valid_to : null;
      const days = validTo ? Math.floor((new Date(validTo).getTime() - Date.now()) / 864e5) : null;
      const issuer = cert && cert.issuer && (cert.issuer.O || cert.issuer.CN) || null;
      finish({ ok: true, ms, issuer, validTo, daysToExpiry: days, authorized: socket.authorized });
      socket.end();
    });
    socket.on("error", (e) => finish({ ok: false, ms: Date.now() - t0, issuer: null, validTo: null, daysToExpiry: null, authorized: false, error: e.message }));
    socket.on("timeout", () => {
      socket.destroy();
      finish({ ok: false, ms: Date.now() - t0, issuer: null, validTo: null, daysToExpiry: null, authorized: false, error: "tls handshake timeout" });
    });
  });
}
async function probeHttpOnce(url, timeoutMs = 1e4) {
  const t0 = Date.now();
  try {
    const res = await fetch(url, { method: "GET", redirect: "follow", headers: { "user-agent": "AxiomServiceAssurance/1.0" }, signal: AbortSignal.timeout(timeoutMs) });
    await res.body?.cancel().catch(() => {
    });
    return { ok: res.status < 500, status: res.status, ms: Date.now() - t0 };
  } catch (e) {
    return { ok: false, status: null, ms: Date.now() - t0, error: e.message };
  }
}
function pct(sortedAsc, q) {
  if (sortedAsc.length === 0) return null;
  const idx = Math.min(sortedAsc.length - 1, Math.max(0, Math.ceil(q * sortedAsc.length) - 1));
  return sortedAsc[idx];
}
async function measure(host, opts = {}) {
  const samples = Math.max(1, Math.min(12, opts.samples ?? 5));
  const url = `https://${host}/`;
  const [dns, httpSamples, tlsM] = await Promise.all([
    probeDns(host),
    (async () => {
      const out = [];
      for (let i = 0; i < samples; i++) out.push(await probeHttpOnce(url));
      return out;
    })(),
    probeTls(host)
  ]);
  const okMs = httpSamples.filter((s) => s.ok).map((s) => s.ms).sort((a, b) => a - b);
  const availability = Math.round(httpSamples.filter((s) => s.ok).length / httpSamples.length * 1e3) / 10;
  return {
    host,
    at: (/* @__PURE__ */ new Date()).toISOString(),
    dns,
    tls: tlsM,
    http: {
      samples: httpSamples,
      availability,
      p50: pct(okMs, 0.5),
      p95: pct(okMs, 0.95),
      min: okMs.length ? okMs[0] : null,
      max: okMs.length ? okMs[okMs.length - 1] : null
    }
  };
}
function classifyService(m, slo = DEFAULT_SLO) {
  const reasons = [];
  let verdict = "OK";
  const worse = (v) => {
    const rank = { OK: 0, DEGRADED: 1, AT_RISK: 2, DOWN: 3 };
    if (rank[v] > rank[verdict]) verdict = v;
  };
  const { dns, tls: cert, http } = m;
  const p95 = http.p95;
  if (!dns.ok) {
    worse("DOWN");
    reasons.push(`DNS does not resolve (${dns.error ?? "no addresses"})`);
  }
  if (http.availability < 50) {
    worse("DOWN");
    reasons.push(`availability ${http.availability}% \u2014 service is effectively down`);
  } else if (http.availability < slo.minAvailability) {
    worse("AT_RISK");
    reasons.push(`availability ${http.availability}% is below the ${slo.minAvailability}% SLO`);
  }
  if (p95 != null) {
    if (p95 > slo.latencyMs) {
      worse("AT_RISK");
      reasons.push(`p95 latency ${p95}ms exceeds the ${slo.latencyMs}ms SLO`);
    } else if (p95 > slo.latencyMs * 0.8) {
      worse("DEGRADED");
      reasons.push(`p95 latency ${p95}ms is within 20% of the ${slo.latencyMs}ms SLO`);
    }
  }
  if (!cert.ok) {
    worse("AT_RISK");
    reasons.push(`TLS handshake failed (${cert.error ?? "unknown"})`);
  } else {
    if (!cert.authorized) {
      worse("DEGRADED");
      reasons.push("TLS certificate did not validate against the trust store");
    }
    if (cert.daysToExpiry != null) {
      if (cert.daysToExpiry < 0) {
        worse("DOWN");
        reasons.push(`TLS certificate EXPIRED ${-cert.daysToExpiry} day(s) ago`);
      } else if (cert.daysToExpiry < slo.certRiskDays) {
        worse("AT_RISK");
        reasons.push(`TLS certificate expires in ${cert.daysToExpiry} day(s)`);
      } else if (cert.daysToExpiry < slo.certWarnDays) {
        worse("DEGRADED");
        reasons.push(`TLS certificate expires in ${cert.daysToExpiry} day(s)`);
      }
    }
  }
  if (reasons.length === 0) reasons.push(`available ${http.availability}%, p95 ${p95 ?? "n/a"}ms, cert valid ${cert.daysToExpiry ?? "n/a"} more days`);
  const jitter = p95 != null && http.p50 != null ? p95 - http.p50 : null;
  const headroom = p95 != null ? Math.round((slo.latencyMs - p95) / slo.latencyMs * 1e3) / 10 : null;
  const useCases = {
    "#44 Service assurance": `${verdict} \u2014 ${reasons[0]}.`,
    "#42 Predictive reliability": cert.daysToExpiry != null ? `TLS certificate expires in ${cert.daysToExpiry} day(s) (${cert.daysToExpiry < slo.certRiskDays ? "renew now \u2014 outage window open" : cert.daysToExpiry < slo.certWarnDays ? "renewal due soon" : "healthy"})` + (jitter != null ? `; latency jitter p95\u2212p50 = ${jitter}ms (${jitter > 300 ? "unstable" : "stable"})` : "") : "certificate expiry could not be read" + (jitter != null ? `; latency jitter ${jitter}ms` : ""),
    "#43 Capacity planning": p95 != null ? `measured p95 ${p95}ms vs ${slo.latencyMs}ms SLO \u2192 ${headroom}% latency headroom (${headroom != null && headroom < 0 ? "already breaching" : headroom != null && headroom < 20 ? "near capacity" : "ample"})` : "no successful responses to size capacity from",
    "#41 Network intelligence": dns.ok ? `resolves to ${dns.addresses.length} address(es) [${dns.addresses.slice(0, 3).join(", ")}${dns.addresses.length > 3 ? ", \u2026" : ""}] in ${dns.ms}ms; TLS handshake ${cert.ok ? cert.ms + "ms" : "failed"}` : `DNS does not resolve (${dns.error ?? "no addresses"})`
  };
  const headline = `${verdict}: ${m.host} \u2014 ${reasons[0]}`;
  return { verdict, headline, reasons, useCases };
}
async function attachReceipt(host) {
  if (!hasWallet()) {
    return { attached: false, note: "measurement-only \u2014 set EVM_PRIVATE_KEY to attach a node-verified Telegraph URL/TLS safety receipt (miner 731006)" };
  }
  try {
    const { runDirect: runDirect2 } = await init_direct().then(() => direct_exports);
    const r = await runDirect2(`Is https://${host} safe?`, "URL_SAFE_GENERAL");
    if (r && r.receiptHash) {
      const ans = typeof r.answer === "string" ? r.answer : JSON.stringify(r.answer);
      const safe = /safe|clean|legitimate|no (threat|risk)/i.test(ans) ? true : /malic|phish|scam|unsafe|threat/i.test(ans) ? false : null;
      return { attached: true, verifiedSafe: safe, answer: ans, receiptHash: r.receiptHash, costUsd: r.costUsd ?? null, verified: !!r.verified };
    }
    return { attached: false, note: "Telegraph buy returned no receipt; verdict stands on measurement alone" };
  } catch (e) {
    return { attached: false, note: `Telegraph receipt unavailable (${e.message}); verdict stands on measurement alone` };
  }
}
async function assessService(target, opts = {}) {
  const preset = PRESETS[target.toLowerCase()];
  const host = preset ? preset.host : target.replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  const slo = { ...DEFAULT_SLO, ...opts.slo ?? {} };
  const m = await measure(host, { samples: opts.samples });
  const c = classifyService(m, slo);
  const telegraph = opts.receipt === false ? { attached: false, note: "receipt skipped" } : await attachReceipt(host);
  return { target: host, label: preset?.label, useCase: preset?.useCase, ...c, measured: m, telegraph };
}
function renderStatseeker(a) {
  const L = [];
  const tag = a.label ? `${a.label} (${a.useCase})` : a.target;
  L.push(`SERVICE ASSURANCE \u2014 ${tag}`);
  L.push(`  verdict: ${a.verdict}`);
  for (const r of a.reasons) L.push(`    \xB7 ${r}`);
  L.push("  Statseeker answers:");
  for (const [k, v] of Object.entries(a.useCases)) L.push(`    ${k}: ${v}`);
  if (a.telegraph.attached) L.push(`  Telegraph: verified-safe=${a.telegraph.verifiedSafe} \xB7 receipt ${a.telegraph.receiptHash} \xB7 $${a.telegraph.costUsd} \xB7 verified=${a.telegraph.verified}`);
  else L.push(`  Telegraph: ${a.telegraph.note}`);
  return L.join("\n");
}
async function main() {
  const args = process.argv.slice(2);
  const sloIdx = args.indexOf("--slo");
  const sampIdx = args.indexOf("--samples");
  const slo = sloIdx >= 0 ? { latencyMs: Number(args[sloIdx + 1]) } : void 0;
  const samples = sampIdx >= 0 ? Number(args[sampIdx + 1]) : void 0;
  const targets = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--slo" && args[i - 1] !== "--samples");
  const list = targets.length ? targets : ["walmart", "cvs"];
  for (const t of list) {
    const a = await assessService(t, { slo, samples });
    console.log(renderStatseeker(a));
    console.log("");
  }
}
if (process.argv[1] && fileURLToPath2(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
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
    const svcList = Array.isArray(body.services) ? body.services.map((s) => String(s)) : typeof body.service === "string" ? [body.service] : [];
    if (svcList.length > 0) {
      const slo = Number.isFinite(Number(body.slo)) ? { latencyMs: Number(body.slo) } : void 0;
      const samples = Number.isFinite(Number(body.samples)) ? Number(body.samples) : void 0;
      const receipt = body.receipt === true;
      const services = await Promise.all(
        svcList.slice(0, 5).map((t) => assessService(t, { slo, samples, receipt }))
      );
      res.status(200).json({
        ecosystem: "statseeker",
        useCases: "#39-44",
        presets: Object.keys(PRESETS),
        services,
        generatedAt: (/* @__PURE__ */ new Date()).toISOString()
      });
      return;
    }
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
