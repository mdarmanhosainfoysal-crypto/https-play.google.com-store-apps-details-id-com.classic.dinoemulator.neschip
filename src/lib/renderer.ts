import { Clip, EasingType, Project } from "../types/editor";
import { FILTER_PRESETS } from "./presets";

export function applyEasing(t: number, easing: EasingType): number {
  const x = Math.max(0, Math.min(1, t));
  switch (easing) {
    case "easeIn":
      return x * x * x;
    case "easeOut":
      return 1 - Math.pow(1 - x, 3);
    case "easeInOut":
      return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
    case "bounce": {
      const n1 = 7.5625;
      const d1 = 2.75;
      let k = x;
      if (k < 1 / d1) return n1 * k * k;
      if (k < 2 / d1) return n1 * (k -= 1.5 / d1) * k + 0.75;
      if (k < 2.5 / d1) return n1 * (k -= 2.25 / d1) * k + 0.9375;
      return n1 * (k -= 2.625 / d1) * k + 0.984375;
    }
    case "elastic": {
      if (x === 0 || x === 1) return x;
      const c4 = (2 * Math.PI) / 3;
      return Math.pow(2, -10 * x) * Math.sin((x * 10 - 0.75) * c4) + 1;
    }
    default:
      return x;
  }
}

export function interpolateTransform(clip: Clip, localTime: number) {
  const base = {
    x: clip.transform.x,
    y: clip.transform.y,
    scale: clip.transform.scale,
    rotation: clip.transform.rotation,
    opacity: clip.transform.opacity,
  };

  if (!clip.keyframes || clip.keyframes.length === 0) return base;

  const sorted = [...clip.keyframes].sort((a, b) => a.time - b.time);

  const sampleProp = (prop: "x" | "y" | "scale" | "rotation" | "opacity", fallback: number): number => {
    const withProp = sorted.filter((k) => k[prop] !== undefined);
    if (withProp.length === 0) return fallback;
    if (localTime <= withProp[0].time) return withProp[0][prop]!;
    if (localTime >= withProp[withProp.length - 1].time) return withProp[withProp.length - 1][prop]!;
    for (let i = 0; i < withProp.length - 1; i++) {
      const k0 = withProp[i];
      const k1 = withProp[i + 1];
      if (localTime >= k0.time && localTime <= k1.time) {
        const span = Math.max(0.0001, k1.time - k0.time);
        const eased = applyEasing((localTime - k0.time) / span, k1.easing || k0.easing || "linear");
        return k0[prop]! + (k1[prop]! - k0[prop]!) * eased;
      }
    }
    return fallback;
  };

  return {
    x: sampleProp("x", base.x),
    y: sampleProp("y", base.y),
    scale: sampleProp("scale", base.scale),
    rotation: sampleProp("rotation", base.rotation),
    opacity: sampleProp("opacity", base.opacity),
  };
}

function buildCssFilter(clip: Clip): string {
  const c = clip.color;
  const parts: string[] = [];

  const brightness = Math.max(0.1, 1 + (c.brightness + c.exposure * 0.8 + c.shadows * 0.25 + c.highlights * 0.2) / 100);
  const contrast = Math.max(0.1, 1 + (c.contrast + (c.lutContrast || 0)) / 100);
  const saturate = Math.max(0, 1 + c.saturation / 100);

  if (Math.abs(brightness - 1) > 0.005) parts.push(`brightness(${brightness.toFixed(3)})`);
  if (Math.abs(contrast - 1) > 0.005) parts.push(`contrast(${contrast.toFixed(3)})`);
  if (Math.abs(saturate - 1) > 0.005) parts.push(`saturate(${saturate.toFixed(3)})`);
  if (Math.abs(c.tint) > 0.5) parts.push(`hue-rotate(${(c.tint * 0.6).toFixed(1)}deg)`);
  if (c.temperature > 0) parts.push(`sepia(${(c.temperature / 260).toFixed(3)})`);

  // Preset filter
  if (c.filterId !== "none" && c.filterStrength > 0) {
    const preset = FILTER_PRESETS.find((f) => f.id === c.filterId);
    if (preset && preset.cssFilter !== "none") {
      parts.push(preset.cssFilter);
    }
  }

  // Blur / glow effects
  for (const eff of clip.effects) {
    if (eff.id === "blur" && eff.intensity > 0) {
      parts.push(`blur(${(eff.intensity / 100) * 14}px)`);
    }
    if (eff.id === "neon" && eff.intensity > 0) {
      parts.push(`saturate(${1 + eff.intensity / 60}) contrast(${1 + eff.intensity / 140})`);
    }
    if (eff.id === "retro" && eff.intensity > 0) {
      parts.push(`sepia(${(eff.intensity / 160).toFixed(2)})`);
    }
    if (eff.id === "glow" && eff.intensity > 0) {
      parts.push(`brightness(${1 + eff.intensity / 320})`);
    }
  }

  return parts.length > 0 ? parts.join(" ") : "none";
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  const full = clean.length === 3 ? clean.split("").map((ch) => ch + ch).join("") : clean.padEnd(6, "0");
  const num = parseInt(full, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

// Reusable scratch canvas for chroma key & glitch effects
let scratchCanvas: HTMLCanvasElement | null = null;
let scratchCtx: CanvasRenderingContext2D | null = null;

function getScratch(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  if (!scratchCanvas) {
    scratchCanvas = document.createElement("canvas");
    scratchCtx = scratchCanvas.getContext("2d", { willReadFrequently: true });
  }
  const sw = Math.max(1, Math.round(w));
  const sh = Math.max(1, Math.round(h));
  if (scratchCanvas.width !== sw || scratchCanvas.height !== sh) {
    scratchCanvas.width = sw;
    scratchCanvas.height = sh;
  }
  return { canvas: scratchCanvas, ctx: scratchCtx! };
}

function applyMaskPath(ctx: CanvasRenderingContext2D, w: number, h: number, mask: Clip["mask"], borderRadius: number) {
  ctx.beginPath();
  if (mask === "circle") {
    ctx.ellipse(0, 0, Math.min(w, h) * 0.44, Math.min(w, h) * 0.44, 0, 0, Math.PI * 2);
  } else if (mask === "diamond") {
    ctx.moveTo(0, -h * 0.48);
    ctx.lineTo(w * 0.48, 0);
    ctx.lineTo(0, h * 0.48);
    ctx.lineTo(-w * 0.48, 0);
    ctx.closePath();
  } else if (mask === "split") {
    ctx.rect(-w / 2, -h / 2, w, h * 0.56);
  } else if (mask === "rect") {
    const rw = w * 0.84;
    const rh = h * 0.78;
    const r = Math.min(borderRadius || 24, rw / 4, rh / 4);
    ctx.roundRect(-rw / 2, -rh / 2, rw, rh, r);
  } else if (borderRadius > 0) {
    ctx.roundRect(-w / 2, -h / 2, w, h, Math.min(borderRadius, w / 2, h / 2));
  } else {
    ctx.rect(-w / 2, -h / 2, w, h);
  }
}

function computeTransitionState(clip: Clip, localTime: number, width: number, height: number) {
  let alpha = 1;
  let tx = 0;
  let ty = 0;
  let scale = 1;
  let rot = 0;
  let flash = 0;
  let blur = 0;
  let glitch = 0;

  const evalTrans = (id: Clip["transitionIn"], p: number, isIn: boolean) => {
    // p goes 0 -> 1 where 0 is transition start (hidden) and 1 is fully revealed
    const e = applyEasing(p, "easeOut");
    const inv = 1 - e;
    const dir = isIn ? 1 : -1;
    switch (id) {
      case "fade":
      case "dissolve":
        alpha *= e;
        break;
      case "zoomIn":
        scale *= isIn ? 0.65 + 0.35 * e : 1 + 0.35 * inv;
        alpha *= e;
        break;
      case "zoomOut":
        scale *= isIn ? 1.4 - 0.4 * e : 1 - 0.35 * inv;
        alpha *= e;
        break;
      case "slideLeft":
        tx += (isIn ? inv : -inv) * width * 0.65;
        alpha *= Math.min(1, e * 1.4);
        break;
      case "slideRight":
        tx += (isIn ? -inv : inv) * width * 0.65;
        alpha *= Math.min(1, e * 1.4);
        break;
      case "spin":
        rot += dir * inv * 120;
        scale *= 0.5 + 0.5 * e;
        alpha *= e;
        break;
      case "flash":
        flash = Math.max(flash, inv);
        alpha *= Math.min(1, e * 1.5);
        break;
      case "blur":
        blur = Math.max(blur, inv * 22);
        alpha *= e;
        break;
      case "glitch":
        glitch = Math.max(glitch, inv);
        alpha *= Math.min(1, e * 1.8);
        break;
      default:
        break;
    }
  };

  if (clip.transitionIn !== "none" && clip.transitionInDuration > 0 && localTime < clip.transitionInDuration) {
    evalTrans(clip.transitionIn, localTime / clip.transitionInDuration, true);
  }
  const rem = clip.duration - localTime;
  if (clip.transitionOut !== "none" && clip.transitionOutDuration > 0 && rem < clip.transitionOutDuration) {
    evalTrans(clip.transitionOut, rem / clip.transitionOutDuration, false);
  }

  return { alpha, tx, ty, scale, rot, flash, blur, glitch };
}

function drawShape(ctx: CanvasRenderingContext2D, clip: Clip, w: number, h: number) {
  const s = clip.shape;
  if (!s) return;
  const size = Math.min(w, h) * 0.36;
  ctx.fillStyle = s.fill;
  ctx.strokeStyle = s.stroke;
  ctx.lineWidth = s.strokeWidth * (h / 1080);

  if (s.kind === "rect") {
    ctx.beginPath();
    ctx.roundRect(-size * 0.9, -size * 0.55, size * 1.8, size * 1.1, 16 * (h / 1080));
    if (s.fill !== "transparent") ctx.fill();
    if (s.strokeWidth > 0) ctx.stroke();
  } else if (s.kind === "circle") {
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.65, 0, Math.PI * 2);
    if (s.fill !== "transparent") ctx.fill();
    if (s.strokeWidth > 0) ctx.stroke();
  } else if (s.kind === "arrow") {
    ctx.beginPath();
    ctx.moveTo(-size * 0.8, -size * 0.18);
    ctx.lineTo(size * 0.25, -size * 0.18);
    ctx.lineTo(size * 0.25, -size * 0.45);
    ctx.lineTo(size * 0.85, 0);
    ctx.lineTo(size * 0.25, size * 0.45);
    ctx.lineTo(size * 0.25, size * 0.18);
    ctx.lineTo(-size * 0.8, size * 0.18);
    ctx.closePath();
    ctx.fill();
    if (s.strokeWidth > 0) ctx.stroke();
  } else if (s.kind === "star") {
    ctx.beginPath();
    const spikes = 5;
    for (let i = 0; i < spikes * 2; i++) {
      const r = i % 2 === 0 ? size * 0.72 : size * 0.32;
      const a = (i * Math.PI) / spikes - Math.PI / 2;
      if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fill();
    if (s.strokeWidth > 0) ctx.stroke();
  } else if (s.kind === "frame") {
    const pad = Math.min(w, h) * 0.05;
    ctx.strokeRect(-w / 2 + pad, -h / 2 + pad, w - pad * 2, h - pad * 2);
  } else if (s.kind === "badge") {
    ctx.beginPath();
    ctx.roundRect(-size * 0.9, -size * 0.26, size * 1.8, size * 0.52, size * 0.26);
    ctx.fill();
    if (s.strokeWidth > 0) ctx.stroke();
  }
}

function drawTextClip(ctx: CanvasRenderingContext2D, clip: Clip, w: number, h: number, localTime: number) {
  const txt = clip.text;
  if (!txt || !txt.content.trim()) return;

  const scaleFactor = h / 1080;
  const fontSize = Math.max(14, txt.fontSize * scaleFactor);
  const progress = Math.max(0, Math.min(1, localTime / Math.max(0.1, clip.duration)));

  let displayStr = txt.content;
  let animY = 0;
  let animScale = 1;
  let animAlpha = 1;

  if (txt.animation === "fade") {
    animAlpha = Math.min(1, localTime / 0.4) * Math.min(1, (clip.duration - localTime) / 0.4);
  } else if (txt.animation === "pop") {
    const p = Math.min(1, localTime / 0.35);
    animScale = 0.6 + applyEasing(p, "bounce") * 0.4;
  } else if (txt.animation === "slideUp") {
    const p = Math.min(1, localTime / 0.45);
    animY = (1 - applyEasing(p, "easeOut")) * 48 * scaleFactor;
    animAlpha = Math.min(1, p * 1.4);
  } else if (txt.animation === "typewriter") {
    const charCount = Math.max(1, Math.floor(txt.content.length * Math.min(1, progress * 1.5)));
    displayStr = txt.content.slice(0, charCount);
  }

  ctx.save();
  ctx.globalAlpha *= Math.max(0, animAlpha);
  ctx.translate(0, animY);
  ctx.scale(animScale, animScale);
  ctx.font = `${txt.fontWeight} ${fontSize}px "${txt.fontFamily}", "Noto Sans Bengali", "Noto Sans Devanagari", "Noto Sans Arabic", sans-serif`;
  ctx.textBaseline = "middle";
  ctx.textAlign = txt.align;
  ctx.direction = txt.rtl ? "rtl" : "ltr";

  const lines = displayStr.split("\n");
  const lineHeight = fontSize * 1.28;
  const totalHeight = lines.length * lineHeight;
  const startY = -totalHeight / 2 + lineHeight / 2;

  // Background box
  if (txt.backgroundColor && txt.backgroundColor !== "transparent") {
    let maxW = 0;
    for (const line of lines) {
      maxW = Math.max(maxW, ctx.measureText(line).width);
    }
    const padX = fontSize * 0.55;
    const padY = fontSize * 0.32;
    ctx.fillStyle = txt.backgroundColor;
    let bx = -maxW / 2 - padX;
    if (txt.align === "left") bx = -padX;
    if (txt.align === "right") bx = -maxW - padX;
    ctx.beginPath();
    ctx.roundRect(bx, -totalHeight / 2 - padY, maxW + padX * 2, totalHeight + padY * 2, Math.max(6, fontSize * 0.22));
    ctx.fill();
  }

  ctx.shadowColor = "rgba(0,0,0,0.75)";
  ctx.shadowBlur = txt.shadowBlur * scaleFactor;
  ctx.shadowOffsetY = 2 * scaleFactor;

  if (txt.animation === "karaoke") {
    const words = txt.content.split(/\s+/);
    const activeIdx = Math.min(words.length - 1, Math.floor(progress * words.length));
    const fullText = words.join(" ");
    const totalW = ctx.measureText(fullText).width;
    let cursorX = -totalW / 2;
    ctx.textAlign = "left";
    words.forEach((word, i) => {
      const piece = word + (i < words.length - 1 ? " " : "");
      if (txt.outlineWidth > 0) {
        ctx.strokeStyle = txt.outlineColor;
        ctx.lineWidth = txt.outlineWidth * 2 * scaleFactor;
        ctx.lineJoin = "round";
        ctx.strokeText(piece, cursorX, 0);
      }
      ctx.fillStyle = i <= activeIdx ? txt.highlightColor : txt.color;
      ctx.fillText(piece, cursorX, 0);
      cursorX += ctx.measureText(piece).width;
    });
  } else {
    lines.forEach((line, idx) => {
      const y = startY + idx * lineHeight;
      if (txt.outlineWidth > 0) {
        ctx.strokeStyle = txt.outlineColor;
        ctx.lineWidth = txt.outlineWidth * 2 * scaleFactor;
        ctx.lineJoin = "round";
        ctx.strokeText(line, 0, y);
      }
      ctx.fillStyle = txt.color;
      ctx.fillText(line, 0, y);
    });
  }

  ctx.restore();
}

export interface MediaCache {
  images: Map<string, HTMLImageElement>;
  videos: Map<string, HTMLVideoElement>;
}

export function renderFrameToCanvas(
  ctx: CanvasRenderingContext2D,
  project: Project,
  time: number,
  width: number,
  height: number,
  cache: MediaCache,
  showSafeZones = false
) {
  ctx.save();
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = project.backgroundColor || "#000000";
  ctx.fillRect(0, 0, width, height);

  // Ordered bottom-to-top: video -> overlay -> text
  const trackOrder = [...project.tracks].filter((t) => t.type !== "audio" && !t.hidden);
  const rank = (type: string) => (type === "video" ? 0 : type === "overlay" ? 1 : 2);
  trackOrder.sort((a, b) => rank(a.type) - rank(b.type));

  // Optional blurred background from active main video clip
  if (project.backgroundBlur) {
    const mainTrack = trackOrder.find((t) => t.type === "video");
    const bgClip = mainTrack
      ? project.clips.find((c) => c.trackId === mainTrack.id && time >= c.start && time < c.start + c.duration)
      : undefined;
    if (bgClip && (bgClip.type === "image" || bgClip.type === "video")) {
      const el = bgClip.type === "image" ? cache.images.get(bgClip.mediaId || bgClip.src || "") : cache.videos.get(bgClip.mediaId || bgClip.src || "");
      if (el) {
        ctx.save();
        ctx.filter = "blur(28px) brightness(0.55)";
        const natW = el instanceof HTMLImageElement ? el.naturalWidth : el.videoWidth;
        const natH = el instanceof HTMLImageElement ? el.naturalHeight : el.videoHeight;
        if (natW > 0 && natH > 0) {
          const coverScale = Math.max(width / natW, height / natH) * 1.1;
          const dw = natW * coverScale;
          const dh = natH * coverScale;
          ctx.drawImage(el, (width - dw) / 2, (height - dh) / 2, dw, dh);
        }
        ctx.restore();
      }
    }
  }

  let postFlash = 0;
  let postGrain = 0;
  let postVhs = 0;
  let postLightLeak = 0;
  let postParticles = 0;
  let postLens = 0;
  let postRetro = 0;
  let postGlitch = 0;

  for (const track of trackOrder) {
    const activeClips = project.clips.filter(
      (c) => c.trackId === track.id && time >= c.start && time <= c.start + c.duration
    );

    for (const clip of activeClips) {
      const localTime = Math.max(0, time - clip.start);
      const kf = interpolateTransform(clip, localTime);
      const trans = computeTransitionState(clip, localTime, width, height);

      // Accumulate global overlay FX
      for (const eff of clip.effects) {
        const k = eff.intensity / 100;
        if (eff.id === "grain") postGrain = Math.max(postGrain, k);
        if (eff.id === "vhs") postVhs = Math.max(postVhs, k);
        if (eff.id === "lightLeak") postLightLeak = Math.max(postLightLeak, k);
        if (eff.id === "particles") postParticles = Math.max(postParticles, k);
        if (eff.id === "lens") postLens = Math.max(postLens, k);
        if (eff.id === "retro") postRetro = Math.max(postRetro, k);
        if (eff.id === "glitch") postGlitch = Math.max(postGlitch, k);
        if (eff.id === "flash") {
          const pulse = Math.max(0, Math.sin(localTime * 14));
          postFlash = Math.max(postFlash, pulse * k * 0.72);
        }
      }
      postFlash = Math.max(postFlash, trans.flash * 0.9);
      postGlitch = Math.max(postGlitch, trans.glitch);

      // Shake & 3D drift effect offsets
      let shakeX = 0;
      let shakeY = 0;
      let driftScale = 1;
      for (const eff of clip.effects) {
        if (eff.id === "shake" && eff.intensity > 0) {
          const amp = (eff.intensity / 100) * 18 * (height / 1080);
          shakeX = Math.sin(time * 43) * amp;
          shakeY = Math.cos(time * 37) * amp;
        }
        if (eff.id === "tilt3d" && eff.intensity > 0) {
          const p = localTime / Math.max(0.2, clip.duration);
          driftScale = 1 + (eff.intensity / 100) * 0.14 * p;
        }
      }

      ctx.save();
      ctx.globalCompositeOperation = clip.blendMode || "source-over";
      ctx.globalAlpha = Math.max(0, Math.min(1, kf.opacity * trans.alpha));

      const cx = width / 2 + kf.x * width + trans.tx + shakeX;
      const cy = height / 2 + kf.y * height + trans.ty + shakeY;
      ctx.translate(cx, cy);
      ctx.rotate(((kf.rotation + trans.rot) * Math.PI) / 180);

      // Perspective skew approximation
      const skewX = (clip.transform.perspectiveX || 0) * 0.008;
      const skewY = (clip.transform.perspectiveY || 0) * 0.008;
      if (skewX !== 0 || skewY !== 0) {
        ctx.transform(1, skewY, skewX, 1, 0, 0);
      }

      const flipX = clip.transform.flipH ? -1 : 1;
      const flipY = clip.transform.flipV ? -1 : 1;
      ctx.scale(kf.scale * trans.scale * driftScale * flipX, kf.scale * trans.scale * driftScale * flipY);

      if (clip.type === "text") {
        drawTextClip(ctx, clip, width, height, localTime);
        ctx.restore();
        continue;
      }

      if (clip.type === "sticker" && clip.emoji) {
        const emSize = Math.min(width, height) * 0.22;
        ctx.font = `${emSize}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(clip.emoji, 0, 0);
        ctx.restore();
        continue;
      }

      if (clip.type === "shape") {
        drawShape(ctx, clip, width, height);
        ctx.restore();
        continue;
      }

      // Video or Image
      const key = clip.mediaId || clip.src || "";
      const el = clip.type === "image" ? cache.images.get(key) : cache.videos.get(key);
      if (el) {
        const natW = el instanceof HTMLImageElement ? el.naturalWidth : el.videoWidth;
        const natH = el instanceof HTMLImageElement ? el.naturalHeight : el.videoHeight;
        if (natW > 0 && natH > 0) {
          // Contain or cover scaling
          const isOverlay = track.type === "overlay";
          const baseFit = isOverlay
            ? Math.min((width * 0.55) / natW, (height * 0.55) / natH)
            : Math.max(width / natW, height / natH);
          const dw = natW * baseFit;
          const dh = natH * baseFit;

          // Crop math
          const sx = (clip.transform.cropLeft / 100) * natW;
          const sy = (clip.transform.cropTop / 100) * natH;
          const sw = Math.max(1, natW - sx - (clip.transform.cropRight / 100) * natW);
          const sh = Math.max(1, natH - sy - (clip.transform.cropBottom / 100) * natH);

          // Apply mask clip path
          if (clip.mask !== "none" || clip.transform.borderRadius > 0) {
            ctx.save();
            applyMaskPath(ctx, dw, dh, clip.mask, clip.transform.borderRadius * (height / 1080));
            ctx.clip();
          }

          let filterStr = buildCssFilter(clip);
          if (trans.blur > 0.5) filterStr = `${filterStr === "none" ? "" : filterStr} blur(${trans.blur.toFixed(1)}px)`.trim();
          ctx.filter = filterStr;

          // Chroma Key pixel pass
          let drawSource: CanvasImageSource = el;
          if (clip.chromaKey.enabled) {
            const scW = Math.min(640, Math.round(dw));
            const scH = Math.max(1, Math.round((scW * dh) / dw));
            const sc = getScratch(scW, scH);
            sc.ctx.clearRect(0, 0, scW, scH);
            sc.ctx.drawImage(el, sx, sy, sw, sh, 0, 0, scW, scH);
            const imgData = sc.ctx.getImageData(0, 0, scW, scH);
            const data = imgData.data;
            const [kr, kg, kb] = hexToRgb(clip.chromaKey.color);
            const tol = (clip.chromaKey.tolerance / 100) * 260;
            const soft = Math.max(1, (clip.chromaKey.softness / 100) * 120);
            for (let i = 0; i < data.length; i += 4) {
              const dr = data[i] - kr;
              const dg = data[i + 1] - kg;
              const db = data[i + 2] - kb;
              const dist = Math.sqrt(dr * dr + dg * dg + db * db);
              if (dist < tol) {
                data[i + 3] = 0;
              } else if (dist < tol + soft) {
                data[i + 3] = Math.round(((dist - tol) / soft) * data[i + 3]);
              }
            }
            sc.ctx.putImageData(imgData, 0, 0);
            drawSource = sc.canvas;
          }

          // RGB Split / Motion Blur ghost passes
          const rgbEff = clip.effects.find((e) => e.id === "rgbSplit");
          const motionEff = clip.effects.find((e) => e.id === "motionBlur");

          if (motionEff && motionEff.intensity > 0) {
            const shift = (motionEff.intensity / 100) * 22 * (width / 1920);
            ctx.save();
            ctx.globalAlpha *= 0.35;
            if (clip.chromaKey.enabled) {
              ctx.drawImage(drawSource, -dw / 2 - shift, -dh / 2, dw, dh);
              ctx.drawImage(drawSource, -dw / 2 + shift, -dh / 2, dw, dh);
            } else {
              ctx.drawImage(drawSource, sx, sy, sw, sh, -dw / 2 - shift, -dh / 2, dw, dh);
              ctx.drawImage(drawSource, sx, sy, sw, sh, -dw / 2 + shift, -dh / 2, dw, dh);
            }
            ctx.restore();
          }

          if (clip.chromaKey.enabled) {
            ctx.drawImage(drawSource, -dw / 2, -dh / 2, dw, dh);
          } else {
            ctx.drawImage(drawSource, sx, sy, sw, sh, -dw / 2, -dh / 2, dw, dh);
          }

          if (rgbEff && rgbEff.intensity > 0) {
            const off = (rgbEff.intensity / 100) * 14 * (width / 1920) * (0.6 + 0.4 * Math.sin(time * 9));
            ctx.save();
            ctx.globalCompositeOperation = "screen";
            ctx.globalAlpha = 0.28;
            ctx.filter = "sepia(1) saturate(6) hue-rotate(-50deg)";
            if (!clip.chromaKey.enabled) ctx.drawImage(el, sx, sy, sw, sh, -dw / 2 - off, -dh / 2, dw, dh);
            ctx.filter = "sepia(1) saturate(6) hue-rotate(170deg)";
            if (!clip.chromaKey.enabled) ctx.drawImage(el, sx, sy, sw, sh, -dw / 2 + off, -dh / 2, dw, dh);
            ctx.restore();
          }

          // Filter & LUT tint overlays
          ctx.filter = "none";
          if (clip.color.filterId !== "none" && clip.color.filterStrength > 0) {
            const preset = FILTER_PRESETS.find((f) => f.id === clip.color.filterId);
            if (preset?.tintOverlay) {
              ctx.save();
              ctx.globalAlpha *= clip.color.filterStrength / 100;
              ctx.fillStyle = preset.tintOverlay;
              ctx.fillRect(-dw / 2, -dh / 2, dw, dh);
              ctx.restore();
            }
          }
          if (clip.color.lutTint) {
            const [r, g, b] = clip.color.lutTint;
            ctx.save();
            ctx.globalCompositeOperation = "soft-light";
            ctx.globalAlpha = 0.35 * (clip.color.filterStrength / 100);
            ctx.fillStyle = `rgb(${128 + r}, ${128 + g}, ${128 + b})`;
            ctx.fillRect(-dw / 2, -dh / 2, dw, dh);
            ctx.restore();
          }

          if (clip.mask === "vignette") {
            const grad = ctx.createRadialGradient(0, 0, Math.min(dw, dh) * 0.28, 0, 0, Math.max(dw, dh) * 0.6);
            grad.addColorStop(0, "rgba(0,0,0,0)");
            grad.addColorStop(1, "rgba(0,0,0,0.88)");
            ctx.fillStyle = grad;
            ctx.fillRect(-dw / 2, -dh / 2, dw, dh);
          }

          if (clip.mask !== "none" || clip.transform.borderRadius > 0) {
            ctx.restore();
          }

          // Optional clip border
          if (clip.transform.borderWidth > 0) {
            ctx.strokeStyle = clip.transform.borderColor;
            ctx.lineWidth = clip.transform.borderWidth * (height / 1080);
            ctx.strokeRect(-dw / 2, -dh / 2, dw, dh);
          }
        }
      }

      ctx.restore();
    }
  }

  // Global post-effects (Grain, VHS, Glitch Slices, Light Leak, Lens Flare, Dust Particles, Retro Vignette, Flash)
  if (postGlitch > 0.02) {
    const slices = 5;
    for (let i = 0; i < slices; i++) {
      const sy = Math.floor(((Math.sin(time * 27 + i * 3.1) * 0.5 + 0.5) * height) % height);
      const sh = Math.max(4, Math.floor(height * 0.035));
      const dx = Math.sin(time * 51 + i * 7.3) * 32 * postGlitch * (width / 1280);
      ctx.save();
      ctx.globalAlpha = 0.72 * postGlitch;
      ctx.drawImage(ctx.canvas, 0, sy, width, sh, dx, sy, width, sh);
      ctx.restore();
    }
  }

  if (postVhs > 0.02) {
    ctx.save();
    ctx.fillStyle = `rgba(0,0,0,${(0.28 * postVhs).toFixed(2)})`;
    const step = Math.max(3, Math.round(height / 180));
    for (let y = 0; y < height; y += step * 2) {
      ctx.fillRect(0, y, width, step * 0.7);
    }
    const barY = (time * 120) % height;
    ctx.fillStyle = `rgba(255,255,255,${(0.14 * postVhs).toFixed(2)})`;
    ctx.fillRect(0, barY, width, height * 0.02);
    ctx.restore();
  }

  if (postLightLeak > 0.02) {
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    const lx = width * (0.2 + 0.6 * (Math.sin(time * 0.7) * 0.5 + 0.5));
    const g = ctx.createRadialGradient(lx, height * 0.25, 0, lx, height * 0.25, width * 0.55);
    g.addColorStop(0, `rgba(255, 165, 50, ${(0.55 * postLightLeak).toFixed(2)})`);
    g.addColorStop(0.5, `rgba(235, 90, 40, ${(0.2 * postLightLeak).toFixed(2)})`);
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  if (postLens > 0.02) {
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    const fy = height * 0.34;
    const g = ctx.createLinearGradient(0, fy, width, fy);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(0.45, `rgba(120, 190, 255, ${(0.45 * postLens).toFixed(2)})`);
    g.addColorStop(0.5, `rgba(255, 240, 200, ${(0.75 * postLens).toFixed(2)})`);
    g.addColorStop(0.55, `rgba(120, 190, 255, ${(0.45 * postLens).toFixed(2)})`);
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, fy - height * 0.04, width, height * 0.08);
    ctx.restore();
  }

  if (postParticles > 0.02) {
    ctx.save();
    ctx.fillStyle = `rgba(255, 232, 185, ${(0.6 * postParticles).toFixed(2)})`;
    const count = 28;
    for (let i = 0; i < count; i++) {
      const px = ((i * 97.3 + time * (16 + (i % 7) * 5)) % width + width) % width;
      const py = ((i * 151.7 - time * (12 + (i % 5) * 4)) % height + height) % height;
      const r = (1.5 + (i % 4) * 1.4) * (height / 1080);
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  if (postGrain > 0.02) {
    ctx.save();
    ctx.globalAlpha = 0.14 * postGrain;
    const count = Math.min(900, Math.round(width * 0.45));
    for (let i = 0; i < count; i++) {
      const seed = Math.sin(i * 12.9898 + Math.floor(time * 24) * 78.233) * 43758.5453;
      const gx = (seed - Math.floor(seed)) * width;
      const seed2 = Math.sin(i * 93.9898 + Math.floor(time * 24) * 19.133) * 24634.6345;
      const gy = (seed2 - Math.floor(seed2)) * height;
      ctx.fillStyle = i % 2 === 0 ? "#ffffff" : "#000000";
      ctx.fillRect(gx, gy, 2, 2);
    }
    ctx.restore();
  }

  if (postRetro > 0.02) {
    ctx.save();
    const g = ctx.createRadialGradient(width / 2, height / 2, Math.min(width, height) * 0.25, width / 2, height / 2, Math.max(width, height) * 0.72);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(1, `rgba(18, 12, 6, ${(0.72 * postRetro).toFixed(2)})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  if (postFlash > 0.02) {
    ctx.save();
    ctx.fillStyle = `rgba(255,255,255,${Math.min(0.95, postFlash).toFixed(2)})`;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  // Optional editorial safe-zone guide (never drawn during export)
  if (showSafeZones) {
    ctx.save();
    ctx.strokeStyle = "rgba(245, 158, 11, 0.45)";
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 6]);
    ctx.strokeRect(width * 0.08, height * 0.08, width * 0.84, height * 0.84);
    ctx.strokeStyle = "rgba(255,255,255,0.22)";
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(width / 3, 0);
    ctx.lineTo(width / 3, height);
    ctx.moveTo((width * 2) / 3, 0);
    ctx.lineTo((width * 2) / 3, height);
    ctx.moveTo(0, height / 3);
    ctx.lineTo(width, height / 3);
    ctx.moveTo(0, (height * 2) / 3);
    ctx.lineTo(width, (height * 2) / 3);
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();
}

export function getProjectDuration(project: Project): number {
  let maxEnd = 0;
  for (const c of project.clips) {
    const end = c.start + c.duration;
    if (end > maxEnd) maxEnd = end;
  }
  return Math.max(5, Number(maxEnd.toFixed(2)));
}

export function formatTimecode(seconds: number, fps = 30): string {
  const s = Math.max(0, seconds);
  const mins = Math.floor(s / 60);
  const secs = Math.floor(s % 60);
  const frames = Math.floor((s - Math.floor(s)) * fps);
  const hrs = Math.floor(mins / 60);
  const m = mins % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(secs).padStart(2, "0")}:${String(frames).padStart(2, "0")}`;
  }
  return `${String(m).padStart(2, "0")}:${String(secs).padStart(2, "0")}:${String(frames).padStart(2, "0")}`;
}
