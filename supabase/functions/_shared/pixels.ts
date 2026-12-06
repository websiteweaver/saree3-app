// Small, pure-JavaScript image tools for the edge functions: read a JPEG or PNG, cut a
// square out of it, shrink it and save it as a JPEG. (Libraries with native parts, like the
// npm build of imagescript, don't run on Supabase's servers: "unsupported arch/platform".)
import jpeg from 'npm:jpeg-js@0.4.4';
import { decode as decodePng } from 'npm:fast-png@6.2.0';

export type Pixels = { width: number; height: number; data: Uint8Array }; // RGBA

const isPng = (b: Uint8Array) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;

/** JPEG or PNG bytes → RGBA pixels. */
export function decodeImage(bytes: Uint8Array): Pixels {
  if (isPng(bytes)) {
    const p = decodePng(bytes);
    const n = p.width * p.height;
    const out = new Uint8Array(n * 4);
    const ch = p.channels;
    const src = p.data as Uint8Array | Uint16Array;
    const shift = p.depth === 16 ? 8 : 0;
    for (let i = 0; i < n; i++) {
      const g = (k: number) => src[i * ch + k] >> shift;
      if (ch >= 3) { out[i * 4] = g(0); out[i * 4 + 1] = g(1); out[i * 4 + 2] = g(2); }
      else { out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = g(0); }
      out[i * 4 + 3] = ch === 4 ? g(3) : ch === 2 ? g(1) : 255;
    }
    return { width: p.width, height: p.height, data: out };
  }
  const j = jpeg.decode(bytes, { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: 256 });
  return { width: j.width, height: j.height, data: j.data as Uint8Array };
}

/** The square (x, y, side) of `img`, shrunk to `size`×`size` (each output pixel averages its area). */
export function squareCut(img: Pixels, x: number, y: number, side: number, size = 400): Pixels {
  const out = new Uint8Array(size * size * 4);
  const step = side / size;
  for (let oy = 0; oy < size; oy++) {
    const y0 = y + oy * step, y1 = Math.min(img.height, y0 + step);
    for (let ox = 0; ox < size; ox++) {
      const x0 = x + ox * step, x1 = Math.min(img.width, x0 + step);
      let r = 0, g = 0, b = 0, n = 0;
      // Sample a 2×2 grid inside the source area: smooth enough, and fast.
      for (let sy = 0; sy < 2; sy++) {
        const py = Math.min(img.height - 1, Math.floor(y0 + (y1 - y0) * (sy + 0.5) / 2));
        for (let sx = 0; sx < 2; sx++) {
          const px = Math.min(img.width - 1, Math.floor(x0 + (x1 - x0) * (sx + 0.5) / 2));
          const i = (py * img.width + px) * 4;
          r += img.data[i]; g += img.data[i + 1]; b += img.data[i + 2]; n++;
        }
      }
      const o = (oy * size + ox) * 4;
      out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; out[o + 3] = 255;
    }
  }
  return { width: size, height: size, data: out };
}

/** RGBA pixels → JPEG bytes. */
export function encodeJpeg(img: Pixels, quality = 82): Uint8Array {
  return new Uint8Array(jpeg.encode({ width: img.width, height: img.height, data: img.data }, quality).data);
}
