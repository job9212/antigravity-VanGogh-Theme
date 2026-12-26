import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ThemeError } from '../shared/errors.mjs';

const FONT_EXTS = new Set(['.ttf', '.otf']);

function resolveUserFontDir(platform, env) {
  const home = env.AG_VG_HOME || os.homedir();
  if (platform === 'win32') {
    const localAppData = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    return path.join(localAppData, 'Microsoft', 'Windows', 'Fonts');
  }
  if (platform === 'darwin') {
    return path.join(home, 'Library', 'Fonts');
  }
  const xdgData = env.XDG_DATA_HOME || path.join(home, '.local', 'share');
  return path.join(xdgData, 'fonts');
}

function collectFontAndZipFiles(entryPath, fonts, zips) {
  const stat = fs.statSync(entryPath);
  if (stat.isFile()) {
    const ext = path.extname(entryPath).toLowerCase();
    if (FONT_EXTS.has(ext)) fonts.push(entryPath);
    else if (ext === '.zip') zips.push(entryPath);
    return;
  }
  if (!stat.isDirectory()) return;
  for (const child of fs.readdirSync(entryPath, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(entryPath, child.name);
    if (child.isDirectory()) collectFontAndZipFiles(full, fonts, zips);
    else if (child.isFile()) {
      const ext = path.extname(child.name).toLowerCase();
      if (FONT_EXTS.has(ext)) fonts.push(full);
      else if (ext === '.zip') zips.push(full);
    }
  }
}

function extractZip(zipPath, destDir, platform) {
  fs.mkdirSync(destDir, { recursive: true });
  if (platform === 'win32') {
    execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        'Expand-Archive -LiteralPath $env:AG_VG_ZIP_SRC -DestinationPath $env:AG_VG_ZIP_DST -Force',
      ],
      {
        stdio: 'pipe',
        windowsHide: true,
        env: { ...process.env, AG_VG_ZIP_SRC: zipPath, AG_VG_ZIP_DST: destDir },
      },
    );
    return;
  }
  execFileSync('unzip', ['-qo', zipPath, '-d', destDir], { stdio: 'pipe' });
}

export function buildWindowsFontRegistrationScript() {
  return [
    '$ErrorActionPreference = "Stop"',
    '$items = ConvertFrom-Json $env:AG_VG_FONT_REG_JSON',
    '$key = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey("Software\\Microsoft\\Windows NT\\CurrentVersion\\Fonts")',
    'foreach ($item in $items) { $key.SetValue($item.regName, $item.targetPath, [Microsoft.Win32.RegistryValueKind]::String) }',
    '$key.Close()',
    `Add-Type -Namespace AgVgFont -Name Native -MemberDefinition '[DllImport("gdi32.dll", CharSet=CharSet.Unicode)] public static extern int AddFontResourceW(string lpFileName); [DllImport("user32.dll")] public static extern IntPtr SendMessageTimeoutW(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam, uint fuFlags, uint uTimeout, out IntPtr lpdwResult);'`,
    'foreach ($item in $items) { [void][AgVgFont.Native]::AddFontResourceW($item.targetPath) }',
    '$res = [IntPtr]::Zero',
    '[void][AgVgFont.Native]::SendMessageTimeoutW([IntPtr]0xffff, 0x001D, [IntPtr]::Zero, [IntPtr]::Zero, 2, 1000, [ref]$res)',
  ].join('; ');
}

function registerWindowsFonts(fontEntries) {
  if (fontEntries.length === 0) return;
  const payload = JSON.stringify(fontEntries);
  const script = buildWindowsFontRegistrationScript();
  execFileSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', script],
    {
      stdio: 'pipe',
      windowsHide: true,
      env: { ...process.env, AG_VG_FONT_REG_JSON: payload },
    },
  );
}

export function installFontsFromPath({
  fromPath,
  platform = process.platform,
  env = process.env,
  dryRun = false,
} = {}) {
  if (typeof fromPath !== 'string' || !fromPath.trim()) {
    throw new ThemeError('INVALID_ARGS', 'install-fonts requires --from <directory-or-zip>');
  }
  const resolvedFrom = path.resolve(fromPath);
  if (!fs.existsSync(resolvedFrom)) {
    throw new ThemeError('VALIDATION_FAILED', 'Font source path does not exist');
  }
  const fonts = [];
  const zips = [];
  collectFontAndZipFiles(resolvedFrom, fonts, zips);

  let tempRoot = null;
  try {
    if (zips.length > 0 && !dryRun) {
      tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-vg-fonts-'));
      for (let i = 0; i < zips.length; i += 1) {
        const subDir = path.join(tempRoot, `zip-${i}`);
        extractZip(zips[i], subDir, platform);
        collectFontAndZipFiles(subDir, fonts, []);
      }
    }
    if (fonts.length === 0 && zips.length === 0) {
      throw new ThemeError('VALIDATION_FAILED', 'No .ttf, .otf, or .zip font files were found in the specified path');
    }
    const targetDir = resolveUserFontDir(platform, env);
    const deduped = new Map();
    for (const file of fonts) {
      const base = path.basename(file);
      if (!deduped.has(base.toLowerCase())) deduped.set(base.toLowerCase(), { base, sourcePath: file });
    }
    const planned = [...deduped.values()].map(({ base, sourcePath }) => {
      const ext = path.extname(base).toLowerCase();
      const stem = path.basename(base, ext);
      const suffix = ext === '.otf' ? '(OpenType)' : '(TrueType)';
      return {
        fileName: base,
        sourcePath,
        targetPath: path.join(targetDir, base),
        regName: `${stem} ${suffix}`,
      };
    });
    if (dryRun) {
      return {
        dryRun: true,
        targetDir,
        zipCount: zips.length,
        plannedCount: planned.length,
        files: planned.map((item) => item.fileName),
      };
    }
    fs.mkdirSync(targetDir, { recursive: true });
    const copied = [];
    for (const item of planned) {
      fs.copyFileSync(item.sourcePath, item.targetPath);
      copied.push(item);
    }
    if (platform === 'win32') {
      registerWindowsFonts(copied.map(({ regName, targetPath }) => ({ regName, targetPath })));
    } else if (platform === 'linux') {
      try { execFileSync('fc-cache', ['-f', targetDir], { stdio: 'pipe' }); } catch {}
    }
    return {
      dryRun: false,
      targetDir,
      installedCount: copied.length,
      files: copied.map((item) => item.fileName),
      restartRecommended: true,
    };
  } finally {
    if (tempRoot) fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}
