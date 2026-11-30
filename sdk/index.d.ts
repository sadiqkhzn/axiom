// Type definitions for axiom-telegraph.

export interface AxiomOptions {
  /** Base URL of an Axiom deployment. Defaults to https://axiom-telegraph.vercel.app */
  baseUrl?: string;
  /** Per-request timeout in milliseconds. Defaults to 60000. */
  timeoutMs?: number;
}

export interface AskResult {
  answer: string;
  specialist?: string;
  source?: string;
  costUsd?: number;
  receiptHash?: string;
  signalHash?: string;
  verified?: boolean;
  [key: string]: unknown;
}

export type Decision = 'GO' | 'REVIEW' | 'STOP';

export interface ClearResult {
  counterparty: string;
  decision: Decision;
  rationale?: string[];
  steps?: Array<{ key: string; label: string; verdict: string; flag: string; receiptHash: string | null; verified: boolean | null }>;
  [key: string]: unknown;
}

export interface VerifyClaim {
  kind: string;
  subject: string;
  expect?: string;
}

export interface Submission {
  task?: string;
  requiredChecks?: string[];
  claims: VerifyClaim[];
}

export interface VerifyResult {
  status: 'COMPLETE' | 'INCORRECT' | 'INCOMPLETE';
  [key: string]: unknown;
}

export class Axiom {
  constructor(opts?: AxiomOptions);
  baseUrl: string;
  timeoutMs: number;
  ask(task: string): Promise<AskResult>;
  clear(counterparty: string, opts?: { website?: string; orderUsd?: number }): Promise<ClearResult>;
  verify(submission: Submission): Promise<VerifyResult>;
}

export default Axiom;
