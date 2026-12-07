/**
 * Generates the PWA icons from the same geometry/colours as public/logo.svg.
 *
 * Run: node scripts/generate-pwa-icons.mjs
 * Output: public/icons/icon-192.png, icon-512.png, icon-maskable-512.png,
 *         apple-touch-icon.png
 *
 * No image library is required: the shapes are drawn with supersampling and the
 * PNG container is written directly, so the icons can be regenerated anywhere.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";

const outDir = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "icons");
mkdirSync(outDir, { recursive: true });

// ── PNG encoding ────────────────────────────────────────────────────────────
const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let c = 0xffffffff;
  for (const byte of buffer) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const name = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([name, data])));
  return Buffer.concat([length, name, data, crc]);
}

function encodePng(width, height, rgba) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 6; // RGBA
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0; // filter: none
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// ── Brand geometry (from public/logo.svg) ───────────────────────────────────
const HEXAGON = [
  [256, 48],
  [436.1, 152],
  [436.1, 360],
  [256, 464],
  [75.9, 360],
  [75.9, 152],
];
const GRADIENT = ["#31B072", "#149C5C", "#0A7043"];
const SOLID_GREEN = "#149C5C";

function hex(x) {
  return [
    parseInt(x.slice(1, 3), 16),
    parseInt(x.slice(3, 5), 16),
    parseInt(x.slice(5, 7), 16),
  ];
}

function gradientColor(x, y) {
  const t = Math.min(
    1,
    Math.max(0, (x - 75.9 + (y - 48)) / (436.1 - 75.9 + (464 - 48))),
  );
  const [a, b] = t < 0.5 ? [GRADIENT[0], GRADIENT[1]] : [GRADIENT[1], GRADIENT[2]];
  const k = t < 0.5 ? t / 0.5 : (t - 0.5) / 0.5;
  const ca = hex(a);
  const cb = hex(b);
  return [0, 1, 2].map((i) => ca[i] + (cb[i] - ca[i]) * k);
}

/** The logo hexagon is drawn with a 36px rounded stroke: inflate by 18. */
function inHexagon(x, y) {
  for (let i = 0; i < HEXAGON.length; i += 1) {
    const a = HEXAGON[i];
    const b = HEXAGON[(i + 1) % HEXAGON.length];
    let nx = -(b[1] - a[1]);
    let ny = b[0] - a[0];
    const len = Math.hypot(nx, ny);
    nx /= len;
    ny /= len;
    if (nx * (256 - a[0]) + ny * (256 - a[1]) > 0) {
      nx = -nx;
      ny = -ny;
    }
    if (nx * (x - a[0]) + ny * (y - a[1]) > 18) return false;
  }
  return true;
}

function inRoundedRect(x, y, cx, cy, halfW, halfH, radius) {
  const qx = Math.abs(x - cx) - halfW + radius;
  const qy = Math.abs(y - cy) - halfH + radius;
  return (
    Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) +
      Math.min(Math.max(qx, qy), 0) -
      radius <=
    0
  );
}

function inCross(x, y) {
  return (
    inRoundedRect(x, y, 256, 256, 35, 116, 10) ||
    inRoundedRect(x, y, 256, 256, 116, 35, 10)
  );
}

/**
 * mode "logo": transparent background, gradient hexagon + white cross.
 * mode "badge": solid brand green, white cross (maskable / iOS home screen).
 */
function render(size, mode, scale) {
  const rgba = Buffer.alloc(size * size * 4);
  const samples = 4;
  const toDesign = (pixel) => 256 + (pixel - size / 2) * (512 / (size * scale));

  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let hits = 0;
      for (let sy = 0; sy < samples; sy += 1) {
        for (let sx = 0; sx < samples; sx += 1) {
          const x = toDesign(px + (sx + 0.5) / samples);
          const y = toDesign(py + (sy + 0.5) / samples);
          if (mode === "badge") {
            const color = inCross(x, y) ? [255, 255, 255] : hex(SOLID_GREEN);
            r += color[0];
            g += color[1];
            b += color[2];
            hits += 1;
            continue;
          }
          if (!inHexagon(x, y)) continue;
          const color = inCross(x, y) ? [255, 255, 255] : gradientColor(x, y);
          r += color[0];
          g += color[1];
          b += color[2];
          hits += 1;
        }
      }
      const total = samples * samples;
      const i = (py * size + px) * 4;
      if (!hits) {
        rgba[i + 3] = 0;
        continue;
      }
      rgba[i] = Math.round(r / hits);
      rgba[i + 1] = Math.round(g / hits);
      rgba[i + 2] = Math.round(b / hits);
      rgba[i + 3] = mode === "badge" ? 255 : Math.round((hits / total) * 255);
    }
  }
  return encodePng(size, size, rgba);
}

const outputs = [
  ["icon-192.png", render(192, "logo", 0.94)],
  ["icon-512.png", render(512, "logo", 0.94)],
  ["icon-maskable-512.png", render(512, "badge", 1)],
  ["apple-touch-icon.png", render(180, "badge", 1)],
];

for (const [name, buffer] of outputs) {
  writeFileSync(join(outDir, name), buffer);
  console.log(`wrote public/icons/${name} (${buffer.length} bytes)`);
}
