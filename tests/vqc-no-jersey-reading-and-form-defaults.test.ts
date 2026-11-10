import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { TendencyEngine } from '../server/analytics/tendencyEngine';
import { pickTip } from '../src/components/copilot/coachTips';
import type { PlayerProfile, RawObservation, SnapMaster } from '../server/types/football';

const read = (f: string) => fs.readFileSync(f, 'utf8');

const player = { playerKey: 'T_24', team: 'T', jerseyNo: 24, identifiableSnaps: 0, pressSnaps: 0, offSnaps: 0, insideLeverage: 0, outsideLeverage: 0, pressures: 0, sacks: 0 } as unknown as PlayerProfile;
const snaps = ['A', 'B', 'C'].map((id) => ({ snapId: id, playType: 'PASS', coverage: 'COVER 3 SKY' }) as unknown as SnapMaster);
const obs = (snapId: string, extra: Partial<RawObservation>): RawObservation =>
  ({ observationId: `O-${snapId}`, snapId, confidence: 'HIGH', observedFact: 'aligned', ...extra }) as RawObservation;

test('a jersey number written in an observation never links it to a player; only the explicit player key does', () => {
  const linked = obs('A', { playerId: 'T_24' });
  const textOnly = obs('B', { observedFact: '#24 aligned in press', playerId: undefined });
  const numberOnly = obs('C', { playerId: '#24' });
  const out = TendencyEngine.computePlayerDenominators(player, snaps, [linked, textOnly, numberOnly]);
  assert.deepEqual(out.supportingSnapIds, ['A']);
  assert.equal(out.identifiableSnaps, 1);
});

test('no regular expression is built from the jersey number any more', () => {
  const src = read('server/analytics/tendencyEngine.ts');
  assert.doesNotMatch(src, /new RegExp\(`#\$\{player\.jerseyNo\}/);
  assert.doesNotMatch(src, /jerseyRegex/);
});

test('the opponent form starts empty: conference and season are never imputed', () => {
  const src = read('src/pages/OpponentsView.tsx');
  assert.match(src, /\[conference, setConference\] = useState<string>\(''\)/);
  assert.match(src, /\[season, setSeason\] = useState<string>\(''\)/);
  assert.doesNotMatch(src, /'SEC'|'2026'/);
  assert.match(src, /setConference\(''\);\s+setSeason\(''\);/);
  assert.match(src, /\.filter\(Boolean\)\.join\(' · '\)/);
});

test('the Film Room tip skips the T=0 message while the red banner already says it, without dismissing it', () => {
  assert.match(read('src/pages/FilmRoom.tsx'), /skipIds=\{snapTimingConfirmed \? \[\] : \['film-t0-agents'\]\}/);
  assert.match(read('src/components/copilot/CoachTip.tsx'), /pickTip\(page, new Set\(\[\.\.\.dismissed, \.\.\.skipIds\]\), cursor\)/);
  assert.equal(pickTip('filmRoom', new Set(['film-t0-agents']), 0)?.id, 'film-qc-active');
  assert.equal(pickTip('filmRoom', new Set(), 0)?.id, 'film-t0-agents');
});
