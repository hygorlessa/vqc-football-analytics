import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { TeamInvitation } from '../types/football';

const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function generateInvitationToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString('base64url');
  const tokenHash = createHash('sha256').update(token).digest('hex');
  return { token, tokenHash };
}

export function hashInvitationToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function createTeamInvitationPayload(input: {
  teamId: string;
  createdBy: string;
  now?: Date;
}): { token: string; invitation: TeamInvitation } {
  const now = input.now ?? new Date();
  const { token, tokenHash } = generateInvitationToken();
  return {
    token,
    invitation: {
      invitationId: randomUUID(),
      teamId: input.teamId,
      tokenHash,
      createdBy: input.createdBy,
      createdAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + INVITATION_TTL_MS).toISOString(),
      useCount: 0
    }
  };
}
