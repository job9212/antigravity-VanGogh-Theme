import fs from 'node:fs';
import path from 'node:path';

export const VALID_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16"><path fill="#315C50" d="M0 0h16v16H0z"/></svg>\n';

export function validThemeData(id = 'fixture-theme') {
  const canvasSlot = { asset: 'blossom.svg', width: 16, height: 16 };
  return {
    theme: {
      schemaVersion: 1,
      id,
      name: 'Fixture Theme',
      appearance: 'light',
      palette: 'palette.json',
      artwork: 'artwork.json',
      provenance: 'provenance.json',
      titleBar: {
        skyHex: '#F5F1E8',
        denseHex: '#315C50',
        symbolColor: '#26332F',
        denseSymbolColor: '#FFFFFF',
      },
      officialPlugin: { presetId: 'fixture-preset', label: 'Fixture' },
    },
    palette: {
      seeds: {
        background: '#F5F1E8',
        foreground: '#26332F',
        primary: '#315C50',
        primaryForeground: '#FFFFFF',
        codeForeground: '#6B3F4C',
        card: '#FFFDF8',
        link: '#315C6B',
        success: '#356644',
        warning: '#76520A',
        error: '#8A3030',
      },
      syntax: { comment: '#5C665F', keyword: '#70452C' },
      runtimeTokens: {
        sidebar: '#F5F1E8',
        primary: '#315C50',
        composerFocusBorder: '#315C50',
      },
    },
    artwork: {
      official: {
        home: { asset: 'blossom.svg', rendering: 'contain', opacity: 0.2 },
      },
      canvas: {
        home: { ...canvasSlot },
        topLeft: { ...canvasSlot },
        topRight: { ...canvasSlot },
        topRightWide: { ...canvasSlot },
        bottomLeft: { ...canvasSlot },
        bottomRight: { ...canvasSlot },
        bottomRightWide: { ...canvasSlot },
      },
      denseFadePx: 120,
      transitionMs: 200,
    },
    provenance: {
      artworkTitle: 'Fixture Blossom',
      artist: 'Fixture Artist',
      year: '2026',
      institution: 'Fixture Museum',
      accessionNumber: 'FIXTURE-1',
      sourceUrl: 'https://example.org/artwork',
      licenseBasis: 'Public domain',
      redistributionVerified: true,
      sourceSha256: 'a'.repeat(64),
      processingNotes: 'Synthetic test artwork.',
    },
  };
}

export function createFixtureTheme(rootDir, id = 'fixture-theme') {
  const themeDir = path.join(rootDir, id);
  const assetsDir = path.join(themeDir, 'assets');
  fs.mkdirSync(assetsDir, { recursive: true });
  const data = validThemeData(id);
  for (const name of ['theme', 'palette', 'artwork', 'provenance']) {
    fs.writeFileSync(path.join(themeDir, `${name}.json`), `${JSON.stringify(data[name], null, 2)}\n`);
  }
  fs.writeFileSync(path.join(assetsDir, 'blossom.svg'), VALID_SVG);
  return { themeDir, assetsDir, data };
}

export function rewriteJson(themeDir, name, value) {
  fs.writeFileSync(path.join(themeDir, `${name}.json`), `${JSON.stringify(value, null, 2)}\n`);
}

export function snapshotDirectory(directory) {
  const result = new Map();
  function visit(current, relative = '') {
    for (const entry of fs.readdirSync(current, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const childRelative = relative ? `${relative}/${entry.name}` : entry.name;
      const child = path.join(current, entry.name);
      if (entry.isDirectory()) visit(child, childRelative);
      else result.set(childRelative, fs.readFileSync(child));
    }
  }
  visit(directory);
  return result;
}
