import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const HTML_PATH = path.join(ROOT_DIR, 'index.html');
const CSS_PATH = path.join(ROOT_DIR, 'src/styles/main.css');
const ENTRY_PATH = path.join(ROOT_DIR, 'src/main.js');
const OUT_PATH = path.join(ROOT_DIR, 'play.html');

async function bundleCss() {
  const esbuild = await import('esbuild');
  const result = await esbuild.build({
    entryPoints: [CSS_PATH],
    bundle: true,
    minify: true,
    write: false,
    charset: 'utf8',
    loader: { '.css': 'css' },
  });
  const out = result.outputFiles?.[0]?.text;
  if (!out) {
    throw new Error('Failed to bundle CSS from src/styles/main.css');
  }
  return out.trim();
}

async function bundleIifeScript() {
  const output = await build({
    root: ROOT_DIR,
    configFile: false,
    logLevel: 'silent',
    build: {
      write: false,
      emptyOutDir: false,
      sourcemap: false,
      minify: 'esbuild',
      target: 'es2020',
      lib: {
        entry: ENTRY_PATH,
        name: 'SolarisApp',
        formats: ['iife'],
        fileName: () => 'solaris.iife.js',
      },
      rollupOptions: {
        output: {
          inlineDynamicImports: true,
        },
      },
    },
  });

  const builds = Array.isArray(output) ? output : [output];
  for (const b of builds) {
    const chunk = b.output?.find((item) => item.type === 'chunk');
    if (chunk?.code) {
      return chunk.code;
    }
  }
  throw new Error('Failed to generate IIFE bundle from src/main.js');
}

function escapeInlineScript(jsCode) {
  return jsCode.replace(/<\/(script)/gi, '<\\/$1');
}

function escapeInlineStyle(cssCode) {
  return cssCode.replace(/<\/(style)/gi, '<\\/$1');
}

async function main() {
  const [rawHtml, bundledCss, rawJs] = await Promise.all([
    fs.readFile(HTML_PATH, 'utf8'),
    bundleCss(),
    bundleIifeScript(),
  ]);

  const css = escapeInlineStyle(bundledCss);
  const js = escapeInlineScript(rawJs);

  const cssLinkPattern = /<link\s+rel=["']stylesheet["']\s+href=["']\/?src\/styles\/main\.css["']\s*\/?>/i;
  const moduleScriptPattern = /<script\s+type=["']module["']\s+src=["']\/?src\/main\.js["']\s*><\/script>/i;

  if (!cssLinkPattern.test(rawHtml)) {
    throw new Error('Could not locate stylesheet link in index.html');
  }
  if (!moduleScriptPattern.test(rawHtml)) {
    throw new Error('Could not locate module script tag in index.html');
  }

  const offlineHtml = rawHtml
    .replace(cssLinkPattern, () => `<style>\n${css}\n  </style>`)
    .replace(moduleScriptPattern, () => `<script>\n${js}\n  </script>`);

  if (process.argv.includes('--check')) {
    const savedHtml = await fs.readFile(OUT_PATH, 'utf8');
    if (savedHtml.replaceAll('\r\n', '\n') !== offlineHtml.replaceAll('\r\n', '\n')) {
      throw new Error('play.html differs from the source. Run npm run build:offline.');
    }
    console.log('Standalone play.html matches the source.');
    return;
  }

  await fs.writeFile(OUT_PATH, offlineHtml, 'utf8');
  const stats = await fs.stat(OUT_PATH);
  const sizeKb = (stats.size / 1024).toFixed(1);
  console.log(`Built standalone offline file: ${path.relative(ROOT_DIR, OUT_PATH)} (${sizeKb} KB)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
