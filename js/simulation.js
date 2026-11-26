(() => {
"use strict";

const { TAU, clamp, mod, catalog } = Solaris;
const DAY = 86_400_000;
const YEAR = 365.25 * DAY;
const EPOCH = Date.UTC(2000, 0, 1);
const MIN_TIME = Date.UTC(1900, 0, 1);
const MAX_TIME = Date.UTC(2200, 11, 31) + DAY - 1;

const dateText = time => new Date(time).toISOString().slice(0, 10);

function parseDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const time = Date.parse(value + "T00:00:00Z");
  return time >= MIN_TIME && time <= MAX_TIME && dateText(time) === value ? time : null;
}

function today(now = new Date()) {
  return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
}

function addYears(time, years) {
  const date = new Date(time);
  const month = date.getUTCMonth();
  date.setUTCFullYear(date.getUTCFullYear() + years);
  if (date.getUTCMonth() !== month) date.setUTCDate(0);
  return clamp(date.getTime(), MIN_TIME, MAX_TIME);
}

function meanAngle(body, time) {
  return body.phase + TAU * ((time - EPOCH) / YEAR) / body.periodYears;
}

function orbitPoint(body, angle) {
  if (!body.e) return { x: body.r * Math.cos(angle), y: body.r * Math.sin(angle) };

  // 椭圆由偏近点角参数化，太阳在焦点。轨道线与彗星本体复用此函数。
  const x = body.a * (Math.cos(angle) - body.e);
  const y = body.a * Math.sqrt(1 - body.e ** 2) * Math.sin(angle);
  const cos = Math.cos(body.omega), sin = Math.sin(body.omega);
  return { x: x * cos - y * sin, y: x * sin + y * cos };
}

function orbitalAngle(body, time) {
  const mean = mod(meanAngle(body, time), TAU);
  if (!body.e) return mean;
  // 求解开普勒方程 M = E − e sin(E)，近日点自然加速。
  let angle = mean;
  for (let i = 0; i < 8; i++) {
    angle -= (angle - body.e * Math.sin(angle) - mean) / (1 - body.e * Math.cos(angle));
  }
  return angle;
}

function bodyPosition(body, time) {
  if (body === catalog.sun) return { x: 0, y: 0 };
  const point = orbitPoint(body, orbitalAngle(body, time));
  if (!body.parent) return point;
  const parent = bodyPosition(body.parent, time);
  return { x: parent.x + point.x, y: parent.y + point.y };
}

function crossesPerihelion(from, to) {
  const { comet } = catalog;
  return to > from && Math.floor(meanAngle(comet, from) / TAU) < Math.floor(meanAngle(comet, to) / TAU);
}

function createSimulation() {
  let time = today();
  let animationTime = 0;
  const positions = new Map();

  function seek(value) {
    if (!Number.isFinite(value)) return;
    const next = clamp(value, MIN_TIME, MAX_TIME);
    if (next !== time) positions.clear();
    time = next;
  }

  return {
    speed: 1,
    paused: false,
    get time() { return time; },
    get years() { return (time - EPOCH) / YEAR; },
    get animationTime() { return animationTime; },
    get moving() { return !this.paused && this.speed > 0 && time < MAX_TIME; },
    seek,
    point(body) {
      if (!positions.has(body.id)) positions.set(body.id, bodyPosition(body, time));
      return positions.get(body.id);
    },
    step(seconds) {
      if (!this.moving) return false;
      const before = time;
      seek(time + seconds * this.speed * YEAR * 0.06);
      animationTime += seconds;
      if (time === MAX_TIME) this.paused = true;
      return crossesPerihelion(before, time);
    },
  };
}

Solaris.time = { DAY, YEAR, EPOCH, MIN_TIME, MAX_TIME, dateText, parseDate, today, addYears };
Solaris.orbits = { orbitPoint, orbitalAngle, bodyPosition, crossesPerihelion };
Solaris.createSimulation = createSimulation;
})();
