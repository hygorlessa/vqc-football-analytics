import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

/**
 * Runs one offline script on one image and returns its parsed JSON output (unvalidated).
 * Used by the development-only PROPOSAL routes (player boxes, yard-number reading); nothing here stores anything.
 * No shell, fixed script path, operator-chosen interpreter, isolated mode (-I), bounded time, temp dir removed.
 * `extraArgs` is appended after --image/--out; callers pass only fixed operator-configured values.
 */
export async function runOfflineScriptJson(
  config: { python: string; script: string },
  image: Buffer,
  extraArgs: string[] = [],
  timeoutMs = 30_000,
  /** Optional JSON input written to a temp file and passed as `<flag> <path>` (e.g. the coach's calibration). */
  jsonInput?: { flag: string; value: unknown }
): Promise<unknown> {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), `vqc-offline-${crypto.randomBytes(4).toString('hex')}-`));
  const imgPath = path.join(dir, 'frame.jpg');
  const outPath = path.join(dir, 'result.json');
  try {
    await fs.promises.writeFile(imgPath, image);
    const inputArgs: string[] = [];
    if (jsonInput) {
      const inPath = path.join(dir, 'input.json');
      await fs.promises.writeFile(inPath, JSON.stringify(jsonInput.value), 'utf8');
      inputArgs.push(jsonInput.flag, inPath);
    }
    await new Promise<void>((resolve, reject) => {
      execFile(config.python, ['-I', config.script, '--image', imgPath, '--out', outPath, ...inputArgs, ...extraArgs],
        { timeout: timeoutMs, windowsHide: true, maxBuffer: 1 << 20 },
        (err) => {
          // exit code 1 = "no result" (ok=false is still written); anything else without output is an error.
          if (err && !fs.existsSync(outPath)) reject(err); else resolve();
        });
    });
    return JSON.parse(await fs.promises.readFile(outPath, 'utf8'));
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}
