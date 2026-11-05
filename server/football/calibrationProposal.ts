import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { z } from 'zod';

/**
 * Field-calibration PROPOSAL from line geometry (scripts/offline_field_calibration_proposal.py).
 * Development-only: it needs a local Python with OpenCV chosen by the operator, and local storage mode.
 * The result is a hypothesis for the coach to review; it is never stored by this module or its route.
 */

const unit = z.number().finite().min(0).max(1);
const point = z.object({ x: unit, y: unit }).strict();

export const CalibrationProposalSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(false), reason: z.string().min(1).max(120), notice: z.string().min(1).max(400) }).passthrough(),
  z.object({
    ok: z.literal(true),
    notice: z.string().min(1).max(400),
    proposal: z.object({
      imagePoints: z.array(point).length(4),
      pointOrder: z.string().max(300),
      intervalsBetweenLines: z.number().int().min(1).max(40),
      lineSpacingYardsSuggestion: z.number().int().min(5).max(200),
      spacingNote: z.string().max(300)
    }).passthrough(),
    yardLines: z.array(z.object({ index: z.number().int().min(0) }).passthrough()).min(2).max(60)
  }).passthrough()
]);
export type CalibrationProposal = z.infer<typeof CalibrationProposalSchema>;

export function calibrationProposalConfig(env: NodeJS.ProcessEnv = process.env): { python: string; script: string } | null {
  if (env.NODE_ENV === 'production') return null;
  const python = env.VQC_PROPOSAL_PYTHON?.trim();
  if (!python || !path.isAbsolute(python)) return null;
  const script = path.resolve(process.cwd(), 'scripts', 'offline_field_calibration_proposal.py');
  return fs.existsSync(python) && fs.existsSync(script) ? { python, script } : null;
}

export function parseCalibrationProposal(raw: unknown): CalibrationProposal | null {
  const parsed = CalibrationProposalSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/**
 * Runs one offline script on one image and returns its parsed JSON output (unvalidated).
 * No shell, fixed script path, operator-chosen interpreter, isolated mode (-I), bounded time, temp dir removed.
 * `extraArgs` is appended after --image/--out; callers pass only fixed operator-configured values.
 */
export async function runOfflineScriptJson(
  config: { python: string; script: string },
  image: Buffer,
  extraArgs: string[] = [],
  timeoutMs = 30_000,
  /** Optional JSON input written to a temp file and passed as `<flag> <path>` (e.g. the coach's calibration). */
  jsonInput?: { flag: string; value: unknown }
): Promise<unknown> {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), `vqc-offline-${crypto.randomBytes(4).toString('hex')}-`));
  const imgPath = path.join(dir, 'frame.jpg');
  const outPath = path.join(dir, 'result.json');
  try {
    await fs.promises.writeFile(imgPath, image);
    const inputArgs: string[] = [];
    if (jsonInput) {
      const inPath = path.join(dir, 'input.json');
      await fs.promises.writeFile(inPath, JSON.stringify(jsonInput.value), 'utf8');
      inputArgs.push(jsonInput.flag, inPath);
    }
    await new Promise<void>((resolve, reject) => {
      execFile(config.python, ['-I', config.script, '--image', imgPath, '--out', outPath, ...inputArgs, ...extraArgs],
        { timeout: timeoutMs, windowsHide: true, maxBuffer: 1 << 20 },
        (err) => {
          // exit code 1 = "no proposal" (ok=false is still written); anything else without output is an error.
          if (err && !fs.existsSync(outPath)) reject(err); else resolve();
        });
    });
    return JSON.parse(await fs.promises.readFile(outPath, 'utf8'));
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

/** Runs the calibration script on one image. Returns null when its output is not a valid proposal. */
export async function runCalibrationProposal(
  config: { python: string; script: string },
  image: Buffer,
  timeoutMs = 30_000,
  lateral?: ProposalLateral
): Promise<CalibrationProposal | null> {
  return parseCalibrationProposal(await runOfflineScriptJson(config, image, lateralArgs(lateral), timeoutMs));
}

/** What the coach said the corners sit on, used by the broadcast-view proposal (no sidelines in the frame). */
export const ProposalLateralSchema = z.object({
  kind: z.enum(['HASH', 'SIDE_HASH']),
  sidelineAt: z.enum(['P14', 'P23']).optional()
}).strict();
export type ProposalLateral = z.infer<typeof ProposalLateralSchema>;

/** Fixed, validated values only: the enum members above are the only strings that reach the command line. */
export function lateralArgs(lateral?: ProposalLateral): string[] {
  if (!lateral) return [];
  return ['--lateral-kind', lateral.kind, ...(lateral.kind === 'SIDE_HASH' ? ['--sideline-at', lateral.sidelineAt ?? 'P14'] : [])];
}
