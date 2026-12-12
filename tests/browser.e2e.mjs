import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium, devices, webkit } from 'playwright';
import { SAVE_KEY } from '../src/core/save.js';
import { LEVELS, getLevelById } from '../src/game/levels.js';
import { createGameSession } from '../src/game/gameSession.js';
import { pilotFirstMission } from './first-mission-pilot.mjs';
import { createCampaignPilot } from './campaign-pilot.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const PORT = Number(process.env.E2E_PORT || 4173);
const BASE_URL = `http://127.0.0.1:${PORT}/`;
const SCREENSHOT_DIR = process.env.SCREENSHOT_DIR
  ? path.resolve(process.env.SCREENSHOT_DIR)
  : null;

const ALL_31_CODEX_IDS = [
  'sun', 'mercury', 'venus', 'earth', 'mars', 'ceres', 'jupiter', 'saturn', 'uranus',
  'neptune', 'pluto', 'comet', 'moon', 'io', 'europa', 'ganymede', 'callisto',
  'enceladus', 'titan',
  'apollo11', 'bepicolombo', 'magellan', 'ingenuity', 'dawn', 'juno',
  'cassini', 'huygens', 'voyager2', 'voyager1', 'newhorizons', 'parker',
];

async function waitForServer(url, server, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (server.launchError) throw server.launchError;
    if (server.exitCode !== null || server.signalCode !== null) {
      throw new Error(`Vite preview exited before it was ready: ${server.exitCode ?? server.signalCode}`);
    }
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(1000) });
      if (res.ok) return;
    } catch {
      // Server not ready yet
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Preview server did not become ready at ${url} within ${timeoutMs}ms`);
}

function startVitePreview() {
  const viteBin = fileURLToPath(import.meta.resolve('vite/package.json'));
  assert.ok(fs.existsSync(DIST_DIR), `dist/ not found at ${DIST_DIR}. Run "npm run build" first.`);
  const server = spawn(process.execPath, [path.join(path.dirname(viteBin), 'bin', 'vite.js'),
    'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], {
    cwd: ROOT_DIR,
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  server.on('error', (error) => { server.launchError = error; });
  return server;
}

async function stopChildProcess(child) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        // The exit event may already be queued.
      }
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

async function openStageFromMap(page, levelId) {
  await page.click(`#mapLevelGrid .stage-card[data-level-id="${levelId}"]`);
  await page.waitForTimeout(1150);
  assert.ok(await page.isVisible('#briefingScreen'), `Stage ${levelId} briefing should be visible`);
}

async function returnToMapFromPlaying(page) {
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  await page.click('#pauseMapBtn');
  await page.waitForTimeout(300);
  assert.ok(await page.isVisible('#mapScreen'), 'Star Map should be visible after returning from pause');
}

const FLIGHT_KEYS = {
  thrust: 'KeyW', brake: 'KeyS', left: 'KeyA', right: 'KeyD', dash: 'ShiftLeft', scan: 'Space',
};

async function checkFirstMission(browser, pageErrors) {
  const context = await browser.newContext({ viewport: { width: 768, height: 520 } });
  try {
    const page = await context.newPage();
    page.on('pageerror', (error) => pageErrors.push(`[first mission] ${error.message}`));
    const epoch = Date.now();
    await page.clock.install({ time: epoch });
    await page.clock.pauseAt(epoch + 5000);
    await page.goto(BASE_URL, { waitUntil: 'load' });
    await page.clock.runFor(32);
    await page.locator('#titleSettingsBtn').dispatchEvent('click');
    await page.locator('[data-quality="standard"]').dispatchEvent('click');
    await page.locator('#settingsDialog [data-close-dialog]').dispatchEvent('click');
    await page.locator('#titleStartBtn').dispatchEvent('click');
    await page.keyboard.press('Enter');

    const mission = createGameSession(LEVELS[0]);
    mission.start();
    const segments = [];
    const frameMs = 16;
    let previousDash = false;
    for (let frame = 0; frame < 55_000 / frameMs && mission.state === 'playing'; frame++) {
      const input = pilotFirstMission(mission);
      const keys = Object.keys(FLIGHT_KEYS).filter((action) => input[action]).map((action) => FLIGHT_KEYS[action]);
      const previous = segments.at(-1);
      if (previous && keys.join() === previous.keys.join()) {
        previous.ms += frameMs;
      } else {
        segments.push({ keys, ms: frameMs });
      }
      mission.step(frameMs / 1000, { ...input, dash: input.dash && !previousDash });
      previousDash = input.dash;
    }
    assert.equal(mission.state, 'victory', 'Keyboard replay must complete the reference flight');

    let held = [];
    for (const { keys, ms } of segments) {
      for (const key of held) if (!keys.includes(key)) await page.keyboard.up(key);
      for (const key of keys) if (!held.includes(key)) await page.keyboard.down(key);
      held = keys;
      await page.clock.runFor(ms);
    }
    for (const key of held) await page.keyboard.up(key);
    assert.ok(await page.isVisible('#resultScreen'), 'Real browser flight reaches the results screen');
    assert.ok(await page.isVisible('#resultNextBtn'), 'Victory offers the next mission');
    const saved = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)), SAVE_KEY);
    assert.equal(saved.levels[LEVELS[0].saveId].completed, true);
    assert.ok(saved.unlockedCodex.includes('apollo11'));

    await page.locator('#resultMapBtn').focus();
    await page.keyboard.press('Enter');
    assert.ok(await page.isVisible('#mapScreen'), 'Enter on result Return opens the star map');
    await page.reload({ waitUntil: 'load' });
    await page.clock.runFor(32);
    await page.locator('#titleMapBtn').dispatchEvent('click');
    assert.equal(await page.locator('[data-level-id="2"]').isEnabled(), true, 'Next level remains unlocked after reload');
    assert.equal(await page.locator('[data-level-id="3"]').isDisabled(), true);
    console.log('✓ Fresh-save keyboard flight: victory, Apollo 11, next level and reload persistence');
  } finally {
    await context.close();
  }
}

async function checkSideMissions(browser, pageErrors) {
  const context = await browser.newContext({ viewport: { width: 768, height: 520 }, reducedMotion: 'reduce' });
  try {
    const page = await context.newPage();
    page.on('pageerror', (error) => pageErrors.push(`[side missions] ${error.message}`));
    const epoch = Date.now();
    await page.clock.install({ time: epoch });
    await page.clock.pauseAt(epoch + 1000);
    await page.goto(BASE_URL, { waitUntil: 'load' });
    await page.clock.runFor(32);

    async function openSideMissions() {
      await page.locator('#titleMapBtn').dispatchEvent('click');
      await page.locator('#mapChapterTabs [data-chapter="ex"]').dispatchEvent('click');
    }

    const card = (id) => page.locator(`#mapLevelGrid [data-level-id="${id}"]`);
    await openSideMissions();
    assert.equal(await page.locator('#mapLevelGrid .stage-card').count(), 4);
    for (const id of [13, 14, 15, 16]) assert.ok(await card(id).isDisabled());
    assert.match(await card(14).innerText(), /第 08 关/);
    assert.match(await card(16).innerText(), /第 07 关/);
    assert.match(await card(15).innerText(), /第 06 关/);

    await page.evaluate(({ key, levels }) => {
      const save = JSON.parse(localStorage.getItem(key) || '{}');
      save.levels = Object.fromEntries(levels.map((id) => [id, { completed: true, stars: 1 }]));
      localStorage.setItem(key, JSON.stringify(save));
    }, { key: SAVE_KEY, levels: ['jupiter', 'titan', 'saturn'] });
    await page.reload({ waitUntil: 'load' });
    await page.clock.runFor(32);
    await openSideMissions();
    assert.ok(await card(13).isDisabled(), 'Grand Tour still requires the whole campaign');

    await saveShot(page, '22_ex_starmap.png');

    for (const id of [14, 15, 16, 13]) {
      if (id === 13) {
        await page.evaluate(({ key, levels }) => {
          const save = JSON.parse(localStorage.getItem(key));
          for (const saveId of levels) save.levels[saveId] ??= { completed: true, stars: 1 };
          localStorage.setItem(key, JSON.stringify(save));
        }, { key: SAVE_KEY, levels: LEVELS.map((level) => level.saveId) });
        await page.reload({ waitUntil: 'load' });
        await page.clock.runFor(32);
        await openSideMissions();
      }
      assert.ok(await card(id).isEnabled(), `Stage ${id} unlocks from its main mission`);
      await card(id).focus();
      await page.keyboard.press('Enter');
      assert.ok(await page.isVisible('#briefingScreen'));
      await page.clock.runFor(336);
      await checkVisibleRectsInViewport(page, ['#briefingLaunchBtn', '#briefingBackBtn'], `briefing ${id}`);
      if (id === 16) {
        const fits = await page.locator('.briefing-content').evaluate(el => el.scrollHeight <= el.clientHeight + 1);
        assert.ok(fits, 'Hexagon briefing shows the full record row on short desktop screens');
      }
      await saveShot(page, `stage_${id}_briefing.png`);
      await page.keyboard.press('Enter');

      const level = getLevelById(id);
      const mission = createGameSession(level);
      const frameMs = 16;
      const pilot = createCampaignPilot(frameMs / 1000);
      const segments = [];
      mission.start();
      for (let frame = 0; frame < 2500 && mission.state === 'playing'; frame++) {
        const input = pilot(mission, frame);
        const keys = Object.keys(FLIGHT_KEYS).filter((action) => input[action]).map((action) => FLIGHT_KEYS[action]);
        const previous = segments.at(-1);
        if (previous && keys.join() === previous.keys.join()) previous.ms += frameMs;
        else segments.push({ keys, ms: frameMs });
        mission.step(frameMs / 1000, input);
      }
      assert.equal(mission.state, 'victory', `Reference route for stage ${id} completes`);

      let held = [];
      for (const { keys, ms } of segments) {
        for (const key of held) if (!keys.includes(key)) await page.keyboard.up(key);
        for (const key of keys) if (!held.includes(key)) await page.keyboard.down(key);
        held = keys;
        await page.clock.runFor(ms);
      }
      for (const key of held) await page.keyboard.up(key);
      assert.ok(await page.isVisible('#resultScreen'), `Browser flight reaches stage ${id} result`);
      if (id === 13) assert.equal(await page.locator('#resultSplits li').count(), 2);
      const record = await page.evaluate(({ key, id }) => JSON.parse(localStorage.getItem(key)).levels[id],
        { key: SAVE_KEY, id: level.saveId });
      assert.equal(record?.completed, true, `Stage ${id} victory is saved`);
      assert.ok(record.stars >= 1);
      await page.locator('#resultMapBtn').focus();
      await page.keyboard.press('Enter');
      assert.ok(await card(id).locator('.star-on').count() >= 1);
    }

    await page.reload({ waitUntil: 'load' });
    await page.clock.runFor(32);
    await openSideMissions();
    assert.match(await page.locator('[data-chapter="ex"]').innerText(), /4\/4/);
    for (const id of [13, 14, 15, 16]) assert.ok(await card(id).locator('.star-on').count() >= 1);
    console.log('✓ All 4 side missions: prerequisites, keyboard victories, splits and reload persistence');
  } finally {
    await context.close();
  }
}

async function checkMobileFlight(context, page) {
  const cdp = await context.newCDPSession(page);
  async function point(selector, id) {
    const bounds = await page.locator(selector).boundingBox();
    assert.ok(bounds, `Missing touch button ${selector}`);
    return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2, id };
  }
  const thrust = await point('#touchControls [data-key="KeyW"]', 1);
  const right = await point('#touchControls [data-key="KeyD"]', 2);
  const scan = await point('#touchControls [data-key="Space"]', 3);
  const dash = await point('#touchControls [data-key="ShiftLeft"]', 4);
  const sendTouch = (type, touchPoints = []) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  try {
    await sendTouch('touchStart', [thrust]);
    await page.waitForFunction(() => document.querySelector('#hudScanPrompt:not(.is-relic):not([hidden])'));
    await sendTouch('touchEnd');
    await page.touchscreen.tap(scan.x, scan.y);
    await page.waitForFunction(() => document.querySelector('#hudPhaseProgress')?.textContent === '1/2');

    const steeringButton = page.locator('#touchControls [data-key="KeyD"]');
    await steeringButton.evaluate((button) => {
      button.addEventListener('pointerdown', (event) => {
        button.dataset.testPointerId = event.pointerId;
      }, { once: true });
    });
    await sendTouch('touchStart', [thrust, right]);
    assert.equal(await page.locator('#touchControls .is-pressed').count(), 2, 'Two fingers hold flight controls simultaneously');
    await page.waitForFunction(() => parseFloat(document.querySelector('#hudSpeedVal').textContent) > 5);
    // CDP ends all touches together. Cancel one DOM pointer to verify the other stays pressed.
    await steeringButton.evaluate((button) => button.dispatchEvent(new PointerEvent('pointercancel', {
      pointerId: Number(button.dataset.testPointerId), pointerType: 'touch',
    })));
    assert.equal(await page.locator('#touchControls [data-key="KeyW"].is-pressed').count(), 1);
    assert.equal(await page.locator('#touchControls [data-key="KeyD"].is-pressed').count(), 0);
    await sendTouch('touchEnd');
    assert.equal(await page.locator('#touchControls .is-pressed').count(), 0);

    await page.touchscreen.tap(dash.x, dash.y);
    await page.waitForFunction(() => parseInt(document.querySelector('#hudEnergyVal').textContent, 10) < 100);
    console.log('✓ Mobile touch: required beacon scan, held thrust + steering, independent release and tap dash');
  } finally {
    await sendTouch('touchCancel').catch(() => {});
    await cdp.detach();
  }
}

async function checkLandscapeFlight(browser) {
  const context = await browser.newContext({
    viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true,
  });
  try {
    const page = await context.newPage();
    await page.goto(BASE_URL);
    await page.click('#titleStartBtn');
    await page.click('#briefingLaunchBtn');
    await page.hover('#touchControls [data-key="KeyW"]');
    await page.mouse.down();
    try {
      await page.waitForSelector('#hudScanPrompt:not([hidden])');
    } finally {
      await page.mouse.up();
    }
    const overlap = await page.evaluate(() => {
      const prompt = document.querySelector('#hudScanPrompt').getBoundingClientRect();
      return ['.hud-bottom-left', '#touchControls'].filter((selector) => {
        const r = document.querySelector(selector).getBoundingClientRect();
        return prompt.left < r.right && prompt.right > r.left && prompt.top < r.bottom && prompt.bottom > r.top;
      });
    });
    assert.deepEqual(overlap, [], 'Landscape scan prompt must not cover instruments or touch controls');
    await saveShot(page, '20_mobile_landscape.png');
    await page.keyboard.press('Escape');
    await checkVisibleRectsInViewport(page, ['#pauseResumeBtn', '#pauseRestartBtn', '#pauseMapBtn', '#pauseTitleBtn'], 'landscape-pause');
    assert.ok(!(await page.isVisible('#hud')), 'Paused flight hides its touch and flight instruments');
    const pauseScroll = await page.locator('.pause-card').evaluate((card) => ({
      x: card.scrollWidth - card.clientWidth, y: card.scrollHeight - card.clientHeight,
    }));
    assert.ok(pauseScroll.x <= 1 && pauseScroll.y <= 1, 'The landscape pause card fits without scrolling');
    await page.locator('#pauseTitleBtn').focus();
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'pauseResumeBtn');
    await page.keyboard.press('Shift+Tab');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'pauseTitleBtn');
    await saveShot(page, 'round2_pause_landscape.png');
    console.log('✓ Mobile 844x390 landscape: scan prompt clears instruments and touch controls');
  } finally {
    await context.close();
  }
}

async function checkOfflineFlight(browser, pageErrors, contextOptions) {
  const page = await browser.newPage(contextOptions);
  try {
    page.on('pageerror', (error) => pageErrors.push(`[offline] ${error.message}`));
    const externalRequests = [];
    page.on('request', (request) => {
      if (/^https?:/.test(request.url())) externalRequests.push(request.url());
    });
    await page.goto(pathToFileURL(path.join(ROOT_DIR, 'play.html')).href);
    await page.click('#titleSettingsBtn');
    await page.check('#setPlaytest');
    await page.click('#settingsDialog [data-close-dialog]');
    await page.click('#titleStartBtn');
    await page.click('#briefingLaunchBtn');
    await checkNoHorizontalOverflow(page, 'offline flight');
    await checkVisibleRectsInViewport(page, ['#hudPauseBtn', '.hud-bottom-left'], 'offline flight instruments');
    await page.keyboard.down('KeyW');
    try {
      await page.waitForSelector('#hudScanPrompt:not([hidden])');
    } finally {
      await page.keyboard.up('KeyW');
    }
    await page.keyboard.press('Space');
    await page.waitForFunction(() => document.querySelector('#hudPhaseProgress')?.textContent === '1/2');
    await page.keyboard.press('KeyP');
    assert.ok(await page.isVisible('#pauseScreen'), 'Offline mission can scan and pause');
    await page.click('#pauseSettingsBtn');
    const pendingDownload = page.waitForEvent('download');
    await page.click('#exportPlaytest');
    const download = await pendingDownload;
    assert.equal(download.suggestedFilename(), 'solaris-playtest.json');
    const report = JSON.parse(await fs.promises.readFile(await download.path(), 'utf8'));
    assert.equal(report.attempts.length, 1);
    const [attempt] = report.attempts;
    assert.equal(attempt.levelId, 1);
    assert.equal(attempt.outcome, 'in-progress');
    assert.ok(report.pageFirstRenderMs > 0);
    assert.ok(attempt.firstFlightRenderMs >= 0 && attempt.elapsedSec > 0);
    assert.ok(attempt.frames.some(({ samples, p95Ms }) => samples > 0 && p95Ms > 0));
    assert.deepEqual(externalRequests, [], 'Offline play makes no HTTP requests');
    console.log('✓ Offline file:// launch, required beacon scan, pause, local playtest export and zero HTTP requests');
  } finally {
    await page.close();
  }
}

async function checkMigratedSaveAndRenderer(browser, pageErrors) {
  const context = await browser.newContext({ viewport: { width: 768, height: 520 }, deviceScaleFactor: 2 });
  try {
    const page = await context.newPage();
    page.on('pageerror', (error) => pageErrors.push(`[migration/renderer] ${error.message}`));
    await page.addInitScript(() => {
      localStorage.setItem('solaris-odyssey-save-v1', JSON.stringify({
        levels: { 2: { completed: true, stars: 3, bestTimeSec: 37, probeFound: true } },
        unlockedCodex: ['venus', 'magellan', 'apollo11'],
        settings: { sound: false, unlockAll: true },
      }));
      window.liveFramebuffers = 0;
      for (const name of ['createFramebuffer', 'deleteFramebuffer']) {
        const original = WebGL2RenderingContext.prototype[name];
        WebGL2RenderingContext.prototype[name] = function (...args) {
          const result = original.apply(this, args);
          if (name === 'createFramebuffer' && result) window.liveFramebuffers++;
          if (name === 'deleteFramebuffer' && args[0]) window.liveFramebuffers--;
          return result;
        };
      }
    });
    await page.goto(BASE_URL);
    assert.match(await page.locator('#titleProbeCount').innerText(), /2 \/ 12/);
    await page.click('#titleMapBtn');
    assert.equal(await page.locator('[data-level-id="1"] .relic-badge.is-found').count(), 1);
    assert.equal(await page.locator('[data-level-id="2"] .relic-badge.is-found').count(), 0);
    assert.match(await page.locator('[data-level-id="3"]').innerText(), /00:37/);
    await page.click('#mapSettingsBtn');
    const standardCounts = [];
    for (const quality of ['standard', 'high', 'standard', 'high', 'standard']) {
      await page.click(`[data-quality="${quality}"]`);
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const { width, height, framebufferCount } = await page.evaluate(() => {
        const canvas = document.querySelector('#stage');
        return { width: canvas.width, height: canvas.height, framebufferCount: window.liveFramebuffers };
      });
      if (quality === 'standard') {
        assert.ok(width >= 384 && width <= 768, `Performance mode should keep the backing width within budget, got ${width}`);
        standardCounts.push(framebufferCount);
      } else {
        assert.ok(width > 768 && width <= 1536, 'High quality still supersamples this viewport');
        assert.ok(width * height <= 1440 * 810, 'High quality caps the live buffer on a high-DPI display');
      }
    }
    assert.ok(standardCounts.every((count) => count === standardCounts[0]), `Framebuffer count grew: ${standardCounts}`);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.waitForFunction(() => document.body.classList.contains('reduced-motion'));
    console.log(`✓ Legacy save, discovered probe without victory, system motion preference and framebuffer cleanup (${standardCounts.join(' → ')})`);
  } finally {
    await context.close();
  }
}

async function run() {
  if (process.argv.includes('--webkit-offline')) {
    const browser = await webkit.launch({ headless: true });
    const pageErrors = [];
    try {
      await checkOfflineFlight(browser, pageErrors, devices['iPhone 13']);
      assert.deepEqual(pageErrors, [], 'WebKit offline flight has no page errors');
    } finally {
      await browser.close();
    }
    return;
  }
  const server = startVitePreview();
  let browser = null;

  const pageErrors = [];
  const consoleErrors = [];

  try {
    await waitForServer(BASE_URL, server);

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

    if (process.env.E2E_BROWSER_CHANNEL) launchOpts.channel = process.env.E2E_BROWSER_CHANNEL;
    else if (!fs.existsSync(chromium.executablePath())) launchOpts.channel = 'chrome';

    browser = await chromium.launch(launchOpts);
    if (process.argv.includes('--side-missions')) {
      await checkSideMissions(browser, pageErrors);
      assert.deepEqual(pageErrors, [], 'Side missions have no page errors');
      return;
    }

    // =========================================================================
    // 1. DESKTOP E2E (1280 x 800) — 12 Stages, 3 Chapters, 31 Codex Entries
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
    await page.waitForTimeout(1200);

    // 1a. Title Screen & WebGL Verification
    assert.ok(await page.isVisible('#titleScreen'), 'Title screen should be visible on load');
    assert.ok((await page.textContent('#titleStarCount'))?.includes('/ 36'), 'Title star total should be / 36');
    assert.ok((await page.textContent('#titleProbeCount'))?.includes('/ 12'), 'Title probe total should be / 12');
    assert.equal((await page.textContent('#titleCodexBadge'))?.trim(), '0/31', 'Title codex badge should be 0/31');
    const canvasInfo = await checkCanvasNonBlank(page);
    await checkNoHorizontalOverflow(page, 'desktop-title');
    await checkVisibleRectsInViewport(page, ['.title-hero', '#titleStartBtn', '.title-telemetry-bar'], 'desktop-title');
    await saveShot(page, '01_title.png');
    console.log(`✓ Desktop Title loaded (canvas ${canvasInfo.width}x${canvasInfo.height}, 3D region ${canvasInfo.samplePngBytes} B, 36★/12◆/31 Codex)`);

    // 1b. Star Map Level Select (12 Stages, 3 Chapter Tabs, Live Hover Preview)
    await page.click('#titleMapBtn');
    await page.waitForTimeout(450);
    assert.ok(await page.isVisible('#mapScreen'), 'Star Map screen should be visible');
    const cardStats = await page.evaluate(() => {
      const cards = Array.from(document.querySelectorAll('#mapLevelGrid .stage-card'));
      return {
        total: cards.length,
        unlocked: cards.filter((c) => !c.disabled).length,
      };
    });
    assert.equal(cardStats.total, 4, 'Star Map defaults to the next mission’s chapter');
    assert.equal(cardStats.unlocked, 1, 'Only Stage 1 should be unlocked initially');
    assert.equal(await page.locator('#mapChapterTabs [data-chapter="1"]').getAttribute('aria-selected'), 'true');
    await page.locator('#mapChapterTabs [data-chapter="1"]').focus();
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.locator('#mapChapterTabs [data-chapter="2"]').getAttribute('aria-selected'), 'true');
    assert.match(await page.locator('#mapPreviewNote').innerText(), /05/);

    await page.click('#mapHangarBtn');
    assert.ok(await page.isVisible('#hangarPreviewCanvas'));
    const lockedCassini = page.locator('#hangarSkinGrid [data-skin-id="cassini"]');
    await lockedCassini.click();
    assert.match(await page.locator('#hangarPreviewName').innerText(), /CASSINI/);
    assert.equal(await lockedCassini.getAttribute('aria-checked'), 'false');
    assert.equal(await page.evaluate((key) => JSON.parse(localStorage.getItem(key) || '{}').hangar?.skin ?? 'solaris', SAVE_KEY), 'solaris');
    await page.click('#hangarDialog [data-close-dialog]');

    // Test Chapter 1, 2, 3 filters
    for (const ch of ['1', '2', '3']) {
      await page.click(`#mapChapterTabs [data-chapter="${ch}"]`);
      await page.waitForTimeout(120);
      const count = await page.locator('#mapLevelGrid .stage-card').count();
      assert.equal(count, 4, `Chapter ${ch} should show 4 stages, got ${count}`);
    }
    await page.click('#mapChapterTabs [data-chapter="all"]');
    await page.waitForTimeout(200);
    assert.equal(await page.locator('#mapLevelGrid .stage-card').count(), 12, 'The all-chapters view still includes all 12 main stages');

    // Hover Stage 01 to verify live 3D preview callback & status text
    await page.hover('#mapLevelGrid .stage-card[data-level-id="1"]');
    await page.waitForTimeout(450);
    const previewText = await page.textContent('#mapPreviewNote');
    assert.ok(previewText?.includes('01'), `Expected live 3D preview note for Stage 01, got ${previewText}`);
    await checkNoHorizontalOverflow(page, 'desktop-starmap');
    await saveShot(page, '02_starmap_12.png');
    console.log('✓ 12-Stage Star Map verified (all 3 chapter tabs, 4 cards/chapter, live 3D hover preview)');

    // 1c. Stage 01 Earth-Moon Launch -> Controls, Engine Ribbon Trails, Compass, Braking, Tactical View
    await openStageFromMap(page, 1);
    await page.locator('#briefingBackBtn').focus();
    await page.keyboard.press('Enter');
    assert.ok(await page.isVisible('#mapScreen'), 'Enter activates the focused Return button');
    await openStageFromMap(page, 1);
    await checkVisibleRectsInViewport(page, ['.briefing-card', '#briefingLaunchBtn'], 'desktop-briefing-l1');
    await page.keyboard.press('Space');
    await page.waitForTimeout(450);
    assert.ok(!(await page.isVisible('#briefingScreen')), 'Briefing should hide after Space launch');
    assert.ok(await page.isVisible('#hud'), 'HUD should be visible after launch');
    await checkVisibleRectsInViewport(page, ['.hud-top-left', '.hud-top-right', '.hud-bottom-left'], 'desktop-hud-l1');

    const t0 = await page.textContent('#hudTimer');
    await page.keyboard.down('KeyW');
    await page.keyboard.down('KeyD');
    await page.waitForTimeout(850);
    await page.keyboard.up('KeyD');
    const readSpeed = () => parseFloat(document.querySelector('#hudSpeedVal').textContent);
    const thrustSpeed = await page.waitForFunction(() => {
      const speed = parseFloat(document.querySelector('#hudSpeedVal').textContent);
      return speed > 5 ? speed : false;
    });
    const speedWhileThrusting = await thrustSpeed.jsonValue();
    await page.keyboard.up('KeyW');

    await page.keyboard.press('ShiftLeft');
    const dashEnergy = await page.waitForFunction(() => {
      const energy = parseInt(document.querySelector('#hudEnergyVal').textContent, 10);
      return energy < 100 ? energy : false;
    });
    const energyAfterDash = await dashEnergy.jsonValue();

    await page.keyboard.press('Space');
    await page.waitForTimeout(140);
    await saveShot(page, '03_earth_moon_chase.png');

    await page.keyboard.down('KeyS');
    await page.waitForFunction((beforeBrake) => (
      parseFloat(document.querySelector('#hudSpeedVal').textContent) < beforeBrake
    ), speedWhileThrusting);
    const speedAfterBrake = await page.evaluate(readSpeed);
    await page.keyboard.up('KeyS');

    const t1 = await page.textContent('#hudTimer');
    assert.notEqual(t0, t1, 'HUD timer should advance during gameplay');

    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'hudViewBtn', 'Tab reaches flight toolbar');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('#hudViewLabel')?.textContent.trim() === '战术');
    await saveShot(page, '04_earth_moon_tactical.png');
    await page.keyboard.press('KeyV');
    await page.waitForFunction(() => document.querySelector('#hudViewLabel')?.textContent.trim() === '追踪');
    console.log(`✓ Stage 01 controls verified (thrust=${speedWhileThrusting}, brake=${speedAfterBrake}, energy=${energyAfterDash}%)`);

    // 1d. Pause -> Settings (Unlock All 12) -> Codex (0/31 locked, 19 bodies + 12 probes)
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
    assert.ok(await page.isVisible('#pauseScreen'), 'Pause modal should open on Escape');

    await page.click('#pauseSettingsBtn');
    await page.waitForTimeout(200);
    await page.click('#setUnlockAll');
    await page.waitForTimeout(150);
    await page.click('#settingsDialog [data-close-dialog]');
    await page.waitForTimeout(150);

    await page.click('#pauseCodexBtn');
    await page.waitForTimeout(250);
    const unlockedDuringFlight = await page.evaluate(
      (key) => JSON.parse(localStorage.getItem(key)).unlockedCodex.length, SAVE_KEY
    );
    assert.match(await page.locator('#codexCountText').innerText(), new RegExp(`${unlockedDuringFlight} / 31`));
    await page.click('[data-codex-tab="body"]');
    await page.waitForTimeout(100);
    assert.equal(await page.locator('#codexGrid .codex-card').count(), 19, 'Body tab should list 19 bodies');
    await page.click('[data-codex-tab="probe"]');
    await page.waitForTimeout(100);
    assert.equal(await page.locator('#codexGrid .codex-card').count(), 12, 'Probe tab should list 12 probes');
    await page.click('[data-codex-tab="all"]');
    await page.keyboard.press('KeyC');
    await page.waitForTimeout(200);
    console.log('✓ Settings (Unlock All) and 31-entry Codex tabs (19 bodies + 12 probes) verified');

    // 1e. Return to Star Map -> verify all 12 unlocked + ArrowRight keyboard nav
    await page.click('#pauseMapBtn');
    await page.waitForTimeout(350);
    const unlockedCount = await page.evaluate(
      () => Array.from(document.querySelectorAll('#mapLevelGrid .stage-card')).filter((c) => !c.disabled).length
    );
    assert.equal(unlockedCount, 12, 'All 12 stages should be unlocked after toggling Unlock All');

    // Keyboard arrow nav test on unlocked Star Map cards
    await page.focus('#mapLevelGrid .stage-card[data-level-id="1"]');
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(200);
    const focusedStageId = await page.evaluate(() => document.activeElement?.dataset?.levelId || null);
    assert.equal(focusedStageId, '2', `ArrowRight on Stage 1 card should focus Stage 2, got ${focusedStageId}`);

    // Test Photo / Wallpaper mode from Star Map (H key)
    await page.keyboard.press('KeyH');
    await page.waitForTimeout(300);
    assert.ok(await page.isVisible('#photoScreen'), 'Photo mode should open via H');
    assert.ok(await page.locator('[data-photo-speed="0"]').evaluate((button) => button.classList.contains('active')));
    const photoSample = { x: 460, y: 220, width: 320, height: 200 };
    const beforeOrbit = await page.screenshot({ clip: photoSample });
    await page.mouse.move(520, 260);
    await page.mouse.down();
    await page.mouse.move(720, 310, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(200);
    assert.ok(!beforeOrbit.equals(await page.screenshot({ clip: photoSample })), 'Camera orbits while scene time is frozen');

    await page.click('#photoSoloBtn');
    assert.equal(await page.getAttribute('#photoSoloBtn', 'aria-pressed'), 'true');
    for (const position of ['right', 'bottom', 'center']) {
      await page.selectOption('#photoPlacement', position);
      assert.equal(await page.inputValue('#photoPlacement'), position);
    }
    await page.click('#photoHideUiBtn');
    assert.equal(await page.isVisible('#photoToolbar'), false);
    await page.mouse.click(620, 340);
    assert.equal(await page.isVisible('#photoToolbar'), true);
    await page.click('[data-photo-speed="1"]');
    await page.waitForTimeout(180);
    await page.click('[data-photo-speed="0"]');
    await page.click('#photoCinemaBtn');
    assert.ok(await page.isVisible('#photoFrame'), 'Cinema framing should toggle on');
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.click('#photoSaveBtn'),
    ]);
    const png = fs.readFileSync(await download.path());
    assert.equal(png.toString('ascii', 1, 4), 'PNG');
    assert.ok(await page.locator('#stage').evaluate((canvas) => canvas.width < 1280), 'Performance mode uses a smaller live buffer');
    assert.equal(png.readUInt32BE(16), 3840);
    assert.equal(png.readUInt32BE(20), Math.round(3840 / 2.39));
    assert.equal(await page.locator('#photoExportSize').innerText(), '3840 × 1607');
    await saveShot(page, '20_photo_mode.png');

    await page.click('[data-photo-aspect="0.5625"]');
    await page.selectOption('#photoPlacement', 'top');
    assert.equal(await page.locator('#photoExportSize').innerText(), '2160 × 3840');
    const [portraitDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.click('#photoSaveBtn'),
    ]);
    const portrait = fs.readFileSync(await portraitDownload.path());
    assert.equal(portrait.readUInt32BE(16), 2160);
    assert.equal(portrait.readUInt32BE(20), 3840);

    await page.focus('#photoFovInput');
    await page.keyboard.press('KeyH');
    await page.waitForTimeout(250);
    assert.ok(await page.isVisible('#mapScreen'), 'Exiting Photo mode returns to Star Map');

    // Test Hangar dialog from Star Map
    await page.click('#mapHangarBtn');
    await page.waitForTimeout(250);
    assert.equal(await page.locator('#hangarSkinGrid .hangar-card').count(), 4, 'Hangar shows 4 skins');
    assert.equal(await page.locator('#hangarModuleGrid .hangar-card').count(), 4, 'Hangar shows 4 modules');
    await page.click('#hangarSkinGrid .hangar-card[data-skin-id="cassini"]');
    const preview = page.locator('#hangarPreviewCanvas');
    const beforeRotation = await preview.screenshot();
    await page.click('#hangarRotateRight');
    assert.ok(!beforeRotation.equals(await preview.screenshot()), 'The preview can rotate on demand');
    assert.equal(await page.locator('[data-skin-id="cassini"]').getAttribute('aria-checked'), 'true');
    await saveShot(page, 'round2_hangar.png');
    await page.click('#hangarDialog [data-close-dialog]');
    await page.waitForTimeout(200);

    // 1f. Visual Showcase Audit of Round 2 New & Iconic Stages
    // Stage 02: Mercury Scorching Orbit (NEW)
    await openStageFromMap(page, 2);
    await saveShot(page, '05_mercury_briefing.png');
    await page.keyboard.press('Space');
    await page.waitForTimeout(550);
    await holdKey(page, 'KeyW', 650);
    await page.waitForTimeout(250);
    await saveShot(page, '06_mercury_gameplay.png');
    await returnToMapFromPlaying(page);

    // Stage 06: Jupiter Gravity Slingshot
    await openStageFromMap(page, 6);
    await saveShot(page, '07_jupiter_briefing.png');
    await page.click('#briefingBackBtn');
    await page.waitForTimeout(250);

    // Stage 07: Saturn Ring Waltz (Rings + Shadow + Enceladus)
    await openStageFromMap(page, 7);
    await saveShot(page, '08_saturn_briefing.png');
    await page.click('#briefingBackBtn');
    await page.waitForTimeout(250);

    // Stage 08: Titan Haze Descent (NEW — Titan foreground + Saturn rings behind!)
    await openStageFromMap(page, 8);
    await saveShot(page, '09_titan_briefing.png');
    await page.keyboard.press('Space');
    await page.waitForTimeout(550);
    await holdKey(page, 'KeyW', 650);
    await page.waitForTimeout(250);
    await saveShot(page, '10_titan_gameplay.png');
    await returnToMapFromPlaying(page);

    // Stage 09: Uranus Tilted Ring Labyrinth (NEW — 98 deg tilt ring)
    await openStageFromMap(page, 9);
    await saveShot(page, '11_uranus_briefing.png');
    await page.click('#briefingBackBtn');
    await page.waitForTimeout(250);

    // Stage 11: Pluto Heart Frontier (NEW — Tombaugh Regio heart + Kuiper Belt)
    await openStageFromMap(page, 11);
    await saveShot(page, '12_pluto_briefing.png');
    await page.keyboard.press('Space');
    await page.waitForTimeout(550);
    await holdKey(page, 'KeyW', 650);
    await page.waitForTimeout(250);
    await saveShot(page, '13_pluto_gameplay.png');
    await returnToMapFromPlaying(page);

    // Stage 12: Halley's Comet & Parker Solar Finale
    await openStageFromMap(page, 12);
    await page.keyboard.press('Space');
    await page.waitForTimeout(550);
    await holdKey(page, 'KeyW', 650);
    await page.waitForTimeout(250);
    await saveShot(page, '14_comet_gameplay.png');
    console.log('✓ Visual audit stages captured: Mercury (02), Jupiter (06), Saturn (07), Titan (08), Uranus (09), Pluto (11), Comet (12)');

    // 1g. Full 31/31 Codex Completion Badge + Titan & Huygens Dossiers + Observatory
    await page.evaluate(({ key, allIds, levelKeys }) => {
      const raw = JSON.parse(localStorage.getItem(key) || '{}');
      raw.unlockedCodex = allIds;
      raw.levels = raw.levels || {};
      for (const levelKey of levelKeys) {
        raw.levels[levelKey] = { completed: true, stars: 3, bestTimeSec: 52.4, bestScore: 3980 };
      }
      localStorage.setItem(key, JSON.stringify(raw));
    }, { key: SAVE_KEY, allIds: ALL_31_CODEX_IDS, levelKeys: LEVELS.map((level) => level.saveId) });
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForTimeout(700);
    await page.locator('#titleSettingsBtn').click();
    const prior = await page.evaluate((key) => localStorage.getItem(key), SAVE_KEY);
    await page.locator('#importSaveInput').setInputFiles({
      name: 'unrelated.json',
      mimeType: 'application/json',
      buffer: Buffer.from('{"weather":"sunny"}'),
    });
    await page.waitForFunction(() => document.querySelector('#toast')?.textContent.includes('存档格式无效'));
    assert.equal(await page.evaluate((key) => localStorage.getItem(key), SAVE_KEY), prior);
    await page.locator('#settingsDialog [data-close-dialog]').click();

    await page.click('#titleCodexBtn');
    await page.waitForTimeout(300);
    assert.ok(await page.isVisible('#codexCompleteBadge'), '31/31 Codex completion badge should be visible');
    assert.ok((await page.textContent('#codexCountText'))?.includes('31 / 31'), 'Codex should show 31 / 31');
    await page.click('#codexGrid .codex-card[data-codex-id="titan"]');
    await page.waitForTimeout(200);
    assert.ok((await page.textContent('#codexDetail h3'))?.includes('泰坦'), 'Titan dossier should render');
    await saveShot(page, '15_codex_titan_31.png');

    await page.click('#codexGrid .codex-card[data-codex-id="huygens"]');
    await page.waitForTimeout(200);
    assert.ok((await page.textContent('#codexDetail h3'))?.includes('惠更斯'), 'Huygens probe dossier should render');
    await saveShot(page, '16_codex_huygens.png');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);

    // Observatory Free Roam test (19 bodies)
    await page.click('#titleObservatoryBtn');
    await page.waitForTimeout(450);
    assert.ok(await page.isVisible('#observatoryScreen'), 'Observatory should open');
    assert.equal(await page.locator('#observatoryBodyStrip .obs-body-chip').count(), 19, 'Observatory strip shows 19 bodies');
    await page.click('#observatoryBodyStrip [data-body-id="saturn"]');
    await page.click('#obsPhotoBtn');
    assert.equal(await page.getAttribute('#photoSoloBtn', 'aria-pressed'), 'false');
    await page.click('[data-photo-aspect="0"]');
    await page.selectOption('#photoPlacement', 'center');
    await page.click('#photoSoloBtn');
    await page.waitForTimeout(120);
    await saveShot(page, '23_saturn_portrait.png');
    await page.click('#photoExitBtn');
    await page.click('[data-obs-filter="moon"]');
    assert.equal(await page.locator('#observatoryBodyStrip .obs-body-chip:visible').count(), 7);
    await page.click('#observatoryBodyStrip [data-body-id="europa"]');
    assert.equal(await page.locator('#observatoryBodyStrip [data-body-id="europa"]').getAttribute('aria-pressed'), 'true');
    await page.click('[data-obs-filter="primary"]');
    assert.equal(await page.locator('#observatoryBodyStrip .obs-body-chip:visible').count(), 12);
    await page.click('#observatoryBodyStrip .obs-body-chip[data-body-id="ceres"]');
    await page.waitForTimeout(250);
    assert.ok((await page.textContent('#obsBodyTitle'))?.includes('谷神星'), 'Observatory switches to Ceres');
    await saveShot(page, '21_observatory_ceres.png');
    await page.click('#obsBackBtn');
    await page.waitForTimeout(200);
    await context.close();
    console.log('✓ 31/31 Codex completion badge, Titan/Huygens dossiers, Hangar, Photo Mode & Observatory verified');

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

    mobilePage.setDefaultTimeout(12000);
    await mobilePage.goto(BASE_URL, { waitUntil: 'networkidle' });
    await mobilePage.waitForTimeout(1000);
    await checkNoHorizontalOverflow(mobilePage, 'mobile-title');

    // Mobile 12-stage Star Map + Chapter Tabs
    await mobilePage.click('#titleMapBtn');
    await mobilePage.waitForTimeout(450);
    await checkNoHorizontalOverflow(mobilePage, 'mobile-starmap');
    await saveShot(mobilePage, '17_mobile_starmap.png');

    await mobilePage.click('#mapHangarBtn');
    const mobileHangar = await mobilePage.locator('.hangar-body').evaluate((body) => ({
      previewBottom: body.querySelector('.hangar-preview').getBoundingClientRect().bottom,
      optionsTop: body.querySelector('.hangar-options').getBoundingClientRect().top,
      overflow: body.scrollWidth - body.clientWidth,
    }));
    assert.ok(mobileHangar.previewBottom <= mobileHangar.optionsTop, 'Mobile preview and loadout controls must not overlap');
    assert.ok(mobileHangar.overflow <= 1, 'Mobile hangar must fit the width');
    await saveShot(mobilePage, 'round2_hangar_mobile.png');
    await mobilePage.click('#hangarDialog [data-close-dialog]');

    // Launch Stage 01 on mobile & check zero overlap across HUD, touch pad, and scan prompt
    await mobilePage.click('#mapLevelGrid .stage-card[data-level-id="1"]');
    await mobilePage.waitForTimeout(750);
    await checkNoHorizontalOverflow(mobilePage, 'mobile-briefing');
    await mobilePage.click('#briefingLaunchBtn');
    await mobilePage.waitForTimeout(700);
    assert.ok(await mobilePage.isVisible('#hud'), 'Mobile HUD should be visible');
    await checkNoHorizontalOverflow(mobilePage, 'mobile-hud');
    await checkVisibleRectsInViewport(mobilePage, ['.hud-top-left', '.hud-top-right', '.hud-bottom-left'], 'mobile-hud');

    const mobileOverlap = await mobilePage.evaluate(() => {
      const hudBL = document.querySelector('.hud-bottom-left')?.getBoundingClientRect();
      const scanPrompt = document.getElementById('hudScanPrompt');
      const scanRect = scanPrompt && !scanPrompt.hidden ? scanPrompt.getBoundingClientRect() : null;
      const touchBtns = Array.from(document.querySelectorAll('#touchControls .touch-btn'))
        .map((el) => el.getBoundingClientRect())
        .filter((r) => r.width > 0 && r.height > 0);
      const hits = (a, b) => !(a.right <= b.left + 2 || a.left >= b.right - 2 || a.bottom <= b.top + 2 || a.top >= b.bottom - 2);
      if (hudBL) {
        for (const tb of touchBtns) {
          if (hits(tb, hudBL)) return { overlap: 'touch-vs-hudBL', hudBottom: Math.round(hudBL.bottom), touchTop: Math.round(tb.top) };
        }
        if (scanRect && hits(scanRect, hudBL)) {
          return { overlap: 'scanPrompt-vs-hudBL', scanBottom: Math.round(scanRect.bottom), hudTop: Math.round(hudBL.top) };
        }
      }
      return { overlap: false };
    });
    assert.equal(mobileOverlap.overlap, false, `Mobile HUD overlap detected: ${JSON.stringify(mobileOverlap)}`);
    await saveShot(mobilePage, '18_mobile_hud.png');
    await checkMobileFlight(mobileContext, mobilePage);

    await mobilePage.click('#hudCodexBtn');
    await mobilePage.waitForTimeout(300);
    await checkNoHorizontalOverflow(mobilePage, 'mobile-codex');
    await saveShot(mobilePage, '19_mobile_codex.png');

    await mobileContext.close();
    console.log('✓ Mobile 390x844 Star Map, HUD (0 overlaps), and 31-entry Codex verified');

    await checkFirstMission(browser, pageErrors);
    await checkSideMissions(browser, pageErrors);
    await checkMigratedSaveAndRenderer(browser, pageErrors);
    await checkLandscapeFlight(browser);
    await checkOfflineFlight(browser, pageErrors);

    assert.equal(pageErrors.length, 0, `Uncaught pageerrors:\n${pageErrors.join('\n')}`);
    assert.equal(consoleErrors.length, 0, `Console errors:\n${consoleErrors.join('\n')}`);

    console.log('\n✅ Browser E2E passed (0 page errors, 0 console errors)');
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
