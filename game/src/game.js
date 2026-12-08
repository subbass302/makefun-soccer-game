// PRESS & STRIKE — input, screen flow, audio, and the animation loop.
// Logic lives in logic.js; this file only feeds it inputs and shows screens.

import {
  createGame, startCup, retryMatch, chooseTraining, continueEndless,
  step, autopilotInput, TRAINING_CARDS, CUP_MATCHES, opponentFor,
} from './logic.js';
import { Renderer } from './render.js';
import { stageShot } from './shots.js';

const BEST_KEY = 'press-strike-best';

export function boot() {
  const params = new URLSearchParams(location.search);
  const shot = params.get('shot');
  const seed = Number(params.get('seed')) || 20261208;
  const canvas = document.getElementById('game');
  const renderer = new Renderer(canvas);
  const state = createGame(seed);

  const ui = {
    start: document.getElementById('screen-start'),
    howto: document.getElementById('screen-howto'),
    training: document.getElementById('screen-training'),
    over: document.getElementById('screen-over'),
    trophy: document.getElementById('screen-trophy'),
    banner: document.getElementById('banner'),
    touch: document.getElementById('touch-controls'),
  };

  let best = 0;
  try {
    best = Number(localStorage.getItem(BEST_KEY)) || 0;
  } catch {
    best = 0;
  }
  document.getElementById('best-score').textContent =
    best > 0 ? 'Best cup points: ' + best.toLocaleString('en-US') : '';

  function saveBest() {
    if (state.cupPoints > best) {
      best = state.cupPoints;
      try {
        localStorage.setItem(BEST_KEY, String(best));
      } catch {
        // storage is optional
      }
    }
  }

  // ---------- audio (tiny WebAudio sounds, no assets) ----------
  let audio = null;
  function tone(freq, dur, type, gain, slideTo) {
    try {
      if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state === 'suspended') audio.resume();
      const o = audio.createOscillator();
      const g = audio.createGain();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(freq, audio.currentTime);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, audio.currentTime + dur);
      g.gain.setValueAtTime(gain || 0.06, audio.currentTime);
      g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + dur);
      o.connect(g).connect(audio.destination);
      o.start();
      o.stop(audio.currentTime + dur);
    } catch {
      // audio is optional decoration
    }
  }
  function whistle(long) {
    tone(2350, long ? 0.5 : 0.16, 'square', 0.028);
    if (long) setTimeout(() => tone(2350, 0.4, 'square', 0.028), 180);
  }
  function cheer() {
    try {
      if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)();
      const len = audio.sampleRate * 1.1;
      const buf = audio.createBuffer(1, len, audio.sampleRate);
      const data = buf.getChannelData(0);
      let v = 0;
      for (let i = 0; i < len; i++) {
        v = v * 0.94 + (Math.random() * 2 - 1) * 0.06;
        data[i] = v * Math.min(1, i / 4000) * (1 - i / len);
      }
      const src = audio.createBufferSource();
      src.buffer = buf;
      const g = audio.createGain();
      g.gain.value = 0.5;
      src.connect(g).connect(audio.destination);
      src.start();
    } catch {
      // audio is optional decoration
    }
    tone(523, 0.22, 'triangle', 0.06);
    setTimeout(() => tone(659, 0.22, 'triangle', 0.06), 110);
    setTimeout(() => tone(784, 0.34, 'triangle', 0.07), 220);
  }
  function sounds(events) {
    for (const e of events) {
      if (e.type === 'pass') tone(180, 0.07, 'triangle', 0.05, 90);
      else if (e.type === 'shot') tone(140, 0.16, 'triangle', 0.09, 60);
      else if (e.type === 'tackle') tone(220, 0.09, 'sawtooth', 0.04, 120);
      else if (e.type === 'save') tone(330, 0.14, 'triangle', 0.06, 500);
      else if (e.type === 'post') tone(1180, 0.3, 'sine', 0.07, 900);
      else if (e.type === 'goal') cheer();
      else if (e.type === 'whistle') whistle(state.phase === 'trophy' || state.phase === 'over');
      else if (e.type === 'halftime') whistle(false);
      else if (e.type === 'golden') whistle(false);
    }
  }

  // ---------- input ----------
  const keys = {};
  const touchVec = { x: 0, y: 0, active: false };
  let touchSprint = false;
  let touchShoot = false;
  let passQueued = false;
  let throughQueued = false;
  let switchQueued = false;
  let paused = false;
  let pointerSteer = null;

  window.addEventListener('keydown', (e) => {
    keys[e.code] = true;
    if (e.code === 'Space') e.preventDefault();
    if (e.code === 'KeyX' || e.code === 'KeyJ') passQueued = true;
    if (e.code === 'KeyC' || e.code === 'KeyK') throughQueued = true;
    if (e.code === 'KeyQ' || e.code === 'Tab') {
      switchQueued = true;
      e.preventDefault();
    }
    if (e.code === 'KeyP' || e.code === 'Escape') togglePause();
    if (state.phase === 'start' && (e.code === 'Enter' || e.code === 'Space')) startMatch();
  });
  window.addEventListener('keyup', (e) => {
    keys[e.code] = false;
  });

  canvas.addEventListener('pointerdown', (e) => {
    pointerSteer = pointerPos(e);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (pointerSteer) pointerSteer = pointerPos(e);
  });
  window.addEventListener('pointerup', () => {
    pointerSteer = null;
  });
  function pointerPos(e) {
    const r = canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * 1280, y: ((e.clientY - r.top) / r.height) * 480 };
  }

  // Touch joystick and buttons.
  const stick = document.getElementById('stick');
  const knob = document.getElementById('stick-knob');
  if (stick) {
    const setKnob = (dx, dy) => {
      knob.style.transform = 'translate(' + dx * 26 + 'px,' + dy * 26 + 'px)';
    };
    stick.addEventListener('pointerdown', (e) => {
      touchVec.active = true;
      stick.setPointerCapture(e.pointerId);
    });
    stick.addEventListener('pointermove', (e) => {
      if (!touchVec.active) return;
      const r = stick.getBoundingClientRect();
      let dx = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
      let dy = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
      const d = Math.hypot(dx, dy);
      if (d > 1) { dx /= d; dy /= d; }
      touchVec.x = dx;
      touchVec.y = dy;
      setKnob(dx, dy);
    });
    const endStick = () => {
      touchVec.active = false;
      touchVec.x = 0;
      touchVec.y = 0;
      setKnob(0, 0);
    };
    stick.addEventListener('pointerup', endStick);
    stick.addEventListener('pointercancel', endStick);
  }
  const bindHold = (id, set) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('pointerdown', (e) => { e.preventDefault(); set(true); });
    el.addEventListener('pointerup', () => set(false));
    el.addEventListener('pointerleave', () => set(false));
  };
  bindHold('btn-sprint', (v) => { touchSprint = v; });
  bindHold('btn-shoot', (v) => { touchShoot = v; });
  const bindTap = (id, fn) => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('pointerdown', (e) => { e.preventDefault(); fn(); });
  };
  bindTap('btn-pass', () => { passQueued = true; });
  bindTap('btn-through', () => { throughQueued = true; });

  function readInput() {
    let mx = 0;
    let my = 0;
    if (keys.ArrowLeft || keys.KeyA) mx -= 1;
    if (keys.ArrowRight || keys.KeyD) mx += 1;
    if (keys.ArrowUp || keys.KeyW) my -= 1;
    if (keys.ArrowDown || keys.KeyS) my += 1;
    if (touchVec.active) {
      mx = touchVec.x;
      my = touchVec.y;
    }
    if (pointerSteer) {
      const p = state.players[state.controlledId];
      if (p) {
        const dx = pointerSteer.x - (18 + p.x);
        const dy = pointerSteer.y - (56 + p.y);
        const d = Math.hypot(dx, dy);
        if (d > 14) {
          mx = dx / d;
          my = dy / d;
        }
      }
    }
    const input = {
      mx,
      my,
      sprint: !!(keys.ShiftLeft || keys.ShiftRight || touchSprint),
      pass: passQueued,
      through: throughQueued,
      shootHeld: !!(keys.Space || touchShoot),
      switchPlayer: switchQueued,
    };
    passQueued = false;
    throughQueued = false;
    switchQueued = false;
    return input;
  }

  // ---------- screens ----------
  function show(el, on) {
    if (el) el.classList.toggle('show', !!on);
  }
  function banner(text, ms) {
    ui.banner.textContent = text;
    ui.banner.classList.add('show');
    clearTimeout(banner._t);
    banner._t = setTimeout(() => ui.banner.classList.remove('show'), ms || 1800);
  }
  function refreshScreens() {
    show(ui.start, state.phase === 'start');
    show(ui.howto, state.phase === 'howto');
    show(ui.training, state.phase === 'training');
    show(ui.over, state.phase === 'over');
    show(ui.trophy, state.phase === 'trophy');
    if (state.phase === 'training') renderTraining();
    if (state.phase === 'over') renderOver();
    if (state.phase === 'trophy') renderTrophy();
  }
  function renderTraining() {
    const r = state.result;
    document.getElementById('training-title').textContent =
      'Won ' + r.score[0] + ' — ' + r.score[1] + (r.score[1] === 0 ? ' · clean sheet!' : '');
    document.getElementById('training-sub').textContent =
      'Next: ' + opponentFor(state.matchIndex + (state.endless ? 1 : 1)).name + '. ' +
      opponentFor(state.matchIndex + 1).blurb + ' Pick one training focus — it lasts the whole cup.';
    const box = document.getElementById('offers');
    box.innerHTML = '';
    for (const id of state.offers) {
      const card = TRAINING_CARDS.find((c) => c.id === id);
      const btn = document.createElement('button');
      btn.className = 'card';
      btn.innerHTML = '<b>' + card.title + '</b><span>' + card.text + '</span>';
      btn.addEventListener('click', () => {
        chooseTraining(state, id);
        banner('Training: ' + card.title, 1600);
        refreshScreens();
      });
      box.appendChild(btn);
    }
  }
  function renderOver() {
    const r = state.result;
    document.getElementById('over-title').textContent = 'Cup run over';
    document.getElementById('over-text').textContent =
      s.oppName(state) + ' take it ' + r.score[1] + ' — ' + r.score[0] + '. ' +
      'Cup points: ' + state.cupPoints + '. The shape was there — one more pass before the shot, ' +
      'and the press cannot touch you. Retry the match or start a fresh cup.';
  }
  function renderTrophy() {
    saveBest();
    const lines = state.results.map((r) => 'Match ' + (r.matchIndex + 1) + ' vs ' + r.opp + ': ' + r.score[0] + ' — ' + r.score[1]).join(' · ');
    document.getElementById('trophy-text').textContent =
      'Three matches, three wins. ' + lines + '. Cup points: ' + state.cupPoints +
      (best > 0 ? ' (best ' + best.toLocaleString('en-US') + ')' : '') +
      '. Keep playing endless friendlies against ever-stronger sides, or lift the cup again.';
  }

  function startMatch() {
    startCup(state);
    paused = false;
    banner('Match 1 of ' + CUP_MATCHES + ' — ' + state.opp.name, 2000);
    refreshScreens();
  }
  function togglePause() {
    if (state.phase !== 'play' && state.phase !== 'goal') return;
    paused = !paused;
    document.getElementById('paused').classList.toggle('show', paused);
  }

  document.getElementById('btn-start').addEventListener('click', startMatch);
  document.getElementById('btn-howto').addEventListener('click', () => {
    state.phase = 'howto';
    refreshScreens();
  });
  document.getElementById('btn-back').addEventListener('click', () => {
    state.phase = 'start';
    refreshScreens();
  });
  document.getElementById('btn-retry').addEventListener('click', () => {
    retryMatch(state);
    refreshScreens();
  });
  document.getElementById('btn-newcup').addEventListener('click', startMatch);
  document.getElementById('btn-endless').addEventListener('click', () => {
    continueEndless(state);
    refreshScreens();
  });
  document.getElementById('btn-again').addEventListener('click', startMatch);
  document.getElementById('btn-pause').addEventListener('click', togglePause);

  // ---------- screenshot staging ----------
  if (shot) {
    document.getElementById('btn-pause').style.display = 'none';
    stageShot(state, shot, renderer);
    renderer.draw(state);
    refreshScreens();
    window.__soccerShotReady = true;
    window.__soccer = { state, step, autopilotInput, startCup, chooseTraining, retryMatch, continueEndless };
    return;
  }

  window.__soccer = { state, step, autopilotInput, startCup, chooseTraining, retryMatch, continueEndless };

  // Attract mode behind the title: the autopilot plays a live backdrop.
  startCup(state);
  state.phase = 'start';
  refreshScreens();

  let lastPhase = state.phase;
  let acc = 0;
  let last = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    acc += dt;
    let steps = 0;
    while (acc >= 1 / 60 && steps < 5) {
      acc -= 1 / 60;
      steps++;
      if (paused) break;
      if (state.phase === 'start' || state.phase === 'howto') {
        // Backdrop match: both sides on autopilot.
        const saved = state.phase;
        state.phase = 'play';
        step(state, autopilotInput(state));
        renderer.applyEvents(state.events);
        state.phase = saved;
        if (state.matchTick > 5400) {
          startCup(state);
          state.phase = saved;
        }
      } else if (state.phase === 'play' || state.phase === 'goal') {
        step(state, readInput());
        renderer.applyEvents(state.events);
        sounds(state.events);
      }
    }
    if (state.phase !== lastPhase) {
      lastPhase = state.phase;
      if (state.phase === 'training' || state.phase === 'over' || state.phase === 'trophy') saveBest();
      refreshScreens();
    }
    renderer.draw(state);
  }
  requestAnimationFrame(frame);
}

// Small helper kept out of the closure for the over screen text.
const s = {
  oppName(state) {
    return state.opp.name;
  },
};
