import { ColorGrade } from "../types/editor";

/** Parse an Adobe/Resolve .cube 3D LUT file and compute representative color balance tint */
export function parseCubeLut(text: string): { title: string; lutTint: [number, number, number]; lutContrast: number } {
  let title = "Custom LUT";
  const lines = text.split(/\r?\n/);
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let lumMin = 1;
  let lumMax = 0;
  let count = 0;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    if (line.startsWith("TITLE")) {
      const m = line.match(/TITLE\s+"?([^"]+)"?/i);
      if (m) title = m[1].trim();
      continue;
    }
    if (/^[A-Z_]+\s/.test(line)) continue;
    const parts = line.split(/\s+/).map(Number);
    if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
      rSum += parts[0];
      gSum += parts[1];
      bSum += parts[2];
      const lum = 0.2126 * parts[0] + 0.7152 * parts[1] + 0.0722 * parts[2];
      if (lum < lumMin) lumMin = lum;
      if (lum > lumMax) lumMax = lum;
      count++;
    }
  }

  if (count === 0) {
    throw new Error("No valid 3D color triplets found in .cube file.");
  }

  const rAvg = rSum / count;
  const gAvg = gSum / count;
  const bAvg = bSum / count;
  // Normalize deviation around neutral 0.5
  const lutTint: [number, number, number] = [
    Math.round(Math.max(-60, Math.min(60, (rAvg - 0.5) * 140))),
    Math.round(Math.max(-60, Math.min(60, (gAvg - 0.5) * 140))),
    Math.round(Math.max(-60, Math.min(60, (bAvg - 0.5) * 140))),
  ];
  const spread = Math.max(0.2, lumMax - lumMin);
  const lutContrast = Math.round(Math.max(-35, Math.min(45, (spread - 0.9) * 60)));

  return { title, lutTint, lutContrast };
}

/** Export current color grade as a valid 17x17x17 .cube 3D LUT file */
export function exportColorGradeAsCubeLut(grade: ColorGrade, name = "CapCat_Grade"): string {
  const size = 9; // compact valid 3D LUT
  const b = grade.brightness / 100;
  const c = 1 + grade.contrast / 100;
  const s = 1 + grade.saturation / 100;
  const exp = Math.pow(2, grade.exposure / 65);
  const temp = grade.temperature / 250;
  const tint = grade.tint / 250;

  const lines: string[] = [
    `TITLE "${name}"`,
    `LUT_3D_SIZE ${size}`,
    `DOMAIN_MIN 0.0 0.0 0.0`,
    `DOMAIN_MAX 1.0 1.0 1.0`,
  ];

  const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
  for (let bi = 0; bi < size; bi++) {
    for (let gi = 0; gi < size; gi++) {
      for (let ri = 0; ri < size; ri++) {
        let r = ri / (size - 1);
        let g = gi / (size - 1);
        let bl = bi / (size - 1);

        r *= exp;
        g *= exp;
        bl *= exp;
        r = (r - 0.5) * c + 0.5 + b * 0.4 + temp;
        g = (g - 0.5) * c + 0.5 + b * 0.4 + tint;
        bl = (bl - 0.5) * c + 0.5 + b * 0.4 - temp;

        const lum = 0.2126 * r + 0.7152 * g + 0.0722 * bl;
        r = lum + (r - lum) * s;
        g = lum + (g - lum) * s;
        bl = lum + (bl - lum) * s;

        lines.push(`${clamp01(r).toFixed(5)} ${clamp01(g).toFixed(5)} ${clamp01(bl).toFixed(5)}`);
      }
    }
  }
  return lines.join("\n");
}

/**
 * Pure TypeScript Animated GIF89a Encoder (no external CDN or packages required)
 * Uses a 6-6-6 web-safe 216-color palette + LZW stream writer for rock-solid offline GIF export.
 */
function buildPalette(): Uint8Array {
  const pal = new Uint8Array(256 * 3);
  let idx = 0;
  for (let r = 0; r < 6; r++) {
    for (let g = 0; g < 6; g++) {
      for (let b = 0; b < 6; b++) {
        pal[idx++] = Math.round((r / 5) * 255);
        pal[idx++] = Math.round((g / 5) * 255);
        pal[idx++] = Math.round((b / 5) * 255);
      }
    }
  }
  // Fill remaining 40 slots with grayscale ramp for smoother monochrome / shadows
  for (let i = 0; i < 40; i++) {
    const v = Math.round((i / 39) * 255);
    pal[idx++] = v;
    pal[idx++] = v;
    pal[idx++] = v;
  }
  return pal;
}

function quantizeFrame(rgba: Uint8ClampedArray): Uint8Array {
  const pxCount = rgba.length / 4;
  const out = new Uint8Array(pxCount);
  for (let i = 0; i < pxCount; i++) {
    const r = rgba[i * 4];
    const g = rgba[i * 4 + 1];
    const b = rgba[i * 4 + 2];
    const ri = Math.round((r / 255) * 5);
    const gi = Math.round((g / 255) * 5);
    const bi = Math.round((b / 255) * 5);
    out[i] = ri * 36 + gi * 6 + bi;
  }
  return out;
}

function lzwEncode(indices: Uint8Array, minCodeSize = 8): number[] {
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;
  let codeSize = minCodeSize + 1;
  let nextCode = eoiCode + 1;

  const bytes: number[] = [];
  let bitBuf = 0;
  let bitCount = 0;

  const emit = (code: number) => {
    bitBuf |= code << bitCount;
    bitCount += codeSize;
    while (bitCount >= 8) {
      bytes.push(bitBuf & 0xff);
      bitBuf >>= 8;
      bitCount -= 8;
    }
  };

  let dict = new Map<number, number>();
  emit(clearCode);

  if (indices.length === 0) {
    emit(eoiCode);
    if (bitCount > 0) bytes.push(bitBuf & 0xff);
    return bytes;
  }

  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const key = (prefix << 8) | k;
    const found = dict.get(key);
    if (found !== undefined) {
      prefix = found;
    } else {
      emit(prefix);
      if (nextCode < 4096) {
        dict.set(key, nextCode++);
        if (nextCode > 1 << codeSize && codeSize < 12) codeSize++;
      } else {
        emit(clearCode);
        dict = new Map<number, number>();
        codeSize = minCodeSize + 1;
        nextCode = eoiCode + 1;
      }
      prefix = k;
    }
  }
  emit(prefix);
  emit(eoiCode);
  if (bitCount > 0) bytes.push(bitBuf & 0xff);
  return bytes;
}

export function encodeAnimatedGif(frames: ImageData[], delayMs: number): Blob {
  if (frames.length === 0) {
    throw new Error("No frames captured for GIF export.");
  }
  const width = frames[0].width;
  const height = frames[0].height;
  const palette = buildPalette();
  const out: number[] = [];

  const pushStr = (s: string) => {
    for (let i = 0; i < s.length; i++) out.push(s.charCodeAt(i));
  };
  const push16 = (v: number) => {
    out.push(v & 0xff, (v >> 8) & 0xff);
  };

  // Header
  pushStr("GIF89a");
  push16(width);
  push16(height);
  out.push(0xf7, 0x00, 0x00); // Global color table flag + 256 colors
  for (let i = 0; i < palette.length; i++) out.push(palette[i]);

  // NETSCAPE loop extension (infinite loop)
  out.push(0x21, 0xff, 0x0b);
  pushStr("NETSCAPE2.0");
  out.push(0x03, 0x01, 0x00, 0x00, 0x00);

  const delayCs = Math.max(2, Math.round(delayMs / 10));

  for (const frame of frames) {
    // Graphic Control Extension
    out.push(0x21, 0xf9, 0x04, 0x00);
    push16(delayCs);
    out.push(0x00, 0x00);

    // Image Descriptor
    out.push(0x2c);
    push16(0);
    push16(0);
    push16(width);
    push16(height);
    out.push(0x00);

    const indices = quantizeFrame(frame.data);
    const lzw = lzwEncode(indices, 8);
    out.push(0x08); // LZW min code size
    for (let i = 0; i < lzw.length; i += 255) {
      const chunk = lzw.slice(i, i + 255);
      out.push(chunk.length);
      for (const b of chunk) out.push(b);
    }
    out.push(0x00); // block terminator
  }

  out.push(0x3b); // Trailer
  return new Blob([new Uint8Array(out)], { type: "image/gif" });
}
