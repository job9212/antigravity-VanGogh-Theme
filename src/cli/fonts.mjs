import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ThemeError } from '../shared/errors.mjs';

const FONT_EXTS = new Set(['.ttf', '.otf']);
const ARCHIVE_EXTS = new Set(['.zip', '.7z']);

export const OPEN_SOURCE_FONT_SPECS = [
  {
    id: 'LXGWWenKai',
    repo: 'lxgw/LxgwWenKai-Screen',
    matchAsset: (name) => name === 'LXGWWenKaiScreen.ttf' || /LXGWWenKaiScreen.*\.ttf$/iu.test(name),
  },
  {
    id: 'SarasaUiSC',
    repo: 'be5invis/Sarasa-Gothic',
    matchAsset: (name) => /^SarasaUiSC-TTF-[0-9.]+\.(zip|7z)$/iu.test(name),
  },
  {
    id: 'SarasaMonoSlabSC',
    repo: 'be5invis/Sarasa-Gothic',
    matchAsset: (name) => /^SarasaMonoSlabSC-TTF-[0-9.]+\.(zip|7z)$/iu.test(name),
  },
];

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

function resolveAllFontDirs(platform, env) {
  const userDir = resolveUserFontDir(platform, env);
  if (platform === 'win32') {
    return [userDir, path.join(env.WINDIR || 'C:\\Windows', 'Fonts')];
  }
  if (platform === 'darwin') {
    return [userDir, '/Library/Fonts'];
  }
  return [userDir, '/usr/share/fonts'];
}

function normalizeFontToken(value) {
  return value.toLowerCase().replace(/[^a-z0-9]/gu, '');
}

export function detectMissingOpenSourceFonts({ platform = process.platform, env = process.env } = {}) {
  const remaining = new Map(OPEN_SOURCE_FONT_SPECS.map((spec) => [spec.id, normalizeFontToken(spec.id)]));
  for (const dir of resolveAllFontDirs(platform, env)) {
    if (remaining.size === 0) break;
    try {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (!entry.isFile()) continue;
        const normalized = normalizeFontToken(entry.name);
        for (const [id, needle] of remaining) {
          if (normalized.includes(needle)) remaining.delete(id);
        }
        if (remaining.size === 0) break;
      }
    } catch {
      continue;
    }
  }
  return OPEN_SOURCE_FONT_SPECS.filter((spec) => remaining.has(spec.id));
}

function collectFontAndArchiveFiles(entryPath, fonts, archives) {
  const stat = fs.statSync(entryPath);
  if (stat.isFile()) {
    const ext = path.extname(entryPath).toLowerCase();
    if (FONT_EXTS.has(ext)) fonts.push(entryPath);
    else if (ARCHIVE_EXTS.has(ext)) archives.push(entryPath);
    return;
  }
  if (!stat.isDirectory()) return;
  for (const child of fs.readdirSync(entryPath, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(entryPath, child.name);
    if (child.isDirectory()) collectFontAndArchiveFiles(full, fonts, archives);
    else if (child.isFile()) {
      const ext = path.extname(child.name).toLowerCase();
      if (FONT_EXTS.has(ext)) fonts.push(full);
      else if (ARCHIVE_EXTS.has(ext)) archives.push(full);
    }
  }
}

function extractArchive(archivePath, destDir, platform) {
  fs.mkdirSync(destDir, { recursive: true });
  const ext = path.extname(archivePath).toLowerCase();
  if (ext === '.7z') {
    try {
      execFileSync('tar', ['-xf', archivePath, '-C', destDir], { stdio: 'pipe', windowsHide: true });
      return;
    } catch {
      execFileSync('7z', ['x', '-y', `-o${destDir}`, archivePath], { stdio: 'pipe', windowsHide: true });
      return;
    }
  }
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
        env: { ...process.env, AG_VG_ZIP_SRC: archivePath, AG_VG_ZIP_DST: destDir },
      },
    );
    return;
  }
  execFileSync('unzip', ['-qo', archivePath, '-d', destDir], { stdio: 'pipe' });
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
  const archives = [];
  collectFontAndArchiveFiles(resolvedFrom, fonts, archives);

  let tempRoot = null;
  try {
    if (archives.length > 0 && !dryRun) {
      tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-vg-fonts-'));
      for (let i = 0; i < archives.length; i += 1) {
        const subDir = path.join(tempRoot, `archive-${i}`);
        extractArchive(archives[i], subDir, platform);
        collectFontAndArchiveFiles(subDir, fonts, []);
      }
    }
    if (fonts.length === 0 && archives.length === 0) {
      throw new ThemeError('VALIDATION_FAILED', 'No .ttf, .otf, .zip, or .7z font files were found in the specified path');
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
        zipCount: archives.length,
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

export async function downloadAndInstallOpenSourceFonts({
  platform = process.platform,
  env = process.env,
  dryRun = false,
  force = false,
  fetchImpl = globalThis.fetch,
  onProgress = () => {},
} = {}) {
  const missingSpecs = force ? OPEN_SOURCE_FONT_SPECS : detectMissingOpenSourceFonts({ platform, env });
  const skipped = OPEN_SOURCE_FONT_SPECS
    .filter((spec) => !missingSpecs.some((m) => m.id === spec.id))
    .map((spec) => spec.id);

  if (missingSpecs.length === 0) {
    return {
      dryRun,
      alreadyInstalled: true,
      downloaded: [],
      skipped,
      installedCount: 0,
      files: [],
    };
  }
  if (dryRun) {
    return {
      dryRun: true,
      alreadyInstalled: false,
      toDownload: missingSpecs.map((spec) => spec.id),
      skipped,
      plannedCount: missingSpecs.length,
    };
  }
  if (typeof fetchImpl !== 'function') {
    throw new ThemeError('UNSUPPORTED_ENV', 'Global fetch is unavailable for automatic font downloads');
  }

  const releaseCache = new Map();
  const tempDownloadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-vg-font-dl-'));
  const downloaded = [];
  try {
    for (const spec of missingSpecs) {
      let release = releaseCache.get(spec.repo);
      if (!release) {
        const res = await fetchImpl(`https://api.github.com/repos/${spec.repo}/releases/latest`, {
          headers: { 'User-Agent': 'antigravity-vangogh-theme', Accept: 'application/vnd.github+json' },
        });
        if (!res.ok) {
          throw new ThemeError('UNSUPPORTED_ENV', `Failed to query GitHub release for ${spec.repo} (HTTP ${res.status})`);
        }
        release = await res.json();
        releaseCache.set(spec.repo, release);
      }
      const assets = Array.isArray(release?.assets) ? release.assets : [];
      const asset = assets.find((item) => typeof item?.name === 'string' && spec.matchAsset(item.name));
      if (!asset || typeof asset.browser_download_url !== 'string') {
        throw new ThemeError('VALIDATION_FAILED', `No matching font asset found in ${spec.repo} release ${release?.tag_name || ''}`);
      }
      onProgress(`Downloading ${spec.id} (${asset.name})...`);
      const dlRes = await fetchImpl(asset.browser_download_url, {
        headers: { 'User-Agent': 'antigravity-vangogh-theme' },
        redirect: 'follow',
      });
      if (!dlRes.ok) {
        throw new ThemeError('UNSUPPORTED_ENV', `Failed to download ${asset.name} (HTTP ${dlRes.status})`);
      }
      const buffer = Buffer.from(await dlRes.arrayBuffer());
      fs.writeFileSync(path.join(tempDownloadDir, path.basename(asset.name)), buffer);
      downloaded.push({ id: spec.id, asset: asset.name, tag: release?.tag_name || '' });
    }
    const installed = installFontsFromPath({ fromPath: tempDownloadDir, platform, env, dryRun: false });
    return {
      ...installed,
      alreadyInstalled: false,
      downloaded,
      skipped,
    };
  } finally {
    fs.rmSync(tempDownloadDir, { recursive: true, force: true });
  }
}
