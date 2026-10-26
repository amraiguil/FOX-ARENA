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
