import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FirestoreRepository } from '../server/db/firestoreRepository';
import { requireTeamMaster } from '../server/middleware/teamAuth';
import router from '../server/routes/api';

function context(userId: string, role: 'HEAD_COACH' | 'COORDINATOR') {
  let statusCode: number | undefined;
  let payload: unknown;
  let nextCalled = false;
  const req: any = { user: { uid: userId }, params: { teamId: 'team-target' }, teamContext: { teamId: 'team-target', role } };
  const res: any = {
    status(code: number) { statusCode = code; return res; },
    json(value: unknown) { payload = value; return res; }
  };
  return { req, res, next: () => { nextCalled = true; }, status: () => statusCode, payload: () => payload, nextCalled: () => nextCalled };
}

function routeHandler(method: string, path: string): (req: any, res: any) => Promise<unknown> {
  const route = (router as any).stack.find((layer: any) => layer.route?.path === path && layer.route.methods[method]);
  assert.ok(route, `route ${method} ${path} exists`);
  return route.route.stack.at(-1).handle;
}

function response() {
  let statusCode = 200;
  let payload: any;
  const res: any = {
    status(code: number) { statusCode = code; return res; },
    json(value: any) { payload = value; return res; }
  };
  return { res, status: () => statusCode, payload: () => payload };
}

test('non-master cannot update team identity or manage invitations', async () => {
  const original = FirestoreRepository.getTeam;
  FirestoreRepository.getTeam = async () => ({
    teamId: 'team-target', name: 'Team', masterUserId: 'master-1', primaryColor: '#123456',
    programLevel: 'AMATEUR', season: '2026', createdAt: '2026-01-01T00:00:00Z'
  });
  try {
    const ctx = context('coach-2', 'HEAD_COACH');
    await requireTeamMaster()(ctx.req, ctx.res, ctx.next);
    assert.equal(ctx.status(), 403);
    assert.equal(ctx.nextCalled(), false);
  } finally {
    FirestoreRepository.getTeam = original;
  }
});

test('team master passes the governance guard and coordinators do not', async () => {
  const original = FirestoreRepository.getTeam;
  FirestoreRepository.getTeam = async () => ({
    teamId: 'team-target', name: 'Team', masterUserId: 'master-1', primaryColor: '#123456',
    programLevel: 'AMATEUR', season: '2026', createdAt: '2026-01-01T00:00:00Z'
  });
  try {
    const ctx = context('master-1', 'HEAD_COACH');
    await requireTeamMaster()(ctx.req, ctx.res, ctx.next);
    assert.equal(ctx.nextCalled(), true);
    const targetCtx = context('coach-2', 'COORDINATOR');
    await requireTeamMaster()(targetCtx.req, targetCtx.res, targetCtx.next);
    assert.equal(targetCtx.status(), 403);
  } finally {
    FirestoreRepository.getTeam = original;
  }
});

test('foreign team IDs are denied by the master guard', async () => {
  const original = FirestoreRepository.getTeam;
  FirestoreRepository.getTeam = async () => null;
  try {
    const ctx = context('master-1', 'HEAD_COACH');
    await requireTeamMaster()(ctx.req, ctx.res, ctx.next);
    assert.equal(ctx.status(), 403);
    assert.equal(ctx.nextCalled(), false);
  } finally {
    FirestoreRepository.getTeam = original;
  }
});

test('create team assigns the authenticated creator as the sole master', async () => {
  const original = FirestoreRepository.createTeamWithMaster;
  let created: any;
  FirestoreRepository.createTeamWithMaster = async (team: any, membership: any) => { created = { team, membership }; return team; };
  try {
    const result = response();
    await routeHandler('post', '/teams')({
      body: { name: 'VQC Wolves', primaryColor: '#1A2B3C', programLevel: 'AMATEUR', season: '2026' },
      user: { uid: 'master-1', email: 'master@example.test' }
    }, result.res);
    assert.match(created.team.teamId, /^[0-9a-f-]{36}$/i);
    assert.equal(created.team.masterUserId, 'master-1');
    assert.equal(created.team.primaryColor, '#1A2B3C');
    assert.equal(created.membership.userId, 'master-1');
    assert.equal(created.membership.role, 'HEAD_COACH');
    assert.equal(result.status(), 201);
  } finally {
    FirestoreRepository.createTeamWithMaster = original;
  }
});

test('invitation creation returns a one-time raw link without exposing the stored digest', async () => {
  const original = FirestoreRepository.createTeamInvitation;
  let stored: any;
  FirestoreRepository.createTeamInvitation = async (invite: any) => { stored = invite; };
  try {
    const result = response();
    await routeHandler('post', '/teams/:teamId/invitations')({
      params: { teamId: 'team-target' }, user: { uid: 'master-1' }
    }, result.res);
    assert.equal(result.status(), 201);
    assert.equal(stored.teamId, 'team-target');
    assert.equal(typeof result.payload().token, 'string');
    assert.notEqual(result.payload().token, stored.tokenHash);
    assert.equal(result.payload().invitePath.includes(result.payload().token), true);
    assert.equal('tokenHash' in result.payload(), false);
  } finally {
    FirestoreRepository.createTeamInvitation = original;
  }
});

test('invalid invitation responses reveal no team details', async () => {
  const original = FirestoreRepository.acceptTeamInvitation;
  FirestoreRepository.acceptTeamInvitation = async () => { throw new Error('private internal reason'); };
  try {
    const result = response();
    await routeHandler('post', '/team-invitations/:token/accept')({
      params: { token: 'guessable-or-expired' }, user: { uid: 'coach-2', email: 'coach@example.test' }
    }, result.res);
    assert.equal(result.status(), 404);
    assert.deepEqual(result.payload(), { error: 'Invitation is invalid, expired, or revoked.' });
  } finally {
    FirestoreRepository.acceptTeamInvitation = original;
  }
});
