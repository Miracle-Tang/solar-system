const assert = require("node:assert/strict");
const { test } = require("node:test");
const { resolve } = require("node:path");
const { pathToFileURL } = require("node:url");
const { chromium } = require("playwright");

const index = pathToFileURL(resolve(__dirname, "../index.html"));
const time = Date.UTC(2032, 5, 14);
index.hash = new URLSearchParams({ scene:"1", target:"overview", t:time, view:"top", z:.6 });

test("local page supports simulation, dossiers, tours, sharing and touch layouts", async () => {
  const channel = process.env.SOLARIS_CHROME_CHANNEL;
  const browser = await chromium.launch(channel ? { channel } : {});
  const errors = [];
  try {
    const desktop = await open({ viewport:{ width:1280, height:800 } });
    const button = name => desktop.getByRole("button", { name, exact:true });
    const archive = name => desktop.waitForFunction(text => {
      const card = document.getElementById("card");
      return !card.hidden && document.getElementById("cName").textContent === text;
    }, name);
    await desktop.locator("#date").click();
    await desktop.locator("#dateInput").fill("2034-06-15");
    assert.equal(await desktop.locator("#date").textContent(), "2034-06-15");
    const snapshot = () => desktop.locator("#stage").evaluate(canvas => canvas.toDataURL());
    const before = await snapshot();
    await button("前进十年").click();
    assert.equal(await desktop.locator("#date").textContent(), "2044-06-15");
    await desktop.waitForFunction(image => document.querySelector("canvas").toDataURL() !== image, before);
    await desktop.locator("#timeRange").press("ArrowLeft");
    assert.equal(await desktop.locator("#date").textContent(), "2044-06-14");
    await desktop.locator("#date").click();

    await button("木星").click();
    await archive("木星");
    await desktop.keyboard.press("Escape");
    // 演示旧版退出档案的定时器与新目标竞争。
    await button("太阳").click();
    await desktop.waitForTimeout(400);
    await archive("太阳");
    await button("木星").click();
    await button("欧罗巴").click();
    await archive("欧罗巴");
    await button("返回木星").click();
    await archive("木星");

    await button("操作说明").focus();
    await desktop.keyboard.press("Space");
    assert.equal(await desktop.locator("#help").evaluate(dialog => dialog.open), true);
    await desktop.keyboard.press("Escape");
    assert.equal(await desktop.locator("#hintBtn").evaluate(el => document.activeElement === el), true);

    await button("对比").click();
    await desktop.locator("#compareB").selectOption("moon");
    assert.match(await desktop.locator("#compareRows").innerText(), /3,475 km/);
    await button("交换两侧").click();
    assert.equal(await desktop.locator("#compareNameA").textContent(), "月球");
    await desktop.keyboard.press("Escape");

    await button("导览").click();
    await button("地球与月球").click();
    await button("下一步").click();
    assert.match(await desktop.locator("#tourTitle").textContent(), /月球/);
    await desktop.keyboard.press("Escape");
    await archive("月球");
    await button("2.5D 斜视角").click();
    await button("分享").click();
    const shared = await desktop.locator("#shareUrl").inputValue();
    const guest = await open({ viewport:{ width:1200, height:720 } }, shared);
    assert.equal(await guest.locator("#cName").textContent(), "月球");
    assert.equal(await guest.locator("#date").textContent(), "2044-06-14");
    assert.equal(await guest.locator("#tiltBtn").getAttribute("aria-pressed"), "true");
    assert.equal(await guest.locator("#playBtn").getAttribute("aria-label"), "继续播放");

    for (const [width, height] of [[320, 568], [667, 375]]) {
      const phone = await open({ viewport:{ width, height }, deviceScaleFactor:2, isMobile:true, hasTouch:true });
      await phone.getByRole("button", { name:"木星", exact:true }).tap();
      const card = await phone.locator("#card").boundingBox();
      assert.ok(card && card.y >= 0 && card.y + card.height <= height);
      await phone.getByRole("button", { name:"欧罗巴", exact:true }).tap();
      await phone.getByRole("button", { name:"返回木星", exact:true }).tap();
      assert.equal(await phone.locator("#cName").textContent(), "木星");
      await phone.getByRole("button", { name:"操作说明", exact:true }).tap();
      await phone.getByRole("button", { name:"关闭操作说明", exact:true }).tap();
      assert.equal(await phone.locator("#help").evaluate(dialog => dialog.open), false);
      await phone.close();
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }

  async function open(options, url = index.href) {
    const page = await browser.newPage({ ...options, reducedMotion:"reduce" });
    page.setDefaultTimeout(5000);
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(url);
    await page.waitForFunction(() => /^\d{4}-\d{2}-\d{2}$/.test(document.getElementById("date").textContent));
    return page;
  }
});
