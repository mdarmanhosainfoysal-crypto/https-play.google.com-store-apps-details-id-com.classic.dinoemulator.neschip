export type TrackType = "video" | "overlay" | "text" | "audio";
export type ClipType = "video" | "image" | "text" | "sticker" | "shape" | "audio";
export type AspectRatioId = "16:9" | "9:16" | "1:1" | "4:5" | "21:9";
export type BlendMode =
  | "source-over"
  | "multiply"
  | "screen"
  | "overlay"
  | "darken"
  | "lighten"
  | "color-dodge"
  | "hard-light"
  | "difference";

export type EasingType = "linear" | "easeIn" | "easeOut" | "easeInOut" | "bounce" | "elastic";

export type FilterId =
  | "none"
  | "cinematic"
  | "kodak"
  | "vintage"
  | "noir"
  | "portrait"
  | "nature"
  | "night"
  | "golden"
  | "fuji"
  | "bleach"
  | "matte";

export type EffectId =
  | "none"
  | "glitch"
  | "blur"
  | "motionBlur"
  | "shake"
  | "flash"
  | "vhs"
  | "rgbSplit"
  | "neon"
  | "retro"
  | "grain"
  | "lightLeak"
  | "distortion"
  | "glow"
  | "lens"
  | "particles"
  | "tilt3d";

export type TransitionId =
  | "none"
  | "fade"
  | "dissolve"
  | "zoomIn"
  | "zoomOut"
  | "slideLeft"
  | "slideRight"
  | "spin"
  | "flash"
  | "blur"
  | "glitch";

export type MaskShape = "none" | "rect" | "circle" | "split" | "diamond" | "vignette";

export type TextAnimation = "none" | "fade" | "pop" | "slideUp" | "typewriter" | "karaoke";

export type VoicePreset = "normal" | "deep" | "chipmunk" | "radio" | "cathedral";

export interface Keyframe {
  id: string;
  /** Offset in seconds relative to clip start */
  time: number;
  x?: number; // -1 to 1 normalized offset
  y?: number; // -1 to 1 normalized offset
  scale?: number; // 0.1 to 4
  rotation?: number; // degrees
  opacity?: number; // 0 to 1
  easing: EasingType;
}

export interface ColorGrade {
  brightness: number; // -100 to 100
  contrast: number; // -100 to 100
  saturation: number; // -100 to 100
  exposure: number; // -100 to 100
  highlights: number; // -100 to 100
  shadows: number; // -100 to 100
  temperature: number; // -100 to 100
  tint: number; // -100 to 100
  filterId: FilterId;
  filterStrength: number; // 0 to 100
  lutName?: string;
  lutTint?: [number, number, number]; // Avg RGB shift from parsed .cube LUT
  lutContrast?: number;
}

export interface ChromaKey {
  enabled: boolean;
  color: string; // hex
  tolerance: number; // 0 to 100
  softness: number; // 0 to 100
}

export interface Transform {
  x: number; // -1 to 1 (percent of canvas width)
  y: number; // -1 to 1 (percent of canvas height)
  scale: number; // 0.1 to 5
  rotation: number; // degrees
  opacity: number; // 0 to 1
  flipH: boolean;
  flipV: boolean;
  cropTop: number; // 0 to 45%
  cropRight: number;
  cropBottom: number;
  cropLeft: number;
  perspectiveX: number; // -45 to 45
  perspectiveY: number; // -45 to 45
  borderRadius: number; // px
  borderWidth: number; // px
  borderColor: string;
}

export interface AudioProps {
  volume: number; // 0 to 2
  muted: boolean;
  fadeIn: number; // seconds
  fadeOut: number; // seconds
  pitch: number; // semitones -12 to 12
  bass: number; // dB -12 to 12
  mid: number; // dB -12 to 12
  treble: number; // dB -12 to 12
  noiseReduction: number; // 0 to 100
  voicePreset: VoicePreset;
}

export interface TextProps {
  content: string;
  fontFamily: string;
  fontSize: number; // relative px at 1080p height
  fontWeight: 400 | 600 | 700;
  color: string;
  highlightColor: string;
  backgroundColor: string; // "transparent" or hex/rgba
  outlineColor: string;
  outlineWidth: number;
  shadowBlur: number;
  align: "left" | "center" | "right";
  rtl: boolean;
  animation: TextAnimation;
  letterSpacing: number;
}

export interface ShapeProps {
  kind: "rect" | "circle" | "arrow" | "star" | "frame" | "badge";
  fill: string;
  stroke: string;
  strokeWidth: number;
}

export interface ClipEffect {
  id: EffectId;
  intensity: number; // 0 to 100
}

export interface Clip {
  id: string;
  trackId: string;
  type: ClipType;
  name: string;
  mediaId?: string;
  src?: string; // URL or blob/object URL resolved at runtime
  start: number; // timeline start in seconds
  duration: number; // timeline duration in seconds
  sourceOffset: number; // trim offset in source media
  sourceDuration?: number;
  speed: number; // 0.1 to 8
  reversed: boolean;
  groupId?: string;
  blendMode: BlendMode;
  transform: Transform;
  color: ColorGrade;
  chromaKey: ChromaKey;
  mask: MaskShape;
  maskInvert: boolean;
  effects: ClipEffect[];
  transitionIn: TransitionId;
  transitionInDuration: number;
  transitionOut: TransitionId;
  transitionOutDuration: number;
  audio: AudioProps;
  text?: TextProps;
  shape?: ShapeProps;
  emoji?: string;
  keyframes: Keyframe[];
  waveform?: number[];
}

export interface Track {
  id: string;
  type: TrackType;
  name: string;
  muted: boolean;
  hidden: boolean;
  locked: boolean;
}

export interface MediaAsset {
  id: string;
  name: string;
  type: "video" | "image" | "audio";
  mimeType: string;
  duration: number; // seconds (default 5 for images)
  width?: number;
  height?: number;
  size: number;
  /** Persistent key in IndexedDB for uploaded user files, or undefined for bundled static URLs */
  blobKey?: string;
  /** Direct URL for bundled assets */
  url?: string;
  waveform?: number[];
  beats?: number[];
  createdAt: number;
}

export interface Project {
  id: string;
  name: string;
  aspectRatio: AspectRatioId;
  fps: number;
  backgroundColor: string;
  backgroundBlur: boolean;
  tracks: Track[];
  clips: Clip[];
  media: MediaAsset[];
  beatMarkers: number[];
  createdAt: number;
  updatedAt: number;
  thumbnail?: string;
  isTemplate?: boolean;
}

export interface UserTemplate {
  id: string;
  name: string;
  category: string;
  aspectRatio: AspectRatioId;
  thumbnail: string;
  description: string;
  projectSnapshot: Omit<Project, "id" | "name" | "createdAt" | "updatedAt">;
  isBuiltIn?: boolean;
}

export interface CustomFont {
  id: string;
  family: string;
  fileName: string;
  blobKey: string;
}

export interface AppSettings {
  previewQuality: 1 | 0.5 | 0.25;
  defaultFps: 24 | 30 | 60;
  defaultAspectRatio: AspectRatioId;
  autosaveEnabled: boolean;
  autosaveIntervalSec: number;
  snapEnabled: boolean;
  showSafeZones: boolean;
}

export interface ExportOptions {
  resolution: "480p" | "720p" | "1080p" | "2k" | "4k" | "custom";
  customWidth: number;
  customHeight: number;
  fps: 24 | 30 | 60;
  format: "mp4" | "webm" | "mov" | "gif";
  codec: "h264" | "hevc" | "vp9";
  bitrateMbps: number;
}
