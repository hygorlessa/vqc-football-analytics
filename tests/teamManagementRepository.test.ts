import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import { FirestoreRepository } from '../server/db/firestoreRepository';
import { GCPConfig } from '../server/config/gcpConfig';
import type { Team, TeamMembership } from '../server/types/football';
import type { TeamInvitation } from '../server/types/football';

const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST ?? '';
const isLocalEmulator = /^(localhost|127\.0\.0\.1|\[::1\]):\d+$/.test(emulatorHost);

describe('team governance Firestore transactions', { skip: isLocalEmulator ? false : 'requires a local FIRESTORE_EMULATOR_HOST' }, () => {
  const suffix = randomUUID().replaceAll('-', '');
  const teamId = `team-test-${suffix}`;
  const db = GCPConfig.getFirestore();

  async function seedTeam(): Promise<void> {
    const team: Team = {
      teamId,
      name: 'Transaction Test Team',
      programLevel: 'AMATEUR',
      season: '2026',
      createdAt: new Date().toISOString()
    };
    await FirestoreRepository.createTeam(team);
    const memberships: TeamMembership[] = ['master-a', 'master-b', 'coach-c'].map((userId) => ({
      membershipId: `MEM-${teamId}-${userId}`,
      teamId,
      userId,
      email: `${userId}@example.test`,
      role: userId === 'coach-c' ? 'COORDINATOR' : 'HEAD_COACH',
      status: 'ACTIVE',
      joinedAt: new Date().toISOString()
    }));
    await Promise.all(memberships.map((membership) => FirestoreRepository.saveTeamMembership(membership)));
  }

  async function cleanup(): Promise<void> {
    const members = await FirestoreRepository.getTeamMemberships(teamId);
    await Promise.all(members.map((member) => db.collection('teams').doc(teamId).collection('memberships').doc(member.userId).delete()));
    await db.collection('teams').doc(teamId).delete();
    const invitations = await db.collection('teamInvitations').where('teamId', '==', teamId).get();
    await Promise.all(invitations.docs.map((doc) => doc.ref.delete()));
    const transfers = await db.collection('teamOwnershipTransfers').where('teamId', '==', teamId).get();
    await Promise.all(transfers.docs.map((doc) => doc.ref.delete()));
  }

  test('first eligible head coach atomically claims an unowned legacy team', async () => {
    await seedTeam();
    try {
      const claimed = await FirestoreRepository.claimTeamMaster(teamId, 'master-a');
      assert.equal(claimed?.masterUserId, 'master-a');
    } finally {
      await cleanup();
    }
  });

  test('second concurrent claim cannot replace the master', async () => {
    await seedTeam();
    try {
      const results = await Promise.all([
        FirestoreRepository.claimTeamMaster(teamId, 'master-a'),
        FirestoreRepository.claimTeamMaster(teamId, 'master-b')
      ]);
      assert.equal(results.filter(Boolean).length, 1);
      const team = await FirestoreRepository.getTeam(teamId);
      assert.ok(['master-a', 'master-b'].includes(team?.masterUserId ?? ''));
    } finally {
      await cleanup();
    }
  });

  test('expired or revoked invitation cannot create membership', async () => {
    await seedTeam();
    try {
      await FirestoreRepository.claimTeamMaster(teamId, 'master-a');
      const invitation: TeamInvitation = {
        invitationId: randomUUID(),
        teamId,
        tokenHash: randomUUID().replaceAll('-', ''),
        createdBy: 'master-a',
        createdAt: new Date(Date.now() - 9 * 24 * 60 * 60 * 1000).toISOString(),
        expiresAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(),
        useCount: 0
      };
      await FirestoreRepository.createTeamInvitation(invitation, 'master-a');
      await assert.rejects(
        FirestoreRepository.acceptTeamInvitation(invitation.tokenHash, {
          membershipId: `MEM-${teamId}-new-coach`, teamId, userId: 'new-coach', email: 'new@example.test',
          role: 'COORDINATOR', status: 'ACTIVE', joinedAt: new Date().toISOString()
        }, new Date()),
        /expired|revoked|invalid/i
      );
      assert.equal(await FirestoreRepository.getTeamMembership(teamId, 'new-coach'), null);
    } finally {
      await cleanup();
    }
  });

  test('accepting an invitation twice preserves one membership and its original role', async () => {
    await seedTeam();
    try {
      await FirestoreRepository.claimTeamMaster(teamId, 'master-a');
      const invitation: TeamInvitation = {
        invitationId: randomUUID(), teamId, tokenHash: randomUUID().replaceAll('-', ''), createdBy: 'master-a',
        createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 86400000).toISOString(), useCount: 0
      };
      await FirestoreRepository.createTeamInvitation(invitation, 'master-a');
      const candidate: TeamMembership = {
        membershipId: `MEM-${teamId}-new-coach`, teamId, userId: 'new-coach', email: 'new@example.test',
        role: 'COORDINATOR', status: 'ACTIVE', joinedAt: new Date().toISOString()
      };
      await FirestoreRepository.acceptTeamInvitation(invitation.tokenHash, candidate, new Date());
      const first = await FirestoreRepository.getTeamMembership(teamId, 'new-coach');
      const second = await FirestoreRepository.acceptTeamInvitation(invitation.tokenHash, {
        ...candidate, role: 'POSITION_COACH'
      }, new Date());
      assert.equal(first?.role, 'COORDINATOR');
      assert.equal(second.role, 'COORDINATOR');
    } finally {
      await cleanup();
    }
  });

  test('ownership transfer changes master only after target acceptance', async () => {
    await seedTeam();
    try {
      await FirestoreRepository.claimTeamMaster(teamId, 'master-a');
      const invitation: TeamInvitation = {
        invitationId: randomUUID(), teamId, tokenHash: randomUUID().replaceAll('-', ''), createdBy: 'master-a',
        createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 86400000).toISOString(), useCount: 0
      };
      await FirestoreRepository.createTeamInvitation(invitation, 'master-a');
      const transferId = randomUUID();
      await FirestoreRepository.createOwnershipTransfer({
        transferId, teamId, fromUserId: 'master-a', toUserId: 'coach-c', createdAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 86400000).toISOString()
      });
      const pendingTransferId = randomUUID();
      await FirestoreRepository.createOwnershipTransfer({
        transferId: pendingTransferId, teamId, fromUserId: 'master-a', toUserId: 'master-b', createdAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 86400000).toISOString()
      });
      assert.equal((await FirestoreRepository.getTeam(teamId))?.masterUserId, 'master-a');
      const transferred = await FirestoreRepository.acceptOwnershipTransfer(transferId, 'coach-c', new Date());
      assert.equal(transferred?.masterUserId, 'coach-c');
      assert.equal((await FirestoreRepository.getTeamMembership(teamId, 'master-a'))?.role, 'COORDINATOR');
      assert.equal((await FirestoreRepository.getTeamMembership(teamId, 'coach-c'))?.role, 'HEAD_COACH');
      assert.equal(await FirestoreRepository.getActiveTeamInvitation(teamId, 'coach-c'), null);
      assert.equal((await FirestoreRepository.getOwnershipTransfersForUser('master-b')).length, 0);
      const pendingTransfer = await db.collection('teamOwnershipTransfers').doc(pendingTransferId).get();
      assert.ok(pendingTransfer.data()?.revokedAt);
    } finally {
      await cleanup();
    }
  });

  test('only one member can accept competing ownership transfers', async () => {
    await seedTeam();
    try {
      await FirestoreRepository.claimTeamMaster(teamId, 'master-a');
      const now = new Date();
      const transfers = [
        { transferId: randomUUID(), userId: 'master-b' },
        { transferId: randomUUID(), userId: 'coach-c' }
      ];
      await Promise.all(transfers.map(({ transferId, userId }) => FirestoreRepository.createOwnershipTransfer({
        transferId, teamId, fromUserId: 'master-a', toUserId: userId,
        createdAt: now.toISOString(), expiresAt: new Date(now.getTime() + 86400000).toISOString()
      })));

      const results = await Promise.all(transfers.map(({ transferId, userId }) =>
        FirestoreRepository.acceptOwnershipTransfer(transferId, userId, now)));
      const winningIndex = results.findIndex(Boolean);
      assert.notEqual(winningIndex, -1);
      assert.equal(results.filter(Boolean).length, 1);

      const winningUser = transfers[winningIndex].userId;
      const losingTransfer = transfers[1 - winningIndex];
      assert.equal((await FirestoreRepository.getTeam(teamId))?.masterUserId, winningUser);
      assert.equal((await FirestoreRepository.getTeamMembership(teamId, 'master-a'))?.role, 'COORDINATOR');
      assert.equal((await FirestoreRepository.getTeamMembership(teamId, winningUser))?.role, 'HEAD_COACH');
      assert.ok((await db.collection('teamOwnershipTransfers').doc(transfers[winningIndex].transferId).get()).data()?.acceptedAt);
      assert.ok((await db.collection('teamOwnershipTransfers').doc(losingTransfer.transferId).get()).data()?.revokedAt);
    } finally {
      await cleanup();
    }
  });
});
