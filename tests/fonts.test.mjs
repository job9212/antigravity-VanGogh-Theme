import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildWindowsFontRegistrationScript, installFontsFromPath } from '../src/cli/fonts.mjs';
import { EXIT_CODES } from '../src/shared/errors.mjs';

test('installFontsFromPath validates missing paths and dry-run scans cleanly with zero writes', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-vg-font-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  assert.throws(
    () => installFontsFromPath({ fromPath: path.join(root, 'missing') }),
    (error) => error.code === 'VALIDATION_FAILED' && error.exitCode === EXIT_CODES.VALIDATION_FAILED,
  );

  const srcDir = path.join(root, 'downloads');
  const fakeHome = path.join(root, 'home');
  fs.mkdirSync(srcDir, { recursive: true });
  fs.writeFileSync(path.join(srcDir, 'SarasaUiSC-Regular.ttf'), Buffer.from([0, 1, 0, 0]));
  fs.writeFileSync(path.join(srcDir, 'AnthropicSerif-Regular.ttf'), Buffer.from([0, 1, 0, 0]));

  const dry = installFontsFromPath({
    fromPath: srcDir,
    platform: 'darwin',
    env: { AG_VG_HOME: fakeHome },
    dryRun: true,
  });
  assert.equal(dry.dryRun, true);
  assert.equal(dry.plannedCount, 2);
  assert.equal(fs.existsSync(dry.targetDir), false);

  const live = installFontsFromPath({
    fromPath: srcDir,
    platform: 'darwin',
    env: { AG_VG_HOME: fakeHome },
    dryRun: false,
  });
  assert.equal(live.installedCount, 2);
  assert.equal(fs.existsSync(path.join(live.targetDir, 'SarasaUiSC-Regular.ttf')), true);
  assert.equal(fs.existsSync(path.join(live.targetDir, 'AnthropicSerif-Regular.ttf')), true);
});

test('buildWindowsFontRegistrationScript produces valid PowerShell Add-Type syntax', () => {
  const script = buildWindowsFontRegistrationScript();
  assert.ok(script.includes("Add-Type -Namespace AgVgFont -Name Native -MemberDefinition '"));
  assert.ok(script.includes('[DllImport("gdi32.dll", CharSet=CharSet.Unicode)]'));
  assert.ok(!script.includes('\\"'));
  if (process.platform === 'win32') {
    const parseCheck = [
      '$errors = $null',
      '[void][System.Management.Automation.Language.Parser]::ParseInput($env:AG_VG_PS_CHECK, [ref]$null, [ref]$errors)',
      'if ($errors.Count -gt 0) { throw ($errors | Out-String) }',
    ].join('; ');
    assert.doesNotThrow(() => {
      execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', parseCheck], {
        stdio: 'pipe',
        windowsHide: true,
        env: { ...process.env, AG_VG_PS_CHECK: script },
      });
    });
  }
});
