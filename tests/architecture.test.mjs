import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { BODIES_BY_ID, CODEX_BY_ID } from '../src/core/codexData.js';
import { LEVELS, EX_LEVELS, validateCampaign } from '../src/game/levels.js';

const SRC_ROOT = path.resolve('src');

function walkJs(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkJs(full));
    else if (full.endsWith('.js')) out.push(full);
  }
  return out;
}

function getImports(filePath) {
  const txt = fs.readFileSync(filePath, 'utf8');
  const specs = [];
  for (const m of txt.matchAll(/^\s*(?:import|export)\s+[\s\S]*?\s+from\s+['"]([^'"]+)['"]/gm)) {
    specs.push(m[1]);
  }
  for (const m of txt.matchAll(/^\s*import\s+['"]([^'"]+)['"]/gm)) {
    specs.push(m[1]);
  }
  for (const m of txt.matchAll(/\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) {
    specs.push(m[1]);
  }
  return specs;
}

function getExportedNames(filePath) {
  const txt = fs.readFileSync(filePath, 'utf8');
  return [...txt.matchAll(/^export\s+(?:const|let|var|function|class)\s+([A-Za-z_$][A-Za-z0-9_$]*)/gm)].map(
    (m) => m[1]
  );
}

test('architecture: campaign levels pass strict full-schema validation with unique IDs and saveIds', () => {
  const errors = validateCampaign(LEVELS, EX_LEVELS, BODIES_BY_ID, CODEX_BY_ID);
  assert.deepEqual(errors, [], `Campaign validation errors:\n${errors.join('\n')}`);
});

test('architecture: strict one-way layer boundaries (core/game never import DOM/Three/render/ui; ui never imports Three/render)', () => {
  const allFiles = walkJs(SRC_ROOT);
  const violations = [];

  for (const file of allFiles) {
    const rel = path.relative(SRC_ROOT, file).replace(/\\/g, '/');
    const layer = rel.split('/')[0];
    const imports = getImports(file);

    if (layer === 'game' || layer === 'core') {
      const code = fs.readFileSync(file, 'utf8').replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, '');
      if (/\b(?:window|document)\s*(?:\.|\?\.|\[)/.test(code)) {
        violations.push(`${rel} (${layer}) must not reference DOM globals window/document`);
      }
    }

    for (const spec of imports) {
      if (layer === 'game' || layer === 'core') {
        if (spec === 'three' || spec.startsWith('three/')) {
          violations.push(`${rel} must not import "${spec}"`);
        }
        if (spec.startsWith('.')) {
          const target = path.posix.normalize(path.posix.join(path.posix.dirname(rel), spec));
          const targetLayer = target.split('/')[0];
          if (['render', 'ui', 'audio', 'app'].includes(targetLayer)) {
            violations.push(`${rel} (${layer}) must not import ${target} (${targetLayer})`);
          }
        }
      }
      if (layer === 'ui') {
        if (spec === 'three' || spec.startsWith('three/')) {
          violations.push(`${rel} (ui) must not import "${spec}"`);
        }
        if (spec.startsWith('.')) {
          const target = path.posix.normalize(path.posix.join(path.posix.dirname(rel), spec));
          if (target.split('/')[0] === 'render') {
            violations.push(`${rel} (ui) must not import ${target} (render)`);
          }
        }
      }
    }
  }

  assert.deepEqual(violations, [], `Layer violations:\n${violations.join('\n')}`);
});

test('architecture: SSOT constants have zero dead/unused exports in src/', () => {
  const allFiles = walkJs(SRC_ROOT);
  const ssotFiles = [
    path.join(SRC_ROOT, 'game', 'constants.js'),
    path.join(SRC_ROOT, 'render', 'constants.js'),
  ];

  const unused = [];
  for (const ssot of ssotFiles) {
    const names = getExportedNames(ssot);
    const others = allFiles
      .filter((f) => path.resolve(f) !== path.resolve(ssot))
      .map((f) => fs.readFileSync(f, 'utf8'));

    for (const name of names) {
      const re = new RegExp(`\\b${name}\\b`);
      if (!others.some((content) => re.test(content))) {
        unused.push(`${path.relative(SRC_ROOT, ssot)}: ${name}`);
      }
    }
  }

  assert.deepEqual(unused, [], `Dead SSOT exports found:\n${unused.join('\n')}`);
});
