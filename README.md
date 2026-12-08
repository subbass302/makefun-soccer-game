[![make.fun · best-soccer-game-20261207-1600](https://make.fun/badge/best-soccer-game-20261207-1600.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600?utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600)
[![rank](https://make.fun/badge/best-soccer-game-20261207-1600/subbass302/makefun-soccer-game/rank.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600)
[![reward](https://make.fun/badge/best-soccer-game-20261207-1600/subbass302/makefun-soccer-game/reward.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600?utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600)

# PRESS & STRIKE — Three-Match Cup

A complete 7v7 soccer game for the make.fun contest "Make the best soccer game".

**The hook:** every shot is priced live. The side panel shows the chance quality of
the shot you are about to take — distance, the angle between the posts, the keeper's
position, and the pressure closing in — while the pitch draws the dashed cone to both
posts and the pass lane on offer. So the game teaches its own depth: work the ball
closer and wider with passes (five in a chain makes a goal a *team move* worth +50),
then strike. Pressing wins it back, but sprinting empties the stamina tank, and a
tired presser is a slow one. Three cup matches against sides that press harder and
finish better, one training card between matches, golden goal and penalties if it
is level at ninety.

## How to play

1. **Move** with WASD / arrow keys (Shift to sprint), hold the mouse to steer, or use
   the touch joystick on a phone. The yellow ring is your player; control follows the
   ball, and Q switches by hand.
2. **Pass (X):** the ball leads the runner and travels — move it before the press
   arrives. **Through ball (C)** plays it into space behind the line for the striker
   holding the last line. The dashed teal line shows the pass on offer.
3. **Shoot:** hold **SPACE** to charge, aim with up/down toward the far post, release
   to strike. The shot rises and dips; the power bar and the chance readout tell you
   what you are risking. Shots can hit the post; keepers dive, save, parry, or get beaten.
4. **Defend:** X tackles, C slides. Win it clean and the counter is on; slide and
   miss and you are out of the play. The nearest defender presses, the second cuts
   the inside lane — beat the press with one early pass.
5. **Stamina:** sprinting drains the tank (bars on the panel and under your player);
   a tired side is a slow side. Half time refreshes legs a little.
6. **The cup:** Harbor Athletic sit off and let you play, Ironworks United hunt in
   pairs, the Royal Comets break at speed. Win a match and pick one of three training
   cards — Engines, Finishing Boots, Metronome, The Wall, Second Wind. Cards stack.
7. **Match rules:** throw-ins, corners, and goal kicks restart play; ninety minutes
   on the clock; level at full time goes to golden goal, then penalties. Lift the cup
   and endless friendlies keep scaling.

## Features

- A full match loop on one screen: marked pitch (boxes, spots, arcs), two goals with
  nets, two 7-player teams in readable kits with numbers, a ball that reads at speed
  (shadow, height, trail), scoreboard and clock, crowd that bounces on goals,
  confetti, and a goal banner with scorer and minute.
- Depth on the panel: territory momentum graph, possession, live chance quality with
  a plain-language hint ("Far post is open — pick your corner"), pass-chain pips,
  stamina bars for you and both sides, a stats table (shots, on target, passes,
  tackles, saves), and timestamped commentary.
- AI with shape: formations shift with the ball, pressers hunt in pairs, forwards
  hold the last line, wide players keep width, keepers track the ball and dive at
  shots. The same brain plays your teammates, the opponents, and the autopilot.
- Fully playable with keyboard, mouse, or touch; responsive from phone portrait to
  a 1280×480 wide banner; zero external requests; works offline. All art and sound
  are drawn and synthesized in code — no asset files.

## Repo layout

- `main.ts` — contest hand-in: copies `game/` and `screenshots/` to `/output` and
  writes `/output/dossier.json` via the vendored `buildDossier`.
- `serve.ts` — tiny static server for local play (`node serve.ts`, then open
  localhost:8080).
- `game/index.html` — page markup and screens (start, how-to, training, cup over, trophy).
- `game/src/logic.js` — pure game rules (no DOM): formations, ball physics, passing
  and through balls, charged shots, tackles and slides, stamina, chance quality,
  team-shape AI, keeper dives, restarts, golden goal and penalties, the cup ladder,
  training cards, scoring, and the autopilot. The same module drives the browser
  game, the screenshot staging, and the Node test suite.
- `game/src/render.js` — canvas rendering: stadium and crowd, pitch markings and
  goals, players and ball, shot cone and pass lane, scoreboard, and the side panel
  (momentum, chance, stamina, stats, commentary).
- `game/src/game.js` — input (keyboard/mouse/touch), screen flow, audio, main loop.
- `game/src/shots.js` — screenshot scenes (`?shot=play|start|goal|trophy&seed=N`),
  reached by playing the real rules forward with the autopilot, so each frame is a
  genuine game state and the same seed always gives the same frame. The cover is a
  shaped attack in the cup final: a seven-pass move, defenders converging, the shot
  cone open.
- `game/src/style.css` — all styling.
- `screenshots/` — four real gameplay renders at 1280×480 (cover first).
- `shots.json` — the screenshot scene list.
- `vendor/makefun-game.ts` — contest toolkit library (verbatim).
- `LICENSE` — MIT.

## Run it

```
node serve.ts                      # play locally at localhost:8080
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts   # build the hand-in into out/
```

## How it was tested

- **Logic (Node):** 4,337 assertions, 0 failures — setup and kickoff invariants,
  sprint/stamina accounting, pass travel and completion, chance-quality ordering
  (closer and more central beats wide and far), charged shots resolving to
  goal/save/post/restart, goals paying points and handing kickoff to the conceding
  side, sideline restarts, tackles winning the ball, half time, full time, golden
  goal, training choices advancing the cup, loss and retry, possession accounting,
  run determinism (identical digests for identical seeds, divergence across seeds),
  a 3-seed × 16,000-tick fuzz asserting state invariants, and the autopilot lifting
  the cup on the trophy seed (6–2, 4–0, 4–2).
- **Browser (headless Chrome via CDP):** the in-page autopilot reproduces the Node
  cup run exactly (same scores, same points — the logic is deterministic across
  environments); keyboard input moves the controlled player and X completes a pass;
  390×844 mobile viewport has no horizontal overflow; zero console errors; zero
  non-localhost requests.
- **Gate checks:** game files within caps (7 source files, 102,340 bytes); 4
  screenshots, JPEG 1280×480, each under 256 KiB with distinct hashes; two
  `main.ts` runs produce byte-identical output trees including `dossier.json`
  (578,382 bytes, under the 1.5 MiB cap).
