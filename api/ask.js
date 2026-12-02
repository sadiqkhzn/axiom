// src/direct.ts
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// src/telegraph.ts
var BASE_SEPOLIA = "eip155:84532";
var ETHEREUM_SEPOLIA = "eip155:11155111";
var TEST_NETWORKS = [ETHEREUM_SEPOLIA, BASE_SEPOLIA];
var TEST_USDC = {
  [ETHEREUM_SEPOLIA]: "0xcc194e1a843B658526D0D5C431f670028582Ae17",
  [BASE_SEPOLIA]: "0x036CbD53842c5426634e7929541eC2318f3dCF7e"
};
var isTestUsdc = (network, asset) => !!asset && TEST_USDC[network]?.toLowerCase() === asset.toLowerCase();
var DEFAULT_NODE = "https://devnode.telegraphprotocol.com";
var TelegraphError = class extends Error {
  code;
  details;
  constructor(code, message, details) {
    super(message);
    this.code = code;
    this.details = details;
  }
};
var MemorySpendStore = class {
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
var SpendLimiter = class {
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
var isAmount = (value) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
var PaymentGuard = class {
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
var PAID_TIMEOUT_MS = 45e3;
var PAYMENT_RETRIES = 4;
var TelegraphClient = class {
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

// src/direct.ts
var SPECIALISTS = {
  // endpoint + param are each miner's CANONICAL intent_mapping values (not the public alias), so the node's
  // direct-by-id buy matches what the miner serves.
  // Registration IDs (the node retired the old YAML IDs 731002/731005/731006 on 3 Dec — direct-by-id now needs these).
  SANCTIONS_SCREENING_MATCH_GENERAL: { minerId: "5298", method: "GET", endpoint: "/screen", param: "name", label: "Sanctions screen" },
  B2B_IDENTITY_ENRICHMENT_GENERAL: { minerId: "5300", method: "GET", endpoint: "/enrich", param: "name", label: "B2B identity" },
  URL_SAFE_GENERAL: { minerId: "5297", method: "GET", endpoint: "/url-scan", param: "url", label: "URL/TLS safety" }
};
function classify(task) {
  const t = task.toLowerCase();
  if (/\b(sanction|ofac|sdn|watch\s?list|blocklist|embargo)/.test(t)) return "SANCTIONS_SCREENING_MATCH_GENERAL";
  if (/\bhttps?:\/\/|\b(tls|ssl|certificate|domain safe|url safe|is .* safe)\b/.test(t)) return "URL_SAFE_GENERAL";
  if (/\b(company|entity|lei|legal name|jurisdiction|incorporat|who is .*(ltd|inc|corp|pty)|enrich)\b/.test(t)) return "B2B_IDENTITY_ENRICHMENT_GENERAL";
  return null;
}
var SUBJECT_STOP = new Set(
  "ofac sdn ofsi un eu uk us usa lei tls ssl url ssn vat iban swift bic treasury sanction sanctions sanctioned watchlist watch blocklist blacklist embargo listed company companies entity entities business firm legal jurisdiction incorporated registered exact government a an the is are was were be been do does did can could would should it on in of to for by with from against per and or not any all please check screen screened scan lookup look resolve enrich verify about who what which whose when where why how tell me give show list lists name named".split(
    /\s+/
  )
);
var stripEdges = (w) => w.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, "");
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

// src/answer_check.ts
var NON_ANSWER = /\b(found nothing|no answer|not available|cannot provide|could not|unable to|no data|n\/?a)\b/i;
var MARKUP = /<\/?(html|body|head|div|span|table|p|a|script|!doctype)[\s>]/i;
var STOP = new Set("is are was the a an on in of to for and or not it its be do does did can could with from this that what which who whose when where why how list name on-chain are you your please check screen scan sanctions sanctioned list lists safe right now exact".split(/\s+/));
function answerText(r) {
  const a = r.answer;
  if (a == null) return "";
  if (typeof a === "string") return a;
  return String(a.answer ?? a.summary ?? a.text ?? JSON.stringify(a));
}
function addressesTask(task, text) {
  const lc = text.toLowerCase();
  const toks = task.toLowerCase().replace(/[^\p{L}\p{N}.\-\s]/gu, " ").split(/\s+/).filter((t) => t.length > 3 && !STOP.has(t));
  if (toks.length === 0) return true;
  return toks.some((t) => lc.includes(t));
}
function checkAnswer(r, task) {
  const flags = [];
  const reasons = [];
  const text = answerText(r);
  const receipted = !!(r.signalHash || r.receiptHash);
  if (r.error) {
    flags.push("ERROR");
    reasons.push(`the call errored: ${r.error}`);
  }
  if (!receipted) {
    flags.push("UNRECEIPTED");
    reasons.push("no receipt or signal hash \u2014 the answer cannot be re-checked on the node");
  }
  if (MARKUP.test(text)) {
    flags.push("NOT_DATA");
    reasons.push("the answer is markup (an HTML page), not structured data");
  }
  if (!text.trim()) {
    flags.push("EMPTY");
    reasons.push("the answer is empty");
  } else if (NON_ANSWER.test(text) && text.length < 160) {
    flags.push("NON_ANSWER");
    reasons.push("the answer declines or says it found nothing");
  }
  if (text.trim() && !MARKUP.test(text) && !addressesTask(task, text)) {
    flags.push("OFF_TOPIC");
    reasons.push("the answer does not restate or address what was asked");
  }
  const hard = flags.some((f) => ["ERROR", "EMPTY", "NOT_DATA", "NON_ANSWER"].includes(f));
  const soft = flags.some((f) => ["UNRECEIPTED", "OFF_TOPIC"].includes(f));
  const verdict = hard ? "REJECT" : soft ? "FLAG" : "PASS";
  return { verdict, flags, reasons, receipted };
}
async function askChecked(task) {
  const r = await runDirect(task);
  return { ...r, check: checkAnswer(r, task) };
}
function renderChecked(r) {
  const mark = r.check.verdict === "PASS" ? "PASS \u2705" : r.check.verdict === "REJECT" ? "REJECT \u26D4" : "FLAG \u26A0\uFE0F";
  const a = typeof r.answer === "string" ? r.answer : JSON.stringify(r.answer?.answer ?? r.answer);
  const L = [`Answer check \u2014 ${mark}`, `  answer: ${String(a).slice(0, 120)}`, `  miner: ${r.minerId ?? "ranked"} \xB7 receipt: ${r.receiptHash ? "yes" : "no"} \xB7 signal: ${r.signalHash ? "yes" : "no"}`];
  for (const reason of r.check.reasons) L.push(`  \u2022 ${reason}`);
  return L.join("\n");
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const task = process.argv.slice(2).join(" ").trim() || "Is binance.com safe right now?";
  console.log(renderChecked(await askChecked(task)));
}

// apisrc/ask.ts
var config = { maxDuration: 60 };
var PER_IP_PER_DAY = 20;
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
  if (req.method !== "POST") {
    res.status(405).json({ error: "use POST" });
    return;
  }
  const task = String(req.body?.task ?? "").slice(0, 300).trim();
  if (!task) {
    res.status(400).json({ error: "give a task" });
    return;
  }
  const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "anon";
  if (overLimit(ip)) {
    res.status(429).json({ error: "daily limit reached for this IP, try again tomorrow" });
    return;
  }
  if (!process.env.EVM_PRIVATE_KEY) {
    res.status(500).json({ error: "server wallet not configured" });
    return;
  }
  const r = await runDirect(task);
  if (r.error || r.answer == null) {
    res.status(200).json({ error: `the answer did not complete: ${r.error ?? "no answer returned"}` });
    return;
  }
  const a = r.answer;
  const answer = typeof a === "string" ? a : a?.summary || a?.answer || JSON.stringify(a);
  const check = checkAnswer(r, task);
  res.status(200).json({
    answer,
    specialist: r.specialist ?? "ranked specialist",
    route: r.route ?? "ranked",
    intent: r.intent,
    costUsd: r.costUsd ?? 0.01,
    receiptHash: r.receiptHash ?? "",
    signalHash: r.signalHash ?? "",
    verified: r.verified ?? false,
    check
  });
}
export {
  config,
  handler as default
};
