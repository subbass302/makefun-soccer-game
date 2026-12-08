// Screenshot staging: reaches each scene by playing the real rules forward
// with the autopilot, so every frame is a genuine game state and the same
// seed always produces the same frame. Used via ?shot=play|start|goal|
// trophy&seed=N.

import {
  startCup, step, autopilotInput, chooseTraining, chanceQuality, ballCarrier,
} from './logic.js';

function playTicks(state, ticks, renderer) {
  for (let i = 0; i < ticks; i++) {
    if (state.phase === 'training') {
      chooseTraining(state, state.offers[0]);
      continue;
    }
    if (state.phase !== 'play' && state.phase !== 'goal') break;
    step(state, autopilotInput(state));
    if (renderer && i > ticks - 40) renderer.applyEvents(state.events);
  }
}

// Step with the renderer drawing each tick, so trails, confetti, and
// popups accumulate exactly as they would in live play.
function drawTicks(state, ticks, renderer) {
  for (let i = 0; i < ticks; i++) {
    if (state.phase !== 'play' && state.phase !== 'goal') break;
    step(state, autopilotInput(state));
    if (renderer) {
      renderer.applyEvents(state.events);
      renderer.draw(state);
    }
  }
}

export function stageShot(state, shot, renderer) {
  if (shot === 'start') {
    // A live match behind the title: play a little so the backdrop is real.
    startCup(state);
    playTicks(state, 420, renderer);
    state.phase = 'start';
    if (renderer) renderer.draw(state);
    return state;
  }
  if (shot === 'play') {
    // Cover frame: the densest genuine attacking moment the autopilot
    // shapes in the second or third match — our carrier in the final
    // third with the shot cone open, a defender closing, runners ahead,
    // a pass chain built, and the commentary full. The search scores
    // every such frame and keeps the best state snapshot.
    startCup(state);
    let best = null;
    let bestScore = -1;
    let bestLoose = null;
    let bestLooseScore = -1;
    let guard = 0;
    while (guard < 120000) {
      if (state.phase === 'training') {
        chooseTraining(state, state.offers[0]);
        continue;
      }
      if (state.phase !== 'play' && state.phase !== 'goal') break;
      step(state, autopilotInput(state));
      guard++;
      if (state.phase !== 'play') continue;
      if (state.matchIndex < 1) continue;
      const carrier = ballCarrier(state);
      if (!carrier || carrier.team !== 0) continue;
      if (carrier.x < 540) continue;
      const q = chanceQuality(state, carrier);
      if (q < 0.22) continue;
      let nearestDef = Infinity;
      let runnersAhead = 0;
      for (const p of state.players) {
        if (p.team === 1) nearestDef = Math.min(nearestDef, Math.hypot(p.x - carrier.x, p.y - carrier.y));
        if (p.team === 0 && p.id !== carrier.id && p.x > carrier.x + 40) runnersAhead++;
      }
      if (nearestDef > 170) continue;
      const minute = Math.floor(state.matchTick / 100);
      const score =
        q * 40 +
        Math.min(state.passChain, 6) * 3 +
        runnersAhead * 1.5 +
        (nearestDef < 90 ? 3 : 0) +
        (minute >= 45 ? 3 : 0) +
        Math.min(state.log.length, 8) * 0.5 +
        (state.score[0] + state.score[1] >= 2 ? 3 : 0) +
        (state.score[0] >= state.score[1] ? 5 : 0) +
        state.matchIndex * 2;
      if (score > bestLooseScore) {
        bestLooseScore = score;
        bestLoose = structuredClone(state);
      }
      // Strict tier: a shaped, central move — preferred when it happens.
      if (Math.abs(carrier.y - 195) > 135) continue;
      if (state.passChain < 2) continue;
      if (score > bestScore) {
        bestScore = score;
        best = structuredClone(state);
      }
    }
    const chosen = best || bestLoose;
    if (chosen) {
      for (const k of Object.keys(state)) delete state[k];
      Object.assign(state, chosen);
    }
    // A few drawn ticks so the ball trail and markers are alive.
    drawTicks(state, 5, renderer);
    return state;
  }
  if (shot === 'goal') {
    // Collect every goal our side scores from the second match on and
    // keep the richest celebration: a later minute, a built-up move, a
    // full commentary. Falls back to the best goal of the cup.
    startCup(state);
    let best = null;
    let bestScore = -1;
    let guard = 0;
    while (guard < 160000) {
      if (state.phase === 'training') {
        chooseTraining(state, state.offers[0]);
        continue;
      }
      if (state.phase !== 'play' && state.phase !== 'goal') break;
      const wasGoal = state.phase === 'goal';
      step(state, autopilotInput(state));
      guard++;
      if (!wasGoal && state.phase === 'goal' && state.lastGoal && state.lastGoal.team === 0) {
        const minute = state.lastGoal.minute;
        const score =
          (state.matchIndex >= 1 ? 20 : 0) +
          (minute >= 20 && minute <= 85 ? 12 : 0) +
          Math.min(state.lastGoal.chain, 7) * 2 +
          (state.lastGoal.teamMove ? 6 : 0) +
          Math.min(state.log.length, 12) * 0.6 +
          (state.score[0] + state.score[1]) * 1.5;
        if (score > bestScore) {
          bestScore = score;
          best = structuredClone(state);
        }
      }
    }
    if (best) {
      for (const k of Object.keys(state)) delete state[k];
      Object.assign(state, best);
    }
    // Let confetti bloom for a moment, drawn on camera.
    drawTicks(state, 42, renderer);
    return state;
  }
  if (shot === 'trophy') {
    startCup(state);
    let guard = 0;
    while (state.phase !== 'trophy' && state.phase !== 'over' && guard < 300000) {
      if (state.phase === 'training') {
        chooseTraining(state, state.offers[0]);
        continue;
      }
      step(state, autopilotInput(state));
      guard++;
    }
    if (renderer) renderer.draw(state);
    return state;
  }
  return state;
}
