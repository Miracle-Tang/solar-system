import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const PORT = Number(process.env.E2E_PORT || 4173);
const BASE_URL = `http://127.0.0.1:${PORT}/`;
const SCREENSHOT_DIR = process.env.SCREENSHOT_DIR
  ? path.resolve(process.env.SCREENSHOT_DIR)
  : null;

async function loadPlaywright() {
  const candidates = [];
  if (process.env.PLAYWRIGHT_MODULE) {
    candidates.push(process.env.PLAYWRIGHT_MODULE);
  }
  candidates.push('playwright', 'playwright-core');

  // Discover cached npx Playwright installations if not installed in local node_modules
  const npxRoot = path.join(os.homedir(), '.npm', '_npx');
  if (fs.existsSync(npxRoot)) {
    for (const entry of fs.readdirSync(npxRoot)) {
      const mjs = path.join(npxRoot, entry, 'node_modules', 'playwright', 'index.mjs');
      if (fs.existsSync(mjs)) {
        candidates.push(pathToFileURL(mjs).href);
      }
    }
  }

  for (const mod of candidates) {
    try {
      const pw = await import(mod);
      if (pw?.chromium) return pw;
      if (pw?.default?.chromium) return pw.default;
    } catch {
      // Try next candidate
    }
  }

  throw new Error(
    'Playwright not found. Install playwright or set PLAYWRIGHT_MODULE to its index.mjs path.'
  );
}

async function waitForServer(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // Server not ready yet
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Preview server did not become ready at ${url} within ${timeoutMs}ms`);
}

function startVitePreview() {
  const viteBin = path.join(ROOT_DIR, 'node_modules', '.bin', 'vite');
  assert.ok(fs.existsSync(DIST_DIR), `dist/ not found at ${DIST_DIR}. Run "npm run build" first.`);
  const child = spawn(viteBin, ['preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], {
    cwd: ROOT_DIR,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return child;
}

async function stopChildProcess(child) {
  if (!child || child.exitCode !== null || child.killed) return;
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        // Ignore
      }
      resolve();
    }, 3000);

    child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });

    try {
      child.kill('SIGTERM');
    } catch {
      clearTimeout(timer);
      resolve();
    }
  });
}

async function saveShot(page, filename) {
  if (!SCREENSHOT_DIR) return null;
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  const outPath = path.join(SCREENSHOT_DIR, filename);
  await page.screenshot({ path: outPath });
  return outPath;
}

async function checkCanvasNonBlank(page) {
  // Verify WebGL context exists, canvas has non-zero dimensions, and screenshot bytes show real image entropy
  const info = await page.evaluate(() => {
    const canvas = document.getElementById('stage');
    const fallback = document.getElementById('webglFallback');
    const rect = canvas?.getBoundingClientRect();
    return {
      hasCanvas: Boolean(canvas),
      width: canvas?.width || 0,
      height: canvas?.height || 0,
      cssWidth: rect?.width || 0,
      cssHeight: rect?.height || 0,
      fallbackHidden: fallback ? fallback.hidden : true,
    };
  });
  assert.ok(info.hasCanvas, 'Missing #stage canvas');
  assert.ok(info.fallbackHidden, '#webglFallback should be hidden when WebGL is enabled');
  assert.ok(info.width > 100 && info.height > 100, `Canvas backing store too small: ${info.width}x${info.height}`);

  // Also sample a clipped region on the right side of the title screen (unobstructed 3D cosmos)
  // PNG compression size of a solid blank rectangle is tiny (~1-3 KB); a rich starfield+planets is much larger
  const buf = await page.screenshot({
    clip: {
      x: Math.round(info.cssWidth * 0.48),
      y: Math.round(info.cssHeight * 0.12),
      width: Math.round(info.cssWidth * 0.48),
      height: Math.round(info.cssHeight * 0.76),
    },
  });
  assert.ok(
    buf.length > 15000,
    `3D viewport region appears blank or flat (PNG only ${buf.length} bytes)`
  );
  return { ...info, samplePngBytes: buf.length };
}

async function checkNoHorizontalOverflow(page, label) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  assert.ok(
    metrics.scrollWidth <= metrics.clientWidth + 2,
    `${label}: horizontal overflow detected (${metrics.scrollWidth} > ${metrics.clientWidth})`
  );
}

async function checkVisibleRectsInViewport(page, selectors, label) {
  const issues = await page.evaluate((sels) => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const bad = [];
    for (const sel of sels) {
      const el = document.querySelector(sel);
      if (!el || el.hidden) continue;
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) {
        bad.push(`${sel}: zero size`);
        continue;
      }
      if (r.left < -4 || r.top < -4 || r.right > vw + 4 || r.bottom > vh + 4) {
        bad.push(
          `${sel}: clipped outside ${vw}x${vh} (rect ${Math.round(r.left)},${Math.round(r.top)} -> ${Math.round(r.right)},${Math.round(r.bottom)})`
        );
      }
    }
    return bad;
  }, selectors);
  assert.equal(issues.length, 0, `${label}: layout clipping detected:\n${issues.join('\n')}`);
}

async function holdKey(page, code, durationMs) {
  await page.keyboard.down(code);
  await page.waitForTimeout(durationMs);
  await page.keyboard.up(code);
}

async function run() {
  const playwright = await loadPlaywright();
  const server = startVitePreview();
  let browser = null;

  const pageErrors = [];
  const consoleErrors = [];

  try {
    await waitForServer(BASE_URL);

    const useSwiftShader = process.env.USE_SWIFTSHADER === '1';
    const launchOpts = {
      headless: true,
      args: [
        '--enable-webgl',
        '--ignore-gpu-blocklist',
        ...(useSwiftShader
          ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
          : []),
      ],
    };

    const chromePath = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
    if (fs.existsSync(chromePath)) {
      launchOpts.channel = 'chrome';
    }

    browser = await playwright.chromium.launch(launchOpts);

    // =========================================================================
    // 1. DESKTOP E2E (1280 x 800)
    // =========================================================================
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();

    page.on('pageerror', (err) => pageErrors.push(`[desktop pageerror] ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(`[desktop console.error] ${msg.text()}`);
      }
    });

    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1400);

    // 1a. Title Screen & WebGL Verification
    assert.ok(await page.isVisible('#titleScreen'), 'Title screen should be visible on load');
    const canvasInfo = await checkCanvasNonBlank(page);
    await checkNoHorizontalOverflow(page, 'desktop-title');
    await checkVisibleRectsInViewport(page, ['.title-hero', '#titleStartBtn', '.title-telemetry-bar'], 'desktop-title');
    await saveShot(page, '01_title.png');
    console.log(`✓ Desktop Title loaded (canvas ${canvasInfo.width}x${canvasInfo.height}, 3D region ${canvasInfo.samplePngBytes} B)`);

    // 1b. Help Modal check
    await page.click('#titleHelpBtn');
    await page.waitForTimeout(250);
    assert.equal(await page.evaluate(() => document.getElementById('helpDialog')?.open), true, 'Help dialog should open');
    await checkVisibleRectsInViewport(page, ['#helpDialog'], 'desktop-help');
    await saveShot(page, '15_help.png');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    assert.equal(await page.evaluate(() => document.getElementById('helpDialog')?.open), false, 'Help dialog should close on Escape');

    // 1c. Star Map Level Select
    await page.click('#titleMapBtn');
    await page.waitForTimeout(500);
    assert.ok(await page.isVisible('#mapScreen'), 'Star Map screen should be visible');
    const cardStats = await page.evaluate(() => {
      const cards = Array.from(document.querySelectorAll('#mapLevelGrid .stage-card'));
      return {
        total: cards.length,
        unlocked: cards.filter((c) => !c.disabled).length,
        locked: cards.filter((c) => c.disabled).length,
      };
    });
    assert.equal(cardStats.total, 8, 'Star Map should render all 8 stages');
    assert.equal(cardStats.unlocked, 1, 'Only Stage 1 should be unlocked initially');
    await checkNoHorizontalOverflow(page, 'desktop-starmap');
    await saveShot(page, '02_starmap.png');
    console.log(`✓ Star Map verified (${cardStats.total} stages, ${cardStats.unlocked} unlocked initially)`);

    // 1d. Level 1 Briefing -> Space Launch -> In-game HUD & Flight Controls
    await page.click('#mapLevelGrid .stage-card[data-level-id="1"]');
    await page.waitForTimeout(1400);
    assert.ok(await page.isVisible('#briefingScreen'), 'Level 1 briefing should be visible');
    await checkVisibleRectsInViewport(page, ['.briefing-card', '#briefingLaunchBtn'], 'desktop-briefing-l1');
    await saveShot(page, '03_briefing_l1.png');

    await page.keyboard.press('Space');
    await page.waitForTimeout(450);
    assert.ok(!(await page.isVisible('#briefingScreen')), 'Briefing should hide after Space launch');
    assert.ok(await page.isVisible('#hud'), 'HUD should be visible after launch');
    await checkVisibleRectsInViewport(
      page,
      ['.hud-top-left', '.hud-top-right', '.hud-bottom-left'],
      'desktop-hud-l1'
    );

    const t0 = await page.textContent('#hudTimer');
    // Drive with KeyW + KeyD
    await page.keyboard.down('KeyW');
    await page.keyboard.down('KeyD');
    await page.waitForTimeout(850);
    await page.keyboard.up('KeyD');
    const speedWhileThrusting = parseFloat((await page.textContent('#hudSpeedVal')) || '0');
    assert.ok(speedWhileThrusting > 5, `Expected speed > 5 km/s during thrust, got ${speedWhileThrusting}`);

    // Warp Dash (ShiftLeft)
    await page.keyboard.down('ShiftLeft');
    await page.waitForTimeout(250);
    await page.keyboard.up('ShiftLeft');
    await page.keyboard.up('KeyW');
    const energyAfterDash = parseInt((await page.textContent('#hudEnergyVal')) || '100', 10);
    assert.ok(energyAfterDash < 100, `Expected warp energy < 100% after Shift dash, got ${energyAfterDash}%`);

    // Scan Pulse (Space) & screenshot in chase camera
    await page.keyboard.press('Space');
    await page.waitForTimeout(120);
    await saveShot(page, '04_earth_moon_chase.png');

    // Inertial Brake (KeyS)
    await holdKey(page, 'KeyS', 550);
    const speedAfterBrake = parseFloat((await page.textContent('#hudSpeedVal')) || '999');
    assert.ok(
      speedAfterBrake < speedWhileThrusting,
      `Expected speed after S brake (${speedAfterBrake}) < thrust speed (${speedWhileThrusting})`
    );

    const t1 = await page.textContent('#hudTimer');
    assert.notEqual(t0, t1, 'HUD timer should advance during gameplay');

    // Toggle Tactical View (Tab)
    await page.keyboard.press('Tab');
    await page.waitForTimeout(1000);
    assert.equal((await page.textContent('#hudViewLabel'))?.trim(), '战术', 'Tab should switch HUD view label to 战术');
    await saveShot(page, '05_earth_moon_tactical.png');

    // Toggle back to Chase View (Tab)
    await page.keyboard.press('Tab');
    await page.waitForTimeout(600);
    assert.equal((await page.textContent('#hudViewLabel'))?.trim(), '追踪', 'Second Tab should switch back to 追踪');
    console.log(
      `✓ Level 1 flight controls verified (thrust=${speedWhileThrusting} km/s, brake=${speedAfterBrake} km/s, energy=${energyAfterDash}%, Tab chase/tactical)`
    );

    // 1e. Pause (Escape) & Settings Modal (Unlock All)
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    assert.ok(await page.isVisible('#pauseScreen'), 'Pause modal should open on Escape');
    const pausedTimeA = await page.textContent('#hudTimer');
    await page.waitForTimeout(350);
    const pausedTimeB = await page.textContent('#hudTimer');
    assert.equal(pausedTimeA, pausedTimeB, 'Timer must stay frozen while paused');
    await checkVisibleRectsInViewport(page, ['.pause-card'], 'desktop-pause');
    await saveShot(page, '06_pause.png');

    await page.click('#pauseSettingsBtn');
    await page.waitForTimeout(250);
    assert.equal(await page.evaluate(() => document.getElementById('settingsDialog')?.open), true, 'Settings dialog should open');
    await checkVisibleRectsInViewport(page, ['#settingsDialog'], 'desktop-settings');
    await page.click('#setUnlockAll');
    await page.waitForTimeout(200);
    await saveShot(page, '07_settings.png');
    await page.click('#settingsDialog [data-close-dialog]');
    await page.waitForTimeout(200);

    // 1f. Deep-Space Codex Modal (locked state & tabs)
    await page.click('#pauseCodexBtn');
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => document.getElementById('codexDialog')?.open), true, 'Codex dialog should open');
    await checkVisibleRectsInViewport(page, ['#codexDialog'], 'desktop-codex');
    const codexCountInit = await page.textContent('#codexCountText');
    assert.ok(codexCountInit?.includes('0 / 24'), `Expected 0 / 24 locked initially, got ${codexCountInit}`);
    await saveShot(page, '08_codex_locked.png');
    await page.click('[data-codex-tab="probe"]');
    await page.waitForTimeout(150);
    const probeCards = await page.locator('#codexGrid .codex-card').count();
    assert.equal(probeCards, 8, 'Probe tab should show 8 historical probes');
    await page.click('[data-codex-tab="body"]');
    await page.waitForTimeout(150);
    const bodyCards = await page.locator('#codexGrid .codex-card').count();
    assert.equal(bodyCards, 16, 'Body tab should show 16 celestial bodies');
    await page.click('[data-codex-tab="all"]');
    await page.keyboard.press('KeyC');
    await page.waitForTimeout(200);
    assert.equal(await page.evaluate(() => document.getElementById('codexDialog')?.open), false, 'KeyC should close Codex dialog');
    console.log('✓ Pause, Settings (Unlock All), and Codex (locked + tabs) verified');

    // 1g. Verify Unlock All in Star Map & Inspect Level 5 (Jupiter), Level 6 (Saturn), Level 8 (Halley's Comet)
    await page.click('#pauseMapBtn');
    await page.waitForTimeout(450);
    const unlockedAfterToggle = await page.evaluate(
      () => Array.from(document.querySelectorAll('#mapLevelGrid .stage-card')).filter((c) => !c.disabled).length
    );
    assert.equal(unlockedAfterToggle, 8, 'All 8 stages should be unlocked after toggling Unlock All');

    // Level 5: Jupiter Gravity Slingshot
    await page.click('#mapLevelGrid .stage-card[data-level-id="5"]');
    await page.waitForTimeout(1600);
    await saveShot(page, '09_jupiter_briefing.png');
    await page.keyboard.press('Space');
    await page.waitForTimeout(700);
    await holdKey(page, 'KeyW', 650);
    await page.waitForTimeout(350);
    await saveShot(page, '10_jupiter_gameplay.png');
    console.log('✓ Level 5 (Jupiter Gravity Slingshot) briefing & gameplay captured');

    // Level 6: Saturn Ring Waltz
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    await page.click('#pauseMapBtn');
    await page.waitForTimeout(350);
    await page.click('#mapLevelGrid .stage-card[data-level-id="6"]');
    await page.waitForTimeout(1600);
    await saveShot(page, '11_saturn_briefing.png');
    await page.keyboard.press('Space');
    await page.waitForTimeout(700);
    await holdKey(page, 'KeyW', 650);
    await page.waitForTimeout(350);
    await saveShot(page, '12_saturn_gameplay.png');
    console.log('✓ Level 6 (Saturn Ring Waltz) briefing & gameplay captured');

    // Level 8: Halley's Comet Chase
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    await page.click('#pauseMapBtn');
    await page.waitForTimeout(350);
    await page.click('#mapLevelGrid .stage-card[data-level-id="8"]');
    await page.waitForTimeout(1600);
    await saveShot(page, '13_comet_briefing.png');
    await page.keyboard.press('Space');
    await page.waitForTimeout(700);
    await holdKey(page, 'KeyW', 650);
    await page.waitForTimeout(350);
    await saveShot(page, '14_comet_gameplay.png');
    console.log('✓ Level 8 (Halley Comet Chase) briefing & gameplay captured');

    // 1h. Unlocked Codex Inspection (seed unlocked entries cleanly in localStorage to verify rich dossier UI)
    await page.evaluate(() => {
      const key = 'solaris-odyssey-save-v1';
      const raw = JSON.parse(localStorage.getItem(key) || '{}');
      raw.unlockedCodex = ['earth', 'moon', 'jupiter', 'saturn', 'comet', 'apollo11', 'juno', 'cassini'];
      raw.levels = raw.levels || {};
      raw.levels['1'] = { completed: true, stars: 3, bestTimeSec: 46.2, bestScore: 3150, probeFound: true };
      raw.levels['5'] = { completed: true, stars: 3, bestTimeSec: 61.8, bestScore: 4280, probeFound: true };
      raw.levels['6'] = { completed: true, stars: 2, bestTimeSec: 78.4, bestScore: 3740, probeFound: true };
      localStorage.setItem(key, JSON.stringify(raw));
    });
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForTimeout(800);
    await page.click('#titleCodexBtn');
    await page.waitForTimeout(300);
    await page.click('#codexGrid .codex-card[data-codex-id="saturn"]');
    await page.waitForTimeout(200);
    const saturnLinks = await page.locator('#codexDetail .dossier-sources a').count();
    assert.ok(saturnLinks > 0, 'Unlocked Saturn dossier should render NASA/ESA reference links');
    await saveShot(page, '16_codex_unlocked.png');

    await page.click('#codexGrid .codex-card[data-codex-id="cassini"]');
    await page.waitForTimeout(200);
    const probeTitle = await page.textContent('#codexDetail h3');
    assert.ok(probeTitle?.includes('卡西尼'), `Expected Cassini probe dossier, got ${probeTitle}`);
    await saveShot(page, '16b_codex_probe.png');
    await page.keyboard.press('Escape');
    await context.close();

    // =========================================================================
    // 2. MOBILE E2E (390 x 844, coarse pointer touch viewport)
    // =========================================================================
    const mobileContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      deviceScaleFactor: 2,
    });
    const mobilePage = await mobileContext.newPage();

    mobilePage.on('pageerror', (err) => pageErrors.push(`[mobile pageerror] ${err.message}`));
    mobilePage.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(`[mobile console.error] ${msg.text()}`);
      }
    });

    await mobilePage.goto(BASE_URL, { waitUntil: 'networkidle' });
    await mobilePage.waitForTimeout(1200);
    await checkNoHorizontalOverflow(mobilePage, 'mobile-title');
    await checkVisibleRectsInViewport(mobilePage, ['#titleStartBtn', '#titleMapBtn'], 'mobile-title');
    await saveShot(mobilePage, '17_mobile_title.png');

    // Launch Level 1 on mobile
    await mobilePage.click('#titleStartBtn');
    await mobilePage.waitForTimeout(900);
    await checkNoHorizontalOverflow(mobilePage, 'mobile-briefing');
    await mobilePage.click('#briefingLaunchBtn');
    await mobilePage.waitForTimeout(700);
    // Open mobile HUD & verify touch controls do NOT overlap bottom HUD gauges
    assert.ok(await mobilePage.isVisible('#hud'), 'Mobile HUD should be visible');
    await checkNoHorizontalOverflow(mobilePage, 'mobile-hud');
    await checkVisibleRectsInViewport(mobilePage, ['.hud-top-left', '.hud-top-right', '.hud-bottom-left'], 'mobile-hud');
    const mobileOverlap = await mobilePage.evaluate(() => {
      const hudBL = document.querySelector('.hud-bottom-left')?.getBoundingClientRect();
      const touchBtns = Array.from(document.querySelectorAll('#touchControls .touch-btn'))
        .map((el) => el.getBoundingClientRect())
        .filter((r) => r.width > 0 && r.height > 0);
      if (!hudBL || touchBtns.length === 0) return { overlap: false };
      for (const tb of touchBtns) {
        const hit = !(tb.right <= hudBL.left + 2 || tb.left >= hudBL.right - 2 || tb.bottom <= hudBL.top + 2 || tb.top >= hudBL.bottom - 2);
        if (hit) {
          return {
            overlap: true,
            hudBottom: Math.round(hudBL.bottom),
            touchTop: Math.round(tb.top),
          };
        }
      }
      return { overlap: false };
    });
    assert.equal(
      mobileOverlap.overlap,
      false,
      `Mobile #touchControls overlaps .hud-bottom-left (${JSON.stringify(mobileOverlap)})`
    );
    await saveShot(mobilePage, '18_mobile_hud.png');

    // Open Codex on mobile
    await mobilePage.click('#hudCodexBtn');
    await mobilePage.waitForTimeout(300);
    await checkNoHorizontalOverflow(mobilePage, 'mobile-codex');
    await saveShot(mobilePage, '19_mobile_codex.png');

    await mobileContext.close();
    console.log('✓ Mobile 390x844 layout, HUD, and Codex verified');

    // Assert zero runtime/console errors across desktop + mobile
    assert.equal(pageErrors.length, 0, `Uncaught pageerrors:\n${pageErrors.join('\n')}`);
    assert.equal(consoleErrors.length, 0, `Console errors:\n${consoleErrors.join('\n')}`);

    console.log('\n✅ ALL BROWSER E2E ASSERTIONS PASSED (0 pageerrors, 0 console.errors)');
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
    await stopChildProcess(server);
  }
}

run().catch((err) => {
  console.error('\n❌ BROWSER E2E FAILED:', err);
  process.exitCode = 1;
});
