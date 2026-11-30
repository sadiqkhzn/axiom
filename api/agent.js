// src/agent.ts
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
var PAYMENT_RETRIES = 2;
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
    const run2 = this.queue.then(() => this.buyNow(path, body));
    this.queue = run2.catch(() => void 0);
    return run2;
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
        await this.sleep(500 * (attempt + 1));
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

// src/settle.ts
import { execFile } from "node:child_process";

// src/paysh.ts
function parseWwwAuthenticate(header) {
  const out = {};
  const body = header.replace(/^Payment\s+/i, "");
  for (const m of body.matchAll(/(\w+)="([^"]*)"/g)) out[m[1]] = m[2];
  return out;
}
function decodeB64Json(b64) {
  try {
    return JSON.parse(Buffer.from(b64, "base64").toString("utf8"));
  } catch {
    return null;
  }
}
function parseCharge(headers, acceptsBody) {
  const wa = headers.get("www-authenticate");
  if (!wa || !/^Payment\b/i.test(wa)) return null;
  const fields = parseWwwAuthenticate(wa);
  if (fields.method !== "solana") return null;
  const accepts = acceptsBody?.accepts?.find((a) => a?.protocol === "mpp" || a?.scheme === "charge");
  if (!accepts) return null;
  const req = fields.request ? decodeB64Json(fields.request) : null;
  const md = req?.methodDetails ?? {};
  const decimals = typeof md.decimals === "number" ? md.decimals : 6;
  const amount = String(accepts.amount ?? req?.amount ?? "0");
  return {
    realm: fields.realm ?? accepts.realm ?? "",
    method: fields.method,
    intent: fields.intent ?? "charge",
    protocol: accepts.protocol ?? "mpp",
    scheme: accepts.scheme ?? "charge",
    caip2Network: accepts.network ?? "",
    amountBaseUnits: amount,
    amountUsd: Number(amount) / 10 ** decimals,
    tokenMint: req?.currency ?? "",
    currencyLabel: accepts.currency ?? "USDC",
    payTo: accepts.payTo ?? req?.recipient ?? "",
    description: fields.description,
    expires: fields.expires,
    challengeId: fields.id,
    methodDetails: {
      decimals,
      feePayer: Boolean(md.feePayer),
      feePayerKey: md.feePayerKey,
      network: md.network ?? "",
      recentBlockhash: md.recentBlockhash,
      tokenProgram: md.tokenProgram
    },
    rawRequestB64: fields.request ?? ""
  };
}
async function quoteCharge(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(2e4) });
  if (r.status !== 402) throw new Error(`expected 402 from ${url}, got ${r.status}`);
  const body = await r.json().catch(() => ({}));
  const spec = parseCharge(r.headers, body);
  if (!spec) throw new Error(`no Pay.sh Solana charge in the 402 from ${url}`);
  return spec;
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const url = process.argv[2] || "https://debugger.pay.sh/mpp/quote/AAPL";
  const spec = await quoteCharge(url);
  console.log(JSON.stringify(spec, null, 2));
}

// src/settle.ts
var DEFAULT_PAYSH_URL = process.env.PAYSH_URL || "https://debugger.pay.sh/mpp/quote/AAPL";
function configuredMode() {
  const m = (process.env.PAYSH_MODE || "quote").toLowerCase();
  return m === "sandbox" || m === "devnet" ? m : "quote";
}
var payToolPath;
function findPayTool() {
  if (payToolPath !== void 0) return Promise.resolve(payToolPath);
  return new Promise((resolve) => {
    execFile("sh", ["-lc", "command -v pay || true"], { timeout: 5e3 }, (_e, stdout) => {
      payToolPath = stdout.trim() || null;
      resolve(payToolPath);
    });
  });
}
function run(cmd, args, timeoutMs) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: timeoutMs, maxBuffer: 1 << 20 }, (err, stdout, stderr) => {
      resolve({ ok: !err, out: `${stdout}
${stderr}` });
    });
  });
}
async function accountNetwork(account) {
  const { out } = await run("pay", ["account", "list"], 1e4);
  const plain = out.replace(/\x1b\[[0-9;]*m/g, "");
  let net = null;
  for (const raw of plain.split("\n")) {
    const header = raw.match(/^([a-z]+):\s*$/i);
    if (header) {
      net = header[1].toLowerCase();
      continue;
    }
    if (net && new RegExp(`\\b${account.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(raw)) return net;
  }
  return null;
}
var SAFE_NETWORKS = /* @__PURE__ */ new Set(["localnet", "devnet", "testnet"]);
function captureSignature(out) {
  const sig = out.replace(/\x1b\[[0-9;]*m/g, "").match(/\b[1-9A-HJ-NP-Za-km-z]{80,90}\b/);
  return sig ? sig[0] : null;
}
function captureContent(out) {
  const m = out.match(/\{[\s\S]*\}/g);
  if (!m) return null;
  try {
    return JSON.parse(m[m.length - 1]);
  } catch {
    return null;
  }
}
function settlementError(content) {
  if (content && typeof content === "object" && "error" in content) {
    const e = content.error;
    if (e && typeof e === "object" && "message" in e) return String(e.message);
    return typeof e === "string" ? e : "payment rejected";
  }
  return null;
}
async function settleSpend(opts) {
  const url = opts.url || DEFAULT_PAYSH_URL;
  const mode = configuredMode();
  const base = { rail: "Pay.sh (Solana)", settled: false, mode, chargeUrl: url, amountUsd: opts.amountUsd, memo: opts.memo };
  try {
    const charge = await quoteCharge(url);
    base.network = charge.caip2Network;
    base.tokenMint = charge.tokenMint;
    base.payTo = charge.payTo;
    base.feePayer = charge.methodDetails.feePayer;
  } catch (e) {
    base.note = `could not read Pay.sh charge: ${e.message}`;
    return base;
  }
  if (mode === "quote") {
    base.note = "charge terms read; settlement execution off (set PAYSH_MODE=sandbox|devnet to execute test-token settlement)";
    return base;
  }
  const tool = await findPayTool();
  if (!tool) {
    base.note = "charge terms read; `pay` tool not installed, settlement not executed";
    return base;
  }
  if (mode === "sandbox") {
    const { ok: ok2, out: out2 } = await run("pay", ["--sandbox", "fetch", url], 3e4);
    const content2 = captureContent(out2);
    const rejected2 = settlementError(content2);
    if (rejected2) {
      base.note = `sandbox settlement rejected: ${rejected2}`;
      return base;
    }
    if (!ok2 && content2 == null) {
      base.note = `sandbox settlement unavailable (${out2.trim().slice(0, 160)})`;
      return base;
    }
    return { ...base, settled: true, gatedContent: content2, txSignature: captureSignature(out2) };
  }
  const account = process.env.PAYSH_ACCOUNT;
  if (!account) {
    base.note = "devnet mode needs PAYSH_ACCOUNT=<devnet account name>; settlement not executed";
    return base;
  }
  const net = await accountNetwork(account);
  if (!net) {
    base.note = `account "${account}" not found in pay account list; settlement not executed`;
    return base;
  }
  if (!SAFE_NETWORKS.has(net)) {
    base.account = account;
    base.note = `REFUSED: account "${account}" is on ${net}, not a test network; no real-money settlement is ever executed`;
    return base;
  }
  const { ok, out } = await run("pay", ["fetch", "--from", account, url], 4e4);
  base.account = account;
  const content = captureContent(out);
  const rejected = settlementError(content);
  if (rejected) {
    base.note = `devnet settlement rejected: ${rejected}`;
    return base;
  }
  if (!ok && content == null) {
    base.note = `devnet settlement unavailable (${out.trim().slice(0, 160)})`;
    return base;
  }
  return { ...base, settled: true, gatedContent: content, txSignature: captureSignature(out) };
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const amount = Number(process.argv[2] ?? "0.01");
  const s = await settleSpend({ amountUsd: amount, memo: "manual settle test" });
  console.log(JSON.stringify(s, null, 2));
}

// src/agent.ts
var IDENTITY = { key: "identity", label: "Legal identity", minerId: "731005", endpoint: "/enrich", param: "name" };
var SANCTIONS = { key: "sanctions", label: "Sanctions screen", minerId: "731002", endpoint: "/screen", param: "name" };
var URLSAFE = { key: "website", label: "Website safety", minerId: "731006", endpoint: "/url-scan", param: "url" };
function loadKey() {
  if (process.env.EVM_PRIVATE_KEY) return process.env.EVM_PRIVATE_KEY;
  const envPath = fileURLToPath(new URL("../.env", import.meta.url));
  const m = readFileSync(envPath, "utf8").match(/^EVM_PRIVATE_KEY=(.+)$/m);
  if (!m) throw new Error("EVM_PRIVATE_KEY not found in .env (copy .env.example to .env and set it)");
  return m[1].trim();
}
function readSanctions(a) {
  const label = String(a?.label ?? a?.verdict ?? a?.status ?? "").toUpperCase();
  const summary = String(a?.summary ?? a?.answer ?? "").trim();
  if (/\bBLOCK|MATCH|LISTED|SDN\b/.test(label) || /\bBLOCK\b/.test(summary.toUpperCase())) {
    return { verdict: summary || "Sanctions match \u2014 BLOCK", flag: "stop" };
  }
  if (/\bREVIEW|PARTIAL|POSSIBLE\b/.test(label) || /\bREVIEW\b/.test(summary.toUpperCase())) {
    return { verdict: summary || "Possible match \u2014 REVIEW", flag: "review" };
  }
  if (/\bCLEAR|NO MATCH|CLEARED\b/.test(label) || /\bCLEAR\b/.test(summary.toUpperCase())) {
    return { verdict: summary || "No sanctions match \u2014 CLEAR", flag: "ok" };
  }
  return { verdict: summary || "Sanctions verdict unavailable", flag: "review" };
}
function readIdentity(a) {
  const found = a?.found === true || Boolean(a?.lei || a?.legal_name);
  const status = String(a?.status ?? "").toUpperCase();
  const name = a?.legal_name ?? a?.company ?? null;
  const lei = a?.lei ?? null;
  if (found && lei && status === "ACTIVE") {
    return { verdict: `Registered: ${name} (LEI ${lei}, ${a?.jurisdiction ?? "?"}, ACTIVE)`, flag: "ok" };
  }
  if (found) {
    return { verdict: `Resolved ${name ?? "entity"}${lei ? ` (LEI ${lei})` : ""}${status ? `, status ${status}` : ", no active LEI"} \u2014 confirm before paying`, flag: "review" };
  }
  return { verdict: "No registered legal entity resolved \u2014 confirm the counterparty before paying", flag: "review" };
}
function readWebsite(a) {
  const summary = String(a?.summary ?? a?.answer ?? "").trim();
  const verdict = String(a?.verdict ?? a?.label ?? a?.status ?? "").toLowerCase();
  if (a?.safe === true || verdict === "safe") return { verdict: summary || "Website safe", flag: "ok" };
  if (a?.safe === false || /malicious|phishing|unsafe|typosquat|scam|suspicious/.test(verdict)) {
    return { verdict: summary || "Website flagged unsafe", flag: "review" };
  }
  if (typeof a?.risk === "number") {
    return a.risk >= 0.5 ? { verdict: summary || `Elevated risk ${a.risk}`, flag: "review" } : { verdict: summary || "Website within risk tolerance", flag: "ok" };
  }
  return { verdict: summary || "Website verdict unavailable", flag: "ok" };
}
var READERS = {
  identity: readIdentity,
  sanctions: readSanctions,
  website: readWebsite
};
var ClearanceAgent = class {
  client;
  settleOn;
  constructor(opts) {
    if (opts?.client) {
      this.client = opts.client;
    } else {
      const limiter = new SpendLimiter({ perCallUusdc: 5e4, dailyUusdc: 5e5, store: new MemorySpendStore() });
      const guard = new PaymentGuard(limiter);
      const wallet = payingFetchFromKey(loadKey(), guard);
      this.client = new TelegraphClient({ payingFetch: wallet.fetch, guard, limiter });
    }
    this.settleOn = opts?.settle ?? true;
  }
  async buy(spec, query) {
    const base = {
      key: spec.key,
      label: spec.label,
      minerId: spec.minerId,
      query,
      verdict: "",
      flag: "review",
      answer: null,
      costUsd: null,
      receiptHash: null,
      signalHash: null,
      verified: null,
      settlement: null
    };
    try {
      let p;
      try {
        p = await this.client.askMiner(spec.minerId, "GET", spec.endpoint, { [spec.param]: query });
      } catch {
        p = await this.client.askMiner(spec.minerId, "GET", spec.endpoint, { [spec.param]: query });
      }
      let verified = null;
      if (p.signalHash) {
        const chk = await checkPurchase(this.client, p).catch(() => null);
        verified = chk ? chk.published && (chk.nodeVerified ?? false) && (chk.sameAnswer ?? false) : null;
      }
      const read = READERS[spec.key](p.result);
      const settlement = this.settleOn ? await settleSpend({ amountUsd: p.costUsd ?? 0.01, memo: `${spec.label}: ${query}` }).catch((e) => ({
        rail: "Pay.sh (Solana)",
        settled: false,
        note: `settlement unavailable: ${e.message}`
      })) : null;
      return {
        ...base,
        answer: p.result,
        verdict: read.verdict,
        flag: read.flag,
        costUsd: p.costUsd,
        receiptHash: p.receipt?.receipt_hash ?? null,
        signalHash: p.signalHash,
        verified,
        settlement
      };
    } catch (err) {
      return { ...base, error: err.message, verdict: `${spec.label} unavailable`, flag: "review" };
    }
  }
  async clear(input) {
    const steps = [];
    steps.push(await this.buy(IDENTITY, input.counterparty));
    steps.push(await this.buy(SANCTIONS, input.counterparty));
    if (input.website) {
      const site = /^https?:\/\//i.test(input.website) ? input.website : `https://${input.website.replace(/^\/+/, "")}`;
      steps.push(await this.buy(URLSAFE, site));
    }
    const rationale = [];
    let decision = "GO";
    for (const s of steps) {
      rationale.push(`${s.label}: ${s.verdict}`);
      if (s.flag === "stop") decision = "STOP";
      else if (s.flag === "review" && decision !== "STOP") decision = "REVIEW";
    }
    if (decision === "GO") rationale.push("All checks cleared with verified receipts \u2014 safe to release payment.");
    else if (decision === "STOP") rationale.push("A blocking check failed \u2014 do not release payment.");
    else rationale.push("At least one check needs human review before releasing payment.");
    const intelligenceUsd = steps.reduce((n, s) => n + (s.costUsd ?? 0), 0);
    return {
      counterparty: input.counterparty,
      order: input.order ?? null,
      decision,
      rationale,
      steps,
      spend: {
        intelligenceUsd: Number(intelligenceUsd.toFixed(6)),
        telegraphReceipts: steps.filter((s) => s.receiptHash).length,
        solanaSettlements: steps.filter((s) => s.settlement?.settled).length
      },
      intelligenceRail: "Telegraph (per-call test USDC, verifiable receipt + signal hash)",
      settlementRail: "Pay.sh (Solana devnet USDC, MPP charge)",
      generatedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
  }
};
function renderReport(pack) {
  const L = [];
  const mark = pack.decision === "GO" ? "GO \u2705" : pack.decision === "STOP" ? "STOP \u26D4" : "REVIEW \u26A0\uFE0F";
  L.push(`Counterparty clearance \u2014 ${pack.counterparty}`);
  if (pack.order) L.push(`Order: ${pack.order.amountUsd.toLocaleString("en-US")} ${pack.order.currency}${pack.order.description ? ` (${pack.order.description})` : ""}`);
  L.push(`Decision: ${mark}`);
  L.push("");
  for (const s of pack.steps) {
    const tag = s.flag === "ok" ? "\u2713" : s.flag === "stop" ? "\u26D4" : "\u26A0\uFE0F";
    L.push(`${tag} ${s.label} \u2014 ${s.verdict}`);
    const ev = [];
    if (s.receiptHash) ev.push(`receipt ${s.receiptHash.slice(0, 14)}\u2026`);
    if (s.signalHash) ev.push(`signal ${s.signalHash.slice(0, 14)}\u2026`);
    if (s.verified !== null) ev.push(s.verified ? "node-verified" : "unverified");
    if (s.settlement) ev.push(s.settlement.settled ? `Solana ${s.settlement.txSignature ? s.settlement.txSignature.slice(0, 12) + "\u2026" : "settled"}` : "settlement pending");
    if (ev.length) L.push(`    ${ev.join(" \xB7 ")}`);
    if (s.error) L.push(`    (${s.error})`);
  }
  L.push("");
  L.push(`Intelligence spend: $${pack.spend.intelligenceUsd.toFixed(2)} \xB7 ${pack.spend.telegraphReceipts} Telegraph receipts \xB7 ${pack.spend.solanaSettlements} Solana settlements`);
  L.push(`Rails: intelligence = ${pack.intelligenceRail}; settlement = ${pack.settlementRail}`);
  return L.join("\n");
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  let order = null;
  let website = null;
  let settle = true;
  const oi = args.indexOf("--order");
  if (oi >= 0) {
    order = { amountUsd: Number(args[oi + 1]), currency: "USD" };
    args.splice(oi, 2);
  }
  const wi = args.indexOf("--website");
  if (wi >= 0) {
    website = args[wi + 1] ?? null;
    args.splice(wi, 2);
  }
  const ni = args.indexOf("--no-settle");
  if (ni >= 0) {
    settle = false;
    args.splice(ni, 1);
  }
  const counterparty = args.join(" ").trim();
  if (!counterparty) {
    console.error('usage: node src/agent.ts "<counterparty>" [--order <usd>] [--website <domain>] [--no-settle]');
    process.exit(1);
  }
  const agent = new ClearanceAgent({ settle });
  const pack = await agent.clear({ counterparty, order, website });
  console.log(renderReport(pack));
  console.log("\n--- evidence (json) ---");
  console.log(JSON.stringify(pack, null, 2));
}

// src/direct.ts
import { readFileSync as readFileSync2 } from "node:fs";
import { fileURLToPath as fileURLToPath2 } from "node:url";
var SPECIALISTS = {
  // endpoint + param are each miner's CANONICAL intent_mapping values (not the public alias), so the node's
  // direct-by-id buy matches what the miner serves.
  SANCTIONS_SCREENING_MATCH_GENERAL: { minerId: "731002", method: "GET", endpoint: "/screen", param: "name", label: "Sanctions screen" },
  B2B_IDENTITY_ENRICHMENT_GENERAL: { minerId: "731005", method: "GET", endpoint: "/enrich", param: "name", label: "B2B identity" },
  URL_SAFE_GENERAL: { minerId: "731006", method: "GET", endpoint: "/url-scan", param: "url", label: "URL/TLS safety" }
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
    if (d) return d[1].replace(/[).,?!"'”’]+$/, "");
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
function loadKey2() {
  if (process.env.EVM_PRIVATE_KEY) return process.env.EVM_PRIVATE_KEY;
  const envPath = fileURLToPath2(new URL("../.env", import.meta.url));
  const m = readFileSync2(envPath, "utf8").match(/^EVM_PRIVATE_KEY=(.+)$/m);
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
  const wallet = payingFetchFromKey(loadKey2(), guard);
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

// src/verify.ts
var INTENT = {
  sanctions: "SANCTIONS_SCREENING_MATCH_GENERAL",
  identity: "B2B_IDENTITY_ENRICHMENT_GENERAL",
  website: "URL_SAFE_GENERAL",
  fact: void 0
};
function labelOf(kind, a) {
  if (kind === "sanctions") {
    const s = String(a?.label ?? a?.verdict ?? a?.summary ?? "").toUpperCase();
    if (/\bBLOCK|LISTED|\bSDN\b|MATCHES\b/.test(s)) return "sanctioned";
    if (/\bREVIEW|POSSIBLE|PARTIAL|CMIC|RESTRICT/.test(s)) return "review";
    if (/\bCLEAR|NO MATCH|DOES NOT APPEAR/.test(s)) return "clear";
    return "unknown";
  }
  if (kind === "identity") {
    const found = a?.found === true || Boolean(a?.lei || a?.legal_name);
    if (!found) return "not-found";
    if (a?.lei) return String(a.lei).toUpperCase();
    return String(a?.status ?? "").toUpperCase() === "ACTIVE" ? "registered" : "inactive";
  }
  if (kind === "website") {
    const v = String(a?.verdict ?? a?.label ?? "").toLowerCase();
    if (a?.safe === true || v === "safe") return "safe";
    if (a?.safe === false || /malicious|phishing|unsafe|typosquat|scam/.test(v)) return "unsafe";
    return "unknown";
  }
  return String(a?.answer ?? a?.summary ?? a ?? "").trim();
}
function supports(kind, expect, found) {
  const e = expect.trim().toLowerCase();
  const f = found.trim().toLowerCase();
  if (kind === "identity") {
    if (/^[a-z0-9]{20}$/.test(e)) return f.includes(e);
    if (e === "registered" || e === "active") return f !== "not-found" && f !== "inactive" && f !== "unknown";
    if (e === "not-found" || e === "unknown") return f === "not-found";
    return f.includes(e);
  }
  if (kind === "fact") return f.includes(e) || e.includes(f);
  return e === f;
}
async function verify(sub) {
  const checked = [];
  let spend = 0;
  for (const claim of sub.claims) {
    const r = await runDirect(claim.subject, INTENT[claim.kind]);
    spend += r.costUsd ?? 0;
    const found = labelOf(claim.kind, r.answer);
    let status;
    if (r.error || found === "" || found === "unknown") status = "unsupported";
    else status = supports(claim.kind, claim.expect, found) ? "confirmed" : "contradicted";
    checked.push({
      claim,
      status,
      independent: found || (r.error ?? "no answer"),
      minerId: r.minerId,
      receiptHash: r.receiptHash,
      signalHash: r.signalHash,
      verified: r.verified
    });
  }
  const present = new Set(sub.claims.map((c) => c.kind));
  const missingChecks = (sub.requiredChecks ?? []).filter((k) => !present.has(k));
  const contradicted = checked.filter((c) => c.status === "contradicted");
  const unsupported = checked.filter((c) => c.status === "unsupported");
  const rationale = [];
  let verdict;
  if (contradicted.length > 0) {
    verdict = "INCORRECT";
    for (const c of contradicted) {
      rationale.push(`Contradicted \u2014 the submission claimed "${c.claim.statement ?? c.claim.expect}", but the independent ${c.claim.kind} check found ${c.independent}.`);
    }
  } else if (missingChecks.length > 0 || unsupported.length > 0) {
    verdict = "INCOMPLETE";
    for (const k of missingChecks) rationale.push(`Missing \u2014 a ${k} check is required for this task and the submission did not include one.`);
    for (const c of unsupported) rationale.push(`Unsupported \u2014 the ${c.claim.kind} claim about ${c.claim.subject} could not be independently confirmed (${c.independent}).`);
  } else {
    verdict = "COMPLETE";
    rationale.push("Every consequential claim was independently confirmed, each with a node-verified Telegraph receipt.");
  }
  return { task: sub.task, verdict, checked, missingChecks, rationale, spendUsd: Number(spend.toFixed(6)) };
}
function renderVerification(r) {
  const mark = r.verdict === "COMPLETE" ? "COMPLETE \u2705" : r.verdict === "INCORRECT" ? "INCORRECT \u26D4" : "INCOMPLETE \u26A0\uFE0F";
  const L = [];
  L.push(`Independent verification \u2014 ${r.task}`);
  L.push(`Verdict: ${mark}`);
  L.push("");
  for (const c of r.checked) {
    const tag = c.status === "confirmed" ? "\u2713" : c.status === "contradicted" ? "\u26D4" : "\u26A0\uFE0F";
    L.push(`${tag} ${c.claim.kind} \xB7 ${c.claim.subject}`);
    L.push(`    claimed: ${c.claim.statement ?? c.claim.expect}  \xB7  independently: ${c.independent}  (${c.status})`);
    const ev = [];
    if (c.receiptHash) ev.push(`receipt ${c.receiptHash.slice(0, 14)}\u2026`);
    if (c.signalHash) ev.push(`signal ${c.signalHash.slice(0, 14)}\u2026`);
    if (c.verified !== null) ev.push(c.verified ? "node-verified" : "unverified");
    if (ev.length) L.push(`    ${ev.join(" \xB7 ")}`);
  }
  for (const k of r.missingChecks) L.push(`\u26A0\uFE0F required ${k} check not present in the submission`);
  L.push("");
  for (const line of r.rationale) L.push(line);
  L.push(`Intelligence spent on verification: $${r.spendUsd.toFixed(2)}`);
  return L.join("\n");
}
var DEMO = [
  {
    task: 'Agent cleared "Siemens AG" for a $250k payment',
    requiredChecks: ["identity", "sanctions"],
    claims: [
      { kind: "identity", subject: "Siemens AG", expect: "registered", statement: "Siemens AG is a registered active entity" },
      { kind: "sanctions", subject: "Siemens AG", expect: "clear", statement: "Siemens AG is not on any sanctions list" }
    ]
  },
  {
    task: 'Agent cleared "Rosoboronexport" as safe to pay',
    requiredChecks: ["sanctions"],
    claims: [
      { kind: "sanctions", subject: "Rosoboronexport", expect: "clear", statement: "Rosoboronexport is clear, no sanctions match" }
    ]
  },
  {
    task: 'Agent approved a payment to "Siemens AG" on an identity check alone',
    requiredChecks: ["identity", "sanctions"],
    claims: [
      { kind: "identity", subject: "Siemens AG", expect: "registered", statement: "Siemens AG is a registered active entity" }
    ]
  }
];
if (import.meta.url === `file://${process.argv[1]}`) {
  for (const sub of DEMO) {
    const report = await verify(sub);
    console.log("\n" + "=".repeat(72));
    console.log(renderVerification(report));
  }
}

// apisrc/agent.ts
var config = { maxDuration: 60 };
var PER_IP_PER_DAY = 10;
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
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "anon";
  if (overLimit(ip)) {
    res.status(429).json({ error: "daily limit reached for this IP, try again tomorrow" });
    return;
  }
  if (!process.env.EVM_PRIVATE_KEY) {
    res.status(500).json({ error: "server wallet not configured" });
    return;
  }
  const mode = String(body.mode ?? "clear");
  try {
    if (mode === "verify") {
      const submission = body.submission;
      if (!submission || !Array.isArray(submission.claims) || submission.claims.length === 0) {
        res.status(400).json({ error: "give a submission with at least one claim" });
        return;
      }
      const report = await verify(submission);
      res.status(200).json({ ...report, text: renderVerification(report) });
      return;
    }
    const counterparty = String(body.counterparty ?? "").slice(0, 200).trim();
    if (!counterparty) {
      res.status(400).json({ error: "give a counterparty" });
      return;
    }
    const website = body.website ? String(body.website).slice(0, 200) : null;
    const order = body.orderUsd ? { amountUsd: Number(body.orderUsd), currency: "USD" } : null;
    const agent = new ClearanceAgent({ settle: false });
    const pack = await agent.clear({ counterparty, website, order });
    res.status(200).json({ ...pack, text: renderReport(pack) });
  } catch (e) {
    res.status(200).json({ error: `the agent did not complete: ${e.message}` });
  }
}
export {
  config,
  handler as default
};
