(() => {
"use strict";

const TAU = Math.PI * 2;
const clamp = (value, min, max) => Math.min(Math.max(value, min), max);
const lerp = (start, end, amount) => start + (end - start) * amount;
const mod = (value, divisor) => ((value % divisor) + divisor) % divisor;
const rand = (min, max) => lerp(min, max, Math.random());

globalThis.Solaris = { TAU, clamp, lerp, mod, rand };
})();
