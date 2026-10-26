/** Honest, shared notes about what the supplied character assets did not include. */
export const COMMON_MISSING = [
  'Source FBX had no skeleton: rig auto-generated in Blender (bone-heat weights) on a decimated working copy.',
  'Source FBX had no animation clips: all animations are procedural keyframe clips from the FOX pose library (played via AnimationMixer).',
  'No character voice or impact audio supplied: synthesized placeholder SFX are used.',
  'Capes, cloaks and coats are skinned to the body bones (no cloth simulation), so they can stretch during big moves.',
];
