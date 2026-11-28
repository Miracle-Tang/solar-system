import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { BODIES, PROBES } from '../src/core/codexData.js';
import { HANGAR_SKINS, HANGAR_MODULES } from '../src/core/hangarData.js';
import { VALID_OBJECTIVE_KINDS, VALID_HAZARD_TYPES, MASTERY_RULES } from '../src/game/constants.js';
import { CHAPTERS, LEVELS, EX_LEVELS } from '../src/game/levels.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SRC_ROOT = path.join(ROOT, 'src');
const OUT_PATH = path.join(ROOT, 'docs/ai/CODE_INDEX.md');

async function walkJs(dir) {
  const out = [];
  const entries = await fs.readdir(dir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walkJs(full)));
    else if (entry.name.endsWith('.js')) out.push(full);
  }
  return out;
}

function extractExports(source) {
  const names = new Set();
  for (const m of source.matchAll(/^export\s+(?:async\s+)?(?:const|let|var|function|class)\s+([A-Za-z_$][A-Za-z0-9_$]*)/gm)) {
    names.add(m[1]);
  }
  for (const m of source.matchAll(/^export\s*\{([^}]+)\}/gm)) {
    for (const part of m[1].split(',')) {
      const cleaned = part.trim().split(/\s+as\s+/).pop()?.trim();
      if (cleaned) names.add(cleaned);
    }
  }
  return [...names];
}

async function generateMarkdown() {
  const files = await walkJs(SRC_ROOT);
  const moduleRows = [];
  for (const file of files) {
    const rel = path.relative(ROOT, file).replace(/\\/g, '/');
    const content = await fs.readFile(file, 'utf8');
    const lines = content.split(/\r?\n/).length;
    const exports = extractExports(content);
    const expStr = exports.length > 0 ? exports.slice(0, 8).map((n) => `\`${n}\``).join(', ') + (exports.length > 8 ? ` (+${exports.length - 8})` : '') : '_(entry/side-effect)_';
    moduleRows.push(`| \`${rel}\` | ${lines} | ${expStr} |`);
  }

  const stageRows = [...LEVELS, ...EX_LEVELS].map(
    (lv) =>
      `| ${lv.code || lv.id} | \`${lv.saveId}\` | Ch.${lv.chapter} | \`${lv.focusBodyId}\` | ${lv.hiddenProbeId ? `\`${lv.hiddenProbeId}\`` : '—'} | \`${lv.mastery || 'no-damage'}\` | ${lv.recommendedTimeSec}s |`
  );

  const lines = [
    '# SOLARIS · Auto-Generated Code & Content Index',
    '',
    '> **DO NOT EDIT MANUALLY.** Regenerate via `npm run gen:index` and verify with `npm run check:index`.',
    '',
    '## 1. Content Registry Snapshot',
    '',
    `- **Chapters (${CHAPTERS.length})**: ${CHAPTERS.map((c) => `${c.id} (${c.roman} · ${c.shortName})`).join(', ')}`,
    `- **Campaign Stages**: ${LEVELS.length} main + ${EX_LEVELS.length} EX (max stars = ${LEVELS.length * 3})`,
    `- **Celestial Bodies (${BODIES.length})**: ${BODIES.map((b) => `\`${b.id}\``).join(', ')}`,
    `- **Historical Probes (${PROBES.length})**: ${PROBES.map((p) => `\`${p.id}\``).join(', ')}`,
    `- **Hangar Skins (${HANGAR_SKINS.length})**: ${HANGAR_SKINS.map((s) => `\`${s.id}\``).join(', ')}`,
    `- **Hangar Modules (${HANGAR_MODULES.length})**: ${HANGAR_MODULES.map((m) => `\`${m.id}\``).join(', ')}`,
    `- **Objective Kinds (${VALID_OBJECTIVE_KINDS.size})**: ${[...VALID_OBJECTIVE_KINDS].map((k) => `\`${k}\``).join(', ')}`,
    `- **Hazard Types (${VALID_HAZARD_TYPES.size})**: ${[...VALID_HAZARD_TYPES].map((k) => `\`${k}\``).join(', ')}`,
    `- **Mastery Rules (${Object.keys(MASTERY_RULES).length})**: ${Object.keys(MASTERY_RULES).map((k) => `\`${k}\``).join(', ')}`,
    '',
    '## 2. Stage Roster',
    '',
    '| Code | `saveId` | Chapter | Focus Body | Hidden Probe | Mastery | Target Time |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...stageRows,
    '',
    '## 3. Source Module Inventory (`src/`)',
    '',
    '| File | Lines | Key Exports |',
    '| --- | ---: | --- |',
    ...moduleRows,
    '',
  ];

  return lines.join('\n');
}

async function main() {
  const md = await generateMarkdown();
  if (process.argv.includes('--check')) {
    const saved = await fs.readFile(OUT_PATH, 'utf8').catch(() => '');
    if (saved.replaceAll('\r\n', '\n') !== md.replaceAll('\r\n', '\n')) {
      throw new Error('docs/ai/CODE_INDEX.md is out of date. Run npm run gen:index.');
    }
    console.log('docs/ai/CODE_INDEX.md matches the source.');
    return;
  }
  await fs.mkdir(path.dirname(OUT_PATH), { recursive: true });
  await fs.writeFile(OUT_PATH, md, 'utf8');
  console.log(`Generated ${path.relative(ROOT, OUT_PATH)}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
