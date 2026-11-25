/**
 * VQC v7.2.1 — Allowlisted Source Packaging & Secret Scanner
 *
 * Packages ONLY allowlisted source directories and configuration files into a
 * single immutable release archive (`vqc-v7.2.0-complete-source.zip`) with an embedded
 * `RELEASE_MANIFEST.json` after scanning every included file for prohibited secrets,
 * credentials, or build artifacts.
 */

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { execFileSync } from 'child_process';

const ROOT_DIR = path.resolve(process.cwd());

const ALLOWLIST_DIRS = ['src', 'server', 'scripts', 'tests', 'docs', 'infra'];

const ALLOWLIST_ROOT_FILES = [
  'server.ts',
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'vite.config.ts',
  'index.html',
  'firestore.rules',
  'cors.json',
  'Dockerfile',
  'cloudbuild.yaml',
  '.env.example',
  '.gitignore',
  '.dockerignore',
  'README.md',
  'metadata.json',
  'VQC_V7_2_RELEASE_NOTES.md',
  'VQC_V7_2_ANTIGRAVITY_HANDOFF.md'
];

const PROHIBITED_PATH_SEGMENTS = [
  '.env',
  'node_modules',
  'dist',
  'server.js',
  'data',
  'vqc_db.json',
  '.e2e-cache',
  '.git',
  '.terraform',
  'terraform.tfstate'
];

const PROHIBITED_CONTENT_PATTERNS: { label: string; regex: RegExp }[] = [
  { label: 'PEM Private Key Header', regex: /-----BEGIN (?:RSA )?PRIVATE KEY-----/ },
  { label: 'Service Account JSON private_key field', regex: /"private_key"\s*:\s*"-----BEGIN/ },
  { label: 'Legacy Static E2E Email', regex: /e2e-coach-v62@vqc-football\.app/ },
  { label: 'Legacy Static E2E Password', regex: /VQC_Auth_Pass_2026!/ },
  { label: 'Fabricated TAC-FALLBACK ID', regex: /TAC-FALLBACK-/ }
];

function collectFilesRecursively(dirPath: string): string[] {
  const results: string[] = [];
  if (!fs.existsSync(dirPath)) return results;

  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    const relPath = path.relative(ROOT_DIR, fullPath).replace(/\\/g, '/');

    if (
      entry.name === '__pycache__' ||
      entry.name === '.terraform' ||
      entry.name.endsWith('.pyc') ||
      entry.name.endsWith('.pyo') ||
      entry.name.endsWith('.tfstate') ||
      entry.name.endsWith('.tfstate.backup') ||
      entry.name.endsWith('.zip')
    ) {
      continue;
    }

    if (entry.isDirectory()) {
      results.push(...collectFilesRecursively(fullPath));
    } else if (entry.isFile()) {
      results.push(relPath);
    }
  }
  return results;
}

function resolveGitCommitSha(): string {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT_DIR, encoding: 'utf8' }).trim();
  } catch {
    return process.env.VQC_GIT_COMMIT_SHA || 'untracked-workspace';
  }
}

function resolveGitDirty(): boolean | null {
  try {
    const status = execFileSync('git', ['status', '--porcelain'], { cwd: ROOT_DIR, encoding: 'utf8' }).trim();
    return status.length > 0;
  } catch {
    return null;
  }
}

function main() {
  const pkgJson = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'));
  const version: string = pkgJson.version || '7.2.0';

  console.log(`=== VQC v${version} ALLOWLISTED RELEASE PACKAGER & SECRET SCANNER ===`);

  const allowlistedFiles: string[] = [];

  for (const rootFile of ALLOWLIST_ROOT_FILES) {
    const fullPath = path.join(ROOT_DIR, rootFile);
    if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
      allowlistedFiles.push(rootFile);
    }
  }

  for (const dir of ALLOWLIST_DIRS) {
    const fullDir = path.join(ROOT_DIR, dir);
    allowlistedFiles.push(...collectFilesRecursively(fullDir));
  }

  // 1. Verify no prohibited path segments exist in allowlisted files
  for (const relPath of allowlistedFiles) {
    const parts = relPath.split('/');
    for (const part of parts) {
      if (part === '.env.example') continue;
      if (
        PROHIBITED_PATH_SEGMENTS.includes(part) ||
        part.startsWith('.env.') ||
        part.endsWith('.pem') ||
        part.endsWith('.key')
      ) {
        throw new Error(`SECURITY VIOLATION: Prohibited path included in release list: ${relPath}`);
      }
    }
  }

  // 2. Scan contents of every allowlisted file (excluding this scanner file's pattern definitions)
  let scannedCount = 0;
  const fileHashes: Record<string, string> = {};
  for (const relPath of allowlistedFiles) {
    const fullPath = path.join(ROOT_DIR, relPath);
    const rawBuf = fs.readFileSync(fullPath);
    fileHashes[relPath] = crypto.createHash('sha256').update(rawBuf).digest('hex');
    const content = rawBuf.toString('utf8');
    scannedCount++;

    if (relPath === 'scripts/package-release.ts') continue;

    for (const pattern of PROHIBITED_CONTENT_PATTERNS) {
      if (relPath.startsWith('docs/') && pattern.label === 'Fabricated TAC-FALLBACK ID') {
        continue;
      }
      if (pattern.regex.test(content)) {
        throw new Error(
          `SECURITY VIOLATION: Prohibited content (${pattern.label}) detected in ${relPath}`
        );
      }
    }
  }

  console.log(`[PASS] Scanned ${scannedCount} allowlisted source files — 0 prohibited paths or secrets found.`);

  // 3. Stage files into temporary directory and create a single immutable release archive (P1-09)
  const stagingDir = path.join(ROOT_DIR, '.release-staging-tmp');
  if (fs.existsSync(stagingDir)) {
    fs.rmSync(stagingDir, { recursive: true, force: true });
  }
  fs.mkdirSync(stagingDir, { recursive: true });

  try {
    for (const relPath of allowlistedFiles) {
      const srcPath = path.join(ROOT_DIR, relPath);
      const destPath = path.join(stagingDir, relPath);
      fs.mkdirSync(path.dirname(destPath), { recursive: true });
      fs.copyFileSync(srcPath, destPath);
    }

    const sourceTreeSha256 = crypto
      .createHash('sha256')
      .update(
        Object.entries(fileHashes)
          .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
          .map(([file, hash]) => `${file}:${hash}`)
          .join('\n'),
        'utf8'
      )
      .digest('hex');

    const releaseManifest = {
      version,
      archiveName: `vqc-v${version}-complete-source.zip`,
      commitSha: resolveGitCommitSha(),
      gitDirty: resolveGitDirty(),
      sourceTreeSha256,
      // Source packaging is not deployment attestation. These are populated only by CI/deploy tooling.
      cloudRunRevision: process.env.VQC_CLOUD_RUN_REVISION || 'NOT_DEPLOYED',
      containerImageDigest: process.env.VQC_CONTAINER_DIGEST || 'NOT_DEPLOYED',
      builtAt: new Date().toISOString(),
      totalAllowlistedFiles: allowlistedFiles.length,
      fileSha256: fileHashes
    };

    const manifestJson = JSON.stringify(releaseManifest, null, 2);
    fs.writeFileSync(path.join(stagingDir, 'RELEASE_MANIFEST.json'), manifestJson, 'utf8');
    fs.writeFileSync(path.join(ROOT_DIR, 'RELEASE_MANIFEST.json'), manifestJson, 'utf8');

    // Remove legacy alias archives so only one canonical versioned ZIP exists
    const legacyZips = [
      path.join(ROOT_DIR, 'vqc-complete-source.zip'),
      path.join(ROOT_DIR, 'vqc-v6.2.1-complete-source.zip'),
      path.join(ROOT_DIR, 'vqc-v6.2.2-complete-source.zip'),
      path.join(ROOT_DIR, 'vqc-v6.2.3-complete-source.zip'),
      path.join(ROOT_DIR, 'vqc-v7.0.0-complete-source.zip'),
      path.join(ROOT_DIR, `vqc-v${version}-complete-source.zip`)
    ];
    for (const oldZip of legacyZips) {
      if (fs.existsSync(oldZip)) {
        fs.unlinkSync(oldZip);
      }
    }

    const primaryZip = path.join(ROOT_DIR, `vqc-v${version}-complete-source.zip`);
    if (process.platform === 'win32') {
      execFileSync(
        'powershell.exe',
        [
          '-NoProfile',
          '-Command',
          `Compress-Archive -Path "${stagingDir}\\*" -DestinationPath "${primaryZip}" -Force`
        ],
        { stdio: 'inherit' }
      );
    } else {
      execFileSync('zip', ['-r', '-q', primaryZip, '.'], { cwd: stagingDir, stdio: 'inherit' });
    }

    const zipBuffer = fs.readFileSync(primaryZip);
    const zipSha256 = crypto.createHash('sha256').update(zipBuffer).digest('hex');
    const sizeBytes = zipBuffer.length;
    console.log(
      `[PASS] Created single immutable release archive: ${path.basename(primaryZip)} (${(sizeBytes / 1024).toFixed(1)} KB, ${allowlistedFiles.length + 1} files including RELEASE_MANIFEST.json, SHA-256: ${zipSha256})`
    );
  } finally {
    if (fs.existsSync(stagingDir)) {
      fs.rmSync(stagingDir, { recursive: true, force: true });
    }
  }
}

main();
