import test from 'node:test';
import assert from 'node:assert/strict';

import { createSoundEngine } from '../../src/audio/soundEngine.js';
import { createInputController } from '../../src/app/inputController.js';

function createFakeAudioEnv(initialState = 'suspended', hidden = false) {
  const createdContexts = [];

  function makeParam(initial = 0) {
    return {
      value: initial,
      setValueAtTime() {},
      linearRampToValueAtTime() {},
      exponentialRampToValueAtTime() {},
      setTargetAtTime() {},
      cancelScheduledValues() {},
    };
  }

  class FakeAudioContext {
    constructor() {
      this.state = initialState;
      this.currentTime = 1.0;
      this.sampleRate = 44100;
      this.destination = {};
      this.oscCount = 0;
      this.bufferSourceCount = 0;
      this.resumeCalls = 0;
      this.suspendCalls = 0;
      createdContexts.push(this);
    }

    createGain() {
      return { gain: makeParam(1), connect() {}, disconnect() {} };
    }

    createBiquadFilter() {
      return { type: 'lowpass', frequency: makeParam(440), Q: makeParam(1), connect() {}, disconnect() {} };
    }

    createDynamicsCompressor() {
      return {
        threshold: makeParam(-14),
        knee: makeParam(18),
        ratio: makeParam(4),
        attack: makeParam(0.005),
        release: makeParam(0.12),
        connect() {},
        disconnect() {},
      };
    }

    createStereoPanner() {
      return { pan: makeParam(0), connect() {}, disconnect() {} };
    }

    createBuffer(_ch, len) {
      const data = new Float32Array(len);
      return { getChannelData: () => data };
    }

    createOscillator() {
      this.oscCount += 1;
      return {
        type: 'sine',
        frequency: makeParam(440),
        detune: makeParam(0),
        connect() {},
        disconnect() {},
        start() {},
        stop() {},
      };
    }

    createBufferSource() {
      this.bufferSourceCount += 1;
      return {
        buffer: null,
        loop: false,
        connect() {},
        disconnect() {},
        start() {},
        stop() {},
      };
    }

    resume() {
      this.resumeCalls += 1;
      return Promise.resolve();
    }

    suspend() {
      this.suspendCalls += 1;
      this.state = 'suspended';
      return Promise.resolve();
    }

    close() {
      this.state = 'closed';
      return Promise.resolve();
    }
  }

  const fakeWindow = { AudioContext: FakeAudioContext };
  const fakeDocument = { hidden };
  return { fakeWindow, fakeDocument, createdContexts };
}

function withGlobals(overrides, fn) {
  const prev = {};
  for (const key of Object.keys(overrides)) {
    prev[key] = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, {
      value: overrides[key],
      configurable: true,
      writable: true,
    });
  }
  try {
    return fn();
  } finally {
    for (const key of Object.keys(overrides)) {
      if (prev[key]) Object.defineProperty(globalThis, key, prev[key]);
      else delete globalThis[key];
    }
  }
}

test('soundEngine: does not queue transient SFX while AudioContext is suspended and skips creation while hidden', () => {
  const hiddenEnv = createFakeAudioEnv('running', true);
  withGlobals({ window: hiddenEnv.fakeWindow, document: hiddenEnv.fakeDocument }, () => {
    const sound = createSoundEngine();
    sound.playClick();
    sound.playDash();
    assert.equal(hiddenEnv.createdContexts.length, 0);
  });

  const suspEnv = createFakeAudioEnv('suspended', false);
  withGlobals({ window: suspEnv.fakeWindow, document: suspEnv.fakeDocument }, () => {
    const sound = createSoundEngine();
    sound.activate();
    assert.equal(suspEnv.createdContexts.length, 1);
    const ac = suspEnv.createdContexts[0];
    const baseOscs = ac.oscCount;
    const baseBufs = ac.bufferSourceCount;

    // While suspended, transient SFX must NOT allocate oscillators or noise bursts
    sound.playClick();
    sound.playPickup(2);
    sound.playDash();
    sound.playDamage();
    sound.playSlingshot();
    assert.equal(ac.oscCount, baseOscs);
    assert.equal(ac.bufferSourceCount, baseBufs);

    // Once running, transient SFX schedule normally
    ac.state = 'running';
    sound.playDash();
    sound.playDamage();
    assert.ok(ac.oscCount > baseOscs);
    assert.ok(ac.bufferSourceCount > baseBufs);
    sound.dispose();
  });
});

test('inputController: guards IME composition, routes global M mute, respects canAdvanceNext, and supports observatory touch', () => {
  const listeners = new Map();
  const fakeWindow = {
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
  };
  const fakeDocument = {
    getElementById: () => null,
  };

  function emit(type, event) {
    for (const fn of listeners.get(type) || []) fn(event);
  }

  let state = {
    appState: 'title',
    pausedByDialog: false,
    photoMode: false,
    obsFreePilot: false,
    canAdvanceNext: false,
  };
  const calls = [];
  const sound = { playClick: () => calls.push('click'), setThrust: () => {} };
  const hud = { clearTouchControls: () => calls.push('clearTouch') };
  const modals = { isOpen: () => false, closeAll: () => calls.push('closeModals') };
  const actions = {
    enterPhotoMode: () => calls.push('enterPhoto'),
    exitPhotoMode: () => calls.push('exitPhoto'),
    enterTitle: () => calls.push('enterTitle'),
    enterMap: () => calls.push('enterMap'),
    launchCurrentMission: () => calls.push('launch'),
    restartMission: () => calls.push('restart'),
    goToNextLevel: () => calls.push('next'),
    resumeMission: () => calls.push('resume'),
    enterPause: () => calls.push('pause'),
    openCodexModal: () => calls.push('codex'),
    toggleSoundSetting: () => calls.push('mute'),
    toggleCameraView: () => calls.push('view'),
  };

  withGlobals({ window: fakeWindow, document: fakeDocument }, () => {
    const ctrl = createInputController({
      sound,
      hud,
      modals,
      getState: () => state,
      onClearPendingTime: () => calls.push('clearPending'),
      actions,
    });

    const makeKeyEvent = (code, extra = {}) => ({
      code,
      repeat: false,
      defaultPrevented: false,
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      isComposing: false,
      keyCode: 0,
      target: { tagName: 'BODY', closest: () => null },
      preventDefault() {
        this.defaultPrevented = true;
      },
      ...extra,
    });

    // IME composing must be ignored
    emit('keydown', makeKeyEvent('KeyM', { isComposing: true }));
    emit('keydown', makeKeyEvent('KeyH', { keyCode: 229 }));
    assert.deepEqual(calls, []);

    // Global M mute works on title screen
    emit('keydown', makeKeyEvent('KeyM'));
    assert.deepEqual(calls, ['mute']);

    // Result screen Space respects canAdvanceNext=false (restarts instead of skipping)
    calls.length = 0;
    state = { ...state, appState: 'result', canAdvanceNext: false };
    emit('keydown', makeKeyEvent('Space'));
    assert.deepEqual(calls, ['click', 'restart']);

    calls.length = 0;
    state = { ...state, appState: 'result', canAdvanceNext: true };
    emit('keydown', makeKeyEvent('Space'));
    assert.deepEqual(calls, ['click', 'next']);

    // Observatory free-pilot accepts touch controls and blur clears held keys
    state = { ...state, appState: 'observatory', obsFreePilot: true };
    ctrl.handleTouchInput('KeyW', 1, true);
    ctrl.handleTouchInput('Space', 2, true);
    const input = ctrl.readFlightInput();
    assert.equal(input.thrust, true);
    assert.equal(input.scanPressed, true);

    emit('blur', {});
    const afterBlur = ctrl.readFlightInput();
    assert.equal(afterBlur.thrust, false);
  });
});
