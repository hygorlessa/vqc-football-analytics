import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { requireTeamAuth } from '../server/middleware/teamAuth';
import { FirestoreRepository } from '../server/db/firestoreRepository';
import { TeamMembership, SnapMaster } from '../server/types/football';

describe('VQC Football Intelligence — Multi-Tenant Isolation & RBAC Suite', () => {
  // Helper to construct mock Express req, res, next
  function createMockContext(params: {
    user?: any;
    params?: Record<string, string>;
    query?: Record<string, string>;
    body?: any;
  }) {
    const req: any = {
      user: params.user,
      params: params.params || {},
      query: params.query || {},
      body: params.body || {}
    };

    let statusCode: number | undefined;
    let jsonPayload: any;

    const res: any = {
      status(code: number) {
        statusCode = code;
        return res;
      },
      json(payload: any) {
        jsonPayload = payload;
        return res;
      }
    };

    let nextCalled = false;
    const next = () => {
      nextCalled = true;
    };

    return {
      req,
      res,
      next,
      getStatusCode: () => statusCode,
      getJsonPayload: () => jsonPayload,
      isNextCalled: () => nextCalled
    };
  }

  test('1. Rejects unauthenticated request with missing user context', async () => {
    const middleware = requireTeamAuth();
    const ctx = createMockContext({
      params: { teamId: 'locomotiva_2026' }
    });

    await middleware(ctx.req, ctx.res, ctx.next);

    assert.equal(ctx.getStatusCode(), 401);
    assert.equal(ctx.getJsonPayload().errorCode, 'UNAUTHORIZED');
    assert.equal(ctx.isNextCalled(), false);
  });

  test('2. Rejects request with missing teamId in parameters/query', async () => {
    const middleware = requireTeamAuth();
    const ctx = createMockContext({
      user: { uid: 'user_123', teamId: 'locomotiva_2026' },
      params: {}
    });

    await middleware(ctx.req, ctx.res, ctx.next);

    assert.equal(ctx.getStatusCode(), 403);
    assert.equal(ctx.getJsonPayload().errorCode, 'TENANT_ISOLATION_VIOLATION');
    assert.equal(ctx.isNextCalled(), false);
  });

  test('3. IDOR Prevention: rejects payload teamId mismatching route teamId', async () => {
    const middleware = requireTeamAuth();
    const ctx = createMockContext({
      user: { uid: 'user_123', teamId: 'locomotiva_2026' },
      params: { teamId: 'locomotiva_2026' },
      body: { teamId: 'spartans_2026', name: 'Malicious Playbook Injection' }
    });

    await middleware(ctx.req, ctx.res, ctx.next);

    assert.equal(ctx.getStatusCode(), 403);
    assert.ok(
      ctx.getJsonPayload().error.includes('IDOR violation'),
      'Should specifically cite IDOR violation'
    );
    assert.equal(ctx.isNextCalled(), false);
  });

  test('4. Cross-Tenant Block: rejects foreign user not registered in target team', async () => {
    const middleware = requireTeamAuth();
    const originalGetMembership = FirestoreRepository.getTeamMembership;
    FirestoreRepository.getTeamMembership = async () => null;

    try {
      const ctx = createMockContext({
        user: { uid: 'foreign_scout', teamId: 'spartans_2026' },
        params: { teamId: 'locomotiva_2026' }
      });

      await middleware(ctx.req, ctx.res, ctx.next);

      assert.equal(ctx.getStatusCode(), 403);
      assert.ok(ctx.getJsonPayload().error.includes('not a member'));
      assert.equal(ctx.isNextCalled(), false);
    } finally {
      FirestoreRepository.getTeamMembership = originalGetMembership;
    }
  });

  test('5. RBAC Enforcement: blocks PLAYER and SCOUT from coordinator-only operations', async () => {
    const coordinatorOnlyMiddleware = requireTeamAuth(['HEAD_COACH', 'COORDINATOR']);

    const playerMember: TeamMembership = {
      membershipId: 'MEM-loco-player1',
      teamId: 'locomotiva_2026',
      userId: 'player_john',
      email: 'john@locomotiva.com',
      role: 'PLAYER',
      status: 'ACTIVE',
      joinedAt: '2026-01-01T00:00:00Z'
    };

    const originalGetMembership = FirestoreRepository.getTeamMembership;
    FirestoreRepository.getTeamMembership = async (tId: string, uId: string) => {
      if (tId === 'locomotiva_2026' && uId === 'player_john') return playerMember;
      return null;
    };

    try {
      const ctx = createMockContext({
        user: { uid: 'player_john', teamId: 'locomotiva_2026' },
        params: { teamId: 'locomotiva_2026' }
      });

      await coordinatorOnlyMiddleware(ctx.req, ctx.res, ctx.next);

      assert.equal(ctx.getStatusCode(), 403);
      assert.ok(ctx.getJsonPayload().error.includes('Insufficient permissions'));
      assert.equal(ctx.isNextCalled(), false);
    } finally {
      FirestoreRepository.getTeamMembership = originalGetMembership;
    }
  });

  test('6. RBAC Success: attaches teamContext for authorized COORDINATOR', async () => {
    const coordinatorMiddleware = requireTeamAuth(['HEAD_COACH', 'COORDINATOR']);

    const coordinatorMember: TeamMembership = {
      membershipId: 'MEM-loco-coord1',
      teamId: 'locomotiva_2026',
      userId: 'coord_marcus',
      email: 'marcus@locomotiva.com',
      role: 'COORDINATOR',
      unit: 'DEFENSE',
      status: 'ACTIVE',
      joinedAt: '2026-01-01T00:00:00Z'
    };

    const originalGetMembership = FirestoreRepository.getTeamMembership;
    FirestoreRepository.getTeamMembership = async (tId: string, uId: string) => {
      if (tId === 'locomotiva_2026' && uId === 'coord_marcus') return coordinatorMember;
      return null;
    };

    try {
      const ctx = createMockContext({
        user: { uid: 'coord_marcus', teamId: 'locomotiva_2026' },
        params: { teamId: 'locomotiva_2026' }
      });

      await coordinatorMiddleware(ctx.req, ctx.res, ctx.next);

      assert.equal(ctx.getStatusCode(), undefined);
      assert.equal(ctx.isNextCalled(), true);
      assert.ok(ctx.req.teamContext);
      assert.equal(ctx.req.teamContext.teamId, 'locomotiva_2026');
      assert.equal(ctx.req.teamContext.role, 'COORDINATOR');
      assert.equal(ctx.req.teamContext.unit, 'DEFENSE');
    } finally {
      FirestoreRepository.getTeamMembership = originalGetMembership;
    }
  });

  test('7. Suspended Membership: rejects suspended users regardless of role', async () => {
    const middleware = requireTeamAuth();

    const suspendedCoach: TeamMembership = {
      membershipId: 'MEM-loco-sus1',
      teamId: 'locomotiva_2026',
      userId: 'bad_coach',
      email: 'bad@locomotiva.com',
      role: 'HEAD_COACH',
      status: 'SUSPENDED',
      joinedAt: '2026-01-01T00:00:00Z'
    };

    const originalGetMembership = FirestoreRepository.getTeamMembership;
    FirestoreRepository.getTeamMembership = async (tId: string, uId: string) => {
      if (tId === 'locomotiva_2026' && uId === 'bad_coach') return suspendedCoach;
      return null;
    };

    try {
      const ctx = createMockContext({
        user: { uid: 'bad_coach', teamId: 'locomotiva_2026' },
        params: { teamId: 'locomotiva_2026' }
      });

      await middleware(ctx.req, ctx.res, ctx.next);

      assert.equal(ctx.getStatusCode(), 403);
      assert.ok(ctx.getJsonPayload().error.includes('membership is not active'));
      assert.equal(ctx.isNextCalled(), false);
    } finally {
      FirestoreRepository.getTeamMembership = originalGetMembership;
    }
  });

  test('8. Fresh users are not silently enrolled as head coaches in the shared starter team', async () => {
    const middleware = requireTeamAuth();
    const originalGetMembership = FirestoreRepository.getTeamMembership;
    const originalSaveMembership = FirestoreRepository.saveTeamMembership;
    FirestoreRepository.getTeamMembership = async () => null;
    let savedDoc: any = null;
    FirestoreRepository.saveTeamMembership = async (m: any) => {
      savedDoc = m;
      return m;
    };

    try {
      const ctx = createMockContext({
        user: { uid: 'wWh67LxrWrhEPEliGdZByFFja7h1', teamId: 'team_wWh67LxrWrhEPEliGdZByFFja7h1' },
        params: { teamId: 'locomotiva_2026' }
      });

      await middleware(ctx.req, ctx.res, ctx.next);

      assert.equal(ctx.getStatusCode(), 403);
      assert.equal(ctx.isNextCalled(), false);
      assert.equal(savedDoc, null, 'No shared-team membership should be created implicitly');
    } finally {
      FirestoreRepository.getTeamMembership = originalGetMembership;
      FirestoreRepository.saveTeamMembership = originalSaveMembership;
    }
  });
});
