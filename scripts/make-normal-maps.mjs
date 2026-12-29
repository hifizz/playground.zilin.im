/**
 * 由 NASA 高程数据生成月球 / 火星的法线贴图（零依赖，手动运行一次即可）。
 *
 *   node scripts/make-normal-maps.mjs <放 .img 的目录> [高程预览输出目录]
 *
 * 数据（公有领域，4 像素/度，1440×720 int16），下载到同一目录：
 * - 月球 LRO LOLA  ldem_4.img
 *   https://pds-geosciences.wustl.edu/lro/lro-l-lola-3-rdr-v1/lrolol_1xxx/data/lola_gdr/cylindrical/img/ldem_4.img
 * - 火星 MGS MOLA  megt90n000cb.img
 *   https://pds-geosciences.wustl.edu/mgs/mgs-m-mola-5-megdr-l3-v1/mgsl_300x/meg004/megt90n000cb.img
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32, deflateSync } from "node:zlib";

const W = 1440;
const H = 720;
// 真实起伏在这个尺寸下几乎看不见：把 95 分位坡度拉到这个角度（艺术夸张）
const P95_SLOPE_DEG = 25;

const BODIES = [
  { name: "moon", file: "ldem_4.img", radius: 1737400, scale: 0.5, littleEndian: true },
  { name: "mars", file: "megt90n000cb.img", radius: 3396000, scale: 1, littleEndian: false },
];

function png(rgb) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr.set([8, 2, 0, 0, 0], 8); // 8 bit RGB
  // 每行前置过滤类型 1（Sub），平滑数据压得更小
  const raw = Buffer.alloc(H * (W * 3 + 1));
  for (let y = 0; y < H; y++) {
    const row = y * (W * 3 + 1);
    raw[row] = 1;
    for (let x = 0; x < W * 3; x++) {
      const i = y * W * 3 + x;
      raw[row + 1 + x] = (rgb[i] - (x >= 3 ? rgb[i - 3] : 0)) & 255;
    }
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const [srcDir, previewDir] = process.argv.slice(2);
if (!srcDir) {
  console.error("用法: node scripts/make-normal-maps.mjs <数据目录> [预览目录]");
  process.exit(1);
}
const outDir = join(dirname(fileURLToPath(import.meta.url)), "..", "public/textures");

for (const body of BODIES) {
  const buf = readFileSync(join(srcDir, body.file));
  if (buf.length !== W * H * 2) throw new Error(`${body.file}: 大小不对 ${buf.length}`);

  // 数据经度是 0..360，颜色贴图是 -180..180：平移半圈对齐
  const height = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const o = (y * W + ((x + W / 2) % W)) * 2;
      height[y * W + x] = (body.littleEndian ? buf.readInt16LE(o) : buf.readInt16BE(o)) * body.scale;
    }
  }

  const step = (body.radius * Math.PI) / H; // 一个像素的南北向米数
  const gx = new Float32Array(W * H);
  const gy = new Float32Array(W * H);
  const mags = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    const lat = Math.PI / 2 - ((y + 0.5) / H) * Math.PI;
    const stepX = step * Math.max(Math.cos(lat), 0.1); // 极区夹住，避免除零放大噪声
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const east = height[y * W + ((x + 1) % W)];
      const west = height[y * W + ((x + W - 1) % W)];
      const north = height[Math.max(0, y - 1) * W + x];
      const south = height[Math.min(H - 1, y + 1) * W + x];
      gx[i] = (east - west) / (2 * stepX);
      gy[i] = (north - south) / (2 * step);
      mags[i] = Math.hypot(gx[i], gy[i]);
    }
  }
  const p95 = mags.slice().sort()[Math.floor(mags.length * 0.95)];
  const exaggeration = Math.tan((P95_SLOPE_DEG * Math.PI) / 180) / p95;

  // 切线空间法线（+X 东、+Y 北，与 three.js 球体 UV 一致）
  const rgb = new Uint8Array(W * H * 3);
  for (let i = 0; i < W * H; i++) {
    const nx = -gx[i] * exaggeration;
    const ny = -gy[i] * exaggeration;
    const len = Math.hypot(nx, ny, 1);
    rgb[i * 3] = Math.round((nx / len) * 127.5 + 127.5);
    rgb[i * 3 + 1] = Math.round((ny / len) * 127.5 + 127.5);
    rgb[i * 3 + 2] = Math.round((1 / len) * 127.5 + 127.5);
  }
  const out = join(outDir, `2k_${body.name}_normal_map.png`);
  writeFileSync(out, png(rgb));
  console.log(`${body.name}: 起伏夸张 ${exaggeration.toFixed(1)}×，→ ${out}`);

  if (previewDir) {
    const [lo, hi] = height.reduce(([a, b], v) => [Math.min(a, v), Math.max(b, v)], [Infinity, -Infinity]);
    const gray = new Uint8Array(W * H * 3);
    for (let i = 0; i < W * H; i++) gray.fill(Math.round(((height[i] - lo) / (hi - lo)) * 255), i * 3, i * 3 + 3);
    writeFileSync(join(previewDir, `${body.name}-height.png`), png(gray));
  }
}
