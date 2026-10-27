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

## Controls

Player 1: Z Q S D to move (Z up, Q left, S down, D right, AZERTY positions; the same letters also work on QWERTY), U I O = light / medium / heavy punch, J K L = light / medium / heavy kick.
Player 2 (versus on one keyboard): arrow keys to move, numpad 4 5 6 / 1 2 3 to attack.

- Specials: two directions, then one attack key (for example S then D + punch).
- Super: U + I + O together (1 bar). Climax super: J + K + L together (3 bars).
  The keys appear above the meter as soon as each one is available.

## Universal systems (KOF-style)

Every fighter has these on top of their own specials and super (rules in `src/data/moves/universal.ts`, tests in `tests/unit/systems.test.ts`):

| System | Input | Cost |
|---|---|---|
| Rush auto-combo | tap LP repeatedly after a jab connects (LP > MP > HP > special > super) | super needs 1 bar |
| EX special | special arrows + two punches or two kicks | half a bar, free in MAX Mode |
| MAX Mode | MP + MK (also from a connected normal) | 1 bar, lasts 10 s, +10% damage |
| Shatter Strike | HP + HK (also while blocking) | 1 bar, absorbs one hit |
| Dodge roll | LK + MK, hold back to roll backwards | free (1 bar as a guard cancel while blocking) |
| Climax super | J + K + L | 3 bars, +60% damage |

Announcer lines are `public/assets/audio/sfx/ann_*.mp3`.
