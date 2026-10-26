# FOX FIGHTERS (game source)

The 3D fighting game served at `/game`. The site loads the built copy in `public/fighters/` inside a full-screen frame.

Rebuild after changing the game:

```
cd fighters-src
npm install
npm run build:site   # copies assets in, builds, and replaces ../public/fighters
```

Tests: `npx vitest run` (unit) and `node tests/e2e/run-e2e.mjs` (browser, after `npm run build`).
Character rigging: `blender/scripts/prepare_character.py` with the landmark files in `blender/landmarks/`.
Sounds were generated with ElevenLabs; the list of prompts is in `src/audio/sfx-manifest.ts` and the files are in `public/fighters/assets/audio/sfx/`.

## Universal systems (KOF-style)

Every fighter has these on top of their own specials and super (rules in `src/data/moves/universal.ts`, tests in `tests/unit/systems.test.ts`):

| System | Input | Cost |
|---|---|---|
| Rush auto-combo | tap LP repeatedly after a jab connects (LP > MP > HP > special > super) | super needs 1 bar |
| EX special | special motion + two punches or two kicks | half a bar, free in MAX Mode |
| MAX Mode | MP + MK (also from a connected normal) | 1 bar, lasts 10 s, +10% damage |
| Shatter Strike | HP + HK (also while blocking) | 1 bar, absorbs one hit |
| Dodge roll | LK + MK, hold back to roll backwards | free (1 bar as a guard cancel while blocking) |
| Climax super | super motion + two buttons | 3 bars, +60% damage |

Announcer lines are optional files `public/assets/audio/sfx/ann_*.mp3` (round1, round2, final, ready, go, ko, timeover, perfect, maxmode, climax); without them the synthesized sting plays.
