'use strict';
/**
 * Download one immutable GitHub source ZIP into a runner-owned temporary directory.
 * Does not use Git, PowerShell script execution, user files, or cloud credentials.
 * Only the GITHUB_TOKEN with contents:read is used for this GitHub archive.
 */
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');

function fail(code) { throw new Error('VQC_REMOTE_ARCHIVE_' + code); }
async function main() {
  const sha = process.env.VQC_SOURCE_SHA;
  const temp = process.env.RUNNER_TEMP;
  const token = process.env.GITHUB_TOKEN;
  if (!/^[a-f0-9]{40}$/.test(sha || '')) fail('BAD_SHA');
  if (!temp || !fs.statSync(temp).isDirectory()) fail('BAD_TEMP_DIR');
  if (!token) fail('MISSING_GITHUB_TOKEN');
  const api = 'https://api.github.com/repos/hygorlessa/vqc-football-analytics/zipball/' + sha;
  const r1 = await fetch(api, {
    redirect: 'manual',
    headers: {
      'Authorization': 'Bearer ' + token,
      'Accept': 'application/vnd.github+json',
      'User-Agent': 'vqc-remote-control',
      'X-GitHub-Api-Version': '2022-11-28'
    },
    signal: AbortSignal.timeout(60000)
  });
  if (r1.status !== 302 && r1.status !== 301) fail('GITHUB_RESPONSE_' + r1.status);
  const loc = new URL(r1.headers.get('location') || '');
  if (loc.protocol !== 'https:' || loc.hostname !== 'codeload.github.com' ||
      !loc.pathname.startsWith('/hygorlessa/vqc-football-analytics/')) fail('UNEXPECTED_REDIRECT');
  // The authorization header is NOT sent to the second host.
  const r2 = await fetch(loc, { redirect: 'error', signal: AbortSignal.timeout(120000) });
  if (!r2.ok || !r2.body) fail('DOWNLOAD_FAILED_' + r2.status);
  const chunks = [];
  let size = 0;
  for await (const chunk of r2.body) {
    size += chunk.length;
    if (size > 64 * 1024 * 1024) fail('ARCHIVE_TOO_LARGE');
    chunks.push(chunk);
  }
  const zip = path.join(temp, 'vqc-source-' + sha.slice(0, 12) + '.zip');
  const dest = path.join(temp, 'vqc-source');
  if (path.dirname(dest) !== path.resolve(temp)) fail('UNEXPECTED_DESTINATION');
  if (fs.existsSync(dest)) {
    if (fs.lstatSync(dest).isSymbolicLink()) fail('DESTINATION_SYMLINK');
    fs.rmSync(dest, { recursive: true, force: true });
  }
  fs.mkdirSync(dest);
  try {
    fs.writeFileSync(zip, Buffer.concat(chunks));
    const list = cp.execFileSync('tar.exe', ['-tf', zip], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
    const entries = list.split(/\r?\n/).filter(Boolean);
    if (!entries.length || entries.length > 20000) fail('ARCHIVE_ENTRY_COUNT');
    let root = null;
    for (const item of entries) {
      const pieces = item.replace(/\/$/, '').split('/');
      if (!root) root = pieces[0];
      if (pieces[0] !== root || !/^hygorlessa-vqc-football-analytics-[a-f0-9]+$/i.test(root) ||
          pieces.some(p => p === '..' || p === '.' || p.includes('\\') || p.includes(':')) ||
          item.startsWith('/') || item.length > 1024) fail('INVALID_ARCHIVE_PATH');
    }
    cp.execFileSync('tar.exe', ['-xf', zip, '-C', dest, '--strip-components=1'],
      { timeout: 120000, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    if (!fs.existsSync(path.join(dest, 'package-lock.json')) ||
        !fs.existsSync(path.join(dest, 'package.json'))) fail('MISSING_PACKAGE_MANIFEST');
    console.log('VQC_REMOTE_SOURCE_EXTRACTED sha=' + sha + ' entries=' + entries.length);
  } finally {
    fs.rmSync(zip, { force: true });
  }
}
main().catch(e => { console.error(e.message.startsWith('VQC_REMOTE_ARCHIVE_') ? e.message : 'VQC_REMOTE_ARCHIVE_RUNTIME_FAILURE'); process.exitCode = 1; });
