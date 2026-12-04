// node encode.mjs <in.glb> <out.glb> <variant>
// Re-encodes only the four textures as KTX2; geometry, nodes, names, materials, UVs untouched.
// The shipped public/models/town-optimized.glb is the `uastcRdo3` variant (see README.md here).
// The other variants are the alternatives compared during Phase 1.1.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, KHRTextureBasisu } from '@gltf-transform/extensions';
import { encodeToKTX2 } from 'ktx2-encoder';
import sharp from 'sharp';

const [input, output, variant] = process.argv.slice(2);
const imageDecoder = async (buf) => {
  const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data: new Uint8Array(data), width: info.width, height: info.height };
};
const color = (q, size) => ({ size, opts: { isUASTC: false, qualityLevel: q, compressionLevel: 4, isPerceptual: true, isSetKTX2SRGBTransferFunc: true } });
const linear = (q, size) => ({ size, opts: { isUASTC: false, qualityLevel: q, compressionLevel: 4, isPerceptual: false, isSetKTX2SRGBTransferFunc: false } });
const uastcColor = (size, rdo) => ({ size, opts: { isUASTC: true, uastcLDRQualityLevel: 2, enableRDO: rdo > 0, rdoQualityLevel: rdo, needSupercompression: true, isPerceptual: true, isSetKTX2SRGBTransferFunc: true } });
const uastcNormal = (size, rdo) => ({ size, opts: { isUASTC: true, uastcLDRQualityLevel: 2, enableRDO: rdo > 0, rdoQualityLevel: rdo, needSupercompression: true, isNormalMap: true, isPerceptual: false, isSetKTX2SRGBTransferFunc: false } });
// slot -> settings, per variant
const VARIANTS = {
  etc1s:   { 'buildings_atlas.baseColor': color(255, 2048), 'van.baseColor': color(255, 1024), 'van.metallicRoughness': linear(255, 1024), 'van.normal': uastcNormal(1024, 1) },
  uastc:   { 'buildings_atlas.baseColor': uastcColor(2048, 1), 'van.baseColor': color(255, 1024), 'van.metallicRoughness': linear(255, 1024), 'van.normal': uastcNormal(1024, 1) },
  uastcRdo3: { 'buildings_atlas.baseColor': uastcColor(2048, 3), 'van.baseColor': color(255, 1024), 'van.metallicRoughness': linear(255, 1024), 'van.normal': uastcNormal(1024, 1) },
  uastcHQ: { 'buildings_atlas.baseColor': uastcColor(2048, 0.5), 'van.baseColor': uastcColor(1024, 1), 'van.metallicRoughness': linear(255, 1024), 'van.normal': uastcNormal(1024, 1) },
};
const cfg = VARIANTS[variant];
if (!cfg) throw new Error('unknown variant ' + variant);

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(input);
doc.createExtension(KHRTextureBasisu).setRequired(true);
const root = doc.getRoot();
const slotOf = new Map();
for (const m of root.listMaterials()) {
  for (const [slot, t] of [['baseColor', m.getBaseColorTexture()], ['metallicRoughness', m.getMetallicRoughnessTexture()], ['normal', m.getNormalTexture()]]) {
    if (t) slotOf.set(t, `${m.getName()}.${slot}`);
  }
}
for (const t of root.listTextures()) {
  const slot = slotOf.get(t);
  const { size, opts } = cfg[slot];
  let png = t.getImage();
  const meta = await sharp(png).metadata();
  if (meta.width !== size) png = await sharp(png).resize(size, size, { kernel: 'lanczos3' }).png().toBuffer();
  const t0 = Date.now();
  const ktx = await encodeToKTX2(new Uint8Array(png), { ...opts, generateMipmap: true, imageDecoder });
  t.setImage(ktx).setMimeType('image/ktx2');
  if (t.getURI()) t.setURI(t.getURI().replace(/\.png$/i, '.ktx2'));
  console.log(slot.padEnd(26), `${meta.width}->${size}`, opts.isUASTC ? 'UASTC' : 'ETC1S', ((ktx.byteLength) / 1024).toFixed(0) + ' KiB', ((Date.now() - t0) / 1000).toFixed(1) + 's');
}
await io.write(output, doc);
const fs = await import('fs');
console.log('OUT', variant, (fs.statSync(output).size / 1024 / 1024).toFixed(2), 'MiB');
