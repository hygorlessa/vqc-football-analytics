import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { test } from 'node:test';
import { canClaimTeamMaster, canManageTeamIdentity, extractInviteToken, resolveActiveTeam } from '../src/teams/TeamContext';
import type { Team, TeamMembership } from '../server/types/football';
import { TeamContextProvider } from '../src/teams/TeamContext';
import { AuthProvider } from '../src/auth/AuthContext';
import { TeamAccess } from '../src/pages/TeamAccess';
import { LocaleProvider } from '../src/i18n/LocaleContext';

function entry(teamId: string) {
  const team: Team = {
    teamId, name: teamId, primaryColor: '#123456', masterUserId: 'master',
    programLevel: 'AMATEUR', season: '2026', createdAt: '2026-01-01T00:00:00Z'
  };
  const membership: TeamMembership = {
    membershipId: `member-${teamId}`, teamId, userId: 'coach', email: 'coach@example.test',
    role: 'COORDINATOR', status: 'ACTIVE', joinedAt: '2026-01-01T00:00:00Z'
  };
  return { team, membership };
}

test('invite token survives URL parsing until authenticated acceptance', () => {
  assert.equal(extractInviteToken('?invite=opaque-token'), 'opaque-token');
  assert.equal(extractInviteToken('?tab=playbook'), null);
  assert.equal(extractInviteToken('?invite='), null);
});

test('active team selector contains only current memberships', () => {
  const teams = [entry('team-a'), entry('team-b')];
  assert.equal(resolveActiveTeam(teams, 'team-b')?.team.teamId, 'team-b');
  assert.equal(resolveActiveTeam(teams, 'team-outsider')?.team.teamId, 'team-a');
  assert.equal(resolveActiveTeam([], 'team-a'), null);
});

test('non-master sees shared team identity without identity or invite controls', () => {
  const member = entry('team-a');
  assert.equal(canManageTeamIdentity(member.team, member.membership), false);
  assert.equal(canManageTeamIdentity(member.team, { ...member.membership, role: 'HEAD_COACH' }), false);
  assert.equal(canManageTeamIdentity({ ...member.team, masterUserId: 'coach' }, { ...member.membership, role: 'HEAD_COACH' }), true);
});

test('only an active head coach can claim an unowned legacy team', () => {
  const member = entry('team-a');
  assert.equal(canClaimTeamMaster({ ...member.team, masterUserId: undefined }, { ...member.membership, role: 'HEAD_COACH' }), true);
  assert.equal(canClaimTeamMaster({ ...member.team, masterUserId: undefined }, member.membership), false);
  assert.equal(canClaimTeamMaster(member.team, { ...member.membership, role: 'HEAD_COACH' }), false);
});

test('teamless user can create a team with a name and color or join from an invite link', () => {
  const tree = React.createElement(AuthProvider, null, React.createElement(TeamContextProvider, null, React.createElement(TeamAccess)));
  const markup = renderToStaticMarkup(React.createElement(LocaleProvider, { fixedInitialLocale: 'pt-BR', children: tree }));
  assert.match(markup, /Criar equipe/);
  assert.match(markup, /Nome do programa/);
  assert.match(markup, /Cor principal da equipe/);
  assert.match(markup, /Entrar por convite/);
});
