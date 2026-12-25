import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { loadTheme, validateTheme, resolveAssets } from '../src/shared/schema.mjs';
import { createFixtureTheme, rewriteJson, VALID_SVG } from './fixtures.mjs';

function withTheme(run, id) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag vg 测试目录-'));
  try {
    const fixture = createFixtureTheme(root, id);
    return run(fixture, root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

function validateFixture(fixture) {
  return resolveAssets(validateTheme(loadTheme(fixture.themeDir)));
}

test('valid minimal fixture theme passes all validation stages', () => {
  withTheme((fixture) => {
    const loaded = validateFixture(fixture);
    assert.equal(loaded.theme.id, 'fixture-theme');
    assert.equal(loaded.assets.get('assets/blossom.svg').toString('utf8'), VALID_SVG);
  });
});

test('invalid theme IDs are rejected', async (t) => {
  for (const id of ['../evil', 'CON', 'UpperCase', `a${'b'.repeat(64)}`]) {
    await t.test(id, () => withTheme((fixture) => {
      fixture.data.theme.id = id;
      rewriteJson(fixture.themeDir, 'theme', fixture.data.theme);
      assert.throws(() => validateFixture(fixture), /id|directory|reserved/i);
    }));
  }
});

test('unknown fields are rejected throughout the data schema', async (t) => {
  const cases = [
    ['theme', 'unexpected', true],
    ['palette', 'unexpected', true],
    ['artwork', 'unexpected', true],
    ['provenance', 'unexpected', true],
  ];
  for (const [file, key, value] of cases) {
    await t.test(file, () => withTheme((fixture) => {
      fixture.data[file][key] = value;
      rewriteJson(fixture.themeDir, file, fixture.data[file]);
      assert.throws(() => validateFixture(fixture), /unknown/i);
    }));
  }
  await t.test('runtime token key', () => withTheme((fixture) => {
    fixture.data.palette.runtimeTokens.notAllowed = '#000000';
    rewriteJson(fixture.themeDir, 'palette', fixture.data.palette);
    assert.throws(() => validateFixture(fixture), /unknown|runtimeTokens/i);
  }));
});

test('path traversal is rejected before asset access', () => {
  withTheme((fixture) => {
    fixture.data.artwork.canvas.home.asset = '../outside.svg';
    rewriteJson(fixture.themeDir, 'artwork', fixture.data.artwork);
    assert.throws(() => validateFixture(fixture), /asset|path|inside/i);
  });
});

test('symlink and junction escapes are rejected', () => {
  withTheme((fixture, root) => {
    const outside = path.join(root, 'outside');
    fs.mkdirSync(outside);
    fs.writeFileSync(path.join(outside, 'stolen.svg'), VALID_SVG);
    const link = path.join(fixture.assetsDir, 'escape');
    fs.symlinkSync(outside, link, process.platform === 'win32' ? 'junction' : 'dir');
    fixture.data.artwork.canvas.home.asset = 'escape/stolen.svg';
    rewriteJson(fixture.themeDir, 'artwork', fixture.data.artwork);
    assert.throws(() => validateFixture(fixture), /inside|escape|symlink|junction/i);
  });
});

test('malicious SVG constructs are rejected', async (t) => {
  const attacks = [
    '<!DOCTYPE svg><svg xmlns="http://www.w3.org/2000/svg"/>',
    '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>',
    '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><image href="https://example.org/x.svg"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><!ENTITY xxe "bad"/></svg>',
  ];
  for (const [index, source] of attacks.entries()) {
    await t.test(`attack ${index + 1}`, () => withTheme((fixture) => {
      fs.writeFileSync(path.join(fixture.assetsDir, 'blossom.svg'), source);
      assert.throws(() => validateFixture(fixture), /svg|unsafe|forbidden|magic/i);
    }));
  }
});

test('asset extension and magic-byte mismatch is rejected', () => {
  withTheme((fixture) => {
    fixture.data.artwork.canvas.home.asset = 'fake.png';
    rewriteJson(fixture.themeDir, 'artwork', fixture.data.artwork);
    fs.writeFileSync(path.join(fixture.assetsDir, 'fake.png'), VALID_SVG);
    assert.throws(() => validateFixture(fixture), /magic|format|png/i);
  });
});

test('asset and JSON UTF-8 byte limits are enforced', async (t) => {
  await t.test('SVG', () => withTheme((fixture) => {
    fs.writeFileSync(path.join(fixture.assetsDir, 'blossom.svg'), Buffer.alloc(524289, 0x20));
    assert.throws(() => validateFixture(fixture), /byte|limit|size/i);
  }));
  await t.test('JSON', () => withTheme((fixture) => {
    const file = path.join(fixture.themeDir, 'palette.json');
    fs.appendFileSync(file, ' '.repeat(65536));
    assert.throws(() => validateFixture(fixture), /byte|limit|size/i);
  }));
});

test('unsafe runtime token values are rejected', async (t) => {
  for (const value of ['url(https://example.org/x)', 'expression(alert(1))', '@import "x"', 'javascript:alert(1)', 'red; display: none']) {
    await t.test(value, () => withTheme((fixture) => {
      fixture.data.palette.runtimeTokens.primary = value;
      rewriteJson(fixture.themeDir, 'palette', fixture.data.palette);
      assert.throws(() => validateFixture(fixture), /token|unsafe|forbidden|CSS/i);
    }));
  }
});

test('WCAG foreground contrast failure is rejected', () => {
  withTheme((fixture) => {
    fixture.data.palette.seeds.foreground = '#F4F1E9';
    rewriteJson(fixture.themeDir, 'palette', fixture.data.palette);
    assert.throws(() => validateFixture(fixture), /contrast|WCAG/i);
  });
});

test('WCAG primary foreground contrast failure is rejected', () => {
  withTheme((fixture) => {
    fixture.data.palette.seeds.primaryForeground = '#41685D';
    rewriteJson(fixture.themeDir, 'palette', fixture.data.palette);
    assert.throws(() => validateFixture(fixture), /contrast|WCAG/i);
  });
});

test('WCAG link contrast failure is rejected', () => {
  withTheme((fixture) => {
    fixture.data.palette.seeds.link = '#D7D4CA';
    rewriteJson(fixture.themeDir, 'palette', fixture.data.palette);
    assert.throws(() => validateFixture(fixture), /contrast|WCAG/i);
  });
});

test('oversized JSON and assets are rejected before their bytes are read', async (t) => {
  for (const [name, relativePath, bytes] of [
    ['JSON', 'palette.json', Buffer.alloc(65537, 0x20)],
    ['asset', 'assets/blossom.svg', Buffer.alloc(524289, 0x20)],
  ]) {
    await t.test(name, () => withTheme((fixture) => {
      const target = path.join(fixture.themeDir, ...relativePath.split('/'));
      fs.writeFileSync(target, bytes);
      const originalRead = fs.readFileSync;
      let readAttempted = false;
      fs.readFileSync = function (filePath, ...args) {
        if (path.resolve(filePath) === target) {
          readAttempted = true;
          throw new Error('oversized file was read');
        }
        return originalRead.call(fs, filePath, ...args);
      };
      try {
        assert.throws(() => validateFixture(fixture), /byte|limit|size/i);
        assert.equal(readAttempted, false);
      } finally {
        fs.readFileSync = originalRead;
      }
    }));
  }
});

test('invalid UTF-8 JSON is rejected instead of replacement-decoded', () => {
  withTheme((fixture) => {
    const file = path.join(fixture.themeDir, 'provenance.json');
    const bytes = fs.readFileSync(file);
    const index = bytes.indexOf(Buffer.from('Fixture Artist'));
    assert.ok(index >= 0);
    bytes[index] = 0xff;
    fs.writeFileSync(file, bytes);
    assert.throws(() => validateFixture(fixture), /UTF-8|JSON/i);
  });
});

test('theme.json cannot escape the theme directory through a symlink', () => {
  withTheme((fixture, root) => {
    const outside = path.join(root, 'outside-theme.json');
    fs.copyFileSync(path.join(fixture.themeDir, 'theme.json'), outside);
    fs.rmSync(path.join(fixture.themeDir, 'theme.json'));
    try {
      fs.symlinkSync(outside, path.join(fixture.themeDir, 'theme.json'), 'file');
    } catch (error) {
      if (error.code === 'EPERM') return;
      throw error;
    }
    assert.throws(() => loadTheme(fixture.themeDir), /inside|escape|symlink|containment/i);
  });
});

test('SVG requires a namespaced root and explicit closing tag', async (t) => {
  for (const source of [
    '<svg viewBox="0 0 16 16"><path d="M0 0h16v16H0z"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h16v16H0z"/>',
    '<svg xmlns="http://www.w3.org/2000/svg"/>',
    '<svg xmlns="http://www.w3.org/2000/svg"><iframe src="x"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><animate attributeName="x"/></svg>',
  ]) {
    await t.test(source.slice(0, 50), () => withTheme((fixture) => {
      fs.writeFileSync(path.join(fixture.assetsDir, 'blossom.svg'), source);
      assert.throws(() => validateFixture(fixture), /svg|unsafe|forbidden|root|closing/i);
    }));
  }
});

test('embedded SVG raster images must have valid signatures and bounded dimensions', async (t) => {
  const png = Buffer.alloc(24);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png);
  png.write('IHDR', 12, 'ascii');
  png.writeUInt32BE(5000, 16);
  png.writeUInt32BE(1, 20);
  for (const data of [png.toString('base64'), Buffer.from('not a png').toString('base64')]) {
    await t.test(data.slice(0, 16), () => withTheme((fixture) => {
      const source = `<svg xmlns="http://www.w3.org/2000/svg"><image href="data:image/png;base64,${data}"/></svg>`;
      fs.writeFileSync(path.join(fixture.assetsDir, 'blossom.svg'), source);
      assert.throws(() => validateFixture(fixture), /PNG|image|raster|dimension|magic/i);
    }));
  }
});

test('runtime colors and title shadows accept only strict grammars', async (t) => {
  for (const [key, value] of [
    ['primary', '1px solid red'],
    ['primary', 'rgba(256, 0, 0, 1)'],
    ['titleShadow', '0 1px 2px red'],
    ['titleShadow', '0 1px 2px #000; color: red'],
  ]) {
    await t.test(`${key}: ${value}`, () => withTheme((fixture) => {
      fixture.data.palette.runtimeTokens[key] = value;
      rewriteJson(fixture.themeDir, 'palette', fixture.data.palette);
      assert.throws(() => validateFixture(fixture), /runtimeTokens|color|shadow|CSS/i);
    }));
  }
  await t.test('valid shorthand hex and rgb colors', () => withTheme((fixture) => {
    fixture.data.palette.runtimeTokens.primary = '#abc';
    fixture.data.palette.runtimeTokens.link = 'rgb(10, 20, 30)';
    fixture.data.palette.runtimeTokens.homeGlow = 'rgba(10, 20, 30, 0.5)';
    rewriteJson(fixture.themeDir, 'palette', fixture.data.palette);
    assert.doesNotThrow(() => validateFixture(fixture));
  }));
});

test('normal-text palette colors require WCAG AA contrast on background and card', async (t) => {
  for (const [key, value] of [['syntax.comment', '#7D7A71'], ['warning', '#9A6B28']]) {
    await t.test(key, () => withTheme((fixture) => {
      if (key.startsWith('syntax.')) fixture.data.palette.syntax.comment = value;
      else fixture.data.palette.seeds[key] = value;
      rewriteJson(fixture.themeDir, 'palette', fixture.data.palette);
      assert.throws(() => validateFixture(fixture), /contrast|WCAG/i);
    }));
  }
});

test('derived provenance hash is verified against the primary official asset', async (t) => {
  await t.test('matching hash and digital source metadata', () => withTheme((fixture) => {
    fixture.data.provenance.derivedSha256 = crypto.createHash('sha256').update(VALID_SVG).digest('hex');
    fixture.data.provenance.digitalSourceUrl = 'https://example.org/digital-source';
    fixture.data.provenance.digitalSourceNotes = 'Public-domain source image; bundled assets are derivatives.';
    rewriteJson(fixture.themeDir, 'provenance', fixture.data.provenance);
    assert.doesNotThrow(() => validateFixture(fixture));
  }));
  await t.test('mismatched hash', () => withTheme((fixture) => {
    fixture.data.provenance.derivedSha256 = 'b'.repeat(64);
    rewriteJson(fixture.themeDir, 'provenance', fixture.data.provenance);
    assert.throws(() => validateFixture(fixture), /derivedSha256.*(?:match|mismatch)|hash.*(?:match|mismatch)/i);
  }));
});
