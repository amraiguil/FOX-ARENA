# The Fox Arena artwork

The supplied character meshes and textures are preserved. The fox was optimized to 60,000 triangles for the browser; the voxel character retains its source triangle count. Original sources for the first six are retained in `source-assets/`. All twelve arrived without a skeleton or animation clips; visible fighter motion uses procedural articulation.

## Supplied backgrounds and logo

- `public/branding/fox-logo.jpg`: unmodified copy of the supplied `m4Dgs0Kn.jpg`, used in the header, loading screen, HUD and browser icon.
- `public/stages/robinhood/background.png`: unmodified copy of the supplied extensionless `Downloads/background` PNG, used as Robinhood Arena's backdrop and selection preview.
- `public/stages/vibe/original.png`: unmodified copy of the supplied October 5 street illustration, preserved and used in arena selection.
- `public/stages/vibe/street.png`: clean panoramic background derived from the Vibe illustration.
- `public/stages/vibe/crowd-atlas.png`: seven transparent spectator cutouts derived from that illustration. Texture regions are placed behind the combat plane and animated independently. Crowd arm motion, hops, confetti and stronger hit/super/KO reactions are calculated at runtime; the background itself stays still. Cinematic Motion can disable this decorative motion.

The two derived PNGs were produced with the built-in image-generation tool, then copied into this project. No external image API key or CLI generation was used.

## Editing prompts

**Vibe clean backdrop:** Edit the supplied Vibe illustration. Preserve the sunlit voxel street, colorful shops, block lanterns, bunting, blue sky, confetti, warm lighting and distinctive yellow chef-hat smile logo with the black v/v mark. Remove the seven foreground characters and reconstruct the street behind them. Expand to a wide 16:9 landscape. Keep the logo centered in the upper half and buildings framing both sides. Leave the street empty for separately animated spectators and fighters. Add no words, logos or characters.

**Vibe crowd atlas:** Extract the seven source characters onto a genuinely transparent landscape atlas. Preserve their designs, colors, cuboid proportions and illustrated 3D appearance. Separate them without overlap, in cheering poses with arms lifted. Top row: brown cream-faced headphone character; black green-eyed cap character; brown lime-glasses mint-hat character; dark teal cyan-eyed character. Bottom row: purple hood blue-eyed character; black horned character with purple teeth and cream shoes; red orange dragon/fox character. Reconstruct hidden feet/hands as needed. No eighth character, city, logo, floor, text or confetti. Seven texture regions are recorded in `src/render/arena-stage.ts`.

## Extending the visuals

Arena metadata is in `src/data/stages.ts`; loading, floor materials and spectators are in `src/render/arena-stage.ts`. Assets are preloaded before matches start. Image backgrounds use aspect-preserving cover placement on resize. The playable fighters, collision plane, lighting, shadows, particles and platform remain three-dimensional.

## Additional supplied fighters

Zombie, cow, owl and red FBX meshes were converted to textured GLBs of approximately 60,000 triangles each using UV-aware simplification. Their original textures are retained in public/characters. Original FBX files remain in the local source-assets folder; the portable ZIP includes the optimized assets and source code instead of these large archival FBXs.

Mira, Nyx, Orin, Bastion, Null and Pip were converted directly from the six supplied ZIPs. Each source had one static mesh, no skeleton and no animation clips, with approximately 1.9 million triangles. UV-aware simplification reduces each to approximately 60,000 triangles and 1.9–2.3 MB per GLB. The supplied 2048px base-color textures are resized to 1024px JPEGs for browser use. Their transparent homepage portraits are rendered from these actual optimized meshes, with no generated replacement characters. Source FBXs and original texture files remain in the local workspace at `work/new-roster/source/`; only browser assets ship in the game. Separate procedural joint proportions are used for Mira, Orin, Bastion and Pip; coats, feathers, shells and accessories remain part of their supplied surfaces.
