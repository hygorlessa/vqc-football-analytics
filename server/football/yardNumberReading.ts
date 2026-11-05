import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { runOfflineScriptJson } from './calibrationProposal';
import { CoachFieldCalibrationSchema } from './coachFieldLayout';

/**
 * Calibration-GUIDED reading of the painted yard numbers (scripts/offline_yard_number_guided.py).
 * Development-only and PROPOSAL-only: needs a local Python with OpenCV (VQC_PROPOSAL_PYTHON) and Tesseract OCR
 * (VQC_TESSERACT or the default Windows install path). Nothing is stored; the coach confirms in the panel.
 */

const DEFAULT_TESSERACT = 'C:\\Program Files\\Tesseract-OCR\\tesseract.exe';

export function yardNumberReadingConfig(env: NodeJS.ProcessEnv = process.env): { python: string; script: string } | null {
  if (env.NODE_ENV === 'production') return null;
  const python = env.VQC_PROPOSAL_PYTHON?.trim();
  if (!python || !path.isAbsolute(python)) return null;
  const tesseract = env.VQC_TESSERACT?.trim() || DEFAULT_TESSERACT;
  const script = path.resolve(process.cwd(), 'scripts', 'offline_yard_number_guided.py');
  return fs.existsSync(python) && fs.existsSync(tesseract) && fs.existsSync(script) ? { python, script } : null;
}

/** Only the geometry the script needs; the ball and attack direction are not sent. */
export const YardNumberRequestCalibrationSchema = CoachFieldCalibrationSchema.pick({
  imagePoints: true, lineSpacingYards: true, fieldWidthYards: true, rectangleWidthYards: true, rectangleOffsetYards: true
});

const reading = z.object({
  side: z.enum(['LEFT', 'RIGHT']),
  vTrueYards: z.number().finite(),
  value: z.number().int().min(10).max(50).refine((v) => v % 10 === 0, 'painted numerals are multiples of 10'),
  votes: z.number().int().min(0),
  otherVotes: z.number().int().min(0),
  step: z.number().int().optional(),
  imagePoint: z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) }).strict()
}).passthrough();

export const YardNumberReadingSchema = z.object({
  notice: z.string().min(1).max(400),
  numeralsLocated: z.number().int().min(0),
  readings: z.array(reading).max(80),
  alongFieldScale: z.number().finite().nullable().optional(),
  lineSpacingYardsAsMarked: z.number().finite(),
  lineSpacingYardsImpliedByNumerals: z.number().finite().nullable().optional(),
  sequence: z.object({
    peak: z.number().int().min(20).max(50),
    peakStep: z.number().int(),
    plateau: z.boolean(),
    margin: z.number().finite().optional(),
    supportingLines: z.number().int().min(0),
    contradictions: z.number().int().min(0),
    status: z.enum(['VERIFIED', 'TENTATIVE', 'WEAK']),
    note: z.string().max(500)
  }).passthrough().nullable()
}).passthrough();
export type YardNumberReading = z.infer<typeof YardNumberReadingSchema>;

export function parseYardNumberReading(raw: unknown): YardNumberReading | null {
  const parsed = YardNumberReadingSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

export async function runYardNumberReading(
  config: { python: string; script: string },
  image: Buffer,
  calibration: z.infer<typeof YardNumberRequestCalibrationSchema>
): Promise<YardNumberReading | null> {
  return parseYardNumberReading(
    await runOfflineScriptJson(config, image, [], 180_000, { flag: '--calibration', value: calibration })
  );
}
