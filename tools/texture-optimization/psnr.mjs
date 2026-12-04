// node psnr.mjs a.png b.png [diff.png]
import sharp from 'sharp';
const [a, b, diffOut] = process.argv.slice(2);
const A = await sharp(a).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const B = await sharp(b).removeAlpha().raw().toBuffer();
let se = 0, maxd = 0, changed = 0;
const diff = Buffer.alloc(A.data.length);
for (let i = 0; i < A.data.length; i += 3) {
  let px = 0;
  for (let c = 0; c < 3; c++) { const d = A.data[i + c] - B[i + c]; se += d * d; px = Math.max(px, Math.abs(d)); }
  if (px > 24) changed++;
  maxd = Math.max(maxd, px);
  const v = Math.min(255, px * 4); diff[i] = v; diff[i + 1] = v; diff[i + 2] = v;
}
const mse = se / A.data.length;
const psnr = mse === 0 ? Infinity : 10 * Math.log10((255 * 255) / mse);
if (diffOut) await sharp(diff, { raw: { width: A.info.width, height: A.info.height, channels: 3 } }).png().toFile(diffOut);
console.log(JSON.stringify({ psnr: +psnr.toFixed(2), pctPixelsOver24: +((changed / (A.data.length / 3)) * 100).toFixed(2), maxDiff: maxd }));
