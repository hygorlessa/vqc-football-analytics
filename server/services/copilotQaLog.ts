import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Optional local log of Coach Copilot questions and answers, for the operator to review how the Copilot behaves.
 * OFF unless VQC_COPILOT_LOG_DIR is set to an absolute directory. One JSONL file per day, capped in size, never throws,
 * keeps the owner only as a short hash and never stores the client-supplied CV candidates. Keep the directory outside Git.
 */
export const COPILOT_LOG_MAX_FILE_BYTES = 5 * 1024 * 1024;

export interface CopilotQaEntry {
  ownerId: string;
  question: string;
  opponent: string;
  previousQuestion?: string;
  gameIds?: string[];
  answer: {
    answerText: string;
    keyMetric?: unknown;
    tacticalBreakdown: string[];
    supportingSnapIds: string[];
    suggestedQuestions: string[];
    mascotMood: string;
    scope?: unknown;
  };
}

export function appendCopilotQaLog(entry: CopilotQaEntry, dir: string | undefined = process.env.VQC_COPILOT_LOG_DIR, now: Date = new Date()): boolean {
  try {
    if (!dir || !path.isAbsolute(dir)) return false;
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `copilot-${now.toISOString().slice(0, 10)}.jsonl`);
    if (fs.existsSync(file) && fs.statSync(file).size >= COPILOT_LOG_MAX_FILE_BYTES) return false;
    const { ownerId, ...rest } = entry;
    const line = JSON.stringify({ at: now.toISOString(), owner: crypto.createHash('sha256').update(ownerId).digest('hex').slice(0, 12), ...rest });
    fs.appendFileSync(file, line + '\n', 'utf8');
    return true;
  } catch {
    return false;
  }
}
