import nodeTest from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import path from 'node:path';

const SCRIPT_PATH = path.resolve(import.meta.dirname, '../tools/staging-s2/invoke-client-live.ps1');

// The wrapper is a Windows PowerShell 5.1 operator tool; Linux CI runners have no `powershell`.
const test = process.platform === 'win32'
  ? nodeTest
  : (name: string, fn: () => void) => nodeTest(name, { skip: 'requires Windows PowerShell 5.1 (operator workstation)' }, fn);

function runWrapper(args: string[], envOverrides: Record<string, string> = {}): { code: number; stdout: string; stderr: string } {
  const argString = args.map(a => `"${a}"`).join(' ');
  const command = `powershell -NoProfile -ExecutionPolicy Bypass -File "${SCRIPT_PATH}" ${argString}`;
  // Windows PowerShell must discover its own built-in modules. A parent Node
  // process may inherit a PowerShell 7 module path that hides Get-FileHash.
  const childEnv = { ...process.env, ...envOverrides };
  delete childEnv.PSModulePath;
  try {
    const stdout = execSync(command, {
      cwd: path.resolve(import.meta.dirname, '..'),
      env: childEnv,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe']
    });
    return { code: 0, stdout, stderr: '' };
  } catch (error: any) {
    return {
      code: error.status ?? 1,
      stdout: error.stdout?.toString() || '',
      stderr: error.stderr?.toString() || error.message || ''
    };
  }
}

test('VQC S2 One-Shot Authorization: Case 1 - Operator refuses authorization', () => {
  const res = runWrapper(['-Mode', 'simulated-pass', '-ConfirmationInput', 'recusar']);
  assert.notEqual(res.code, 0);
  const out = res.stdout + res.stderr;
  assert.ok(out.includes('VQC_S2_OPERATOR_AUTHORIZATION_DENIED'));
});

test('VQC S2 One-Shot Authorization: Case 2 - Incorrect confirmation string is blocked', () => {
  const res = runWrapper(['-Mode', 'simulated-pass', '-ConfirmationInput', 'I_AUTHORIZE_WRONG']);
  assert.notEqual(res.code, 0);
  const out = res.stdout + res.stderr;
  assert.ok(out.includes('VQC_S2_OPERATOR_AUTHORIZATION_DENIED'));
});

test('VQC S2 One-Shot Authorization: Case 3 - Correct confirmation runs simulated driver successfully', () => {
  const res = runWrapper(['-Mode', 'simulated-pass', '-ConfirmationInput', 'I_AUTHORIZE_VQC_S2_CLIENT_LIVE_ONE_SHOT']);
  assert.equal(res.code, 0);
  const out = res.stdout + res.stderr;
  assert.ok(out.includes('VQC_S2_ONESHOT_OPERATOR_AUTHORIZATION_READY'));
  assert.ok(out.includes('VQC_S2_POSTLIVE_ZERO_RESIDUE_PASS'));
});

test('VQC S2 One-Shot Authorization: Case 4 - Pre-existing live markers cause immediate rejection', () => {
  const res = runWrapper(
    ['-Mode', 'simulated-pass', '-ConfirmationInput', 'I_AUTHORIZE_VQC_S2_CLIENT_LIVE_ONE_SHOT'],
    { VQC_S2_LIVE_WRITE_CONFIRM: 'STALE_MARKER' }
  );
  assert.notEqual(res.code, 0);
  const out = res.stdout + res.stderr;
  assert.ok(out.includes('VQC_S2_AUTH_SAFETY_BLOCKED'));
});

test('VQC S2 One-Shot Authorization: Case 5 - Live failure executes cleanup audit without second run', () => {
  const res = runWrapper(['-Mode', 'simulated-fail', '-ConfirmationInput', 'I_AUTHORIZE_VQC_S2_CLIENT_LIVE_ONE_SHOT']);
  assert.notEqual(res.code, 0);
  const out = res.stdout + res.stderr;
  assert.ok(out.includes('Nenhuma segunda execucao automatica sera realizada'));
  assert.ok(out.includes('VQC_S2_ONESHOT_LIVE_FAILED'));
});

test('VQC S2 One-Shot Authorization: Case 6 - Residual documents detected in audit causes BLOCKED', () => {
  const res = runWrapper(['-Mode', 'simulated-residual', '-ConfirmationInput', 'I_AUTHORIZE_VQC_S2_CLIENT_LIVE_ONE_SHOT']);
  assert.notEqual(res.code, 0);
  const out = res.stdout + res.stderr;
  assert.ok(out.includes('VQC_S2_POSTLIVE_RESIDUE_BLOCKED'));
  assert.ok(out.includes('VQC_S2_ONESHOT_AUDIT_RESIDUE_BLOCKED'));
});
