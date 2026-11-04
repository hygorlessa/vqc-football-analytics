import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { runOfflineScriptJson } from './calibrationProposal';

/**
 * Player PROPOSALS for one extracted frame (scripts/offline_player_proposals.py): generic person boxes plus a
 * jersey-colour split. Development-only, never stored. Boxes include referees, coaches and sideline people;
 * the colour groups are NOT offence/defence and NOT identities. The coach reviews every marker.
 */

const unit = z.number().finite().min(0).max(1);
const box = z.object({
  x1: unit, y1: unit, x2: unit, y2: unit, score: z.number().finite().min(0).max(1),
  foot: z.object({ x: unit, y: unit }).strict(),
  group: z.number().int().min(-1).max(1)
}).passthrough();

export const PlayerProposalSchema = z.object({
  ok: z.literal(true),
  notice: z.string().min(1).max(400),
  boxes: z.array(box).max(400),
  groups: z.array(z.object({
    id: z.number().int().min(0).max(1),
    label: z.string().min(1).max(20),
    count: z.number().int().min(1).max(400),
    meanRgb: z.array(z.number().int().min(0).max(255)).length(3)
  }).strict()).max(2)
}).passthrough();
export type PlayerProposal = z.infer<typeof PlayerProposalSchema>;

export function playerProposalConfig(env: NodeJS.ProcessEnv = process.env):
  { python: string; script: string; model: string; modelSha256: string } | null {
  if (env.NODE_ENV === 'production') return null;
  const python = env.VQC_PROPOSAL_PYTHON?.trim();
  const model = env.VQC_PERSON_MODEL?.trim();
  const sha = env.VQC_PERSON_MODEL_SHA256?.trim().toLowerCase();
  if (!python || !model || !path.isAbsolute(python) || !path.isAbsolute(model)) return null;
  if (!sha || !/^[0-9a-f]{64}$/.test(sha)) return null;
  const script = path.resolve(process.cwd(), 'scripts', 'offline_player_proposals.py');
  return fs.existsSync(python) && fs.existsSync(model) && fs.existsSync(script)
    ? { python, script, model, modelSha256: sha } : null;
}

export function parsePlayerProposal(raw: unknown): PlayerProposal | null {
  const parsed = PlayerProposalSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

export async function runPlayerProposal(
  config: NonNullable<ReturnType<typeof playerProposalConfig>>,
  image: Buffer,
  timeoutMs = 90_000
): Promise<PlayerProposal | null> {
  const raw = await runOfflineScriptJson(config, image,
    ['--model', config.model, '--expected-model-sha256', config.modelSha256], timeoutMs);
  return parsePlayerProposal(raw);
}
