import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CreateTeamInputSchema } from '../server/schemas/mutationDtoSchemas';
import { createTeamInvitationPayload, generateInvitationToken } from '../server/playbooks/teamInvitations';

test('team color accepts six-digit hex and rejects other CSS values', () => {
  const valid = CreateTeamInputSchema.safeParse({ name: 'VQC Wolves', primaryColor: '#1A2B3C' });
  assert.equal(valid.success, true);

  for (const primaryColor of ['red', 'url(...)', '#12345', '#1234567']) {
    assert.equal(CreateTeamInputSchema.safeParse({ name: 'VQC Wolves', primaryColor }).success, false);
  }
});

test('team name cannot be blank or whitespace', () => {
  assert.equal(CreateTeamInputSchema.safeParse({ name: '   ', primaryColor: '#1A2B3C' }).success, false);
});

test('invitation token is returned once while only its digest is persisted', () => {
  const { token, tokenHash } = generateInvitationToken();
  assert.ok(token.length >= 32);
  assert.notEqual(token, tokenHash);
  assert.match(tokenHash, /^[a-f0-9]{64}$/);
});

test('team invite expires seven days after creation', () => {
  const now = new Date('2026-10-30T12:00:00.000Z');
  const { invitation } = createTeamInvitationPayload({ teamId: 'team-test', createdBy: 'master-1', now });
  assert.equal(Date.parse(invitation.expiresAt) - now.getTime(), 7 * 24 * 60 * 60 * 1000);
});
