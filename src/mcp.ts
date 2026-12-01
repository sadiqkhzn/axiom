// Native Telegraph integration for any MCP agent (OpenClaw & Hermes use case #19, and the verification /
// continuous-intelligence asks #20 and #21).
//
// This is a Model Context Protocol server: install it in any MCP client (OpenClaw, Hermes, Claude Desktop,
// Cursor, …) and the agent can buy specialist intelligence from Telegraph, run a counterparty clearance, verify
// another agent's work, and run a continuous watch — each a real paid call with a node-verified receipt — with no
// Telegraph integration of its own. It reuses the same engine as the CLI and the web endpoints.
//
// Install (MCP client config):
//   { "mcpServers": { "telegraph": {
//       "command": "node", "args": ["<abs path>/axiom/src/mcp.ts"],
//       "env": { "EVM_PRIVATE_KEY": "0x<burner key funded with testnet USDC>" } } } }

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { runDirect } from './direct.ts';
import { ClearanceAgent, renderReport } from './agent.ts';
import { verify, renderVerification, type Submission } from './verify.ts';
import { ContinuousIntelligence, renderCycle } from './monitor.ts';
import { investigate, renderInvestigation } from './investigate.ts';
import { assessTreasury, renderTreasury, type Position } from './treasury.ts';
import { planSettlement, renderSettlement } from './crosschain.ts';
import { assessAll, renderAssurance } from './rpc_assurance.ts';
import { assessService, renderStatseeker, PRESETS } from './statseeker.ts';
import { assessStaking, renderStaking } from './staking.ts';
import { screenMultilingual, renderMultilingual } from './multilingual.ts';
import { assessOperation, renderAgri } from './agri.ts';
import { assessMining, renderMining } from './mining.ts';
import { askChecked, renderChecked } from './answer_check.ts';

const text = (s: string) => ({ content: [{ type: 'text' as const, text: s }] });

const server = new McpServer({ name: 'telegraph', version: '1.0.0' });

server.registerTool(
  'telegraph_ask',
  {
    title: 'Ask Telegraph',
    description: 'Buy a verified answer to any plain-language question from the top-ranked Telegraph specialist for the inferred intent. Returns the answer, the miner, and a node-verified receipt + signal hash anyone can re-check.',
    inputSchema: { task: z.string().describe('the question, e.g. "Is Rosoboronexport on the OFAC sanctions list?" or "convert 100 USD to EUR"') },
  },
  async ({ task }) => {
    const r = await runDirect(task);
    return text(JSON.stringify({ answer: r.answer, specialist: r.specialist, minerId: r.minerId, costUsd: r.costUsd, receipt: r.receiptHash, signal: r.signalHash, verified: r.verified, error: r.error }, null, 2));
  },
);

server.registerTool(
  'telegraph_clearance',
  {
    title: 'Counterparty clearance',
    description: 'Investigate a counterparty before a payment: legal identity, sanctions and (if a website is given) site safety, each bought from Telegraph with a receipt, composed into a GO / REVIEW / STOP decision.',
    inputSchema: {
      counterparty: z.string().describe('the legal entity, e.g. "Siemens AG"'),
      website: z.string().optional().describe('optional domain, e.g. "siemens.com"'),
    },
  },
  async ({ counterparty, website }) => {
    const pack = await new ClearanceAgent({ settle: false }).clear({ counterparty, website: website ?? null });
    return text(renderReport(pack));
  },
);

server.registerTool(
  'telegraph_verify',
  {
    title: 'Independently verify an agent output',
    description: 'Grade another agent\'s claims: independently check each against Telegraph, flag contradicted/unsupported claims and missing required checks, return COMPLETE / INCORRECT / INCOMPLETE.',
    inputSchema: {
      task: z.string().describe('what the agent was asked to do'),
      requiredChecks: z.array(z.enum(['identity', 'sanctions', 'website', 'fact'])).optional().describe('checks a sound answer must include'),
      claims: z.array(z.object({
        kind: z.enum(['identity', 'sanctions', 'website', 'fact']),
        subject: z.string(),
        expect: z.string().describe('the outcome the agent asserted, e.g. "clear" | "sanctioned" | "registered" | an LEI | "safe"'),
        statement: z.string().optional(),
      })).describe('the claims the agent submitted'),
    },
  },
  async ({ task, requiredChecks, claims }) => {
    const report = await verify({ task, requiredChecks, claims } as Submission);
    return text(renderVerification(report));
  },
);

server.registerTool(
  'telegraph_watch',
  {
    title: 'Continuous counterparty watch (one cycle)',
    description: 'Run one cycle of a standing watch over a set of counterparties: re-screen each through Telegraph and report GO/REVIEW/STOP plus which ones carry risk. Call repeatedly to monitor over time.',
    inputSchema: { counterparties: z.array(z.string()).describe('names to screen, e.g. ["Siemens AG","Rosoboronexport"]') },
  },
  async ({ counterparties }) => {
    const { report } = await new ContinuousIntelligence().cycle(counterparties.map((c) => ({ counterparty: c })), {});
    return text(renderCycle(report));
  },
);

server.registerTool(
  'telegraph_investigate',
  {
    title: 'Investigate a case (complaint / claim / incident)',
    description: 'Resolve a customer complaint, insurance claim or security alert on independently verified Telegraph evidence (identity + sanctions + website, with receipts). Hunyuan decides, clamped so it can never clear a case the evidence blocks. Returns the verdict and the evidence floor.',
    inputSchema: {
      kind: z.enum(['complaint', 'claim', 'incident']).describe('complaint (#30), claim (#31) or incident (#33)'),
      subject: z.string().describe('the counterparty / claimant / reported entity'),
      description: z.string().describe('what the case says'),
      website: z.string().optional(),
      amountUsd: z.number().optional().describe('disputed / claimed / exposed amount'),
    },
  },
  async ({ kind, subject, description, website, amountUsd }) => {
    const r = await investigate({ kind, subject, description, website: website ?? null, amountUsd: amountUsd ?? null });
    return text(renderInvestigation(r));
  },
);

server.registerTool(
  'telegraph_treasury',
  {
    title: 'Stablecoin treasury assurance',
    description: 'Screen a stablecoin treasury: each position\'s issuer via verified Telegraph clearance (receipts) and every custody address against the OFAC SDN list, rolled into HOLD / REVIEW / EXIT with at-risk exposure.',
    inputSchema: {
      positions: z.array(z.object({
        stablecoin: z.string().describe('ticker, e.g. "USDC"'),
        amountUsd: z.number(),
        custody: z.array(z.string()).optional().describe('custody / counterparty addresses to screen'),
        issuer: z.string().optional().describe('override the resolved issuer entity'),
      })).describe('the treasury positions'),
    },
  },
  async ({ positions }) => {
    const report = await assessTreasury(positions as Position[]);
    return text(renderTreasury(report));
  },
);

server.registerTool(
  'telegraph_settlement',
  {
    title: 'Cross-chain settlement plan',
    description: 'Decide whether and where to settle a commercial payment: clear the payee (receipts) + check delivery, then rank the settlement rails (Base / Monad / Ethereum Sepolia / Solana) by gas model and finality. Returns SETTLE / HOLD / REVIEW and a recommended rail.',
    inputSchema: {
      payee: z.string().describe('the counterparty to be paid'),
      amountUsd: z.number(),
      website: z.string().optional(),
      delivered: z.boolean().optional().describe('has the agreed delivery condition been satisfied? default true'),
    },
  },
  async ({ payee, amountUsd, website, delivered }) => {
    const plan = await planSettlement({ payee, amountUsd, website: website ?? null, delivered });
    return text(renderSettlement(plan));
  },
);

server.registerTool(
  'blockchain_rpc_assurance',
  {
    title: 'Blockchain infrastructure assurance',
    description: 'Independently assess the RPC infrastructure an application relies on: probe multiple public RPC endpoints per chain for chain identity, block freshness and data correctness (do they return the same block hash at the same height?). Flags unreachable, stale, wrong-chain or inconsistent endpoints. No wallet, no spend.',
    inputSchema: { chains: z.array(z.enum(['eth-sepolia', 'base-sepolia'])).optional().describe('which chains to assess; default all') },
  },
  async ({ chains }) => {
    const results = await assessAll(chains);
    return text(results.map(renderAssurance).join('\n\n'));
  },
);

server.registerTool(
  'enterprise_service_assurance',
  {
    title: 'Enterprise digital service assurance',
    description: 'Statseeker #39-44. Independently MEASURE whether an enterprise digital service can be depended on right now and tomorrow: live DNS resolution, TLS certificate validity and expiry countdown, and HTTP availability + p50/p95 latency over repeated probes. Turns real measurements into a service-assurance verdict (OK/DEGRADED/AT_RISK/DOWN), a predictive-reliability window (cert expiry + latency jitter), capacity headroom vs an SLO, and network intelligence. No fabricated telemetry. Named presets: ' + Object.keys(PRESETS).join(', ') + '. Set receipt:true to also attach a node-verified Telegraph URL/TLS safety receipt (spends test USDC).',
    inputSchema: {
      target: z.string().describe('a hostname (e.g. "www.cvs.com") or a preset name (e.g. "walmart", "cvs")'),
      slo: z.number().optional().describe('p95 latency SLO target in ms (default 800)'),
      receipt: z.boolean().optional().describe('attach a node-verified Telegraph safety receipt (default false; spends test USDC)'),
    },
  },
  async ({ target, slo, receipt }) => {
    const a = await assessService(target, { slo: slo ? { latencyMs: slo } : undefined, receipt: receipt === true });
    return text(renderStatseeker(a));
  },
);

server.registerTool(
  'staking_validator_assurance',
  {
    title: 'Staking & validator assurance (Solana)',
    description: 'P2P.org #45-48. Reads Solana validator state straight off public RPCs (getVoteAccounts), cross-checks two endpoints, and turns it into delegation guidance: #47 reliability (delinquency, vote lag behind the tip, commission → RELIABLE/WATCH/AVOID), #46 allocation (ranked ALLOCATE/HOLD), and #45 reward assurance (commission drag + liveness → ON_TRACK/ERODED/AT_RISK). Real on-chain data, keyless, no spend. Rank the top validators by stake, or assess one by vote pubkey.',
    inputSchema: {
      validator: z.string().optional().describe('a specific validator vote pubkey (or node pubkey); omit to rank the top validators'),
      top: z.number().optional().describe('how many validators to rank by stake (default 10)'),
    },
  },
  async ({ validator, top }) => {
    const r = await assessStaking({ validator, top });
    return text(renderStaking(r));
  },
);

server.registerTool(
  'telegraph_screen_multilingual',
  {
    title: 'Multilingual sanctions screen',
    description: 'Screen a counterparty whose name may be in a non-Latin script (Cyrillic, Arabic, CJK). Romanizes the name and screens every form against Telegraph sanctions, keeping the most restrictive result — so a sanctioned entity typed in its native script is caught, not falsely cleared. Returns CLEAR / REVIEW / BLOCK with receipts.',
    inputSchema: { name: z.string().describe('the counterparty name in any script, e.g. "Рособоронэкспорт"') },
  },
  async ({ name }) => {
    const r = await screenMultilingual(name);
    return text(renderMultilingual(r));
  },
);

server.registerTool(
  'telegraph_agri_operation',
  {
    title: 'Resource & agriculture operation check',
    description: 'Go/no-go for a weather-sensitive field or resource operation: buys a location weather forecast through Telegraph and (optionally) clears a supplier, returning PROCEED / RESCHEDULE / HOLD. A frost or forecast-breach risk reschedules; a blocked supplier holds.',
    inputSchema: {
      operation: z.string().describe('what is being done, e.g. "spray the orchard"'),
      location: z.string().describe('city or place, e.g. "Calgary"'),
      frostThresholdC: z.number().optional().describe('reschedule if the forecast low is at or below this (default 0)'),
      supplier: z.string().optional().describe('optional supplier/counterparty to clear'),
    },
  },
  async ({ operation, location, frostThresholdC, supplier }) => {
    const r = await assessOperation({ operation, location, frostThresholdC, supplier: supplier ?? null });
    return text(renderAgri(r));
  },
);

server.registerTool(
  'telegraph_mining_viability',
  {
    title: 'Mining & power operation viability',
    description: 'Viability for a crypto-mining or power operation: buys the live asset price through Telegraph, values the declared daily output against its running cost, and (optionally) clears the counterparty, returning VIABLE / MARGINAL / HALT. A blocked counterparty or a loss halts it.',
    inputSchema: {
      operation: z.string().describe('the operation, e.g. "BTC farm, west Texas"'),
      asset: z.string().describe('the mined asset ticker, e.g. "BTC"'),
      dailyOutput: z.number().describe('coins produced per day'),
      dailyCostUsd: z.number().optional().describe('daily power/running cost in USD'),
      counterparty: z.string().optional().describe('optional operator/counterparty to clear'),
    },
  },
  async ({ operation, asset, dailyOutput, dailyCostUsd, counterparty }) => {
    const r = await assessMining({ operation, asset, dailyOutput, dailyCostUsd, counterparty: counterparty ?? null });
    return text(renderMining(r));
  },
);

server.registerTool(
  'telegraph_ask_verified',
  {
    title: 'Ask Telegraph, with an answer-quality guard',
    description: 'Buy a verified answer AND guard it before you act: the guard rejects an answer that is unreceipted, is markup (an HTML page) rather than data, is empty, declines, or does not address what was asked. Returns the answer plus a PASS / FLAG / REJECT verdict with reasons — so a junk answer that was still billed never gets used.',
    inputSchema: { task: z.string().describe('the question, e.g. "What is the gas price on Base?"') },
  },
  async ({ task }) => {
    const r = await askChecked(task);
    return text(renderChecked(r));
  },
);

const transport = new StdioServerTransport();
await server.connect(transport);
