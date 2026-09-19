#!/usr/bin/env node
/**
 * 图标生成脚本（零依赖）。
 * 直接把矢量图标光栅化为 RGBA 位图，再用 node:zlib 编码为 PNG。
 * 产出：icon-180.png / icon-192.png / icon-512.png / icon-maskable-512.png
 *
 * 用法：npm run icons
 */

import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = join(HERE, '..', 'public');

/* ==================== 颜色 ==================== */

const CREAM = [255, 251, 245];
const CREAM_DEEP = [253, 231, 206];
const APRICOT = [245, 158, 91];
const APRICOT_DEEP = [224, 134, 63];
const WHITE = [255, 251, 245];

/* ==================== 位图 ==================== */

class Bitmap {
  constructor(size) {
    this.size = size;
    this.data = new Uint8Array(size * size * 4);
  }

  setPixel(x, y, color, alpha = 1) {
    const px = Math.round(x);
    const py = Math.round(y);
    if (px < 0 || py < 0 || px >= this.size || py >= this.size) {
      return;
    }
    const offset = (py * this.size + px) * 4;
    const dst = this.data;
    const srcA = alpha;
    for (let channel = 0; channel < 3; channel += 1) {
      const before = dst[offset + channel] ?? 0;
      dst[offset + channel] = Math.round(before * (1 - srcA) + (color[channel] ?? 0) * srcA);
    }
    dst[offset + 3] = Math.min(255, Math.round((dst[offset + 3] ?? 0) * (1 - srcA) + 255 * srcA));
  }
}

/** 线性插值混色 */
function mix(from, to, t) {
  return [
    Math.round((from[0] ?? 0) + ((to[0] ?? 0) - (from[0] ?? 0)) * t),
    Math.round((from[1] ?? 0) + ((to[1] ?? 0) - (from[1] ?? 0)) * t),
    Math.round((from[2] ?? 0) + ((to[2] ?? 0) - (from[2] ?? 0)) * t),
  ];
}

function inRoundedRect(x, y, left, top, width, height, radius) {
  if (x < left || y < top || x > left + width || y > top + height) {
    return false;
  }
  const cx = Math.min(Math.max(x, left + radius), left + width - radius);
  const cy = Math.min(Math.max(y, top + radius), top + height - radius);
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= radius * radius || (x >= left + radius && x <= left + width - radius) || (y >= top + radius && y <= top + height - radius);
}

function fillRoundedRect(bitmap, left, top, width, height, radius, color, alpha = 1) {
  for (let y = Math.floor(top); y <= Math.ceil(top + height); y += 1) {
    for (let x = Math.floor(left); x <= Math.ceil(left + width); x += 1) {
      if (inRoundedRect(x, y, left, top, width, height, radius)) {
        bitmap.setPixel(x, y, color, alpha);
      }
    }
  }
}

/** 画一段带圆头的粗线 */
function strokeSegment(bitmap, from, to, width, color, alpha = 1) {
  const steps = Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) * 2) + 1;
  const radius = width / 2;
  for (let i = 0; i <= steps; i += 1) {
    const t = steps === 0 ? 0 : i / steps;
    const cx = (from[0] ?? 0) + ((to[0] ?? 0) - (from[0] ?? 0)) * t;
    const cy = (from[1] ?? 0) + ((to[1] ?? 0) - (from[1] ?? 0)) * t;
    for (let dy = -radius; dy <= radius; dy += 1) {
      for (let dx = -radius; dx <= radius; dx += 1) {
        if (dx * dx + dy * dy <= radius * radius) {
          bitmap.setPixel(cx + dx, cy + dy, color, alpha);
        }
      }
    }
  }
}

/* ==================== 图标绘制 ==================== */

/**
 * @param {number} size 输出边长
 * @param {number} inset 内容内缩比例（maskable 需要更大的安全区）
 */
function drawIcon(size, inset = 0) {
  const bitmap = new Bitmap(size);
  const unit = size / 512;
  const pad = size * inset;
  const inner = size - pad * 2;
  const scale = inner / 512;

  // 背景：米白 → 浅杏渐变（右上到左下）
  for (let y = 0; y < size; y += 1) {
    const t = size <= 1 ? 0 : y / (size - 1);
    const rowColor = mix(CREAM, CREAM_DEEP, t);
    for (let x = 0; x < size; x += 1) {
      bitmap.setPixel(x, y, rowColor, 1);
    }
  }

  // 账本主体
  const bodyLeft = pad + 118 * scale;
  const bodyTop = pad + 112 * scale;
  const bodyWidth = 276 * scale;
  const bodyHeight = 304 * scale;
  const bodyRadius = 28 * scale;

  for (let y = Math.floor(bodyTop); y <= Math.ceil(bodyTop + bodyHeight); y += 1) {
    for (let x = Math.floor(bodyLeft); x <= Math.ceil(bodyLeft + bodyWidth); x += 1) {
      if (!inRoundedRect(x, y, bodyLeft, bodyTop, bodyWidth, bodyHeight, bodyRadius)) {
        continue;
      }
      const t = (y - bodyTop) / Math.max(1, bodyHeight);
      bitmap.setPixel(x, y, mix(APRICOT, APRICOT_DEEP, t), 1);
    }
  }

  // 表头（深色一整条，含顶部圆角）
  const headHeight = 56 * scale;
  for (let y = Math.floor(bodyTop); y <= Math.ceil(bodyTop + headHeight); y += 1) {
    for (let x = Math.floor(bodyLeft); x <= Math.ceil(bodyLeft + bodyWidth); x += 1) {
      if (inRoundedRect(x, y, bodyLeft, bodyTop, bodyWidth, headHeight, bodyRadius)) {
        bitmap.setPixel(x, y, APRICOT_DEEP, 1);
      }
    }
  }

  // 账页横线
  const lines = [
    { x: 152, y: 204, w: 112 },
    { x: 152, y: 248, w: 180 },
    { x: 152, y: 292, w: 150 },
    { x: 152, y: 336, w: 196 },
  ];
  for (const line of lines) {
    fillRoundedRect(
      bitmap,
      pad + line.x * scale,
      pad + line.y * scale,
      line.w * scale,
      14 * scale,
      7 * scale,
      WHITE,
      0.92,
    );
  }

  // 右侧数字列
  const numbers = [
    { x: 300, y: 204 },
    { x: 300, y: 292 },
  ];
  for (const cell of numbers) {
    fillRoundedRect(
      bitmap,
      pad + cell.x * scale,
      pad + cell.y * scale,
      62 * scale,
      14 * scale,
      7 * scale,
      WHITE,
      0.72,
    );
  }

  // 勾选标记：完成的一天
  const stroke = Math.max(2, 26 * scale);
  strokeSegment(
    bitmap,
    [pad + 188 * scale, pad + 372 * scale],
    [pad + 216 * scale, pad + 400 * scale],
    stroke,
    WHITE,
    1,
  );
  strokeSegment(
    bitmap,
    [pad + 216 * scale, pad + 400 * scale],
    [pad + 272 * scale, pad + 340 * scale],
    stroke,
    WHITE,
    1,
  );

  // 外框描一圈浅杏，提升小尺寸辨识度
  const ringColor = mix(CREAM_DEEP, APRICOT, 0.35);
  const ringWidth = Math.max(1, 4 * unit);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const edge =
        x < ringWidth ||
        y < ringWidth ||
        x > size - 1 - ringWidth ||
        y > size - 1 - ringWidth;
      if (edge) {
        bitmap.setPixel(x, y, ringColor, 0.5);
      }
    }
  }

  return bitmap;
}

/* ==================== PNG 编码 ==================== */

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c;
  }
  return table;
})();

function crc32(buffer) {
  let crc = -1;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = (crc >>> 8) ^ (CRC_TABLE[(crc ^ (buffer[i] ?? 0)) & 0xff] ?? 0);
  }
  return (crc ^ -1) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuffer = Buffer.from(type, 'ascii');
  const body = Buffer.concat([typeBuffer, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([length, body, crc]);
}

/** RGBA 位图 → PNG Buffer */
function encodePng(bitmap) {
  const { size, data } = bitmap;
  const raw = Buffer.alloc(size * (size * 4 + 1));
  let cursor = 0;
  for (let y = 0; y < size; y += 1) {
    raw[cursor] = 0; // filter: None
    cursor += 1;
    for (let x = 0; x < size * 4; x += 1) {
      raw[cursor] = data[y * size * 4 + x] ?? 0;
      cursor += 1;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type: RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/* ==================== 主流程 ==================== */

const TARGETS = [
  { name: 'icon-180.png', size: 180, inset: 0 },
  { name: 'icon-192.png', size: 192, inset: 0 },
  { name: 'icon-512.png', size: 512, inset: 0 },
  { name: 'icon-maskable-512.png', size: 512, inset: 0.12 },
];

mkdirSync(OUT_DIR, { recursive: true });
for (const target of TARGETS) {
  const bitmap = drawIcon(target.size, target.inset);
  const png = encodePng(bitmap);
  writeFileSync(join(OUT_DIR, target.name), png);
  process.stdout.write(`generated ${target.name} (${target.size}x${target.size}, ${png.length} bytes)\n`);
}
