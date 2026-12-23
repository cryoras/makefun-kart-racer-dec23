# Kawah Kart — Volcanic Night-Market Grand Prix

[![make.fun](https://make.fun/badge/best-kart-racer-game-20261222-1600.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600)
[![rank](https://make.fun/badge/best-kart-racer-game-20261222-1600/cryoras/makefun-kart-racer-dec23/rank.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600/leaderboard)
[![reward](https://make.fun/badge/best-kart-racer-game-20261222-1600/cryoras/makefun-kart-racer-dec23/reward.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600)

Eight karts, three laps, one lantern-lit circuit wrapped around a lava
crater. Pasar malam stalls line the barriers, item crates glow amber, and
the sambal is hotter than the volcano.

![Karts on the grid under the Kawah Kart gantry](screenshots/1-grid.jpg)

## The race

- **Grid start** with a five-lamp gantry and a 3-2-1-GO countdown. You start
  4th of 8 against Sinta, Bimo, Laras, Dimas, Putri, Raka and Nia.
- **A real circuit**: hand-shaped centreline with kerbs, tyre walls, a
  chequered start line, painted grid slots, camber and a minimap.
- **Items**: drive through a glowing crate to draw a **Sambal Boost**, a
  **Tempurung Shield** bubble, or a **Tumpahan Oli** slick to drop behind
  you. Racers further back draw spicier items.
- **Drift** through the hairpins and release for a boost; chevron pads give
  a free one. Off the asphalt the volcanic gravel drags you down.
- **Lap counter, live position, gap to the kart ahead, best lap**, speedo,
  item slot and a finish you can cross first, with confetti and standings.

## Controls

| Input | Action |
| --- | --- |
| W / ↑ | Accelerate |
| S / ↓ | Brake, then reverse |
| A D / ← → | Steer |
| Mouse | Steer (click uses the item) |
| SHIFT | Drift — release for a boost |
| SPACE / E | Use item |
| P / ESC | Pause |
| R | Restart race |

## Run it

Static files, no build step, no network. Serve the folder and open the game:

```sh
node serve.ts          # then open http://localhost:8080
# or any static server pointed at game/
```

Hand-in (what the grader runs): `node main.ts` copies `game/` and
`screenshots/` to `/output` (or `$MAKEFUN_OUTPUT_DIR`) and writes
`dossier.json` with the vendored make.fun library.

Screenshot staging is built in: `game/index.html?shot=grid|race|item|finish&seed=1`
poses the real game state deterministically for the entry screenshots.

## How it is built

- `game/src/world.js` — procedural circuit ribbon, kerbs, barriers, volcano,
  night-market stalls, lanterns, item crates, boost pads and kart models.
  Every texture is painted on a canvas at load; there are no asset files.
- `game/src/main.js` — arcade kart physics, centreline progress/lap logic,
  seven AI drivers (lookahead steering, curvature braking, slick dodging,
  item use, gentle rubber-banding), particles, HUD, minimap, camera and
  the staged-shot poses.
- `game/src/audio.js` — all sound synthesised with WebAudio: engine,
  countdown, pickup, boost, spin and fanfare. No audio files.
- `game/vendor/three.min.js` — three.js, vendored locally. Nothing is
  fetched from a network at runtime.

## License

MIT, see [LICENSE](LICENSE). Vendored libraries keep their own licenses.
