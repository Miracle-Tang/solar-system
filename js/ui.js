(() => {
"use strict";

const { catalog, time } = Solaris;
const { byId, moons, primary, tours } = catalog;

function fields(body) {
  return [
    ["类型", body.type], ["直径", body.dia], ["公转周期", body.per], ["自转周期", body.spin],
    ["距太阳", body.dist], ["绕行天体", body.parent?.name],
    ["平均轨道半径", body.orbitKm && `${body.orbitKm.toLocaleString("zh-CN")} km`], ["已知卫星", body.mcnt],
  ];
}

const $ = id => document.getElementById(id);

function button(text, handler) {
  const element = document.createElement("button");
  element.type = "button";
  element.textContent = text;
  element.addEventListener("click", handler);
  return element;
}

function createUI(actions) {
  const navButtons = new Map();
  const allBodies = [...primary, ...moons];
  const toggles = { swOrbit:"orbits", swLabel:"labels", swSnd:"sound", swFps:"fps" };
  const range = $("timeRange");
  const dateInput = $("dateInput");
  const card = $("card");
  const tourCard = $("tourCard");
  let target = null, cardCollapsed = false, tour = null, stepIndex = 0;
  let lastDay = null, toastTimer = 0;

  function showDialog(id) {
    const dialog = $(id);
    if (!dialog.open) dialog.showModal();
  }

  function toast(message) {
    $("toast").textContent = message;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $("toast").textContent = ""; }, 2200);
  }

  function updateCards() {
    card.hidden = !target || cardCollapsed || !!tour;
    tourCard.hidden = !tour;
    $("showCard").hidden = !target || !cardCollapsed || !!tour;
  }

  function fillArchive(body) {
    $("cName").textContent = body.name;
    $("cEn").textContent = body.en;
    $("cFun").textContent = body.fun || "";
    $("history").hidden = !body.hist;
    $("cHist").textContent = body.hist || "";
    $("cardStats").replaceChildren(...fields(body).filter(([, value]) => value).map(([label, value]) => {
      const row = document.createElement("div");
      const term = document.createElement("dt");
      const definition = document.createElement("dd");
      term.textContent = label;
      definition.textContent = value;
      row.append(term, definition);
      return row;
    }));
    const relatives = body.parent ? [body.parent] : (body.moonIds || []).map(id => byId.get(id));
    $("related").replaceChildren(...relatives.map(relative => button(
      body.parent ? `返回${relative.name}` : relative.name,
      () => {
        actions.focus(relative);
        // 原按钮随档案内容替换，保持键盘焦点在新档案内。
        $("cardClose").focus();
      },
    )));
    $("sourceDetails").hidden = !body.sources?.length;
    $("sourceDetails").open = false;
    $("sources").replaceChildren(...(body.sources || []).map(([name, href]) => {
      const item = document.createElement("li");
      const link = document.createElement("a");
      link.textContent = name; link.href = href;
      link.target = "_blank"; link.rel = "noopener noreferrer";
      item.append(link);
      return item;
    }));
    $("checkedOn").hidden = !body.checkedOn;
    $("checkedOn").textContent = body.checkedOn ? `探测史核对日期 ${body.checkedOn}` : "";
    card.scrollTop = 0;
  }

  function setTarget(body) {
    if (target === body) return;
    target = body;
    cardCollapsed = false;
    if (body) fillArchive(body);
    for (const [item, element] of navButtons) element.setAttribute("aria-pressed", String(item === body));
    updateCards();
  }

  function updateSettings(settings) {
    for (const [id, name] of Object.entries(toggles)) $(id).checked = settings[name];
    $("tiltBtn").setAttribute("aria-pressed", String(settings.tilt));
    $("spd").value = settings.speed;
    $("spdVal").textContent = settings.speed.toFixed(1) + "×";
    $("fps").hidden = !settings.fps;
  }

  function setPlay(paused) {
    $("playBtn").textContent = paused ? "▶" : "❚❚";
    $("playBtn").setAttribute("aria-label", paused ? "继续播放" : "暂停");
  }

  function updateDate(stamp, force = false) {
    const day = Math.floor(stamp / time.DAY);
    if (day === lastDay && !force) return;
    lastDay = day;
    const label = time.dateText(stamp);
    $("date").textContent = label;
    $("date").setAttribute("aria-label", `模拟日期 ${label}，打开或关闭时间轴`);
    if (document.activeElement !== dateInput || force) dateInput.value = label;
    if (Number(range.value) !== day) range.value = day;
    range.setAttribute("aria-valuetext", label);
  }

  function showComparison() {
    if (target) $("compareA").value = target.id;
    if ($("compareB").value === $("compareA").value) {
      $("compareB").value = target?.parent?.id || (target?.id === "earth" ? "mars" : "earth");
    }
    updateComparison();
    showDialog("compare");
  }

  function updateComparison() {
    const left = byId.get($("compareA").value);
    const right = byId.get($("compareB").value);
    $("compareNameA").textContent = left.name;
    $("compareNameB").textContent = right.name;
    const rightValues = new Map(fields(right));
    $("compareRows").replaceChildren(...fields(left).filter(([label, value]) => value || rightValues.get(label)).map(([label, value]) => {
      const row = document.createElement("tr");
      const title = document.createElement("th");
      title.scope = "row";
      title.textContent = label;
      row.append(title);
      for (const content of [value, rightValues.get(label)]) {
        const cell = document.createElement("td");
        cell.textContent = content || "—";
        row.append(cell);
      }
      return row;
    }));
  }

  function renderStep() {
    const step = tour.steps[stepIndex];
    $("tourProgress").textContent = `${tour.name} · ${stepIndex + 1}/${tour.steps.length}`;
    $("tourTitle").textContent = step.title;
    $("tourText").textContent = step.text;
    $("tourPrev").disabled = stepIndex === 0;
    $("tourNext").textContent = stepIndex === tour.steps.length - 1 ? "完成导览" : "下一步";
    actions.focus(byId.get(step.body), { guided:true });
    $("tourTitle").focus();
  }

  function startTour(next) {
    $("tourPicker").close();
    tour = next;
    stepIndex = 0;
    actions.pause();
    updateCards();
    renderStep();
  }

  function stopTour(restoreFocus = false) {
    if (!tour) return false;
    tour = null;
    updateCards();
    if (restoreFocus) $("tourBtn").focus();
    return true;
  }

  for (const body of primary) {
    const element = button(body.name, () => actions.focus(body));
    element.dataset.body = body.id;
    element.setAttribute("aria-pressed", "false");
    element.addEventListener("pointerenter", event => { if (event.pointerType !== "touch") actions.navHover(body); });
    element.addEventListener("pointerleave", () => actions.navHover(null));
    navButtons.set(body, element);
    $("nav").append(element);
  }

  for (const id of ["compareA", "compareB"]) {
    const select = $(id);
    for (const body of allBodies) select.add(new Option(body.name, body.id));
    select.addEventListener("change", updateComparison);
  }
  $("compareA").value = "earth";
  $("compareB").value = "mars";
  $("compareSwap").addEventListener("click", () => {
    const first = $("compareA"), second = $("compareB");
    [first.value, second.value] = [second.value, first.value];
    updateComparison();
  });
  $("compareBtn").addEventListener("click", showComparison);

  $("tourOptions").replaceChildren(...tours.map(item => button(item.name, () => startTour(item))));
  $("tourBtn").addEventListener("click", () => showDialog("tourPicker"));
  $("tourExit").addEventListener("click", () => stopTour(true));
  $("tourPrev").addEventListener("click", () => { stepIndex--; renderStep(); });
  $("tourNext").addEventListener("click", () => {
    if (stepIndex === tour.steps.length - 1) stopTour(true);
    else { stepIndex++; renderStep(); }
  });

  $("shareBtn").addEventListener("click", () => {
    $("shareUrl").value = actions.share();
    $("shareFeedback").textContent = "";
    $("localLink").hidden = location.protocol !== "file:";
    showDialog("share");
    $("shareUrl").select();
  });
  $("copyLink").addEventListener("click", async () => {
    const input = $("shareUrl");
    let copied = false;
    try {
      await navigator.clipboard.writeText(input.value);
      copied = true;
    } catch {
      input.focus();
      input.select();
      copied = document.execCommand("copy");
    }
    $("shareFeedback").textContent = copied ? "已复制场景链接" : "链接已选中，可手动复制。";
  });

  $("cardClose").addEventListener("click", () => {
    cardCollapsed = true;
    updateCards();
    $("showCard").focus();
  });
  $("showCard").addEventListener("click", () => {
    cardCollapsed = false;
    updateCards();
    $("cardClose").focus();
  });
  $("playBtn").addEventListener("click", actions.play);
  $("tiltBtn").addEventListener("click", actions.tilt);
  $("zoomIn").addEventListener("click", () => actions.zoomBy(1.3));
  $("zoomOut").addEventListener("click", () => actions.zoomBy(1 / 1.3));
  $("backBtn").addEventListener("click", () => actions.focus(null));
  $("hintBtn").addEventListener("click", () => showDialog("help"));
  $("settingsBtn").addEventListener("click", () => showDialog("settings"));
  for (const [id, name] of Object.entries(toggles)) {
    $(id).addEventListener("change", event => actions.setting(name, event.target.checked));
  }

  $("date").addEventListener("click", () => {
    $("timeline").hidden = !$("timeline").hidden;
    $("date").setAttribute("aria-expanded", String(!$("timeline").hidden));
  });
  range.min = Math.floor(time.MIN_TIME / time.DAY);
  range.max = Math.floor(time.MAX_TIME / time.DAY);
  range.addEventListener("input", () => actions.seek(Number(range.value) * time.DAY, true));
  dateInput.addEventListener("change", () => {
    const stamp = time.parseDate(dateInput.value);
    if (stamp === null) dateInput.reportValidity();
    else actions.seek(stamp, true);
  });
  $("spd").addEventListener("input", event => actions.setting("speed", Number(event.target.value)));
  $("jMinus").addEventListener("click", () => actions.jump(-1));
  $("j1").addEventListener("click", () => actions.jump(1));
  $("j10").addEventListener("click", () => actions.jump(10));
  $("todayBtn").addEventListener("click", () => actions.seek(time.today(), true));

  return { setTarget, setPlay, updateSettings, updateDate, toast, stopTour, showDialog,
    displayFPS(text) { $("fps").textContent = text; },
  };
}

Solaris.createUI = createUI;
})();
