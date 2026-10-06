# THE FOX ARENA

A local browser fighting game built with TypeScript, Three.js, Web Audio and the Gamepad API. Twelve supplied 3D characters fight on a 2.5D plane, with six-button combat, buffered motion commands, combos, launchers, meter, CPU opponents and a training lab.

## Start playing

On Windows, **extract the entire game folder, then double-click `START-GAME.cmd`**. Keep its server window open while playing. The launcher uses an installed Node.js runtime, serves the included production build, and opens your browser. It uses `http://127.0.0.1:5173/`, or the next free port if that address is occupied. Close the server window or press Ctrl+C to stop.

The packaged build requires Node.js but does not need npm dependencies or internet access to play. If Node is absent, install a current [Node.js LTS release](https://nodejs.org/) and launch again. Do not open `index.html` directly: 3D model loading needs an HTTP server. If `dist/` is absent in a source checkout, the launcher tries to install dependencies with npm/pnpm and build first; that preparation requires internet access.

On Windows, macOS or Linux, you can also run:

```sh
node scripts/serve.cjs
# Optional: open the browser or choose a starting port.
node scripts/serve.cjs --open --port 5173
```

Use a current desktop Chrome, Edge or Firefox with hardware acceleration and WebGL enabled. Click the game once to enable audio; browser audio starts only after interaction. Fullscreen is optional. The server accepts connections only from this computer.

## Modes

- **Enter the Arena:** choose a fighter, an opponent and an arena for a CPU match. Four difficulty levels.
- **Local Versus:** two players on the same computer, with keyboard/keyboard, keyboard/controller, or controller/controller controls.
- **Training Lab:** guard and dummy settings, infinite health/meter, counter-hit practice, move trials, input history, damage and frame information, and collision overlays.
- **Arcade Circuit:** an eleven-bout CPU progression against every other fighter, with a champion finish and credits.

Pause a match to view its move list, adjust controls/settings, restart, change characters or return to the main menu. Matches default to first to two rounds, with a 99-second round timer. There is no online/network multiplayer.

## Default controls

| Action | Player 1 | Player 2 | Standard controller |
|---|---|---|---|
| Move / crouch / jump | A D / S / W | Arrows | Left stick or D-pad |
| Light punch (LP) | U | Num 7 | X / Square |
| Medium punch (MP) | I | Num 8 | Y / Triangle |
| Heavy punch (HP) | O | Num 9 | RB / R1 |
| Light kick (LK) | J | Num 4 | A / Cross |
| Medium kick (MK) | K | Num 5 | B / Circle |
| Heavy kick (HK) | L | Num 6 | RT / R2 |
| Throw | H | Num 0 | LB / L1 |
| Special assist | E | Num 1 | LT / L2 |
| Super assist | Q | Num 2 | Left-stick click |
| Taunt | T | Num decimal | Right-stick click |
| Pause / resume | Escape | Escape | Start / Options |
| Reset training | R | R | Select / View |
| Collision overlays | F3 | F3 | — |

The number-pad controls use the physical numeric keypad. Remap them in **Controls** if your keyboard has no keypad. Remapping a key/button already assigned to another action swaps the two. Escape, R and F3, plus controller Start/Select and D-pad, are reserved. Settings and controls save locally in your browser; another browser, hostname or port has separate saved settings.

By default the first connected controller belongs to Player 1 and the second to Player 2. Keyboard input can coexist with a controller. For keyboard versus one controller, set Player 1 to **Keyboard Only** and assign the controller to Player 2. Some browsers expose a controller only after you press one of its buttons. USB and Bluetooth support depends on the operating system and browser. Some keyboards cannot register every multi-key chord; remap affected inputs or use controllers.

### Fighting basics

- Hold **away from the opponent** to guard. Hold **down + away** to block lows; stand to block overheads. Throws defeat guarding at close range.
- Double-tap forward/back to dash/backdash. Tap down, then up to super-jump.
- Use **LP + LK** or the throw button for a normal throw. A matching input during its escape window can tech a normal throw.
- Confirm light attacks into stronger attacks, then into specials and supers where a move's cancel rules permit. Fighters have distinct move and cancel data.
- **Down + HP** launches. Hold up after it connects to jump-cancel and pursue with air attacks. Juggle limits and damage scaling constrain long combos.
- **Special assist:** neutral = projectile; forward = anti-air; back = rush; down = character ability.
- **Super assist:** neutral = level 1; back = level 2; down = level 3, with sufficient meter. Full motion commands are also available.

The in-game **Movebook** is generated from the current character data and is the definitive list of moves, commands, damage, meter costs and startup/active/recovery frames.

### Motion notation

Directions are relative to the opponent. They mirror automatically when you change sides. Think of a numeric keypad: `5` is neutral, `6` forward, `4` back, `2` down and `8` up; `1`, `3`, `7`, `9` are diagonals.

| Notation | Motion |
|---|---|
| `236 + P` | Down, down-forward, forward, then punch |
| `214 + K` | Down, down-back, back, then kick |
| `623 + P` | Forward, down, down-forward, then punch |
| `22 + Attack` | Down, neutral, down, then the specified attack |
| `41236` / `63214` | Half-circle forward / backward |
| `236236` / `214214` | Double quarter-circle forward / backward |
| `[4]6 + MP` | Hold back for 40 simulation frames, then forward + MP |
| `[2]8 + HK` | Hold down for 40 simulation frames, then up + HK |

These motions are assigned per fighter; they are not universal attacks. Settings expose the input buffer, motion window and optional negative edge. Higher-priority complete commands take precedence over shorter overlapping commands.

## Supplied assets and credits

**FOX** uses the supplied `futuristic+fox+3d+model.zip`. **MONOLITH** uses `blocky+voxel+character+3d+model.zip`. The project retains these supplied models and texture appearance; it does not substitute unrelated character models. Browser-ready GLBs in `public/characters/` are converted from the supplied source assets. Model and texture rights remain with their original owners; no additional redistribution license for those assets is asserted here.

**Both supplied characters are static, unrigged meshes with no authored animation clips.** Their visible combat motion is procedural articulation and deformation driven by combat state and timing. This is not a set of artist-authored skeletal attack animations. The renderer can load authored skinned models and mapped animation clips when those assets are added.

Robinhood Arena uses your supplied moonlit city image. Vibe / Vibe Arena uses your supplied street illustration, with a derived clean backdrop and seven animated spectator cutouts. Your armored fox image is the game logo. Spectators wave and hop independently, reacting more strongly to hits, supers and KOs. The 3D platforms, interface, combat effects, music and sound effects are original code-created content. See [ASSETS.md](ASSETS.md) for the artwork files and editing prompts. The optional announcer uses an installed browser/operating-system voice.

Libraries used include Three.js (MIT), TypeScript (Apache-2.0), Vite (MIT) and meshoptimizer (MIT). Their distributed package licenses remain applicable. The character source archives did not establish a new license through their inclusion in this game.

## Develop and test

Install a current Node.js LTS version with npm, then run in this folder:

```sh
npm install
npm run dev
npm test
npm run build
npm run serve
```

`dev` starts Vite for source development. `build` runs the TypeScript check and creates `dist/`. `serve` starts the dependency-free local production server; it does not build automatically. `preview` is also available through Vite after dependencies are installed. The production server falls forward to a free port instead of taking over another process.

`npm test` uses Node's test runner with an in-memory TypeScript transpilation hook. It discovers every `tests/*.test.ts` suite and avoids the platform user-directory lookup used by some external test launchers. Type checking remains a separate build step. Automated coverage includes combat rules, command parsing and input edge handling; browser/controller presentation still merits hands-on testing on your target hardware.

### Architecture

| Location | Responsibility |
|---|---|
| `src/main.ts`, `src/app.ts` | Bootstrap, application flow, fixed-step accumulator, rendering and UI coordination |
| `src/types.ts` | Shared character, move, fighter, input and match schemas |
| `src/data/characters.ts` | Fighters, motion commands, frame data, boxes, cancels and animation mappings |
| `src/data/stages.ts` | Arena metadata and boundaries |
| `src/engine/` | Simulation, input history/motion recognition, collision and CPU decisions |
| `src/render/` | Asset loading, 3D presentation, procedural/authored animation, cameras and effects |
| `src/platform/` | Keyboard/controller input and Web Audio |
| `src/ui/` | Menus, HUD, movebook and state management |
| `src/settings.ts` | Browser-local settings defaults and persistence |
| `public/characters/` | Character models and textures copied into production builds |
| `scripts/` | Portable launcher and production server |
| `tests/` | Automated regression suites |

Combat advances at **60 simulation ticks per second**. Startup, active, recovery, hitstop and command windows are measured in these ticks. Rendering runs separately through `requestAnimationFrame`; visual animation does not decide when an attack hits. Keyboard attack edges are retained until a simulation tick consumes them. Gameplay uses configurable hitboxes/hurtboxes, pushboxes and projectile boxes rather than expensive or inconsistent mesh-to-mesh collision.

Fighter data defines chains, specials, charge motions, meter costs, juggle properties, launch force, armor, invulnerability, and wall/ground interactions. CPU difficulty changes decision quality and timing. Graphics options trade effects/shadows and render resolution for performance. Smooth 60 FPS depends on the machine, browser and chosen settings; it is a target, not a hardware-independent guarantee.

## Add a fighter or animation set

1. Put the character under `public/characters/your-fighter/`. Prefer a GLB containing materials, textures, a skeleton and animation clips. GLTF is also supported; preserve its relative `.bin` and texture paths. The loader supports FBX when needed; preserve referenced textures beside it or use the definition's texture override.
2. Add a `CharacterDef` entry in `src/data/characters.ts`, using an existing fighter as the schema example. Set its unique ID, name, model path, optional texture, scale/orientation, health, speed, jump/gravity values and hurtbox.
3. Define moves with unique IDs, button/command, priority, startup/active/recovery, hitbox, damage/stun, level, cancel targets, animation key and optional projectile/meter/juggle properties. Commands and cancel graphs belong in the character definition.
4. Map the engine's animation keys to the exact clip names in the `animations` record. Reuse keys intentionally when a clip serves several states. Inspect imported bounds and orientation; model loading normalizes presentation, while gameplay boxes remain explicit.
5. Rebuild, select the fighter and test every action in Training. Use F3 collision overlays, frame data and the input display. Verify facing, crouch/air poses, cancels, projectile height, KO/victory and both sides of the arena.

The included characters use TypeScript configuration records; there is no automatic folder scanning or drag-and-drop JSON importer. A model file alone does not create new moves or authored animations. Stage metadata lives in `src/data/stages.ts`; artwork, platforms and crowd behavior are integrated in `src/render/arena-stage.ts`. A bespoke imported stage needs renderer integration alongside its metadata.

## Troubleshooting

- **Blank or loading-error screen:** use the local server; confirm `dist/characters/` exists alongside `dist/index.html`. Rebuild after changing source assets. Asset failures are reported in the interface and browser console.
- **Low FPS:** choose the Performance preset, lower resolution scale, and disable shadows/effects. Enable the FPS display to check your machine.
- **No sound:** click inside the game, check the four audio sliders and browser/site mute settings. Announcer speech is optional and may be unavailable even while effects work.
- **Controls stop after switching windows:** the game releases inputs and requests a pause on focus loss to prevent stuck movement. Return and resume.
- **Controller does nothing:** press a controller button, check the assignment in Controls, and ensure the OS/browser sees the pad. Standard mappings are used; nonstandard pads may need remapping.
- **Port already occupied:** the launcher prints the next available local address. A different port has its own browser-local saved settings.
- **Source changes are missing:** the portable launcher prefers the existing production build. Run `npm run build` after edits, or use `npm run dev` while developing.

## Expanded roster and rendering fix

FOX, Monolith (original voxel), Zombie, Bullwark (cow), Strix (winged owl), and Redline (red character) are playable in every mode. The four voxel/owl additions use independent move data based on the rush or armor move families, with individual health, speed and damage tuning. All supplied models were static: animation is procedural, and the owl wings follow the torso.

Mira, Nyx, Orin, Bastion, Null and Pip join this roster with distinct named normals, throws, command attacks, four directional special assists and three super levels each. Bastion also has a back-charge attack. Their frame data, hitboxes, armor, movement, projectile speed/durability and bounce behavior vary by fighter. See [NEW-FIGHTERS.md](NEW-FIGHTERS.md) for their command reference. All twelve are in the homepage gallery, game selection, movebook, training and arcade circuit. Public identities are shared through `src/data/roster.ts`; gameplay data for the new six is in `src/data/new-fighters.ts`.

Rendering compatibility: the game defaults to direct rendering with bloom off, and migrates older saved graphics settings once to that default. Optional bloom uses single-sample RGBA8 targets with depth testing disabled on fullscreen materials; floating-point multisample buffers are no longer used. Native canvas antialiasing and optional extra resolution smooth the fighters.

## Smooth motion, arena audio and homepage cast

Procedural fighter poses now blend with quaternion interpolation instead of resetting visible joints every frame. Anticipation, contact and recovery use continuous easing; walking retains its stride phase across direction and dash changes. Fixed-step snapshots interpolate position and visual move frames between combat ticks. Pause freezes the displayed pose, while hitstop shows the contact reaction once and then holds it. Inputs, hitboxes and all move frame data still run at the original deterministic 60 Hz.

The new original electronic score uses an E pedal, filtered sub-bass, sparse dissonant accents and metallic percussion. Menu music is restrained at 72 BPM; fights use a 112 BPM industrial groove. A neutral female arena caller replaces the previous male voice where an English female system voice is available. The announcer still uses browser speech, so its exact sound and availability depend on the device. Music ducks during announcements and restores afterward, including when speech is cancelled or the game is paused. All four existing volume controls continue to work.

The homepage hero shows the actual Mira, Orin, Nyx, FOX, Bastion, Null and Pip models side by side, with FOX in the middle. Spacing follows each mesh's width and the whole row fits the viewport. Their seven name links select the matching fighter and scroll to the full twelve-fighter gallery. Model decoding is limited to two concurrent loads; 3D rendering pauses when the hero leaves view. The long "Find Your World" scroll section has been removed. The compact Game / Anime / Manga strip opens those pages directly, and Explore FOX jumps to the destination cards. Phone layouts and reduced-motion behavior are supported.
