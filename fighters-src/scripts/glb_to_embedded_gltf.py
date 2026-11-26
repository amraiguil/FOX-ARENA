"""Convert a .glb into a host-friendly package:
  <name>.gltf.json  - glTF JSON with the geometry buffer as base64 (decoded by AssetLoader in JS)
  <name>_tex<i>.jpg - textures as plain image files next to it
Used only for hosts that refuse .glb files and block data:/blob: fetches (e.g. Claude artifacts).
Usage: python3 glb_to_embedded_gltf.py in.glb out.gltf.json"""
import base64, json, os, struct, sys

EXT = {'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp'}

def convert(src, dst):
    data = open(src, 'rb').read()
    magic, _version, length = struct.unpack_from('<III', data, 0)
    assert magic == 0x46546C67, 'not a GLB'
    off, js, binary = 12, None, b''
    while off < length:
        clen, ctype = struct.unpack_from('<II', data, off)
        chunk = data[off + 8: off + 8 + clen]
        if ctype == 0x4E4F534A:
            js = json.loads(chunk.decode('utf8'))
        elif ctype == 0x004E4942:
            binary = chunk
        off += 8 + clen
    stem = os.path.basename(dst).split('.')[0]
    dropped = set()
    for i, img in enumerate(js.get('images', [])):
        if 'bufferView' not in img:
            continue
        dropped.add(img['bufferView'])
        bv = js['bufferViews'][img['bufferView']]
        start = bv.get('byteOffset', 0)
        name = f"{stem}_tex{i}.{EXT.get(img.get('mimeType'), 'jpg')}"
        open(os.path.join(os.path.dirname(dst), name), 'wb').write(binary[start:start + bv['byteLength']])
        js['images'][i] = {'uri': name, 'mimeType': img.get('mimeType', 'image/jpeg'), **({'name': img['name']} if 'name' in img else {})}
    # drop the image bytes from the geometry buffer (they now live in their own files) and repack it
    keep = bytearray()

    def take(start, length):
        keep.extend(b'\0' * ((-len(keep)) % 16))
        at = len(keep)
        keep.extend(binary[start:start + length])
        return at
    for k, bv in enumerate(js['bufferViews']):
        if k in dropped:
            bv['byteOffset'] = 0
            bv['byteLength'] = 1
            continue
        mo = (bv.get('extensions') or {}).get('EXT_meshopt_compression')
        if mo and mo.get('buffer', 0) == 0:
            mo['byteOffset'] = take(mo.get('byteOffset', 0), mo['byteLength'])
        if bv.get('buffer', 0) == 0:
            bv['byteOffset'] = take(bv.get('byteOffset', 0), bv['byteLength'])
    binary = bytes(keep)
    js['buffers'][0]['byteLength'] = len(binary)
    js['buffers'][0]['uri'] = 'data:application/octet-stream;base64,' + base64.b64encode(binary).decode('ascii')
    json.dump(js, open(dst, 'w'), separators=(',', ':'))

if __name__ == '__main__':
    convert(sys.argv[1], sys.argv[2])
