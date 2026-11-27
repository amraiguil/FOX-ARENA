// Copy one animation (rotations + Hips translation) from an animation GLB into a character GLB,
// matching target nodes by name. usage: node merge_anim.mjs <character.glb> <anim.glb> <name> <out.glb>
import { NodeIO } from '@gltf-transform/core';
const [base, animFile, name, out] = process.argv.slice(2);
const io = new NodeIO();
const doc = await io.read(base);
const src = await io.read(animFile);
const root = doc.getRoot();
for (const a of root.listAnimations()) if (a.getName() === name) a.dispose();
const buf = root.listBuffers()[0];
const byName = new Map(root.listNodes().map((n) => [n.getName(), n]));
const sa = src.getRoot().listAnimations().find((a) => a.getName() === name);
const anim = doc.createAnimation(name);
let n = 0;
for (const ch of sa.listChannels()) {
  const path = ch.getTargetPath();
  const tn = ch.getTargetNode().getName();
  if (!(path === 'rotation' || (path === 'translation' && tn === 'Hips'))) continue;
  const node = byName.get(tn);
  if (!node) continue;
  const s = ch.getSampler();
  const copy = (acc) => doc.createAccessor().setType(acc.getType()).setArray(acc.getArray().slice()).setBuffer(buf);
  const smp = doc.createAnimationSampler().setInput(copy(s.getInput())).setOutput(copy(s.getOutput())).setInterpolation(s.getInterpolation());
  anim.addSampler(smp).addChannel(doc.createAnimationChannel().setTargetNode(node).setTargetPath(path).setSampler(smp));
  n++;
}
await io.write(out, doc);
console.log(`merged ${name}: ${n} channels -> ${out}`);
