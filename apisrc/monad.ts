// Source for the api/monad.js serverless endpoint — Monad #13: Telegraph x402 Settlement Integration.
// Bundle with:
//   npx esbuild apisrc/monad.ts --bundle --platform=node --format=esm --packages=external --outfile=api/monad.js
//
// A reusable, Monad-settled gateway in front of Telegraph intelligence. A caller pays $0.01 in Circle USDC on
// Monad testnet over x402 (EIP-3009, settled by the public Monad facilitator which also covers gas); the gateway
// then buys the answer from a Telegraph specialist and returns it with its node-verified receipt. Any x402 client
// can consume it — see src/monad.ts for a ready buyer — so other developers get Telegraph intelligence settled on
// Monad with no Telegraph integration of their own.
//
//   POST {"task":"Is Rosoboronexport on the OFAC sanctions list?"}
//     unpaid  -> HTTP 402 with a Monad USDC charge (eip155:10143)
//     paid    -> HTTP 200 with the Telegraph answer + receipt, settled on Monad

import {
  x402ResourceServer,
  x402HTTPResourceServer,
  HTTPFacilitatorClient,
  type HTTPAdapter,
  type HTTPRequestContext,
  type RoutesConfig,
} from '@x402/core/server';
import { ExactEvmScheme } from '@x402/evm/exact/server';
import { privateKeyToAccount } from 'viem/accounts';
import { runDirect } from '../src/direct.ts';

export const config = { maxDuration: 60 };

const MONAD_NETWORK = 'eip155:10143';
const MONAD_USDC = '0x534b2f3A21130d7a60830c2Df862319e593943A3'; // Circle USDC on Monad testnet (EIP-3009)
const FACILITATOR_URL = 'https://x402-facilitator.molandak.org'; // public Monad x402 facilitator; covers gas
// The gateway sells a Telegraph answer for $0.02 and pays ~$0.01 to buy it, so each sale earns a margin — this
// is what makes /api/monad a self-sustaining intelligence business (Monad use case #15), not just a proxy.
const PRICE = '$0.02';
const PRICE_USD = 0.02;

function serverAddress(): string {
  const k = process.env.EVM_PRIVATE_KEY!;
  return privateKeyToAccount((k.startsWith('0x') ? k : `0x${k}`) as `0x${string}`).address;
}

// Build the x402 HTTP resource server once per cold start (initialize() fetches the facilitator's /supported).
let httpServerP: Promise<x402HTTPResourceServer> | null = null;
function getServer(): Promise<x402HTTPResourceServer> {
  if (httpServerP) return httpServerP;
  httpServerP = (async () => {
    const facilitator = new HTTPFacilitatorClient({ url: FACILITATOR_URL });
    const server = new x402ResourceServer(facilitator);
    // Monad testnet has no built-in asset table entry, so attach a money parser that maps a dollar price to the
    // testnet USDC atomic amount with the EIP-712 domain the token actually uses ("USDC" v2).
    const scheme = new ExactEvmScheme().registerMoneyParser(async (amount: string | number, network: string) => {
      if (network !== MONAD_NETWORK) return null;
      const dollars = typeof amount === 'string' ? Number(amount) : amount;
      return { amount: String(BigInt(Math.round(dollars * 1e6))), asset: MONAD_USDC, extra: { name: 'USDC', version: '2' } };
    });
    server.register(MONAD_NETWORK, scheme);
    const routes: RoutesConfig = {
      accepts: { scheme: 'exact', network: MONAD_NETWORK, payTo: serverAddress(), price: PRICE, maxTimeoutSeconds: 300, extra: { name: 'USDC', version: '2' } },
      description: 'Telegraph specialist intelligence, settled on Monad',
      mimeType: 'application/json',
    };
    const hs = new x402HTTPResourceServer(server, routes);
    await hs.initialize();
    return hs;
  })();
  return httpServerP;
}

export default async function handler(req: any, res: any): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.status(405).json({ error: 'use POST with {"task":"..."}' }); return; }
  if (!process.env.EVM_PRIVATE_KEY) { res.status(500).json({ error: 'server wallet not configured' }); return; }
  const task = String(req.body?.task ?? '').slice(0, 300).trim();
  if (!task) { res.status(400).json({ error: 'give a task, e.g. {"task":"Is Rosoboronexport on the OFAC sanctions list?"}' }); return; }

  let hs: x402HTTPResourceServer;
  try { hs = await getServer(); }
  catch (e) { res.status(502).json({ error: `Monad facilitator unavailable: ${(e as Error).message}` }); return; }

  const paymentHeader = (req.headers['payment-signature'] || req.headers['x-payment'] || undefined) as string | undefined;
  const adapter: HTTPAdapter = {
    getHeader: (n: string) => req.headers[n.toLowerCase()],
    getMethod: () => req.method,
    getPath: () => '/api/monad',
    getUrl: () => 'https://axiom-telegraph.vercel.app/api/monad',
    getAcceptHeader: () => String(req.headers['accept'] ?? ''),
    getUserAgent: () => String(req.headers['user-agent'] ?? ''),
    getBody: () => req.body,
  };
  const ctx: HTTPRequestContext = { adapter, path: '/api/monad', method: req.method, paymentHeader };

  let result;
  try { result = await hs.processHTTPRequest(ctx); }
  catch (e) { res.status(500).json({ error: `x402 processing failed: ${(e as Error).message}` }); return; }

  // Unpaid (or invalid payment): the SDK built the exact 402 challenge the x402 client understands.
  if (result.type === 'payment-error') {
    const r = result.response;
    for (const [k, v] of Object.entries(r.headers)) res.setHeader(k, v as string);
    res.status(r.status).json(r.body ?? {});
    return;
  }

  // Payment is valid — buy the Telegraph answer, then settle the Monad payment on-chain.
  const mind = await runDirect(task);
  const telegraphCostUsd = mind.costUsd ?? 0.01;
  const body = {
    task: mind.task,
    answer: mind.answer,
    specialist: mind.specialist,
    minerId: mind.minerId,
    telegraphReceipt: mind.receiptHash,
    telegraphSignal: mind.signalHash,
    telegraphVerified: mind.verified,
    // economics of this sale (Monad use case #15): what the customer paid vs what the answer cost us.
    economics: { priceUsd: PRICE_USD, telegraphCostUsd, marginUsd: Number((PRICE_USD - telegraphCostUsd).toFixed(6)) },
  };

  if (result.type === 'no-payment-required') { res.status(200).json(body); return; }

  const settle = await hs.processSettlement(
    result.paymentPayload,
    result.paymentRequirements,
    result.declaredExtensions,
    { request: ctx, responseBody: Buffer.from(JSON.stringify(body)) },
  );
  if (settle.success) {
    for (const [k, v] of Object.entries(settle.headers)) res.setHeader(k, v as string);
    const tx = (settle as any).transaction ?? (settle as any).txHash ?? (settle as any).transactionHash ?? null;
    res.status(200).json({ ...body, monadSettlement: { settled: true, network: MONAD_NETWORK, txHash: tx } });
  } else {
    const r = settle.response;
    for (const [k, v] of Object.entries(r.headers)) res.setHeader(k, v as string);
    res.status(r.status).json({ ...(typeof r.body === 'object' && r.body ? r.body : {}), error: 'settlement failed', reason: settle.errorReason });
  }
}
