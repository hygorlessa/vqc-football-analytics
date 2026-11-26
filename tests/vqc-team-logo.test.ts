import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { TEAM_LOGO_MAX_CHARS, validateTeamLogoDataUrl } from '../server/teams/teamLogo';
import { CreateTeamInputSchema, UpdateTeamIdentityInputSchema } from '../server/schemas/mutationDtoSchemas';
import { fitWithin } from '../src/utils/logoImage';

const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const asUrl = (mime: string, bytes: number[]) => `data:image/${mime};base64,${Buffer.from(bytes).toString('base64')}`;
const jpeg = asUrl('jpeg', [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
const webp = asUrl('webp', [0x52, 0x49, 0x46, 0x46, 0x24, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50]);

test('a real PNG, JPEG or WebP data URL is accepted', () => {
  for (const [url, mime] of [[png, 'image/png'], [jpeg, 'image/jpeg'], [webp, 'image/webp']] as const) {
    const r = validateTeamLogoDataUrl(url);
    assert.equal(r.ok, true, mime);
    if (r.ok) assert.equal(r.mime, mime);
  }
});

test('anything that is not a plain raster image is refused', () => {
  const svg = 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>').toString('base64');
  const html = 'data:text/html;base64,' + Buffer.from('<script>alert(1)</script>').toString('base64');
  for (const bad of [
    svg, html, 'javascript:alert(1)', 'https://example.test/logo.png', 'data:image/png;base64,', 'data:image/gif;base64,R0lGODlh',
    png + ' ', ' ' + png, png + '\n', png.replace('base64,', 'base64, '), png + 'AAAA', png.slice(0, -2), '', 'x'
  ]) assert.equal(validateTeamLogoDataUrl(bad).ok, false, bad.slice(0, 60));
  for (const notString of [null, undefined, 5, {}, []]) assert.equal(validateTeamLogoDataUrl(notString).ok, false);
});

test('the declared type must match the real file signature', () => {
  assert.equal(validateTeamLogoDataUrl(asUrl('png', [0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0])).ok, false); // JPEG bytes called PNG
  assert.equal(validateTeamLogoDataUrl(asUrl('jpeg', [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])).ok, false);
  assert.equal(validateTeamLogoDataUrl(asUrl('webp', [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x41, 0x56, 0x49, 0x20])).ok, false); // RIFF but AVI
  assert.equal(validateTeamLogoDataUrl(asUrl('png', [0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08])).ok, false);
});

test('size is capped', () => {
  const big = 'data:image/png;base64,' + 'A'.repeat(TEAM_LOGO_MAX_CHARS);
  assert.deepEqual(validateTeamLogoDataUrl(big), { ok: false, reason: 'TOO_LARGE' });
});

test('creating a team: the logo is optional and validated; updating can set or remove it', () => {
  const base = { name: 'Lobos do Norte', primaryColor: '#2f6bff' };
  assert.ok(CreateTeamInputSchema.safeParse(base).success, 'no logo is fine');
  assert.ok(CreateTeamInputSchema.safeParse({ ...base, logoDataUrl: png }).success);
  assert.equal(CreateTeamInputSchema.safeParse({ ...base, logoDataUrl: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' }).success, false);
  assert.equal(CreateTeamInputSchema.safeParse({ ...base, logoDataUrl: '' }).success, false);
  assert.ok(UpdateTeamIdentityInputSchema.safeParse({ logoDataUrl: png }).success);
  assert.ok(UpdateTeamIdentityInputSchema.safeParse({ logoDataUrl: null }).success, 'null removes the logo');
  assert.equal(UpdateTeamIdentityInputSchema.safeParse({ logoDataUrl: 'nope' }).success, false);
  assert.equal(UpdateTeamIdentityInputSchema.safeParse({}).success, false, 'an empty update is still refused');
});

test('the logo is scaled down to fit, never up, keeping the proportions', () => {
  assert.deepEqual(fitWithin(2000, 1000, 512), { width: 512, height: 256 });
  assert.deepEqual(fitWithin(1000, 2000, 512), { width: 256, height: 512 });
  assert.deepEqual(fitWithin(300, 200, 512), { width: 300, height: 200 });
  assert.deepEqual(fitWithin(5000, 1, 512), { width: 512, height: 1 });
  assert.deepEqual(fitWithin(0, 0, 512), { width: 1, height: 1 });
});

test('every text of the logo field is translated to Portuguese and Spanish', async () => {
  const { translate } = await import('../shared/i18n');
  const src = fs.readFileSync('src/components/TeamLogoField.tsx', 'utf8');
  const keys = [...src.matchAll(/\bt\('((?:[^'\\]|\\.)*)'\)/g)].map((m) => m[1].replace(/\\'/g, "'"));
  assert.ok(keys.length >= 12);
  for (const k of keys) {
    assert.notEqual(translate('pt-BR', k), k, `pt-BR is missing for "${k}"`);
    assert.notEqual(translate('es-MX', k), k, `es-MX is missing for "${k}"`);
  }
});

test('the team update route stores the logo through the repository and the creation form offers it as optional', () => {
  const repo = fs.readFileSync('server/db/firestoreRepository.ts', 'utf8');
  assert.match(repo, /logoDataUrl === null/);
  const access = fs.readFileSync('src/pages/TeamAccess.tsx', 'utf8');
  assert.match(access, /<TeamLogoField/);
});
