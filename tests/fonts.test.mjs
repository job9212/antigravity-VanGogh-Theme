import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildWindowsFontRegistrationScript,
  detectMissingOpenSourceFonts,
  downloadAndInstallOpenSourceFonts,
  installFontsFromPath,
} from '../src/cli/fonts.mjs';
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

test('downloadAndInstallOpenSourceFonts detects missing open-source fonts and installs via mock fetch', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-vg-auto-font-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const fakeHome = path.join(root, 'home');
  const env = { AG_VG_HOME: fakeHome };

  const missingInitial = detectMissingOpenSourceFonts({ platform: 'darwin', env });
  assert.deepEqual(missingInitial.map((s) => s.id), ['LXGWWenKai', 'SarasaUiSC', 'SarasaMonoSlabSC']);

  const dry = await downloadAndInstallOpenSourceFonts({ platform: 'darwin', env, dryRun: true });
  assert.equal(dry.dryRun, true);
  assert.equal(dry.alreadyInstalled, false);
  assert.deepEqual(dry.toDownload, ['LXGWWenKai', 'SarasaUiSC', 'SarasaMonoSlabSC']);

  // Pre-seed Sarasa fonts so only LXGWWenKai is missing
  const fontDir = path.join(fakeHome, 'Library', 'Fonts');
  fs.mkdirSync(fontDir, { recursive: true });
  fs.writeFileSync(path.join(fontDir, 'SarasaUiSC-Regular.ttf'), Buffer.from([0, 1, 0, 0]));
  fs.writeFileSync(path.join(fontDir, 'SarasaMonoSlabSC-Regular.ttf'), Buffer.from([0, 1, 0, 0]));

  const mockFetch = async (url) => {
    if (url.includes('/repos/lxgw/LxgwWenKai-Screen/releases/latest')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          tag_name: 'v1.530',
          assets: [{ name: 'LXGWWenKaiScreen.ttf', browser_download_url: 'https://example.test/LXGWWenKaiScreen.ttf' }],
        }),
      };
    }
    if (url === 'https://example.test/LXGWWenKaiScreen.ttf') {
      return {
        ok: true,
        status: 200,
        arrayBuffer: async () => Uint8Array.from([0, 1, 0, 0]).buffer,
      };
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const live = await downloadAndInstallOpenSourceFonts({
    platform: 'darwin',
    env,
    fetchImpl: mockFetch,
  });
  assert.equal(live.alreadyInstalled, false);
  assert.equal(live.installedCount, 1);
  assert.deepEqual(live.skipped, ['SarasaUiSC', 'SarasaMonoSlabSC']);
  assert.equal(fs.existsSync(path.join(fontDir, 'LXGWWenKaiScreen.ttf')), true);

  // Second run skips everything with zero fetch calls
  const second = await downloadAndInstallOpenSourceFonts({
    platform: 'darwin',
    env,
    fetchImpl: async () => { throw new Error('Should not fetch when already installed'); },
  });
  assert.equal(second.alreadyInstalled, true);
  assert.equal(second.installedCount, 0);
});
