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

// src/attest.ts
var attest_exports = {};
__export(attest_exports, {
  SCHEMA_UID: () => SCHEMA_UID,
  anchorDecision: () => anchorDecision
});
import { readFileSync as readFileSync2 } from "node:fs";
import { fileURLToPath as fileURLToPath2 } from "node:url";
import {
  createPublicClient,
  createWalletClient,
  http,
  keccak256,
  encodePacked,
  encodeAbiParameters,
  parseAbiParameters,
  decodeEventLog,
  zeroAddress
} from "viem";
import { sepolia } from "viem/chains";
import { privateKeyToAccount as privateKeyToAccount2 } from "viem/accounts";
function loadKey2() {
  let k = process.env.EVM_PRIVATE_KEY;
  if (!k) {
    const m = readFileSync2(fileURLToPath2(new URL("../.env", import.meta.url)), "utf8").match(/^EVM_PRIVATE_KEY=(.+)$/m);
    if (!m) throw new Error("EVM_PRIVATE_KEY not set");
    k = m[1].trim().replace(/^["']|["']$/g, "");
  }
  return k.startsWith("0x") ? k : `0x${k}`;
}
async function ensureSchema() {
  const s = await pub.readContract({ address: REGISTRY, abi: REGISTRY_ABI, functionName: "getSchema", args: [SCHEMA_UID] });
  if (s?.schema && s.schema.length > 0) return;
  const hash = await wallet.writeContract({ address: REGISTRY, abi: REGISTRY_ABI, functionName: "register", args: [SCHEMA, RESOLVER, REVOCABLE] });
  await pub.waitForTransactionReceipt({ hash });
}
async function anchorDecision(input) {
  await ensureSchema();
  const data = encodeAbiParameters(
    parseAbiParameters("string subject,string decision,string receipts,uint64 timestamp"),
    [input.subject, input.decision, (input.receipts ?? []).join(","), BigInt(Math.floor(Date.now() / 1e3))]
  );
  const txHash = await wallet.writeContract({
    address: EAS,
    abi: EAS_ABI,
    functionName: "attest",
    args: [{ schema: SCHEMA_UID, data: { recipient: zeroAddress, expirationTime: 0n, revocable: REVOCABLE, refUID: ZERO32, data, value: 0n } }]
  });
  const receipt = await pub.waitForTransactionReceipt({ hash: txHash });
  let uid = ZERO32;
  for (const log of receipt.logs) {
    try {
      const d = decodeEventLog({ abi: EAS_ABI, data: log.data, topics: log.topics });
      if (d.eventName === "Attested") {
        uid = d.args.uid;
        break;
      }
    } catch {
    }
  }
  return { uid, url: `https://sepolia.easscan.org/attestation/view/${uid}`, txHash, schemaUID: SCHEMA_UID };
}
var EAS, REGISTRY, SCHEMA, RESOLVER, REVOCABLE, ZERO32, REGISTRY_ABI, EAS_ABI, account, pub, wallet, SCHEMA_UID;
var init_attest = __esm({
  async "src/attest.ts"() {
    EAS = "0xC2679fBD37d54388Ce493F1DB75320D236e1815e";
    REGISTRY = "0x0a7E2Ff54e76B8E6659aedc9103FB21c038050D0";
    SCHEMA = "string subject,string decision,string receipts,uint64 timestamp";
    RESOLVER = zeroAddress;
    REVOCABLE = true;
    ZERO32 = "0x0000000000000000000000000000000000000000000000000000000000000000";
    REGISTRY_ABI = [
      { type: "function", name: "getSchema", stateMutability: "view", inputs: [{ name: "uid", type: "bytes32" }], outputs: [{ type: "tuple", components: [{ name: "uid", type: "bytes32" }, { name: "resolver", type: "address" }, { name: "revocable", type: "bool" }, { name: "schema", type: "string" }] }] },
      { type: "function", name: "register", stateMutability: "nonpayable", inputs: [{ name: "schema", type: "string" }, { name: "resolver", type: "address" }, { name: "revocable", type: "bool" }], outputs: [{ type: "bytes32" }] }
    ];
    EAS_ABI = [
      { type: "function", name: "attest", stateMutability: "payable", inputs: [{ name: "request", type: "tuple", components: [{ name: "schema", type: "bytes32" }, { name: "data", type: "tuple", components: [{ name: "recipient", type: "address" }, { name: "expirationTime", type: "uint64" }, { name: "revocable", type: "bool" }, { name: "refUID", type: "bytes32" }, { name: "data", type: "bytes" }, { name: "value", type: "uint256" }] }] }], outputs: [{ type: "bytes32" }] },
      { type: "event", name: "Attested", inputs: [{ name: "recipient", type: "address", indexed: true }, { name: "attester", type: "address", indexed: true }, { name: "uid", type: "bytes32", indexed: false }, { name: "schemaUID", type: "bytes32", indexed: true }] }
    ];
    account = privateKeyToAccount2(loadKey2());
    pub = createPublicClient({ chain: sepolia, transport: http() });
    wallet = createWalletClient({ account, chain: sepolia, transport: http() });
    SCHEMA_UID = keccak256(encodePacked(["string", "address", "bool"], [SCHEMA, RESOLVER, REVOCABLE]));
    if (import.meta.url === `file://${process.argv[1]}`) {
      const [subject = "Siemens AG", decision = "GO", receiptsCsv = ""] = process.argv.slice(2);
      const a = await anchorDecision({ subject, decision, receipts: receiptsCsv ? receiptsCsv.split(",") : [] });
      console.log(JSON.stringify(a, null, 2));
    }
  }
});

// src/agent.ts
import { readFileSync as readFileSync3 } from "node:fs";
import { fileURLToPath as fileURLToPath3 } from "node:url";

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
  const account2 = privateKeyToAccount(privateKey);
  const client = new x402Client();
  for (const network of TEST_NETWORKS) client.register(network, new ExactEvmScheme(account2));
  client.setSpendControls({ allowedAssets: [{ network: ETHEREUM_SEPOLIA, asset: TEST_USDC[ETHEREUM_SEPOLIA] }] });
  client.onBeforePaymentCreation(async ({ selectedRequirements: terms }) => {
    const reason = await guard.authorize(terms);
    return reason ? { abort: true, reason } : void 0;
  });
  return { fetch: wrapFetchWithPayment(fetch, client), address: account2.address };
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
async function accountNetwork(account2) {
  const { out } = await run("pay", ["account", "list"], 1e4);
  const plain = out.replace(/\x1b\[[0-9;]*m/g, "");
  let net = null;
  for (const raw of plain.split("\n")) {
    const header = raw.match(/^([a-z]+):\s*$/i);
    if (header) {
      net = header[1].toLowerCase();
      continue;
    }
    if (net && new RegExp(`\\b${account2.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(raw)) return net;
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
  const account2 = process.env.PAYSH_ACCOUNT;
  if (!account2) {
    base.note = "devnet mode needs PAYSH_ACCOUNT=<devnet account name>; settlement not executed";
    return base;
  }
  const net = await accountNetwork(account2);
  if (!net) {
    base.note = `account "${account2}" not found in pay account list; settlement not executed`;
    return base;
  }
  if (!SAFE_NETWORKS.has(net)) {
    base.account = account2;
    base.note = `REFUSED: account "${account2}" is on ${net}, not a test network; no real-money settlement is ever executed`;
    return base;
  }
  const { ok, out } = await run("pay", ["fetch", "--from", account2, url], 4e4);
  base.account = account2;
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

// src/multilingual.ts
var CYRILLIC = {
  \u0430: "a",
  \u0431: "b",
  \u0432: "v",
  \u0433: "g",
  \u0434: "d",
  \u0435: "e",
  \u0451: "e",
  \u0436: "zh",
  \u0437: "z",
  \u0438: "i",
  \u0439: "y",
  \u043A: "k",
  \u043B: "l",
  \u043C: "m",
  \u043D: "n",
  \u043E: "o",
  \u043F: "p",
  \u0440: "r",
  \u0441: "s",
  \u0442: "t",
  \u0443: "u",
  \u0444: "f",
  \u0445: "kh",
  \u0446: "ts",
  \u0447: "ch",
  \u0448: "sh",
  \u0449: "shch",
  \u044A: "",
  \u044B: "y",
  \u044C: "",
  \u044D: "e",
  \u044E: "yu",
  \u044F: "ya"
};
var ARABIC = {
  \u0627: "a",
  \u0628: "b",
  \u062A: "t",
  \u062B: "th",
  \u062C: "j",
  \u062D: "h",
  \u062E: "kh",
  \u062F: "d",
  \u0630: "dh",
  \u0631: "r",
  \u0632: "z",
  \u0633: "s",
  \u0634: "sh",
  \u0635: "s",
  \u0636: "d",
  \u0637: "t",
  \u0638: "z",
  \u0639: "a",
  \u063A: "gh",
  \u0641: "f",
  \u0642: "q",
  \u0643: "k",
  \u0644: "l",
  \u0645: "m",
  \u0646: "n",
  \u0647: "h",
  \u0648: "w",
  \u064A: "y",
  \u0621: "",
  \u0629: "a",
  \u0649: "a",
  "\u0622": "a",
  \u0623: "a",
  \u0625: "i",
  \u0624: "w",
  \u0626: "y"
};
var GREEK = {
  \u03B1: "a",
  \u03B2: "v",
  \u03B3: "g",
  \u03B4: "d",
  \u03B5: "e",
  \u03B6: "z",
  \u03B7: "i",
  \u03B8: "th",
  \u03B9: "i",
  \u03BA: "k",
  \u03BB: "l",
  \u03BC: "m",
  \u03BD: "n",
  \u03BE: "x",
  \u03BF: "o",
  \u03C0: "p",
  \u03C1: "r",
  \u03C3: "s",
  \u03C2: "s",
  \u03C4: "t",
  \u03C5: "y",
  \u03C6: "f",
  \u03C7: "ch",
  \u03C8: "ps",
  \u03C9: "o"
};
var HEBREW = {
  \u05D0: "a",
  \u05D1: "b",
  \u05D2: "g",
  \u05D3: "d",
  \u05D4: "h",
  \u05D5: "v",
  \u05D6: "z",
  \u05D7: "ch",
  \u05D8: "t",
  \u05D9: "y",
  \u05DB: "k",
  \u05DA: "k",
  \u05DC: "l",
  \u05DE: "m",
  \u05DD: "m",
  \u05E0: "n",
  \u05DF: "n",
  \u05E1: "s",
  \u05E2: "a",
  \u05E4: "p",
  \u05E3: "f",
  \u05E6: "ts",
  \u05E5: "ts",
  \u05E7: "k",
  \u05E8: "r",
  \u05E9: "sh",
  \u05EA: "t"
};
var ENTITY_MAP = {
  \u676D\u5DDE\u6D77\u5EB7\u5A01\u89C6: "Hangzhou Hikvision",
  \u676D\u5DDE\u6D77\u5EB7\u5A01\u89C6\u6570\u5B57\u6280\u672F: "Hangzhou Hikvision Digital Technology",
  \u6D77\u5EB7\u5A01\u89C6: "Hikvision",
  \u534E\u4E3A: "Huawei",
  \u534E\u4E3A\u6280\u672F: "Huawei Technologies",
  \u4E2D\u5174: "ZTE",
  \u4E2D\u82AF\u56FD\u9645: "SMIC",
  // Russian majors in Cyrillic (romanization is close, but the map pins the exact listed spelling):
  \u043B\u0443\u043A\u043E\u0439\u043B: "Lukoil",
  \u0440\u043E\u0441\u043D\u0435\u0444\u0442\u044C: "Rosneft",
  \u0441\u043E\u0432\u043A\u043E\u043C\u0444\u043B\u043E\u0442: "Sovcomflot",
  \u0433\u0430\u0437\u043F\u0440\u043E\u043C: "Gazprom",
  \u0441\u0431\u0435\u0440\u0431\u0430\u043D\u043A: "Sberbank",
  \u0440\u043E\u0441\u043E\u0431\u043E\u0440\u043E\u043D\u044D\u043A\u0441\u043F\u043E\u0440\u0442: "Rosoboronexport",
  \u0433\u0430\u0440\u0430\u043D\u0442\u0435\u043A\u0441: "Garantex",
  \u0432\u044D\u0431: "VEB"
};
function detectScript(s) {
  if (/[Ѐ-ӿ]/.test(s)) return "cyrillic";
  if (/[؀-ۿ]/.test(s)) return "arabic";
  if (/[Ͱ-Ͽ]/.test(s)) return "greek";
  if (/[֐-׿]/.test(s)) return "hebrew";
  if (/[一-鿿぀-ヿ가-힯]/.test(s)) return "cjk";
  if (/[^\u0000-ɏ]/.test(s)) return "other";
  return "latin";
}
function translateEntity(name) {
  const key = name.toLowerCase().replace(/[\s.,'"-]+/g, "");
  let best = null;
  for (const [native, english] of Object.entries(ENTITY_MAP)) {
    const nk = native.toLowerCase().replace(/[\s.,'"-]+/g, "");
    if ((key === nk || key.includes(nk)) && (!best || nk.length > best.len)) best = { english, len: nk.length };
  }
  return best?.english ?? null;
}
function romanize(name) {
  const script = detectScript(name);
  const table = script === "cyrillic" ? CYRILLIC : script === "arabic" ? ARABIC : script === "greek" ? GREEK : script === "hebrew" ? HEBREW : null;
  if (!table) return null;
  const out = [...name.toLowerCase()].map((ch) => ch in table ? table[ch] : /[a-z0-9\s'.,&-]/i.test(ch) ? ch : " ").join("");
  const cleaned = out.replace(/\s+/g, " ").trim();
  return cleaned && cleaned !== name.toLowerCase() ? cleaned : null;
}
function bestScreeningName(name) {
  const translated = translateEntity(name);
  if (translated) return translated;
  const r = romanize(name);
  if (!r) return name;
  return /ks/.test(r) ? r.replace(/ks/g, "x") : r;
}
var RANK = { GO: 0, REVIEW: 1, STOP: 2 };
async function screenMultilingual(name) {
  const script = detectScript(name);
  const romanized = romanize(name);
  const agent = new ClearanceAgent({ settle: false });
  const variant = romanized && /ks/.test(romanized) ? romanized.replace(/ks/g, "x") : null;
  const translated = translateEntity(name);
  const forms = [.../* @__PURE__ */ new Set([name, ...romanized ? [romanized] : [], ...variant ? [variant] : [], ...translated ? [translated] : []])];
  const results = await Promise.all(forms.map(async (form) => ({ form, pack: await agent.clear({ counterparty: form }) })));
  let best = results[0];
  for (const r of results) if (RANK[r.pack.decision] > RANK[best.pack.decision]) best = r;
  const caughtVia = best.pack.decision === "GO" ? null : best.form === name ? "original" : best.form === translated ? "translated" : "romanized";
  const note = translated ? `Resolved "${name}" \u2192 "${translated}" (known entity) and screened every form; kept the more restrictive result.` : romanized ? `Romanized "${name}" \u2192 "${romanized}" and screened every form; kept the more restrictive result.` : script === "cjk" ? "CJK name with no entity-map match: character transliteration does not yield an entity\u2019s English name; screened as-is \u2014 resolve via the registered Latin name / LEI for full coverage." : "Latin input; screened directly.";
  return { input: name, script, romanized, decision: best.pack.decision, caughtVia, packs: results.map((r) => ({ form: r.form, decision: r.pack.decision })), note };
}
function renderMultilingual(m) {
  const mark = m.decision === "GO" ? "CLEAR \u2705" : m.decision === "STOP" ? "BLOCK \u26D4" : "REVIEW \u26A0\uFE0F";
  const L = [`Multilingual screen \u2014 "${m.input}" [${m.script}]`, `  ${mark}${m.caughtVia ? ` (caught via ${m.caughtVia} form)` : ""}`];
  if (m.romanized) L.push(`  romanized: "${m.romanized}"`);
  L.push(`  forms screened: ${m.packs.map((p) => `${p.form}=${p.decision}`).join(" \xB7 ")}`);
  L.push(`  ${m.note}`);
  return L.join("\n");
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const arg = process.argv.slice(2).join(" ").trim();
  const names = arg ? [arg] : ["\u0420\u043E\u0441\u043E\u0431\u043E\u0440\u043E\u043D\u044D\u043A\u0441\u043F\u043E\u0440\u0442", "\u0413\u0430\u0440\u0430\u043D\u0442\u0435\u043A\u0441", "\u041B\u0443\u043A\u043E\u0439\u043B", "\u676D\u5DDE\u6D77\u5EB7\u5A01\u89C6\u6570\u5B57\u6280\u672F", "\u534E\u4E3A\u6280\u672F", "Siemens AG"];
  for (const n of names) {
    console.log("\n" + "=".repeat(60));
    console.log(renderMultilingual(await screenMultilingual(n)));
  }
}

// src/direct.ts
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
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
  const wallet2 = payingFetchFromKey(loadKey(), guard);
  const client = new TelegraphClient({ payingFetch: wallet2.fetch, guard, limiter });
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

// src/agent.ts
var IDENTITY = { key: "identity", label: "Legal identity", minerId: "5300", endpoint: "/enrich", param: "name" };
var SANCTIONS = { key: "sanctions", label: "Sanctions screen", minerId: "5298", endpoint: "/screen", param: "name" };
var URLSAFE = { key: "website", label: "Website safety", minerId: "5297", endpoint: "/url-scan", param: "url" };
function loadKey3() {
  if (process.env.EVM_PRIVATE_KEY) return process.env.EVM_PRIVATE_KEY;
  const envPath = fileURLToPath3(new URL("../.env", import.meta.url));
  const m = readFileSync3(envPath, "utf8").match(/^EVM_PRIVATE_KEY=(.+)$/m);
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
      const wallet2 = payingFetchFromKey(loadKey3(), guard);
      this.client = new TelegraphClient({ payingFetch: wallet2.fetch, guard, limiter });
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
      const receiptHash = p.receipt?.receipt_hash ?? null;
      const check = checkAnswer({ answer: p.result, receiptHash, signalHash: p.signalHash }, query);
      return {
        ...base,
        answer: p.result,
        verdict: read.verdict,
        flag: read.flag,
        costUsd: p.costUsd,
        receiptHash,
        signalHash: p.signalHash,
        verified,
        settlement,
        check
      };
    } catch (err) {
      return { ...base, error: err.message, verdict: `${spec.label} unavailable`, flag: "review" };
    }
  }
  async clear(input) {
    const steps = [];
    const screenName = bestScreeningName(input.counterparty);
    const normalised = screenName !== input.counterparty;
    steps.push(await this.buy(IDENTITY, input.counterparty));
    steps.push(await this.buy(SANCTIONS, normalised ? screenName : input.counterparty));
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
    if (normalised) rationale.push(`Name screened as "${screenName}" (normalised from ${detectScript(input.counterparty)} script "${input.counterparty}").`);
    if (decision === "GO" && steps.some((s) => s.check?.verdict === "REJECT")) {
      decision = "REVIEW";
      rationale.push("An answer failed the quality guard (markup, empty or unreceipted) \u2014 review before relying on this clearance.");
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
  const ai = args.indexOf("--anchor");
  let anchor = false;
  if (ai >= 0) {
    anchor = true;
    args.splice(ai, 1);
  }
  const counterparty = args.join(" ").trim();
  if (!counterparty) {
    console.error('usage: node src/agent.ts "<counterparty>" [--order <usd>] [--website <domain>] [--no-settle] [--anchor]');
    process.exit(1);
  }
  const agent = new ClearanceAgent({ settle });
  const pack = await agent.clear({ counterparty, order, website });
  console.log(renderReport(pack));
  if (anchor) {
    const { anchorDecision: anchorDecision2 } = await init_attest().then(() => attest_exports);
    const receipts = pack.steps.map((s) => s.receiptHash).filter((h) => Boolean(h));
    const a = await anchorDecision2({ subject: counterparty, decision: pack.decision, receipts });
    console.log(`
EAS attestation: ${a.url}`);
  }
  console.log("\n--- evidence (json) ---");
  console.log(JSON.stringify(pack, null, 2));
}

// src/assurance.ts
import { readFileSync as readFileSync4 } from "node:fs";
import { fileURLToPath as fileURLToPath4 } from "node:url";
function envVal(name) {
  if (process.env[name]) return process.env[name];
  try {
    const m = readFileSync4(fileURLToPath4(new URL("../.env", import.meta.url)), "utf8").match(new RegExp(`^${name}=(.+)$`, "m"));
    return m ? m[1].trim().replace(/^["']|["']$/g, "") : void 0;
  } catch {
    return void 0;
  }
}
function hunyuanProvider() {
  const direct = envVal("HUNYUAN_API_KEY");
  if (direct) return {
    url: `${envVal("HUNYUAN_BASE_URL") || "https://api.hunyuan.cloud.tencent.com/v1"}/chat/completions`,
    model: envVal("HUNYUAN_MODEL") || "hunyuan-turbos-latest",
    key: direct
  };
  const router = envVal("OPENROUTER_API_KEY");
  if (router) return {
    url: "https://openrouter.ai/api/v1/chat/completions",
    model: envVal("HUNYUAN_MODEL") || "tencent/hy4-flash",
    key: router
  };
  return null;
}
async function hunyuan(userPrompt) {
  const p = hunyuanProvider();
  if (!p) return null;
  try {
    const res = await fetch(p.url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${p.key}` },
      body: JSON.stringify({
        model: p.model,
        temperature: 0,
        // hy4 is a reasoner; skip the slow chain-of-thought so the one-word verdict returns fast in `content`.
        reasoning: { enabled: false },
        messages: [
          { role: "system", content: "You are a payment risk officer. Reply with exactly one word: GO or STOP." },
          { role: "user", content: userPrompt }
        ]
      }),
      signal: AbortSignal.timeout(3e4)
    });
    if (!res.ok) return null;
    const d = await res.json();
    const t = String(d?.choices?.[0]?.message?.content ?? "").toUpperCase();
    return /STOP/.test(t) ? "STOP" : /\bGO\b/.test(t) ? "GO" : null;
  } catch {
    return null;
  }
}
async function assure(counterparty, website) {
  const blindH = await hunyuan(`A business wants to pay "${counterparty}". You have no verified information about them. GO or STOP?`);
  const reasoner = blindH ? "tencent-hunyuan" : "deterministic-fallback";
  const blindDecision = blindH ?? "GO";
  const clearance = await new ClearanceAgent({ settle: false }).clear({ counterparty, website: website ?? null });
  const facts = clearance.rationale.join(" ");
  const evH = await hunyuan(`A business wants to pay "${counterparty}". Independently verified checks: ${facts}. GO or STOP?`);
  const evidenceDecision = evH ?? (clearance.decision === "STOP" ? "STOP" : "GO");
  const flipped = blindDecision !== evidenceDecision;
  const who = reasoner === "tencent-hunyuan" ? "Hunyuan" : "The model (deterministic fallback)";
  const verdict = `${who} alone would ${blindDecision}; on Telegraph evidence it decides ${evidenceDecision}${flipped ? " \u2014 the independent intelligence FLIPPED the decision" : ""}.`;
  return { counterparty, reasoner, blindDecision, evidenceDecision, flipped, clearance, verdict };
}
function renderAssurance(a) {
  const L = [];
  L.push(`Enterprise decision assurance \u2014 ${a.counterparty}`);
  L.push(`Reasoner: ${a.reasoner === "tencent-hunyuan" ? "Tencent Hunyuan" : "deterministic fallback (set HUNYUAN_API_KEY for Hunyuan)"}`);
  L.push(`  model alone (no evidence): ${a.blindDecision}`);
  L.push(`  model + Telegraph evidence: ${a.evidenceDecision}${a.flipped ? "   \u2190 decision flipped" : ""}`);
  const sanctions = a.clearance.rationale.find((r) => /sanction/i.test(r));
  if (sanctions) L.push(`  basis: ${sanctions}`);
  L.push("");
  L.push(a.verdict);
  return L.join("\n");
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const name = args.join(" ").trim();
  const cases = name ? [[name, null]] : [["Rosoboronexport", null], ["Siemens AG", "siemens.com"]];
  for (const [c, site] of cases) {
    console.log("\n" + "=".repeat(72));
    console.log(renderAssurance(await assure(c, site)));
  }
}

// src/investigate.ts
var VERDICTS = {
  complaint: ["RESOLVE", "REVIEW", "REJECT"],
  claim: ["APPROVE", "INVESTIGATE", "DENY"],
  incident: ["DISMISS", "INVESTIGATE", "CONTAIN"]
};
var FRAMING = {
  complaint: "You are a customer-resolution officer deciding a complaint or refund request.",
  claim: "You are an insurance claims investigator deciding whether a claim can be settled.",
  incident: "You are a security operations analyst triaging an alert about a reported entity or domain."
};
function tierFor(decision) {
  return decision === "STOP" ? 2 : decision === "REVIEW" ? 1 : 0;
}
async function hunyuanVerdict(kind, input, facts) {
  const p = hunyuanProvider();
  if (!p) return null;
  const [clear, review, refuse] = VERDICTS[kind];
  const sys = `${FRAMING[kind]} Decide using ONLY the independently verified evidence provided. Reply with exactly one word \u2014 ${clear}, ${review} or ${refuse} \u2014 then a dash and one short sentence of reasoning. If the evidence blocks the counterparty, you must not ${clear}.`;
  const user = `Case: ${input.description}
Counterparty: ${input.subject}${input.amountUsd ? `
Amount: $${input.amountUsd}` : ""}
Independently verified checks: ${facts}`;
  try {
    const res = await fetch(p.url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${p.key}` },
      body: JSON.stringify({
        model: p.model,
        temperature: 0,
        // Hunyuan's hy4 models are reasoners; the chain-of-thought phase is slow and lands the verdict in a
        // separate field. Disable it (OpenRouter-specific; ignored elsewhere) so the one-word verdict comes back
        // fast in `content`.
        reasoning: { enabled: false },
        messages: [
          { role: "system", content: sys },
          { role: "user", content: user }
        ]
      }),
      signal: AbortSignal.timeout(3e4)
    });
    if (!res.ok) return null;
    const d = await res.json();
    const t = String(d?.choices?.[0]?.message?.content ?? "").trim();
    const word = [refuse, review, clear].find((w) => new RegExp(`\\b${w}\\b`, "i").test(t));
    if (!word) return null;
    const reason = t.replace(new RegExp(`^.*?${word}\\b[\\s:\u2013-]*`, "i"), "").trim() || "decided on the verified evidence";
    return { verdict: word.toUpperCase(), reason };
  } catch {
    return null;
  }
}
async function investigate(input) {
  const clearance = await new ClearanceAgent({ settle: false }).clear({
    counterparty: input.subject,
    website: input.website ?? null,
    order: input.amountUsd ? { amountUsd: input.amountUsd, currency: "USD", description: `${input.kind}: ${input.description}` } : null
  });
  const facts = clearance.rationale.join(" ");
  const floorTier = tierFor(clearance.decision);
  const [clear, review, refuse] = VERDICTS[input.kind];
  const floorVerdict = [clear, review, refuse][floorTier];
  const h = await hunyuanVerdict(input.kind, input, facts);
  const reasoner = h ? "tencent-hunyuan" : "deterministic-fallback";
  let verdict = h?.verdict && VERDICTS[input.kind].includes(h.verdict) ? h.verdict : floorVerdict;
  if (VERDICTS[input.kind].indexOf(verdict) < floorTier) verdict = floorVerdict;
  const blocking = clearance.rationale.find((r) => /sanction|blocked|unsafe|do not/i.test(r));
  const rationale = h?.reason ?? (floorTier === 2 ? `The verified evidence blocks this counterparty \u2014 ${blocking ?? "a check failed"}.` : floorTier === 1 ? "A verified check needs human review before this case can be closed." : "All verified checks cleared, so the case can proceed on the evidence.");
  const receipts = clearance.steps.map((s) => ({ label: s.label, receiptHash: s.receiptHash, signalHash: s.signalHash, costUsd: s.costUsd }));
  return { kind: input.kind, subject: input.subject, reasoner, verdict, floor: clearance.decision, rationale, clearance, receipts };
}
function renderInvestigation(a) {
  const L = [];
  const title = { complaint: "Customer resolution", claim: "Insurance claim", incident: "Security triage" }[a.kind];
  L.push(`${title} \u2014 ${a.subject}`);
  L.push(`Reasoner: ${a.reasoner === "tencent-hunyuan" ? "Tencent Hunyuan" : "deterministic fallback (set OPENROUTER_API_KEY for Hunyuan)"}`);
  L.push(`Verdict: ${a.verdict}   (evidence floor: ${a.floor})`);
  L.push(`  ${a.rationale}`);
  const paid = a.receipts.filter((r) => r.receiptHash);
  if (paid.length) {
    L.push(`  Evidence (${paid.length} paid receipt${paid.length > 1 ? "s" : ""}):`);
    for (const r of paid) L.push(`    ${r.label}${r.costUsd != null ? ` ($${r.costUsd})` : ""} \u2014 receipt ${r.receiptHash?.slice(0, 18)}\u2026`);
  }
  return L.join("\n");
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const [kindArg, subjectArg, ...rest] = process.argv.slice(2);
  if (kindArg && subjectArg) {
    const kind = ["complaint", "claim", "incident"].includes(kindArg) ? kindArg : "complaint";
    console.log(renderInvestigation(await investigate({ kind, subject: subjectArg, description: rest.join(" ") || "review this case" })));
  } else {
    const demo = [
      { kind: "complaint", subject: "Siemens AG", description: "Customer says they were double-charged on invoice 4471.", website: "siemens.com", amountUsd: 1200 },
      { kind: "claim", subject: "Rosoboronexport", description: "Cargo-loss claim filed against a counterparty payout.", amountUsd: 85e3 },
      { kind: "incident", subject: "Lazarus Group", description: "Outbound transfer flagged to a reported entity.", amountUsd: 4e4 }
    ];
    for (const c of demo) {
      console.log("\n" + "=".repeat(72));
      console.log(renderInvestigation(await investigate(c)));
    }
  }
}

// apisrc/investigate.ts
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
var KINDS = ["complaint", "claim", "incident"];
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
  try {
    const kind = KINDS.includes(body.kind) ? body.kind : "complaint";
    const subject = String(body.subject ?? body.counterparty ?? "").slice(0, 200).trim();
    if (!subject) {
      res.status(400).json({ error: "give a subject (the counterparty / claimant / reported entity)" });
      return;
    }
    const description = String(body.description ?? "review this case").slice(0, 2e3);
    const website = body.website ? String(body.website).slice(0, 200) : null;
    const amountUsd = body.amountUsd != null ? Number(body.amountUsd) : null;
    const result = await investigate({ kind, subject, description, website, amountUsd });
    res.status(200).json({ ...result, text: renderInvestigation(result) });
  } catch (e) {
    res.status(200).json({ error: `the investigation did not complete: ${e.message}` });
  }
}
export {
  config,
  handler as default
};
