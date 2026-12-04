# Texture optimization (regenerating `town-optimized.glb`)

`public/models/town-optimized.glb` is `public/models/town.glb` with its four textures re-encoded
as KTX2 (Basis Universal). Geometry, node names, materials and UVs are unchanged, so collision and
layout are identical. The app loads the optimized file first and falls back to the original.

Run the encoder again only when `town.glb` changes. The tools have their own dependencies here, so
the app's `npm install` does not pull in `sharp` or the encoder.

```bash
cd tools/texture-optimization
npm ci                 # installs the pinned versions from package-lock.json
npm run encode         # = node encode.mjs ../../public/models/town.glb ../../public/models/town-optimized.glb uastcRdo3
```

`npm run encode` overwrites `public/models/town-optimized.glb`. To try settings without touching
the asset, write the output somewhere else:

```bash
node encode.mjs ../../public/models/town.glb /tmp/test.glb uastcRdo3
```

Encoding takes about 3 minutes on an i5-7400. Most of the time goes to the 2048² UASTC
atlas with RDO. The output is deterministic: running it from this folder (Phase 2)
reproduced the shipped `town-optimized.glb` byte for byte (SHA-1 `158df5b9…7edf`).

## Shipped settings (`uastcRdo3`, 5.68 MiB)

| Texture | Size | Encoding |
|---|---|---|
| `buildings_atlas` base colour | 2048² (unchanged) | UASTC, RDO λ = 3, Zstandard, sRGB, mipmaps |
| `van` base colour | 1024² (from 2048²) | ETC1S quality 255, sRGB, mipmaps |
| `van` metallic/roughness | 1024² (from 2048²) | ETC1S quality 255, linear, mipmaps |
| `van` normal map | 1024² (from 2048²) | UASTC normal-map mode, RDO λ = 1, Zstandard, linear, mipmaps |

The other variants in `encode.mjs` (`etc1s`, `uastc`, `uastcHQ`) are the alternatives compared in
Phase 1.1. The main README has the size and PSNR comparison.

## Checking a new encode visually

`psnr.mjs` compares two screenshots taken from the same camera position:

```bash
node psnr.mjs original.png optimized.png [diff.png]
```

Phase 1.1 measured 41–51 dB for the shipped variant across six fixed views. Values above about 40 dB
showed no visible difference at normal viewing distance.
