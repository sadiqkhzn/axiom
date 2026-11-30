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

const transport = new StdioServerTransport();
await server.connect(transport);
