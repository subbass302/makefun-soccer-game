// PRESS & STRIKE — pure soccer logic (no DOM, no Date, no Math.random).
//
// A complete 7v7 arcade soccer game: two teams, two goals, a ball with
// real travel (passes lead the runner, shots rise and dip), pressing and
// slide tackles, stamina that punishes chasing the ball, and a three-match
// cup ladder with a training choice between matches. Shape a move with
// passes to raise the chance quality, then finish — a goal built from five
// or more passes pays a team-move bonus.
//
// Everything here is deterministic: a seeded RNG drives every decision, the
// simulation advances in fixed 1/60s ticks, and the same seed plus the same
// input stream always produces the same match. The browser game, the
// screenshot autopilot, and the Node test suite all drive this module.

export const TICK = 1 / 60;
export const PITCH_W = 820;
export const PITCH_H = 390;
export const GOAL_HALF = 46; // goal mouth half-height
export const MATCH_MINUTES = 90;
export const TICKS_PER_MINUTE = 100; // a match lasts 150 seconds of play
export const CUP_MATCHES = 3;

const PLAYER_R = 11;
const BALL_R = 6;
const BASE_SPEED = 118; // units per second
const SPRINT_MULT = 1.38;
const DRIBBLE_MULT = 0.93;
const BALL_FRICTION = 0.62; // velocity kept per second while loose
const PASS_SPEED_MIN = 240;
const PASS_SPEED_MAX = 430;
const SHOT_SPEED_MIN = 380;
const SHOT_SPEED_MAX = 640;
const PICKUP_R = 15;
const STEAL_R = 17;
const TACKLE_R = 21;
const SLIDE_R = 30;
const STAMINA_MAX = 100;
const SPRINT_DRAIN = 17; // per second
const STAMINA_REGEN = 7.5; // per second while not sprinting
const GOAL_PAUSE_TICKS = 210;
const RESTART_PAUSE_TICKS = 45;
const HALF_TICK = 45 * TICKS_PER_MINUTE;
const FULL_TICK = MATCH_MINUTES * TICKS_PER_MINUTE;

// ---------- seeded RNG (mulberry32, state kept on the game object) ----------

export function makeRng(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function rand(s) {
  s.rngA = (s.rngA + 0x6d2b79f5) >>> 0;
  let t = s.rngA;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function randRange(s, lo, hi) {
  return lo + rand(s) * (hi - lo);
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function dist(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

function len(x, y) {
  return Math.hypot(x, y);
}

// ---------- teams, kits, and the cup ladder ----------

// Formation homes as pitch fractions (x from own goal, y across). Team 0
// attacks +x, team 1 attacks -x; homes mirror for team 1.
export const FORMATION = [
  { role: 'GK', hx: 0.045, hy: 0.50, speed: 0.94 },
  { role: 'LB', hx: 0.22, hy: 0.24, speed: 1.00 },
  { role: 'RB', hx: 0.22, hy: 0.76, speed: 1.00 },
  { role: 'LM', hx: 0.42, hy: 0.18, speed: 1.03 },
  { role: 'CM', hx: 0.40, hy: 0.50, speed: 1.00 },
  { role: 'RM', hx: 0.42, hy: 0.82, speed: 1.03 },
  { role: 'ST', hx: 0.58, hy: 0.50, speed: 1.06 },
];

export const PLAYER_NAMES = ['Vidal', 'Osei', 'Marsh', 'Iversen', 'Kova', 'Renn', 'Ortiz'];
export const PLAYER_NUMBERS = [1, 3, 4, 7, 8, 11, 9];

// The three cup opponents: each presses harder, runs faster, and finishes
// better than the last. Endless friendlies after the trophy keep scaling.
export const OPPONENTS = [
  {
    name: 'Harbor Athletic', short: 'HARBOR', kit: '#e8b13a', trim: '#7a5210',
    press: 0.34, speedMult: 0.96, shotSkill: 0.42, gkSkill: 0.46, passErr: 0.16,
    blurb: 'A patient side that sits off and lets you play. Shape a move and finish it.',
    names: ['Bram', 'Tull', 'Hesse', 'Marlowe', 'Quill', 'Sander', 'Ferro'],
  },
  {
    name: 'Ironworks United', short: 'IRON', kit: '#d64541', trim: '#6e1713',
    press: 0.62, speedMult: 1.01, shotSkill: 0.56, gkSkill: 0.58, passErr: 0.11,
    blurb: 'They hunt in pairs. One touch too many and the ball is gone — move it early.',
    names: ['Karg', 'Voss', 'Danner', 'Pruitt', 'Hale', 'Sten', 'Rook'],
  },
  {
    name: 'Royal Comets', short: 'ROYAL', kit: '#8b5cf6', trim: '#3b1d7a',
    press: 0.82, speedMult: 1.06, shotSkill: 0.68, gkSkill: 0.70, passErr: 0.07,
    blurb: 'Fast, ruthless on the break. Win it, move it, and take the chance when it comes.',
    names: ['Lumen', 'Astra', 'Vega', 'Orin', 'Solace', 'Mira', 'Comet'],
  },
];

export function opponentFor(matchIndex) {
  const base = OPPONENTS[Math.min(matchIndex, OPPONENTS.length - 1)];
  if (matchIndex < OPPONENTS.length) return base;
  const extra = matchIndex - OPPONENTS.length + 1;
  return {
    ...base,
    name: base.name + ' +' + extra,
    press: Math.min(0.95, base.press + extra * 0.04),
    speedMult: base.speedMult + extra * 0.015,
    shotSkill: Math.min(0.85, base.shotSkill + extra * 0.03),
    gkSkill: Math.min(0.88, base.gkSkill + extra * 0.03),
  };
}

// Between matches the player picks one training card. Cards stack across
// the cup, so the choice shapes how the final is played.
export const TRAINING_CARDS = [
  { id: 'engines', title: 'Engines', text: '+10% team speed and faster stamina recovery.', apply: { speed: 0.10, regen: 0.35 } },
  { id: 'boots', title: 'Finishing Boots', text: 'Shots fly harder and truer under pressure.', apply: { shot: 0.16 } },
  { id: 'metronome', title: 'Metronome', text: 'Passes zip and first touches stick.', apply: { pass: 0.16 } },
  { id: 'wall', title: 'The Wall', text: 'Longer tackle reach and sharper goalkeeping.', apply: { tackle: 0.18, gk: 0.14 } },
  { id: 'lungs', title: 'Second Wind', text: '+30% stamina pool for the whole side.', apply: { stamina: 0.30 } },
];

export function trainingOffers(matchIndex, seed) {
  const rng = makeRng((seed ^ (matchIndex * 2654435761)) >>> 0);
  const pool = TRAINING_CARDS.map((c) => c.id);
  const offers = [];
  while (offers.length < 3) {
    const id = pool[Math.floor(rng() * pool.length)];
    if (!offers.includes(id)) offers.push(id);
  }
  return offers;
}

function emptyBoosts() {
  return { speed: 0, regen: 0, shot: 0, pass: 0, tackle: 0, gk: 0, stamina: 0 };
}

function teamBoosts(s, team) {
  if (team === 0) return s.boosts;
  return emptyBoosts();
}

function staminaCap(s, team) {
  return STAMINA_MAX * (1 + teamBoosts(s, team).stamina);
}

// ---------- match setup ----------

function makePlayer(team, slot, opp) {
  const f = FORMATION[slot];
  const dir = team === 0 ? 1 : -1;
  const hx = team === 0 ? f.hx * PITCH_W : (1 - f.hx) * PITCH_W;
  return {
    id: team * 7 + slot,
    team,
    slot,
    role: f.role,
    name: team === 0 ? PLAYER_NAMES[slot] : opp.names[slot],
    num: PLAYER_NUMBERS[slot],
    x: hx, y: f.hy * PITCH_H,
    vx: 0, vy: 0,
    homeX: hx, homeY: f.hy * PITCH_H,
    faceX: dir, faceY: 0,
    speedBase: f.speed,
    stamina: STAMINA_MAX,
    stun: 0,
    tackleCd: 0,
    slideCd: 0,
    gkHold: 0,
    runPhase: slot * 1.7,
  };
}

export function createGame(seed) {
  const s = {
    seed: seed >>> 0,
    rngA: (seed ^ 0x9e3779b9) >>> 0,
    phase: 'start',
    tick: 0,
    matchIndex: 0,
    endless: false,
    boosts: emptyBoosts(),
    trainingTaken: [],
    offers: [],
    cupPoints: 0,
    results: [],
    players: [],
    ball: { x: PITCH_W / 2, y: PITCH_H / 2, vx: 0, vy: 0, z: 0, vz: 0, owner: -1, lastTouch: 0, passTo: -1, shotBy: -1 },
    score: [0, 0],
    matchTick: 0,
    controlledId: 6,
    charge: 0,
    charging: false,
    passChain: 0,
    chainTeam: -1,
    pauseTicks: 0,
    pauseKind: '',
    goldenGoal: false,
    halfAnnounced: false,
    stats: null,
    log: [],
    events: [],
    momentum: [],
    lastGoal: null,
    result: null,
    _autoCharge: 0,
    _autoCd: 0,
  };
  setupMatch(s, 0);
  return s;
}

function freshStats() {
  return [
    { shots: 0, onTarget: 0, passes: 0, passesDone: 0, tackles: 0, saves: 0, possession: 0, bestChain: 0 },
    { shots: 0, onTarget: 0, passes: 0, passesDone: 0, tackles: 0, saves: 0, possession: 0, bestChain: 0 },
  ];
}

function setupMatch(s, matchIndex) {
  const opp = opponentFor(matchIndex);
  s.opp = opp;
  s.players = [];
  for (let slot = 0; slot < 7; slot++) s.players.push(makePlayer(0, slot, opp));
  for (let slot = 0; slot < 7; slot++) s.players.push(makePlayer(1, slot, opp));
  for (const p of s.players) p.stamina = staminaCap(s, p.team);
  s.score = [0, 0];
  s.matchTick = 0;
  s.stats = freshStats();
  s.passChain = 0;
  s.chainTeam = -1;
  s.goldenGoal = false;
  s.halfAnnounced = false;
  s.momentum = [];
  s.lastGoal = null;
  s.result = null;
  s.charge = 0;
  s.charging = false;
  s.pauseTicks = 0;
  s.pauseKind = '';
  s.offers = [];
  s._logGate = {};
  s._autoCharge = 0;
  s._autoCd = 0;
  kickoff(s, 0);
}

export function startCup(s) {
  // Every cup run starts from the same seeded stream, so a seed always
  // produces the same cup — in the browser, in shots, and in tests.
  s.rngA = (s.seed ^ 0x9e3779b9) >>> 0;
  s.tick = 0;
  s.matchIndex = 0;
  s.endless = false;
  s.boosts = emptyBoosts();
  s.trainingTaken = [];
  s.cupPoints = 0;
  s.results = [];
  s.log = [];
  setupMatch(s, 0);
  s.phase = 'play';
  addLog(s, 'kickoff', 'The cup begins. ' + s.opp.name + ' stand in the way.');
  s.events.push({ type: 'whistle' });
}

export function startNextMatch(s) {
  setupMatch(s, s.matchIndex);
  s.phase = 'play';
  addLog(s, 'kickoff', (s.endless ? 'Friendly' : 'Match ' + (s.matchIndex + 1) + ' of ' + CUP_MATCHES) + ': ' + s.opp.name + '.');
  s.events.push({ type: 'whistle' });
}

export function retryMatch(s) {
  setupMatch(s, s.matchIndex);
  s.phase = 'play';
  addLog(s, 'kickoff', 'Again. ' + s.opp.name + ' will not be so lucky twice.');
  s.events.push({ type: 'whistle' });
}

export function chooseTraining(s, cardId) {
  const card = TRAINING_CARDS.find((c) => c.id === cardId);
  if (!card || s.phase !== 'training') return false;
  for (const [k, v] of Object.entries(card.apply)) s.boosts[k] += v;
  s.trainingTaken.push(cardId);
  s.matchIndex++;
  startNextMatch(s);
  return true;
}

export function continueEndless(s) {
  if (s.phase !== 'trophy') return false;
  s.endless = true;
  s.matchIndex = CUP_MATCHES;
  startNextMatch(s);
  return true;
}

function kickoff(s, team) {
  for (const p of s.players) {
    p.x = p.homeX;
    p.y = p.homeY;
    // The defending side starts in its own half, as at a real kickoff.
    if (p.team !== team) {
      p.x = p.team === 0 ? Math.min(p.x, PITCH_W / 2 - 14) : Math.max(p.x, PITCH_W / 2 + 14);
    }
    p.vx = 0;
    p.vy = 0;
    p.stun = 0;
    p.faceX = p.team === 0 ? 1 : -1;
    p.faceY = 0;
  }
  s.kickoffGrace = 90;
  const taker = s.players[team * 7 + 6];
  taker.x = PITCH_W / 2 - (team === 0 ? 16 : -16);
  taker.y = PITCH_H / 2;
  s.ball.x = PITCH_W / 2;
  s.ball.y = PITCH_H / 2;
  s.ball.vx = 0;
  s.ball.vy = 0;
  s.ball.z = 0;
  s.ball.vz = 0;
  s.ball.owner = taker.id;
  s.ball.lastTouch = team;
  s.ball.passTo = -1;
  s.ball.shotBy = -1;
  s.passChain = 0;
  s.chainTeam = team;
  s.controlledId = team === 0 ? taker.id : nearestPlayerToBall(s, 0).id;
}

function nearestPlayerToBall(s, team) {
  let best = null;
  let bestD = Infinity;
  for (const p of s.players) {
    if (p.team !== team || p.role === 'GK') continue;
    const d = dist(p.x, p.y, s.ball.x, s.ball.y);
    if (d < bestD) { bestD = d; best = p; }
  }
  return best;
}

function playerById(s, id) {
  return s.players[id];
}

function goalX(team) {
  return team === 0 ? PITCH_W : 0;
}

function attackDir(team) {
  return team === 0 ? 1 : -1;
}

export function matchMinute(s) {
  return Math.min(90, Math.floor(s.matchTick / TICKS_PER_MINUTE));
}

export function clockText(s) {
  const totalSec = Math.floor((s.matchTick / TICKS_PER_MINUTE) * 60);
  const mm = Math.floor(totalSec / 60);
  const ss = totalSec % 60;
  return String(mm).padStart(2, '0') + ':' + String(ss).padStart(2, '0');
}

function addLog(s, kind, text, gateKey) {
  // Routine play-by-play is throttled so the commentary reads like a
  // match report, not a ticker of every touch.
  if (gateKey) {
    if (!s._logGate) s._logGate = {};
    const last = s._logGate[gateKey] || -9999;
    if (s.matchTick - last < 260) return;
    s._logGate[gateKey] = s.matchTick;
  }
  s.log.push({ minute: matchMinute(s), kind, text });
  if (s.log.length > 40) s.log.shift();
}

function pickLine(s, lines) {
  return lines[Math.floor(rand(s) * lines.length) % lines.length];
}

// ---------- chance quality: the shot the game teaches you to shape ----------

// How good a shot from this player right now is, 0..1. Distance, the angle
// the goal subtends, the keeper's position, and pressure from the nearest
// defender all count — so working the ball closer and wider pays.
export function chanceQuality(s, p) {
  const gx = goalX(p.team);
  const gy = PITCH_H / 2;
  const d = dist(p.x, p.y, gx, gy);
  if (d > 330) return 0;
  const a1 = Math.atan2(gy - GOAL_HALF - p.y, gx - p.x);
  const a2 = Math.atan2(gy + GOAL_HALF - p.y, gx - p.x);
  let angle = Math.abs(a2 - a1);
  if (angle > Math.PI) angle = Math.PI * 2 - angle;
  const anglePart = clamp(angle / 0.62, 0, 1);
  const distPart = clamp(1 - d / 340, 0, 1);
  const gk = s.players[(1 - p.team) * 7];
  const gkOff = clamp(Math.abs(gk.y - gy) / GOAL_HALF, 0, 1);
  let nearestDef = Infinity;
  for (const q of s.players) {
    if (q.team !== p.team) nearestDef = Math.min(nearestDef, dist(p.x, p.y, q.x, q.y));
  }
  const pressure = clamp(nearestDef / 90, 0.4, 1);
  return clamp((anglePart * 0.6 + distPart * 0.4) * (0.8 + gkOff * 0.2) * pressure, 0, 1);
}

export function chanceHint(s, p) {
  const q = chanceQuality(s, p);
  if (q <= 0) return 'Too far out — work it closer.';
  const gk = s.players[(1 - p.team) * 7];
  const farPostOpen = (p.y < PITCH_H / 2) === (gk.y < PITCH_H / 2);
  if (q > 0.55) return farPostOpen ? 'Far post is open — pick your corner.' : 'Big chance — beat the keeper early.';
  if (q > 0.3) return 'A real look. One more pass could open it wider.';
  return 'Half a chance. Shape it with a pass first.';
}

// ---------- ball actions ----------

function giveBall(s, p, kind) {
  const prevTeam = s.ball.lastTouch;
  s.ball.owner = p.id;
  s.ball.vx = 0;
  s.ball.vy = 0;
  s.ball.z = 0;
  s.ball.vz = 0;
  s.ball.lastTouch = p.team;
  if (s.ball.passTo === p.id && prevTeam === p.team) {
    s.stats[p.team].passesDone++;
    if (s.chainTeam === p.team) {
      s.passChain++;
      s.stats[p.team].bestChain = Math.max(s.stats[p.team].bestChain, s.passChain);
      if (s.passChain === 4) addLog(s, 'play', 'Lovely build-up — four passes and the press is chasing shadows.');
      if (s.passChain === 7) addLog(s, 'play', 'Seven passes! The crowd can smell a team move.');
    } else {
      s.chainTeam = p.team;
      s.passChain = 1;
    }
  } else if (prevTeam !== p.team) {
    s.chainTeam = p.team;
    s.passChain = 0;
  }
  s.ball.passTo = -1;
  s.ball.shotBy = -1;
  if (p.team === 0) s.controlledId = p.id;
  if (p.role === 'GK') p.gkHold = 55;
  if (kind === 'intercept') {
    addLog(s, 'play', pickLine(s, [
      p.name + ' reads it and steps in.',
      p.name + ' cuts out the pass!',
      'Intercepted — ' + p.name + ' was waiting for that.',
    ]), 'intercept');
  }
}

function kickBall(s, from, tx, ty, speed, vz) {
  const d = Math.max(1, dist(from.x, from.y, tx, ty));
  s.ball.x = from.x + ((tx - from.x) / d) * (PLAYER_R + BALL_R);
  s.ball.y = from.y + ((ty - from.y) / d) * (PLAYER_R + BALL_R);
  s.ball.vx = ((tx - from.x) / d) * speed;
  s.ball.vy = ((ty - from.y) / d) * speed;
  s.ball.z = 0;
  s.ball.vz = vz || 0;
  s.ball.owner = -1;
  s.ball.lastTouch = from.team;
}

export function bestPassTarget(s, p, dirX, dirY, through) {
  let best = null;
  let bestScore = -Infinity;
  const dir = attackDir(p.team);
  for (const q of s.players) {
    if (q.team !== p.team || q.id === p.id || q.role === 'GK') continue;
    const dx = q.x - p.x;
    const dy = q.y - p.y;
    const d = Math.max(1, len(dx, dy));
    const align = (dx * dirX + dy * dirY) / d;
    let nearestOpp = Infinity;
    for (const o of s.players) {
      if (o.team !== p.team) nearestOpp = Math.min(nearestOpp, dist(q.x, q.y, o.x, o.y));
    }
    const openness = clamp(nearestOpp / 110, 0, 1);
    const forward = ((q.x - p.x) * dir) / PITCH_W;
    let score = align * 2.2 + openness * 1.1 + forward * 1.35 - d / 900;
    if (through) score += forward * 1.6 + (q.role === 'ST' ? 0.5 : 0);
    if (score > bestScore) { bestScore = score; best = q; }
  }
  return best;
}

function doPass(s, p, dirX, dirY, through) {
  const target = bestPassTarget(s, p, dirX, dirY, through);
  if (!target) return false;
  const boosts = teamBoosts(s, p.team);
  const err = p.team === 1 ? s.opp.passErr : 0.05 / (1 + boosts.pass);
  let tx = target.x + target.vx * 0.32;
  let ty = target.y + target.vy * 0.32;
  if (through) {
    tx += attackDir(p.team) * 72;
    ty += (target.y - PITCH_H / 2) * 0.12;
  }
  tx += randRange(s, -1, 1) * err * 42;
  ty += randRange(s, -1, 1) * err * 42;
  const d = dist(p.x, p.y, tx, ty);
  const speed = clamp(190 + d * 0.95, 230, PASS_SPEED_MAX) * (1 + boosts.pass * 0.5);
  kickBall(s, p, tx, ty, speed, through ? 26 : 0);
  s.ball.passTo = target.id;
  s.stats[p.team].passes++;
  s.events.push({ type: 'pass', x: p.x, y: p.y });
  if (p.team === 0) s.controlledId = target.id;
  return true;
}

function doShoot(s, p, power, aimY) {
  const boosts = teamBoosts(s, p.team);
  const gx = goalX(p.team);
  const gy = PITCH_H / 2 + aimY * (GOAL_HALF - 7);
  const q = chanceQuality(s, p);
  const skill = p.team === 1 ? s.opp.shotSkill : 0.6 + boosts.shot;
  let nearestDef = Infinity;
  for (const o of s.players) {
    if (o.team !== p.team) nearestDef = Math.min(nearestDef, dist(p.x, p.y, o.x, o.y));
  }
  const pressure = clamp(1 - nearestDef / 120, 0, 1);
  const errScale = (1 - skill) * 18 + pressure * 10 + power * power * 12 - q * 8;
  const ty = gy + randRange(s, -1, 1) * Math.max(3, errScale);
  const speed = (SHOT_SPEED_MIN + (SHOT_SPEED_MAX - SHOT_SPEED_MIN) * power) * (1 + boosts.shot * 0.3);
  const vz = 90 + power * 190; // the shot rises, then dips back to the line
  kickBall(s, p, gx, ty, speed, vz);
  s.ball.shotBy = p.id;
  s.ball.shotCounted = false;
  s.ball.passTo = -1;
  s.stats[p.team].shots++;
  s.events.push({ type: 'shot', x: p.x, y: p.y, power });
  addLog(s, 'play', p.name + ' lets fly' + (power > 0.75 ? ' — full power!' : '.'));
  return true;
}

function doTackle(s, p, slide) {
  const carrier = s.ball.owner >= 0 ? playerById(s, s.ball.owner) : null;
  const boosts = teamBoosts(s, p.team);
  const reach = (slide ? SLIDE_R : TACKLE_R) * (1 + boosts.tackle);
  if (slide) p.slideCd = 150;
  else p.tackleCd = 42;
  // Lunge toward the ball.
  const d = Math.max(1, dist(p.x, p.y, s.ball.x, s.ball.y));
  const lunge = slide ? 210 : 120;
  p.vx += ((s.ball.x - p.x) / d) * lunge;
  p.vy += ((s.ball.y - p.y) / d) * lunge;
  if (!carrier || carrier.team === p.team) return false;
  const cd = dist(p.x, p.y, carrier.x, carrier.y);
  if (cd > reach + PLAYER_R) {
    if (slide) {
      p.stun = 46;
      addLog(s, 'play', p.name + ' slides and misses — out of the play.');
    }
    return false;
  }
  const stamEdge = (p.stamina - carrier.stamina) / 220;
  const fleeing = (carrier.vx * (carrier.x - p.x) + carrier.vy * (carrier.y - p.y)) > 0 ? 0.12 : 0;
  const winP = clamp((slide ? 0.72 : 0.55) + stamEdge + boosts.tackle * 0.4 - fleeing, 0.08, 0.92);
  if (rand(s) < winP) {
    s.stats[p.team].tackles++;
    s.events.push({ type: 'tackle', x: p.x, y: p.y });
    addLog(s, 'play', pickLine(s, [
      p.name + (slide ? ' slides in and wins it clean!' : ' nips in and takes it.'),
      p.name + ' wins the duel — ball turned over.',
      'Strong challenge from ' + p.name + '.',
    ]), 'tackle');
    s.ball.owner = -1;
    s.ball.vx = ((p.x - carrier.x) / Math.max(1, cd)) * 60 + p.vx * 0.3;
    s.ball.vy = ((p.y - carrier.y) / Math.max(1, cd)) * 60 + p.vy * 0.3;
    s.ball.lastTouch = p.team;
    s.ball.passTo = -1;
    s.ball.shotBy = -1;
    s.chainTeam = p.team;
    s.passChain = 0;
    giveBall(s, p, 'tackle');
    return true;
  }
  if (slide) p.stun = 34;
  addLog(s, 'play', pickLine(s, [
    carrier.name + ' rides the challenge and keeps it.',
    carrier.name + ' shrugs off the tackle.',
    'Too strong — ' + carrier.name + ' holds on.',
  ]), 'ride');
  return false;
}

// ---------- AI brains ----------

// Where a player wants to be when their team does not have the ball at
// their feet: home shifted by the ball, compressed toward the play.
function shapeTarget(s, p) {
  const dir = attackDir(p.team);
  const ballShiftX = (s.ball.x / PITCH_W - 0.5) * 150 * dir;
  const ballShiftY = (s.ball.y - PITCH_H / 2) * 0.22;
  const hasBall = s.ball.owner >= 0 && playerById(s, s.ball.owner).team === p.team;
  const push = hasBall ? 34 * dir : -18 * dir;
  return {
    x: clamp(p.homeX + ballShiftX + push, 16, PITCH_W - 16),
    y: clamp(p.homeY + ballShiftY, 16, PITCH_H - 16),
  };
}

function moveToward(s, p, tx, ty, sprint) {
  const dx = tx - p.x;
  const dy = ty - p.y;
  const d = len(dx, dy);
  if (d < 3) return { mx: 0, my: 0, sprint: false };
  return { mx: dx / d, my: dy / d, sprint: !!sprint && d > 60 };
}

// What a ball carrier (AI) decides: shoot a good chance, pass under
// pressure, otherwise dribble into space toward goal.
function carrierDecision(s, p) {
  const dir = attackDir(p.team);
  const gx = goalX(p.team);
  const q = chanceQuality(s, p);
  const skill = p.team === 1 ? s.opp.shotSkill : 0.6;
  let nearestDef = null;
  let nearestD = Infinity;
  for (const o of s.players) {
    if (o.team === p.team) continue;
    const d = dist(p.x, p.y, o.x, o.y);
    if (d < nearestD) { nearestD = d; nearestDef = o; }
  }
  const shootLine = 0.22 + (1 - skill) * 0.07;
  if (q > shootLine && dist(p.x, p.y, gx, PITCH_H / 2) < 320) {
    const gk = s.players[(1 - p.team) * 7];
    const aimY = gk.y < PITCH_H / 2 ? 0.8 : -0.8;
    return { action: 'shoot', power: clamp(0.45 + q * 0.5, 0.3, 1), aimY };
  }
  const finalThird = p.team === 0 ? p.x > PITCH_W * 0.62 : p.x < PITCH_W * 0.38;
  if (nearestD < (finalThird ? 30 : 42) && rand(s) < 0.07) {
    const through = p.role === 'CM' || p.role === 'LM' || p.role === 'RM';
    return { action: 'pass', dirX: dir, dirY: (PITCH_H / 2 - p.y) / PITCH_H, through: through && rand(s) < 0.6 };
  }
  if (!finalThird && rand(s) < 0.015) {
    // Build-up: move it to a teammate standing in space ahead.
    const mate = bestPassTarget(s, p, dir, (PITCH_H / 2 - p.y) / PITCH_H, false);
    if (mate && (mate.x - p.x) * dir > 30) {
      return { action: 'pass', dirX: dir, dirY: (PITCH_H / 2 - p.y) / PITCH_H, through: false };
    }
  }
  // Dribble: toward goal, cutting inside when wide and bursting past a
  // closing defender rather than turning back into the press.
  let tx = gx;
  let ty = PITCH_H / 2 + (p.y - PITCH_H / 2) * 0.38;
  let burst = false;
  if (nearestDef && nearestD < 85) {
    const away = 1 - nearestD / 85;
    tx += (p.x - nearestDef.x) * away * 0.45;
    ty += (p.y - nearestDef.y) * away * 0.7;
    burst = nearestD < 62 && p.stamina > 18;
  }
  const mv = moveToward(s, p, tx, ty, burst || (nearestD > 58 && p.stamina > 26));
  return { action: 'move', ...mv };
}

// Off-ball attacking runs: forwards dart in behind, wide players hold
// width, the far midfielder arrives late at the edge of the box.
function attackingRun(s, p) {
  const dir = attackDir(p.team);
  const carrier = playerById(s, s.ball.owner);
  if (p.role === 'ST') {
    // Stay on the last line so a through ball has somewhere to go.
    const highX = p.team === 0 ? Math.max(carrier.x + 110, 610) : Math.min(carrier.x - 110, 210);
    return { x: clamp(highX, 30, PITCH_W - 30), y: clamp(PITCH_H / 2 + (p.y < PITCH_H / 2 ? -30 : 30), 20, PITCH_H - 20) };
  }
  if (p.role === 'LM' || p.role === 'RM') {
    const wide = p.role === 'LM' ? 36 : PITCH_H - 36;
    return { x: clamp(carrier.x + dir * 84, 20, PITCH_W - 20), y: wide };
  }
  if (p.role === 'CM') {
    return { x: clamp(carrier.x - dir * 46, 20, PITCH_W - 20), y: clamp(carrier.y + (p.y < carrier.y ? -52 : 52), 20, PITCH_H - 20) };
  }
  return shapeTarget(s, p);
}

function gkDecision(s, p) {
  const dir = attackDir(p.team);
  const ownGoalX = p.team === 0 ? 0 : PITCH_W;
  if (s.ball.owner === p.id) {
    if (p.gkHold > 0) return { action: 'move', mx: 0, my: 0, sprint: false };
    return { action: 'pass', dirX: dir, dirY: randRange(s, -0.4, 0.4), through: false };
  }
  // A shot is flying at my goal: dive toward where it will cross.
  if (s.ball.shotBy >= 0 && playerById(s, s.ball.shotBy).team !== p.team) {
    const vx = s.ball.vx;
    if (Math.abs(vx) > 40) {
      const tCross = (ownGoalX - s.ball.x) / vx;
      if (tCross > 0 && tCross < 1.2) {
        const ty = clamp(s.ball.y + s.ball.vy * tCross, PITCH_H / 2 - GOAL_HALF - 6, PITCH_H / 2 + GOAL_HALF + 6);
        return { action: 'move', ...moveToward(s, p, ownGoalX + dir * 14, ty, true) };
      }
    }
  }
  // Track the ball across the mouth, stepping out as it comes closer.
  const ballD = dist(p.x, p.y, s.ball.x, s.ball.y);
  const stepOut = clamp(1 - ballD / 320, 0, 1) * 26;
  const tx = ownGoalX + dir * (16 + stepOut);
  const ty = clamp(PITCH_H / 2 + (s.ball.y - PITCH_H / 2) * 0.62, PITCH_H / 2 - GOAL_HALF - 8, PITCH_H / 2 + GOAL_HALF + 8);
  // Loose ball close by: come and claim it.
  if (s.ball.owner < 0 && ballD < 64 && len(s.ball.vx, s.ball.vy) < 260) {
    return { action: 'move', ...moveToward(s, p, s.ball.x, s.ball.y, true) };
  }
  return { action: 'move', ...moveToward(s, p, tx, ty, false) };
}

function defenderDecision(s, p, pressRank) {
  const carrier = s.ball.owner >= 0 ? playerById(s, s.ball.owner) : null;
  const press = p.team === 1 ? s.opp.press : 0.55;
  if (s.ball.owner < 0) {
    // Loose ball: nearest goes, others shape.
    if (pressRank === 0) return { action: 'move', ...moveToward(s, p, s.ball.x + s.ball.vx * 0.12, s.ball.y + s.ball.vy * 0.12, true) };
    const t = shapeTarget(s, p);
    return { action: 'move', ...moveToward(s, p, t.x, t.y, false) };
  }
  if (!carrier || carrier.team === p.team) {
    const t = p.team === (s.ball.owner >= 0 ? carrier.team : -1) ? attackingRun(s, p) : shapeTarget(s, p);
    return { action: 'move', ...moveToward(s, p, t.x, t.y, false) };
  }
  const d = dist(p.x, p.y, carrier.x, carrier.y);
  if (pressRank === 0 && s.kickoffGrace <= 0) {
    // Press the carrier; tackle when close and set.
    if (d < TACKLE_R + 8 && p.tackleCd <= 0 && rand(s) < 0.14 + press * 0.3) {
      return { action: 'tackle', slide: d > TACKLE_R && rand(s) < 0.3 };
    }
    return { action: 'move', ...moveToward(s, p, carrier.x + carrier.vx * 0.1, carrier.y + carrier.vy * 0.1, d > 46) };
  }
  if (pressRank === 1 && press > 0.5) {
    // Second presser cuts the inside lane.
    const gx = p.team === 0 ? 0 : PITCH_W;
    const tx = carrier.x + (gx - carrier.x) * 0.22;
    const ty = carrier.y + (PITCH_H / 2 - carrier.y) * 0.22;
    return { action: 'move', ...moveToward(s, p, tx, ty, d > 90) };
  }
  const t = shapeTarget(s, p);
  const goalSideX = p.team === 0 ? Math.min(t.x, carrier.x - 30) : Math.max(t.x, carrier.x + 30);
  return { action: 'move', ...moveToward(s, p, goalSideX, t.y, false) };
}

function pressRankOf(s, p) {
  const carrier = s.ball.owner >= 0 ? playerById(s, s.ball.owner) : null;
  const anchor = carrier && carrier.team !== p.team ? carrier : s.ball;
  let rank = 0;
  const myD = dist(p.x, p.y, anchor.x, anchor.y);
  for (const q of s.players) {
    if (q.team !== p.team || q.id === p.id || q.role === 'GK') continue;
    if (dist(q.x, q.y, anchor.x, anchor.y) < myD) rank++;
  }
  return rank;
}

function aiDecision(s, p) {
  if (p.role === 'GK') return gkDecision(s, p);
  if (s.ball.owner === p.id) return carrierDecision(s, p);
  if (s.ball.passTo === p.id) {
    // The pass is coming to you: run onto its line and take the touch.
    const tx = s.ball.x + s.ball.vx * 0.16;
    const ty = s.ball.y + s.ball.vy * 0.16;
    return { action: 'move', ...moveToward(s, p, tx, ty, dist(p.x, p.y, tx, ty) > 70) };
  }
  const carrierTeam = s.ball.owner >= 0 ? playerById(s, s.ball.owner).team : -1;
  if (carrierTeam === p.team) {
    const t = attackingRun(s, p);
    return { action: 'move', ...moveToward(s, p, t.x, t.y, false) };
  }
  return defenderDecision(s, p, pressRankOf(s, p));
}

// ---------- player input handling ----------

function applyMove(s, p, mx, my, sprint) {
  const boosts = teamBoosts(s, p.team);
  const teamMult = p.team === 1 ? s.opp.speedMult : 1 + boosts.speed;
  const stamFrac = p.stamina / staminaCap(s, p.team);
  let speed = BASE_SPEED * p.speedBase * teamMult * (0.72 + 0.28 * stamFrac);
  if (s.ball.owner === p.id) speed *= DRIBBLE_MULT;
  const wantSprint = sprint && p.stamina > 2 && (mx !== 0 || my !== 0);
  if (wantSprint) {
    speed *= SPRINT_MULT;
    p.stamina = Math.max(0, p.stamina - SPRINT_DRAIN * TICK);
  } else {
    p.stamina = Math.min(staminaCap(s, p.team), p.stamina + STAMINA_REGEN * (1 + boosts.regen) * TICK);
  }
  const d = len(mx, my);
  if (d > 0.01) {
    const nx = mx / Math.max(1, d);
    const ny = my / Math.max(1, d);
    p.vx += (nx * speed - p.vx) * 0.32;
    p.vy += (ny * speed - p.vy) * 0.32;
    p.faceX = nx;
    p.faceY = ny;
  } else {
    p.vx *= 0.78;
    p.vy *= 0.78;
  }
}

function switchControlled(s) {
  const carrierTeam = s.ball.owner >= 0 ? playerById(s, s.ball.owner).team : -1;
  if (carrierTeam === 0) return; // control follows the ball in possession
  const cur = playerById(s, s.controlledId);
  let best = null;
  let bestD = Infinity;
  for (const p of s.players) {
    if (p.team !== 0 || p.role === 'GK' || p.id === s.controlledId) continue;
    const d = dist(p.x, p.y, s.ball.x, s.ball.y);
    if (d < bestD) { bestD = d; best = p; }
  }
  if (best && cur) s.controlledId = best.id;
}

function handlePlayerInput(s, input) {
  const p = playerById(s, s.controlledId);
  if (!p || p.stun > 0) return;
  if (input.switchPlayer) switchControlled(s);
  const hasBall = s.ball.owner === p.id;
  applyMove(s, p, input.mx || 0, input.my || 0, !!input.sprint);
  if (hasBall) {
    const dirX = (input.mx || 0) !== 0 || (input.my || 0) !== 0 ? input.mx : p.faceX;
    const dirY = (input.mx || 0) !== 0 || (input.my || 0) !== 0 ? input.my : p.faceY;
    if (input.shootHeld) {
      s.charging = true;
      s.charge = clamp(s.charge + TICK * 1.7, 0, 1);
    } else if (s.charging) {
      s.charging = false;
      const aimY = clamp((input.my || 0) * 1.4, -1, 1);
      doShoot(s, p, Math.max(0.25, s.charge), aimY === 0 ? (p.y < PITCH_H / 2 ? 0.7 : -0.7) : aimY);
      s.charge = 0;
    } else if (input.pass) {
      doPass(s, p, dirX, dirY, false);
    } else if (input.through) {
      doPass(s, p, dirX, dirY, true);
    }
  } else {
    s.charging = false;
    s.charge = 0;
    if (input.pass && p.tackleCd <= 0) doTackle(s, p, false);
    else if (input.through && p.slideCd <= 0) doTackle(s, p, true);
    else if (input.shootHeld && p.tackleCd <= 0) doTackle(s, p, false);
  }
}

// ---------- ball physics, goals, restarts ----------

function onGoal(s, scoringTeam) {
  const scorer = s.ball.shotBy >= 0 ? playerById(s, s.ball.shotBy) : playerById(s, s.ball.lastTouch * 7 + 6);
  s.score[scoringTeam]++;
  if (!s.ball.shotCounted) {
    s.stats[scoringTeam].onTarget++;
    s.ball.shotCounted = true;
  }
  const teamMove = s.chainTeam === scoringTeam && s.passChain >= 5;
  s.lastGoal = { team: scoringTeam, scorer: scorer.name, minute: matchMinute(s), teamMove, chain: s.passChain };
  s.events.push({ type: 'goal', team: scoringTeam, x: s.ball.x, y: s.ball.y });
  addLog(s, 'goal', 'GOAL! ' + scorer.name + ' scores for ' + (scoringTeam === 0 ? 'your side' : s.opp.name) + (teamMove ? ' — a ' + s.passChain + '-pass team move!' : '.'));
  if (scoringTeam === 0) {
    s.cupPoints += 100 + (teamMove ? 50 : 0);
  }
  s.phase = 'goal';
  s.pauseTicks = GOAL_PAUSE_TICKS;
  s.pauseKind = 'goal';
  s.ball.vx *= 0.25;
  s.ball.vy *= 0.25;
}

function restartBall(s, kind, team) {
  s.phase = 'play';
  s.pauseTicks = RESTART_PAUSE_TICKS;
  s.pauseKind = kind;
  s.ball.vx = 0;
  s.ball.vy = 0;
  s.ball.z = 0;
  s.ball.vz = 0;
  s.ball.shotBy = -1;
  s.ball.passTo = -1;
  s.passChain = 0;
  s.chainTeam = team;
  if (kind === 'goalkick') {
    const gk = s.players[team * 7];
    s.ball.x = gk.x;
    s.ball.y = gk.y;
    giveBall(s, gk, 'restart');
    addLog(s, 'play', 'Goal kick. ' + gk.name + ' restarts play.');
  } else if (kind === 'corner') {
    const cx = team === 0 ? PITCH_W - 14 : 14;
    const cy = s.ball.y < PITCH_H / 2 ? 14 : PITCH_H - 14;
    s.ball.x = cx;
    s.ball.y = cy;
    const taker = nearestPlayerToBall(s, team);
    taker.x = cx - attackDir(team) * 10;
    taker.y = cy;
    giveBall(s, taker, 'restart');
    addLog(s, 'play', 'Corner to ' + (team === 0 ? 'your side' : s.opp.name) + '.');
  } else {
    s.ball.y = clamp(s.ball.y, 10, PITCH_H - 10);
    const taker = nearestPlayerToBall(s, team);
    taker.x = s.ball.x;
    taker.y = s.ball.y + (s.ball.y < PITCH_H / 2 ? 10 : -10);
    giveBall(s, taker, 'restart');
    addLog(s, 'play', 'Throw-in. Play restarts.');
  }
  s.events.push({ type: 'restart', kind });
}

function stepBall(s) {
  const b = s.ball;
  if (b.owner >= 0) {
    const p = playerById(s, b.owner);
    const dribbleAhead = 13 + len(p.vx, p.vy) * 0.05;
    b.x = p.x + p.faceX * dribbleAhead;
    b.y = p.y + p.faceY * dribbleAhead;
    b.vx = p.vx;
    b.vy = p.vy;
    b.z = 0;
    b.vz = 0;
    return;
  }
  b.x += b.vx * TICK;
  b.y += b.vy * TICK;
  if (b.vz !== 0 || b.z > 0) {
    b.z += b.vz * TICK;
    b.vz -= 520 * TICK;
    if (b.z <= 0) { b.z = 0; b.vz = 0; }
  }
  const keep = Math.pow(BALL_FRICTION, TICK);
  b.vx *= keep;
  b.vy *= keep;

  // Goal posts: a shot can ping off the woodwork.
  for (const gx of [0, PITCH_W]) {
    for (const py of [PITCH_H / 2 - GOAL_HALF, PITCH_H / 2 + GOAL_HALF]) {
      if (dist(b.x, b.y, gx, py) < BALL_R + 3 && b.z < 26) {
        b.vx = -b.vx * 0.55;
        b.vy = (b.y - py) * 6;
        b.x += (gx === 0 ? 4 : -4);
        s.events.push({ type: 'post', x: gx, y: py });
        addLog(s, 'play', 'Off the post! So close.');
        if (b.shotBy >= 0 && !b.shotCounted) {
          s.stats[playerById(s, b.shotBy).team].onTarget++;
          b.shotCounted = true;
        }
        b.shotBy = -1;
      }
    }
  }

  // Goal line crossings.
  if (b.x < -BALL_R || b.x > PITCH_W + BALL_R) {
    const scoringTeam = b.x > PITCH_W ? 0 : 1;
    const defendingTeam = 1 - scoringTeam;
    if (Math.abs(b.y - PITCH_H / 2) <= GOAL_HALF && b.z < 40) {
      onGoal(s, scoringTeam);
    } else if (b.lastTouch === defendingTeam) {
      restartBall(s, 'corner', scoringTeam);
    } else {
      restartBall(s, 'goalkick', defendingTeam);
    }
    return;
  }
  if (b.y < -BALL_R || b.y > PITCH_H + BALL_R) {
    restartBall(s, 'throwin', 1 - b.lastTouch);
    return;
  }

  // Pickups, interceptions, and keeper saves.
  const speed = len(b.vx, b.vy);
  for (const p of s.players) {
    if (p.stun > 0) continue;
    const d = dist(p.x, p.y, b.x, b.y);
    const reach = (p.role === 'GK' ? PICKUP_R + (b.shotBy >= 0 ? 17 : 7) : PICKUP_R) + (b.passTo === p.id ? 10 : 0);
    if (d > reach || b.z > 30) continue;
    if (b.shotBy >= 0 && playerById(s, b.shotBy).team !== p.team) {
      // A shot reaches a defender or the keeper.
      if (p.role === 'GK') {
        const boosts = teamBoosts(s, p.team);
        const gkSkill = p.team === 1 ? s.opp.gkSkill : 0.58 + boosts.gk;
        const shooter = playerById(s, b.shotBy);
        const q = chanceQuality(s, shooter);
        const saveP = clamp(gkSkill + 0.18 - q * 0.5 - speed / 2600, 0.05, 0.92);
        if (!b.shotCounted) {
          s.stats[shooter.team].onTarget++;
          b.shotCounted = true;
        }
        if (rand(s) < saveP) {
          s.stats[p.team].saves++;
          s.events.push({ type: 'save', x: p.x, y: p.y });
          addLog(s, 'play', p.name + ' gets down and keeps it out!');
          if (rand(s) < 0.55) {
            giveBall(s, p, 'save');
          } else {
            b.vx = attackDir(p.team) * randRange(s, 120, 220);
            b.vy = randRange(s, -160, 160);
            b.shotBy = -1;
            b.lastTouch = p.team;
          }
          return;
        }
        continue; // beaten: the shot flies on
      }
      // Outfield block: the ball ricochets loose.
      if (rand(s) < 0.5) {
        b.vx = -b.vx * 0.35 + randRange(s, -60, 60);
        b.vy = -b.vy * 0.35 + randRange(s, -60, 60);
        b.lastTouch = p.team;
        b.shotBy = -1;
        s.events.push({ type: 'block', x: p.x, y: p.y });
        addLog(s, 'play', p.name + ' throws a body in the way!');
        return;
      }
      continue;
    }
    if (speed < 300 || b.passTo === p.id) {
      const wasPass = b.passTo >= 0;
      giveBall(s, p, wasPass && playerById(s, b.passTo).team !== p.team ? 'intercept' : 'pickup');
      return;
    }
    if (speed < 430 && rand(s) < 0.4) {
      giveBall(s, p, 'pickup');
      return;
    }
  }
}

function separatePlayers(s) {
  for (let i = 0; i < s.players.length; i++) {
    for (let j = i + 1; j < s.players.length; j++) {
      const a = s.players[i];
      const b = s.players[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = len(dx, dy);
      const min = PLAYER_R * 2 - 2;
      if (d > 0.01 && d < min) {
        const push = ((min - d) / d) * 0.5;
        a.x -= dx * push;
        a.y -= dy * push;
        b.x += dx * push;
        b.y += dy * push;
      }
    }
  }
}

function shootout(s) {
  // Golden goal could not separate them: five penalties each, then sudden
  // death. Conversion leans on finishing skill against the keeper.
  const pens = [0, 0];
  const p0 = clamp(0.70 + s.boosts.shot * 0.25 - s.opp.gkSkill * 0.18, 0.4, 0.9);
  const p1 = clamp(0.70 + s.opp.shotSkill * 0.2 - (0.58 + s.boosts.gk) * 0.18, 0.4, 0.9);
  addLog(s, 'play', 'Still level — penalties will decide it.');
  for (let round = 0; round < 25; round++) {
    if (rand(s) < p0) pens[0]++;
    if (rand(s) < p1) pens[1]++;
    if (round >= 4 && pens[0] !== pens[1]) break;
  }
  if (pens[0] === pens[1]) pens[s.stats[0].onTarget >= s.stats[1].onTarget ? 0 : 1]++;
  addLog(s, 'goal', 'Penalties: your side ' + pens[0] + ' — ' + pens[1] + ' ' + s.opp.short + '.');
  return pens;
}

function finishMatch(s, pens) {
  const [a, b] = s.score;
  const won = pens ? pens[0] > pens[1] : a > b;
  s.result = { score: [a, b], won, golden: s.goldenGoal, pens: pens || null };
  s.results.push({ matchIndex: s.matchIndex, opp: s.opp.name, score: [a, b], won, pens: pens || null });
  s.events.push({ type: 'whistle' });
  if (won) {
    s.cupPoints += 200 + (b === 0 ? 150 : 0) + s.stats[0].saves * 10 + s.stats[0].tackles * 5;
    if (!s.endless && s.matchIndex >= CUP_MATCHES - 1) {
      s.phase = 'trophy';
      addLog(s, 'goal', 'Full time — the cup is yours!');
    } else if (s.endless) {
      s.matchIndex++;
      s.offers = trainingOffers(s.matchIndex, s.seed);
      s.phase = 'training';
      addLog(s, 'play', 'Won. Pick a training focus for the next friendly.');
    } else {
      s.offers = trainingOffers(s.matchIndex + 1, s.seed);
      s.phase = 'training';
      addLog(s, 'play', 'Through to the next round. Pick a training focus.');
    }
  } else {
    s.phase = 'over';
    addLog(s, 'play', 'Full time. The cup run ends here — go again.');
  }
}

// ---------- the tick ----------

export function step(s, input) {
  s.events = [];
  s.tick++;
  if (s.phase === 'goal') {
    // Celebration: players drift toward the scorer, crowd in the render.
    s.pauseTicks--;
    for (const p of s.players) {
      p.vx *= 0.9;
      p.vy *= 0.9;
      p.x += p.vx * TICK;
      p.y += p.vy * TICK;
    }
    if (s.pauseTicks <= 0) {
      if (s.goldenGoal) {
        finishMatch(s);
      } else {
        s.phase = 'play';
        kickoff(s, 1 - s.lastGoal.team);
        s.events.push({ type: 'whistle' });
      }
    }
    return;
  }
  if (s.phase !== 'play') return;

  if (s.pauseTicks > 0) {
    s.pauseTicks--;
    for (const p of s.players) {
      p.vx *= 0.85;
      p.vy *= 0.85;
      p.x += p.vx * TICK;
      p.y += p.vy * TICK;
    }
    stepBall(s);
    return;
  }

  s.matchTick++;
  if (!s.halfAnnounced && s.matchTick >= HALF_TICK) {
    s.halfAnnounced = true;
    for (const p of s.players) p.stamina = Math.min(staminaCap(s, p.team), p.stamina + 30);
    addLog(s, 'play', 'Half time. Legs refreshed — second half to come.');
    s.events.push({ type: 'halftime' });
  }
  if (s.matchTick >= FULL_TICK) {
    if (s.score[0] === s.score[1] && !s.goldenGoal) {
      s.goldenGoal = true;
      addLog(s, 'play', 'Level at ninety — golden goal. Next goal wins it.');
      s.events.push({ type: 'golden' });
    } else if (s.goldenGoal && s.score[0] === s.score[1] && s.matchTick > FULL_TICK + 2400) {
      finishMatch(s, shootout(s));
      return;
    } else if (!s.goldenGoal) {
      finishMatch(s);
      return;
    }
  }

  // Possession and momentum sampling.
  const carrierTeam = s.ball.owner >= 0 ? playerById(s, s.ball.owner).team : s.ball.lastTouch;
  s.stats[carrierTeam].possession++;
  if (s.matchTick % 30 === 0) {
    s.momentum.push(s.ball.x / PITCH_W);
    if (s.momentum.length > 160) s.momentum.shift();
  }

  // Cooldowns and stuns.
  if (s.kickoffGrace > 0) s.kickoffGrace--;
  for (const p of s.players) {
    if (p.stun > 0) p.stun--;
    if (p.tackleCd > 0) p.tackleCd--;
    if (p.slideCd > 0) p.slideCd--;
    if (p.gkHold > 0) p.gkHold--;
  }

  // Auto-switch control to the nearest defender when out of possession.
  if (carrierTeam === 1) {
    const near = nearestPlayerToBall(s, 0);
    if (near && near.id !== s.controlledId) {
      const cur = playerById(s, s.controlledId);
      const curD = cur ? dist(cur.x, cur.y, s.ball.x, s.ball.y) : Infinity;
      if (dist(near.x, near.y, s.ball.x, s.ball.y) < curD - 26) s.controlledId = near.id;
    }
  }

  handlePlayerInput(s, input || {});

  // AI for everyone except the controlled player (and the whole CPU team).
  for (const p of s.players) {
    if (p.id === s.controlledId && p.team === 0) continue;
    if (p.stun > 0) {
      p.vx *= 0.8;
      p.vy *= 0.8;
      continue;
    }
    const d = aiDecision(s, p);
    if (d.action === 'shoot') doShoot(s, p, d.power, d.aimY);
    else if (d.action === 'pass') doPass(s, p, d.dirX, d.dirY, d.through);
    else if (d.action === 'tackle') doTackle(s, p, d.slide);
    else applyMove(s, p, d.mx, d.my, d.sprint);
  }

  // Integrate movement.
  for (const p of s.players) {
    if (p.id === s.controlledId && p.team === 0 && p.stun > 0) {
      p.vx *= 0.8;
      p.vy *= 0.8;
    }
    p.x = clamp(p.x + p.vx * TICK, 6, PITCH_W - 6);
    p.y = clamp(p.y + p.vy * TICK, 6, PITCH_H - 6);
    p.runPhase += len(p.vx, p.vy) * TICK * 0.55;
  }
  separatePlayers(s);
  stepBall(s);
}

// ---------- autopilot: plays the player's side for shots and tests ----------

export function autopilotInput(s) {
  const input = { mx: 0, my: 0, sprint: false, pass: false, through: false, shootHeld: false, switchPlayer: false };
  if (s.phase !== 'play') return input;
  const p = playerById(s, s.controlledId);
  if (!p) return input;
  if (s._autoCd > 0) s._autoCd--;

  if (s.ball.owner === p.id) {
    const q = chanceQuality(s, p);
    let nearestD = Infinity;
    for (const o of s.players) {
      if (o.team !== p.team) nearestD = Math.min(nearestD, dist(p.x, p.y, o.x, o.y));
    }
    if (s._autoCharge > 0) {
      s._autoCharge--;
      input.shootHeld = s._autoCharge > 0;
      input.my = p.y < PITCH_H / 2 ? -1 : 1;
      return input;
    }
    if (q > 0.24 && dist(p.x, p.y, PITCH_W, PITCH_H / 2) < 320) {
      s._autoCharge = 20;
      input.shootHeld = true;
      return input;
    }
    if (nearestD < 40 && s._autoCd <= 0) {
      const through = (p.role === 'CM' || p.role === 'LM' || p.role === 'RM') && rand(s) < 0.45;
      if (through) input.through = true;
      else input.pass = true;
      s._autoCd = 26;
      input.mx = 1;
      input.my = (PITCH_H / 2 - p.y) / PITCH_H;
      return input;
    }
    const d = carrierDecision(s, p);
    if (d.action === 'move') {
      input.mx = d.mx;
      input.my = d.my;
      input.sprint = d.sprint;
    } else if (d.action === 'pass') {
      input.pass = true;
      input.mx = d.dirX;
      input.my = d.dirY;
    }
    return input;
  }

  // A pass is coming to the controlled player: run onto it.
  if (s.ball.passTo === p.id) {
    const tx = s.ball.x + s.ball.vx * 0.16;
    const ty = s.ball.y + s.ball.vy * 0.16;
    const mv = moveToward(s, p, tx, ty, dist(p.x, p.y, tx, ty) > 70);
    input.mx = mv.mx;
    input.my = mv.my;
    input.sprint = mv.sprint;
    return input;
  }

  // Out of possession: hunt the ball goal-side, tackle when set.
  const carrier = s.ball.owner >= 0 ? playerById(s, s.ball.owner) : null;
  const target = carrier && carrier.team === 1 ? carrier : s.ball;
  const d = dist(p.x, p.y, target.x, target.y);
  const gx = 0;
  const tx = target.x + (gx - target.x) * 0.10;
  const ty = target.y + (PITCH_H / 2 - target.y) * 0.10;
  const mv = moveToward(s, p, tx, ty, d > 40);
  input.mx = mv.mx;
  input.my = mv.my;
  input.sprint = mv.sprint;
  if (carrier && carrier.team === 1 && d < TACKLE_R + 6 && p.tackleCd <= 0 && s._autoCd <= 0) {
    input.pass = true; // tackle
    s._autoCd = 30;
  }
  return input;
}

export function autopilotRun(seed, maxTicks) {
  const s = createGame(seed);
  startCup(s);
  let guard = 0;
  while (guard < (maxTicks || 400000)) {
    if (s.phase === 'training') {
      chooseTraining(s, s.offers[0]);
      continue;
    }
    if (s.phase === 'trophy' || s.phase === 'over') break;
    step(s, autopilotInput(s));
    guard++;
  }
  return { phase: s.phase, results: s.results, cupPoints: s.cupPoints, ticks: guard, digest: stateDigest(s) };
}

export function stateDigest(s) {
  let h = 2166136261 >>> 0;
  const mix = (n) => {
    h ^= (n | 0) & 0xffffffff;
    h = Math.imul(h, 16777619);
  };
  mix(s.tick);
  mix(s.matchTick);
  mix(s.score[0] * 100 + s.score[1]);
  mix(Math.round(s.ball.x * 10));
  mix(Math.round(s.ball.y * 10));
  mix(s.ball.owner + 2);
  mix(s.rngA);
  for (const p of s.players) {
    mix(Math.round(p.x * 10));
    mix(Math.round(p.y * 10));
    mix(Math.round(p.stamina));
  }
  return (h >>> 0).toString(16);
}

// Read-only helpers for the HUD and the tests.
export function possessionPct(s) {
  const a = s.stats[0].possession;
  const b = s.stats[1].possession;
  if (a + b === 0) return 50;
  return Math.round((a / (a + b)) * 100);
}

export function controlledPlayer(s) {
  return playerById(s, s.controlledId);
}

export function ballCarrier(s) {
  return s.ball.owner >= 0 ? playerById(s, s.ball.owner) : null;
}

export function teamStaminaAvg(s, team) {
  let sum = 0;
  for (const p of s.players) if (p.team === team) sum += p.stamina / staminaCap(s, team);
  return sum / 7;
}
