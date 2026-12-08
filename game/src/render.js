// PRESS & STRIKE — canvas rendering. Pure presentation: reads logic state
// and draws the stadium, the pitch with its markings and crowd, both teams
// in readable kits, the ball (with height, shadow, and trail), the
// scoreboard and clock, and a side panel carrying the momentum graph, the
// live chance readout, stamina bars, match stats, and commentary. All art
// is drawn with canvas paths (no external assets), so the game works
// offline and every frame is reproducible from the game state.

import {
  PITCH_W, PITCH_H, GOAL_HALF, CUP_MATCHES, TRAINING_CARDS,
  chanceQuality, chanceHint, bestPassTarget, clockText, matchMinute,
  possessionPct, ballCarrier, controlledPlayer, teamStaminaAvg, opponentFor,
} from './logic.js';

const PX = 18; // pitch rect on the canvas
const PY = 56;
const PANEL_X = 852;
const PANEL_W = 410;
const INK = '#e8f4ff';
const DIM = '#9db8cc';
const TEAM0 = '#14b8a6';
const TEAM0_TRIM = '#0b5e54';
const GK0 = '#f59e0b';

function crowdDots() {
  // Deterministic stand dots around the pitch (visual only).
  let a = 987654321 >>> 0;
  const rnd = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const dots = [];
  const hues = [210, 160, 45, 0, 265, 190];
  for (let i = 0; i < 520; i++) {
    const side = i % 4;
    let x;
    let y;
    if (side === 0) { x = rnd() * PITCH_W; y = 2 + rnd() * 8; }
    else if (side === 1) { x = rnd() * PITCH_W; y = PITCH_H - 10 + rnd() * 8; }
    else if (side === 2) { x = 1 + rnd() * 7; y = rnd() * PITCH_H; }
    else { x = PITCH_W - 8 + rnd() * 7; y = rnd() * PITCH_H; }
    dots.push({ x, y, hue: hues[Math.floor(rnd() * hues.length)], ph: rnd() * 6.28 });
  }
  return dots;
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.w = 1280;
    this.h = 480;
    this.crowd = crowdDots();
    this.crowdEnergy = 0;
    this.confetti = [];
    this.popups = [];
    this.ballTrail = [];
    this.banner = '';
    this.bannerTicks = 0;
    this.flashTicks = 0;
    this.shake = 0;
  }

  applyEvents(events) {
    for (const e of events) {
      if (e.type === 'goal') {
        this.crowdEnergy = 1;
        this.lastGoalSide = e.team === 0 ? 1 : 0;
        this.flashTicks = 26;
        this.shake = 7;
        for (let i = 0; i < 150; i++) {
          const a = (i * 2654435761 % 628) / 100;
          const sp = 1.2 + ((i * 97) % 40) / 14;
          this.confetti.push({
            x: PX + e.x, y: PY + e.y,
            vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 2.4,
            life: 150 + (i % 60), hue: [174, 45, 0, 265, 210][i % 5], rot: a,
          });
        }
        this.popups.push({ x: PX + e.x, y: PY + e.y - 26, text: e.team === 0 ? '+100' : 'CONCEDED', life: 110, color: e.team === 0 ? '#5eead4' : '#fda4af' });
      } else if (e.type === 'save') {
        this.crowdEnergy = Math.max(this.crowdEnergy, 0.55);
        this.popups.push({ x: PX + e.x, y: PY + e.y - 22, text: 'SAVED', life: 80, color: '#fde68a' });
      } else if (e.type === 'post') {
        this.popups.push({ x: PX + e.x, y: PY + e.y - 20, text: 'OFF THE POST', life: 90, color: '#fde68a' });
        this.shake = 3;
      } else if (e.type === 'tackle') {
        this.popups.push({ x: PX + e.x, y: PY + e.y - 20, text: 'WON IT', life: 60, color: '#a7f3d0' });
      } else if (e.type === 'block') {
        this.popups.push({ x: PX + e.x, y: PY + e.y - 20, text: 'BLOCKED', life: 60, color: '#e2e8f0' });
      } else if (e.type === 'halftime') {
        this.banner = 'HALF TIME — legs refreshed';
        this.bannerTicks = 170;
      } else if (e.type === 'golden') {
        this.banner = 'GOLDEN GOAL — next goal wins it';
        this.bannerTicks = 220;
        this.crowdEnergy = 0.8;
      } else if (e.type === 'restart') {
        this.banner = e.kind === 'corner' ? 'CORNER' : e.kind === 'goalkick' ? 'GOAL KICK' : 'THROW-IN';
        this.bannerTicks = 70;
      }
    }
  }

  draw(s) {
    const c = this.ctx;
    this.crowdEnergy *= 0.985;
    if (this.bannerTicks > 0) this.bannerTicks--;
    if (this.flashTicks > 0) this.flashTicks--;
    let sx = 0;
    let sy = 0;
    if (this.shake > 0) {
      sx = Math.sin(s.tick * 2.1) * this.shake;
      sy = Math.cos(s.tick * 1.7) * this.shake * 0.6;
      this.shake *= 0.86;
      if (this.shake < 0.2) this.shake = 0;
    }
    c.save();
    c.translate(sx, sy);
    this.drawStadium(s);
    this.drawScoreboard(s);
    this.drawPitch(s);
    this.drawCrowd(s);
    this.drawShotCone(s);
    this.drawBallTrail(s);
    for (const p of s.players) this.drawPlayer(s, p);
    this.drawBall(s);
    this.drawPanel(s);
    this.drawTicker(s);
    this.drawConfetti();
    this.drawPopups();
    if (s.phase === 'goal' && s.lastGoal) this.drawGoalBanner(s);
    else if (this.bannerTicks > 0) this.drawBanner(this.banner);
    if (s.goldenGoal && s.phase === 'play') this.drawGoldenTag(s);
    c.restore();
  }

  drawStadium(s) {
    const c = this.ctx;
    const g = c.createLinearGradient(0, 0, 0, this.h);
    g.addColorStop(0, '#071426');
    g.addColorStop(0.55, '#0a1f33');
    g.addColorStop(1, '#05101e');
    c.fillStyle = g;
    c.fillRect(0, 0, this.w, this.h);
    // Floodlight glows in the corners.
    for (const [x, y] of [[60, 30], [1220, 30], [60, 455], [1220, 455]]) {
      const rg = c.createRadialGradient(x, y, 4, x, y, 190);
      rg.addColorStop(0, 'rgba(190,230,255,0.16)');
      rg.addColorStop(1, 'rgba(190,230,255,0)');
      c.fillStyle = rg;
      c.fillRect(x - 190, y - 190, 380, 380);
    }
    c.fillStyle = 'rgba(125,211,252,0.06)';
    c.fillRect(PANEL_X - 8, PY - 6, PANEL_W + 16, PITCH_H + 12);
  }

  drawScoreboard(s) {
    const c = this.ctx;
    c.fillStyle = 'rgba(4,12,24,0.92)';
    c.fillRect(0, 0, this.w, 48);
    c.fillStyle = 'rgba(94,234,212,0.5)';
    c.fillRect(0, 47, this.w, 1);
    c.textBaseline = 'middle';
    c.textAlign = 'left';
    c.fillStyle = '#5eead4';
    c.font = '800 17px system-ui, sans-serif';
    c.fillText('PRESS & STRIKE', 16, 17);
    c.fillStyle = DIM;
    c.font = '600 10.5px system-ui, sans-serif';
    const stage = s.endless ? 'ENDLESS FRIENDLIES' : 'THREE-MATCH CUP · MATCH ' + (s.matchIndex + 1) + ' OF ' + CUP_MATCHES;
    c.fillText(stage + '  ·  vs ' + s.opp.name.toUpperCase(), 16, 35);
    // Center score block.
    const cx = 430;
    c.textAlign = 'center';
    c.fillStyle = TEAM0;
    c.font = '800 13px system-ui, sans-serif';
    c.fillText('YOU', cx - 108, 24);
    c.fillStyle = s.opp.kit;
    c.fillText(s.opp.short, cx + 108, 24);
    c.fillStyle = '#ffffff';
    c.font = '900 27px system-ui, sans-serif';
    c.fillText(s.score[0] + ' — ' + s.score[1], cx, 24);
    c.fillStyle = '#fde68a';
    c.font = '800 19px ui-monospace, monospace';
    c.fillText(clockText(s) + (s.goldenGoal ? ' GG' : ''), cx + 196, 24);
    c.fillStyle = DIM;
    c.font = '600 10px system-ui, sans-serif';
    c.fillText(matchMinute(s) < 45 ? '1ST HALF' : '2ND HALF', cx + 196, 39);
    // Right: cup points and training taken.
    c.textAlign = 'right';
    c.fillStyle = '#fde68a';
    c.font = '800 15px system-ui, sans-serif';
    c.fillText('CUP POINTS ' + s.cupPoints, 1264, 17);
    c.fillStyle = DIM;
    c.font = '600 10.5px system-ui, sans-serif';
    const trained = s.trainingTaken.length
      ? 'Training: ' + s.trainingTaken.map((id) => (TRAINING_CARDS.find((c) => c.id === id) || {}).title || id).join(' · ')
      : 'No training yet — win to earn a card';
    c.fillText(trained, 1264, 35);
    c.textAlign = 'left';
  }

  drawPitch(s) {
    const c = this.ctx;
    c.save();
    c.translate(PX, PY);
    // Mowing stripes.
    const stripes = 10;
    for (let i = 0; i < stripes; i++) {
      c.fillStyle = i % 2 === 0 ? '#177245' : '#145c39';
      c.fillRect((PITCH_W / stripes) * i, 0, PITCH_W / stripes + 1, PITCH_H);
    }
    // Final-third tint so territory reads at a glance.
    c.fillStyle = 'rgba(94,234,212,0.05)';
    c.fillRect(PITCH_W * (2 / 3), 0, PITCH_W / 3, PITCH_H);
    c.fillStyle = 'rgba(244,114,182,0.04)';
    c.fillRect(0, 0, PITCH_W / 3, PITCH_H);
    // Markings.
    c.strokeStyle = 'rgba(255,255,255,0.88)';
    c.lineWidth = 2;
    c.strokeRect(10, 10, PITCH_W - 20, PITCH_H - 20);
    c.beginPath();
    c.moveTo(PITCH_W / 2, 10);
    c.lineTo(PITCH_W / 2, PITCH_H - 10);
    c.stroke();
    c.beginPath();
    c.arc(PITCH_W / 2, PITCH_H / 2, 52, 0, Math.PI * 2);
    c.stroke();
    c.fillStyle = 'rgba(255,255,255,0.9)';
    c.beginPath();
    c.arc(PITCH_W / 2, PITCH_H / 2, 3, 0, Math.PI * 2);
    c.fill();
    for (const side of [0, 1]) {
      const gx = side === 0 ? 10 : PITCH_W - 10;
      const dir = side === 0 ? 1 : -1;
      // Penalty box and six-yard box.
      c.strokeRect(side === 0 ? gx : gx - 96, PITCH_H / 2 - 96, 96, 192);
      c.strokeRect(side === 0 ? gx : gx - 38, PITCH_H / 2 - 48, 38, 96);
      c.beginPath();
      c.arc(gx + dir * 66, PITCH_H / 2, 3, 0, Math.PI * 2);
      c.fill();
      // Penalty arc.
      c.beginPath();
      c.arc(gx + dir * 66, PITCH_H / 2, 40, side === 0 ? -0.93 : Math.PI - 0.93, side === 0 ? 0.93 : Math.PI + 0.93);
      c.stroke();
      this.drawGoal(gx, dir, side);
    }
    // Corner arcs.
    for (const [x, y, a0] of [[10, 10, 0], [PITCH_W - 10, 10, Math.PI / 2], [PITCH_W - 10, PITCH_H - 10, Math.PI], [10, PITCH_H - 10, Math.PI * 1.5]]) {
      c.beginPath();
      c.arc(x, y, 9, a0, a0 + Math.PI / 2);
      c.stroke();
    }
    c.restore();
  }

  drawGoal(gx, dir, side) {
    const c = this.ctx;
    const top = PITCH_H / 2 - GOAL_HALF;
    const depth = 14;
    const flash = this.flashTicks > 0 && this.lastGoalSide === side;
    c.fillStyle = flash ? 'rgba(253,224,71,0.35)' : 'rgba(255,255,255,0.10)';
    c.fillRect(side === 0 ? gx - depth : gx, top, depth, GOAL_HALF * 2);
    c.strokeStyle = 'rgba(255,255,255,0.45)';
    c.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      c.beginPath();
      c.moveTo(side === 0 ? gx - depth : gx, top + (GOAL_HALF * 2 * i) / 4);
      c.lineTo(side === 0 ? gx : gx + depth, top + (GOAL_HALF * 2 * i) / 4);
      c.stroke();
    }
    c.fillStyle = '#ffffff';
    c.fillRect(gx - 2, top - 3, 4, 6);
    c.fillRect(gx - 2, top + GOAL_HALF * 2 - 3, 4, 6);
    c.strokeStyle = '#ffffff';
    c.lineWidth = 2.5;
    c.beginPath();
    c.moveTo(gx, top);
    c.lineTo(gx, top + GOAL_HALF * 2);
    c.stroke();
  }

  drawCrowd(s) {
    const c = this.ctx;
    c.save();
    c.translate(PX, PY);
    const bounce = this.crowdEnergy * 3.2 + 0.4;
    for (const d of this.crowd) {
      const y = d.y + Math.sin(s.tick * 0.22 + d.ph) * bounce * 0.4;
      c.fillStyle = 'hsl(' + d.hue + ',55%,' + (52 + this.crowdEnergy * 14) + '%)';
      c.fillRect(d.x, y, 2.4, 2.4);
    }
    c.restore();
  }

  drawShotCone(s) {
    const carrier = ballCarrier(s);
    if (!carrier || s.phase !== 'play') return;
    const c = this.ctx;
    const q = chanceQuality(s, carrier);
    c.save();
    c.translate(PX, PY);
    if (carrier.team === 0 && q > 0.04) {
      // The two post lines: the angle the shot has to beat.
      c.strokeStyle = 'rgba(253,224,71,' + (0.35 + q * 0.5) + ')';
      c.lineWidth = 1.6;
      c.setLineDash([6, 5]);
      for (const py of [PITCH_H / 2 - GOAL_HALF + 4, PITCH_H / 2 + GOAL_HALF - 4]) {
        c.beginPath();
        c.moveTo(carrier.x, carrier.y);
        c.lineTo(PITCH_W, py);
        c.stroke();
      }
      c.setLineDash([]);
      c.fillStyle = 'rgba(253,224,71,0.10)';
      c.beginPath();
      c.moveTo(carrier.x, carrier.y);
      c.lineTo(PITCH_W, PITCH_H / 2 - GOAL_HALF + 4);
      c.lineTo(PITCH_W, PITCH_H / 2 + GOAL_HALF - 4);
      c.closePath();
      c.fill();
    }
    if (carrier.team === 0) {
      // The pass the game is offering: best lane from here.
      const target = bestPassTarget(s, carrier, carrier.faceX, carrier.faceY, false);
      if (target && q < 0.34) {
        c.strokeStyle = 'rgba(94,234,212,0.55)';
        c.lineWidth = 1.6;
        c.setLineDash([3, 6]);
        c.beginPath();
        c.moveTo(carrier.x, carrier.y);
        c.lineTo(target.x + target.vx * 0.3, target.y + target.vy * 0.3);
        c.stroke();
        c.setLineDash([]);
        c.strokeStyle = 'rgba(94,234,212,0.8)';
        c.beginPath();
        c.arc(target.x, target.y, 15, 0, Math.PI * 2);
        c.stroke();
      }
      if (s.charging) {
        // Power bar over the carrier while the shot charges.
        c.fillStyle = 'rgba(0,0,0,0.55)';
        c.fillRect(carrier.x - 22, carrier.y - 30, 44, 6);
        c.fillStyle = s.charge > 0.8 ? '#f87171' : '#fde68a';
        c.fillRect(carrier.x - 22, carrier.y - 30, 44 * s.charge, 6);
      }
    }
    c.restore();
  }

  drawBallTrail(s) {
    this.ballTrail.push({ x: s.ball.x, y: s.ball.y, z: s.ball.z });
    if (this.ballTrail.length > 12) this.ballTrail.shift();
    const c = this.ctx;
    c.save();
    c.translate(PX, PY);
    for (let i = 0; i < this.ballTrail.length; i++) {
      const t = this.ballTrail[i];
      const a = (i / this.ballTrail.length) * 0.35;
      c.fillStyle = 'rgba(255,255,255,' + a + ')';
      c.beginPath();
      c.arc(t.x, t.y - t.z * 0.35, 2 + (t.z > 2 ? 1.5 : 0), 0, Math.PI * 2);
      c.fill();
    }
    c.restore();
  }

  drawPlayer(s, p) {
    const c = this.ctx;
    const x = PX + p.x;
    const bob = Math.sin(p.runPhase * 6) * (Math.hypot(p.vx, p.vy) > 20 ? 1.1 : 0);
    const jump = s.phase === 'goal' && s.lastGoal && s.lastGoal.team === p.team ? Math.abs(Math.sin(s.tick * 0.25 + p.slot)) * 5 : 0;
    const y = PY + p.y + bob - jump;
    const kit = p.role === 'GK' ? (p.team === 0 ? GK0 : '#94a3b8') : (p.team === 0 ? TEAM0 : s.opp.kit);
    const trim = p.role === 'GK' ? '#7c4a03' : (p.team === 0 ? TEAM0_TRIM : s.opp.trim);
    // Shadow.
    c.fillStyle = 'rgba(0,0,0,0.30)';
    c.beginPath();
    c.ellipse(x, PY + p.y + 9, 10, 3.6, 0, 0, Math.PI * 2);
    c.fill();
    // Controlled marker.
    if (p.id === s.controlledId && s.phase === 'play') {
      c.strokeStyle = '#fde047';
      c.lineWidth = 2.2;
      c.beginPath();
      c.arc(x, y, 15.5, 0, Math.PI * 2);
      c.stroke();
      c.fillStyle = '#fde047';
      c.beginPath();
      c.moveTo(x - 5, y - 24);
      c.lineTo(x + 5, y - 24);
      c.lineTo(x, y - 17);
      c.closePath();
      c.fill();
      // Stamina arc under the controlled player.
      const frac = p.stamina / 100;
      c.strokeStyle = frac > 0.35 ? '#5eead4' : '#f87171';
      c.lineWidth = 2.6;
      c.beginPath();
      c.arc(x, y, 18, Math.PI * 0.75, Math.PI * 0.75 + Math.PI * 1.5 * Math.min(1, frac));
      c.stroke();
    }
    if (s.ball.owner === p.id) {
      c.strokeStyle = 'rgba(255,255,255,0.75)';
      c.lineWidth = 1.4;
      c.beginPath();
      c.arc(x, y, 13.5, 0, Math.PI * 2);
      c.stroke();
    }
    // Body: shirt, shorts band, head toward facing.
    c.fillStyle = kit;
    c.beginPath();
    c.arc(x, y, 11, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = trim;
    c.lineWidth = 2;
    c.stroke();
    c.fillStyle = trim;
    c.beginPath();
    c.arc(x, y, 11, Math.PI * 0.15, Math.PI * 0.85);
    c.lineTo(x, y);
    c.fill();
    c.fillStyle = '#f2c79b';
    c.beginPath();
    c.arc(x + p.faceX * 4, y + p.faceY * 4 - 1, 4.4, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#ffffff';
    c.font = '800 9px system-ui, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(String(p.num), x, y + 4.5);
    c.textAlign = 'left';
    if (p.stun > 0) {
      c.fillStyle = '#fde68a';
      c.font = '800 11px system-ui, sans-serif';
      c.textAlign = 'center';
      c.fillText('✦', x, y - 18);
      c.textAlign = 'left';
    }
  }

  drawBall(s) {
    const c = this.ctx;
    const b = s.ball;
    const x = PX + b.x;
    const groundY = PY + b.y;
    const lift = b.z * 0.35;
    c.fillStyle = 'rgba(0,0,0,' + Math.max(0.12, 0.34 - b.z * 0.002) + ')';
    c.beginPath();
    c.ellipse(x, groundY + 4, 6 + b.z * 0.02, 2.6, 0, 0, Math.PI * 2);
    c.fill();
    const r = 6 + b.z * 0.045;
    c.fillStyle = '#ffffff';
    c.beginPath();
    c.arc(x, groundY - lift, r, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = '#1e293b';
    c.lineWidth = 1;
    c.stroke();
    c.fillStyle = '#1e293b';
    const spin = s.tick * 0.12;
    for (let i = 0; i < 3; i++) {
      const a = spin + (i * Math.PI * 2) / 3;
      c.beginPath();
      c.arc(x + Math.cos(a) * r * 0.55, groundY - lift + Math.sin(a) * r * 0.55, r * 0.22, 0, Math.PI * 2);
      c.fill();
    }
  }

  panelBox(y, h, title) {
    const c = this.ctx;
    c.fillStyle = 'rgba(6,18,34,0.88)';
    c.fillRect(PANEL_X, y, PANEL_W, h);
    c.strokeStyle = 'rgba(125,211,252,0.22)';
    c.lineWidth = 1;
    c.strokeRect(PANEL_X, y, PANEL_W, h);
    c.fillStyle = '#7dd3fc';
    c.font = '800 10.5px system-ui, sans-serif';
    c.textBaseline = 'alphabetic';
    c.fillText(title, PANEL_X + 10, y + 15);
  }

  drawPanel(s) {
    const c = this.ctx;
    let y = PY;
    // Momentum graph.
    this.panelBox(y, 66, 'MATCH MOMENTUM — territory over time');
    const gx = PANEL_X + 10;
    const gw = PANEL_W - 20;
    const gy = y + 22;
    const gh = 30;
    c.strokeStyle = 'rgba(255,255,255,0.25)';
    c.beginPath();
    c.moveTo(gx, gy + gh / 2);
    c.lineTo(gx + gw, gy + gh / 2);
    c.stroke();
    if (s.momentum.length > 1) {
      c.beginPath();
      s.momentum.forEach((m, i) => {
        const x = gx + (i / 159) * gw;
        const yy = gy + gh - m * gh;
        if (i === 0) c.moveTo(x, yy);
        else c.lineTo(x, yy);
      });
      c.strokeStyle = '#5eead4';
      c.lineWidth = 2;
      c.stroke();
      c.lineTo(gx + ((s.momentum.length - 1) / 159) * gw, gy + gh / 2);
      c.lineTo(gx, gy + gh / 2);
      c.closePath();
      c.fillStyle = 'rgba(94,234,212,0.14)';
      c.fill();
    }
    c.fillStyle = DIM;
    c.font = '600 10px system-ui, sans-serif';
    c.fillText('Possession  YOU ' + possessionPct(s) + '%', gx, y + 62);
    c.textAlign = 'right';
    c.fillText(s.opp.short + ' ' + (100 - possessionPct(s)) + '%', gx + gw, y + 62);
    c.textAlign = 'left';
    y += 70;

    // Chance readout.
    this.panelBox(y, 62, 'THE CHANCE — shape it, then strike');
    const carrier = ballCarrier(s);
    c.font = '700 12px system-ui, sans-serif';
    if (carrier && carrier.team === 0) {
      const q = chanceQuality(s, carrier);
      c.fillStyle = q > 0.3 ? '#fde68a' : INK;
      c.font = '900 22px system-ui, sans-serif';
      c.fillText(Math.round(q * 100) + '%', gx, y + 38);
      c.font = '600 11px system-ui, sans-serif';
      c.fillStyle = DIM;
      c.fillText('chance quality · ' + carrier.name + ' on the ball', gx + 64, y + 30);
      c.fillStyle = 'rgba(255,255,255,0.12)';
      c.fillRect(gx + 64, y + 36, 200, 5);
      c.fillStyle = '#fde68a';
      c.fillRect(gx + 64, y + 36, 200 * q, 5);
      c.fillStyle = INK;
      c.font = '600 11px system-ui, sans-serif';
      c.fillText(chanceHint(s, carrier), gx, y + 56);
    } else if (carrier) {
      c.fillStyle = '#fda4af';
      c.font = '800 15px system-ui, sans-serif';
      c.fillText('PRESS! Win it back', gx, y + 32);
      c.fillStyle = DIM;
      c.font = '600 11px system-ui, sans-serif';
      c.fillText(carrier.name + ' carries for ' + s.opp.short + '. Cut the inside lane, tackle when set.', gx, y + 50);
    } else {
      c.fillStyle = INK;
      c.font = '800 15px system-ui, sans-serif';
      c.fillText('Loose ball — first to it wins it', gx, y + 32);
      c.fillStyle = DIM;
      c.font = '600 11px system-ui, sans-serif';
      c.fillText('Sprint onto it, then move it before the press arrives.', gx, y + 50);
    }
    // Pass-chain pips.
    c.font = '600 10px system-ui, sans-serif';
    c.fillStyle = DIM;
    c.fillText('Team move', gx + 286, y + 30);
    for (let i = 0; i < 5; i++) {
      c.fillStyle = s.chainTeam === 0 && s.passChain > i ? '#5eead4' : 'rgba(255,255,255,0.16)';
      c.beginPath();
      c.arc(gx + 292 + i * 16, y + 42, 5, 0, Math.PI * 2);
      c.fill();
    }
    c.fillStyle = DIM;
    c.fillText(s.chainTeam === 0 ? s.passChain + ' passes' : '—', gx + 286, y + 58);
    y += 66;

    // Stamina.
    this.panelBox(y, 50, 'STAMINA — sprinting empties the tank');
    const me = controlledPlayer(s);
    const rows = [
      ['You · ' + (me ? me.name : ''), me ? me.stamina / 100 : 0, '#5eead4'],
      ['Your side', teamStaminaAvg(s, 0), '#2dd4bf'],
      [s.opp.short, teamStaminaAvg(s, 1), s.opp.kit],
    ];
    rows.forEach(([label, frac, color], i) => {
      const ry = y + 24 + i * 9;
      c.fillStyle = DIM;
      c.font = '600 9.5px system-ui, sans-serif';
      c.fillText(label, gx, ry + 3);
      c.fillStyle = 'rgba(255,255,255,0.12)';
      c.fillRect(gx + 110, ry - 3, 230, 5);
      c.fillStyle = color;
      c.fillRect(gx + 110, ry - 3, 230 * Math.min(1, frac), 5);
    });
    y += 54;

    // Stats table.
    this.panelBox(y, 74, 'MATCH STATS');
    const st = s.stats;
    const statRows = [
      ['Shots', st[0].shots, st[1].shots],
      ['On target', st[0].onTarget, st[1].onTarget],
      ['Passes', st[0].passesDone + '/' + st[0].passes, st[1].passesDone + '/' + st[1].passes],
      ['Tackles won', st[0].tackles, st[1].tackles],
      ['Saves', st[0].saves, st[1].saves],
    ];
    c.font = '700 10.5px system-ui, sans-serif';
    c.fillStyle = TEAM0;
    c.fillText('YOU', gx + 190, y + 15);
    c.fillStyle = s.opp.kit;
    c.fillText(s.opp.short, gx + 300, y + 15);
    statRows.forEach(([label, a, b], i) => {
      const ry = y + 30 + i * 11;
      c.fillStyle = DIM;
      c.font = '600 10.5px system-ui, sans-serif';
      c.fillText(label, gx, ry);
      c.fillStyle = INK;
      c.font = '800 11px ui-monospace, monospace';
      c.fillText(String(a), gx + 190, ry);
      c.fillText(String(b), gx + 300, ry);
    });
    y += 78;

    // Commentary.
    this.panelBox(y, 108, 'COMMENTARY');
    const lines = s.log.slice(-7);
    lines.forEach((entry, i) => {
      const ry = y + 30 + i * 11.5;
      c.fillStyle = entry.kind === 'goal' ? '#fde68a' : '#7dd3fc';
      c.font = '800 10px ui-monospace, monospace';
      c.fillText(entry.minute + "'", gx, ry);
      c.fillStyle = entry.kind === 'goal' ? '#fef9c3' : INK;
      c.font = '600 10.5px system-ui, sans-serif';
      const text = entry.text.length > 62 ? entry.text.slice(0, 62) + '…' : entry.text;
      c.fillText(text, gx + 30, ry);
    });
    y += 112;

    // Cup ladder strip.
    c.fillStyle = DIM;
    c.font = '700 10px system-ui, sans-serif';
    let ladder = 'CUP: ';
    for (let i = 0; i < CUP_MATCHES; i++) {
      const r = s.results[i];
      ladder += (i === s.matchIndex && !r ? '▶ ' : '') + opponentFor(i).short + (r ? (r.won ? ' ✓' : ' ✗') : '') + (i < CUP_MATCHES - 1 ? '  →  ' : '');
    }
    c.fillText(ladder, gx, y + 8);
  }

  drawTicker(s) {
    const c = this.ctx;
    c.fillStyle = 'rgba(4,12,24,0.9)';
    c.fillRect(0, 452, this.w, 28);
    c.fillStyle = DIM;
    c.font = '600 11px system-ui, sans-serif';
    c.textBaseline = 'middle';
    c.fillText('WASD / arrows move · X pass (tackle in defence) · C through ball (slide in defence) · hold SPACE to charge a shot, release to strike · SHIFT sprint · Q switch · P pause', 16, 466);
    const last = s.log[s.log.length - 1];
    if (last) {
      c.textAlign = 'right';
      c.fillStyle = last.kind === 'goal' ? '#fde68a' : '#7dd3fc';
      c.fillText(last.minute + "'  " + last.text, 1264, 466);
      c.textAlign = 'left';
    }
    c.textBaseline = 'alphabetic';
  }

  drawConfetti() {
    const c = this.ctx;
    this.confetti = this.confetti.filter((p) => p.life > 0);
    for (const p of this.confetti) {
      p.life--;
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.045;
      p.vx *= 0.985;
      p.rot += 0.1;
      c.save();
      c.translate(p.x, p.y);
      c.rotate(p.rot);
      c.fillStyle = 'hsl(' + p.hue + ',85%,62%)';
      c.fillRect(-2.5, -1.2, 5, 2.4);
      c.restore();
    }
  }

  drawPopups() {
    const c = this.ctx;
    this.popups = this.popups.filter((p) => p.life > 0);
    c.textAlign = 'center';
    for (const p of this.popups) {
      p.life--;
      p.y -= 0.35;
      c.globalAlpha = Math.min(1, p.life / 30);
      c.fillStyle = p.color;
      c.font = '900 15px system-ui, sans-serif';
      c.fillText(p.text, p.x, p.y);
    }
    c.globalAlpha = 1;
    c.textAlign = 'left';
  }

  drawGoalBanner(s) {
    const c = this.ctx;
    const g = s.lastGoal;
    const cx = PX + PITCH_W / 2;
    const cy = PY + PITCH_H / 2 - 60;
    c.fillStyle = 'rgba(3,10,22,0.72)';
    c.fillRect(cx - 230, cy - 44, 460, 92);
    c.strokeStyle = g.team === 0 ? '#5eead4' : s.opp.kit;
    c.lineWidth = 2;
    c.strokeRect(cx - 230, cy - 44, 460, 92);
    c.textAlign = 'center';
    c.fillStyle = '#ffffff';
    c.font = '900 40px system-ui, sans-serif';
    c.fillText('GOAL!', cx, cy - 4);
    c.fillStyle = '#fde68a';
    c.font = '800 16px system-ui, sans-serif';
    c.fillText(g.scorer + '  ·  ' + g.minute + "'" + (g.teamMove ? '  ·  ' + g.chain + '-pass team move +50' : ''), cx, cy + 22);
    c.fillStyle = INK;
    c.font = '700 13px system-ui, sans-serif';
    c.fillText('YOU ' + s.score[0] + ' — ' + s.score[1] + ' ' + s.opp.short, cx, cy + 42);
    c.textAlign = 'left';
  }

  drawBanner(text) {
    const c = this.ctx;
    const cx = PX + PITCH_W / 2;
    c.fillStyle = 'rgba(3,10,22,0.7)';
    c.fillRect(cx - 210, PY + 26, 420, 34);
    c.fillStyle = '#fde68a';
    c.font = '800 15px system-ui, sans-serif';
    c.textAlign = 'center';
    c.fillText(text, cx, PY + 48);
    c.textAlign = 'left';
  }

  drawGoldenTag(s) {
    const c = this.ctx;
    c.fillStyle = '#f59e0b';
    c.font = '900 12px system-ui, sans-serif';
    c.fillText('GOLDEN GOAL — NEXT GOAL WINS', PX + 14, PY + 22);
  }
}
