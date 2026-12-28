import React, { useState } from "react";
import {
  Download,
  Plus,
  RotateCcw,
  Trash2,
  Volume2,
  Diamond,
  Activity,
} from "lucide-react";
import {
  BlendMode,
  Clip,
  CustomFont,
  EasingType,
  Keyframe,
  MaskShape,
  Project,
  TextAnimation,
  VoicePreset,
} from "../types/editor";
import {
  DEFAULT_COLOR,
  DEFAULT_TRANSFORM,
  EFFECT_PRESETS,
  FILTER_PRESETS,
  FONT_OPTIONS,
  TRANSITION_PRESETS,
  uid,
} from "../lib/presets";
import { applyEasing } from "../lib/renderer";
import { exportColorGradeAsCubeLut } from "../lib/lutAndGif";

type InspectorTab = "transform" | "color" | "effects" | "audio" | "text" | "keyframes";

interface InspectorPanelProps {
  project: Project;
  selectedClip: Clip | undefined;
  currentTime: number;
  customFonts: CustomFont[];
  onUpdateClip: (id: string, patch: Partial<Clip>, commit?: boolean) => void;
  onUpdateProject: (patch: Partial<Project>) => void;
  onGenerateTtsFromText: (text: string, lang: string) => void;
  onDetectBeats: (clip: Clip) => void;
}

function SliderRow({
  label,
  value,
  min,
  max,
  step = 1,
  unit = "",
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (v: number) => void;
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-neutral-400">{label}</span>
        <span className="font-mono tabular-nums text-neutral-200">
          {Number.isInteger(step) ? Math.round(value) : value.toFixed(2)}
          {unit}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full h-1 cursor-pointer"
      />
    </div>
  );
}

function EasingGraph({ easing }: { easing: EasingType }) {
  const w = 180;
  const h = 76;
  const pad = 10;
  const pts: string[] = [];
  for (let i = 0; i <= 32; i++) {
    const t = i / 32;
    const y = applyEasing(t, easing);
    const px = pad + t * (w - pad * 2);
    const py = h - pad - y * (h - pad * 2);
    pts.push(`${px.toFixed(1)},${py.toFixed(1)}`);
  }
  return (
    <div className="rounded-lg bg-[#0D1014] border border-white/[0.08] p-2">
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-[76px]">
        <line x1={pad} y1={h - pad} x2={w - pad} y2={h - pad} stroke="rgba(255,255,255,0.12)" strokeWidth="1" />
        <line x1={pad} y1={pad} x2={pad} y2={h - pad} stroke="rgba(255,255,255,0.12)" strokeWidth="1" />
        <line x1={pad} y1={h - pad} x2={w - pad} y2={pad} stroke="rgba(255,255,255,0.08)" strokeDasharray="3 3" strokeWidth="1" />
        <polyline fill="none" stroke="#F59E0B" strokeWidth="2" points={pts.join(" ")} />
      </svg>
    </div>
  );
}

export function InspectorPanel({
  project,
  selectedClip,
  currentTime,
  customFonts,
  onUpdateClip,
  onUpdateProject,
  onGenerateTtsFromText,
  onDetectBeats,
}: InspectorPanelProps) {
  const [tab, setTab] = useState<InspectorTab>("transform");
  const [selectedEasing, setSelectedEasing] = useState<EasingType>("easeInOut");

  if (!selectedClip) {
    return (
      <aside className="w-[276px] lg:w-[296px] shrink-0 bg-[#11151B] border-l border-white/[0.08] p-4 flex flex-col gap-5 overflow-y-auto">
        <div className="space-y-1">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-400">Canvas Settings</h2>
          <p className="text-xs text-neutral-500">Select any clip on the timeline to edit its transform, color, effects, audio, or keyframes.</p>
        </div>
        <div className="space-y-3 pt-2 border-t border-white/[0.07]">
          <label className="block space-y-1.5">
            <span className="text-xs text-neutral-400">Background Color</span>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={project.backgroundColor}
                onChange={(e) => onUpdateProject({ backgroundColor: e.target.value })}
                className="w-8 h-8 rounded bg-transparent border border-white/[0.12] cursor-pointer"
              />
              <span className="text-xs font-mono text-neutral-300">{project.backgroundColor}</span>
            </div>
          </label>
          <label className="flex items-center justify-between text-xs text-neutral-300 pt-1">
            <span>Blurred Video Background</span>
            <input
              type="checkbox"
              checked={project.backgroundBlur}
              onChange={(e) => onUpdateProject({ backgroundBlur: e.target.checked })}
              className="w-4 h-4 accent-amber-400"
            />
          </label>
          <label className="block space-y-1.5 pt-1">
            <span className="text-xs text-neutral-400">Frame Rate</span>
            <select
              value={project.fps}
              onChange={(e) => onUpdateProject({ fps: Number(e.target.value) })}
              className="w-full bg-[#181D24] border border-white/[0.1] rounded-md px-2.5 py-1.5 text-xs text-white"
            >
              <option value={24}>24 FPS (Cinema)</option>
              <option value={30}>30 FPS (Standard)</option>
              <option value={60}>60 FPS (Smooth)</option>
            </select>
          </label>
        </div>
      </aside>
    );
  }

  const tabs: Array<[InspectorTab, string]> = [
    ["transform", "Edit"],
    ["color", "Color"],
    ["effects", "FX"],
    ...(selectedClip.type === "text" ? ([["text", "Text"]] as Array<[InspectorTab, string]>) : []),
    ...(selectedClip.type === "audio" || selectedClip.type === "video" ? ([["audio", "Audio"]] as Array<[InspectorTab, string]>) : []),
    ["keyframes", "Keys"],
  ];

  const activeTab: InspectorTab = tabs.some(([id]) => id === tab) ? tab : tabs[0][0];

  const updateTransform = (patch: Partial<Clip["transform"]>) =>
    onUpdateClip(selectedClip.id, { transform: { ...selectedClip.transform, ...patch } });

  const updateColor = (patch: Partial<Clip["color"]>) =>
    onUpdateClip(selectedClip.id, { color: { ...selectedClip.color, ...patch } });

  const updateAudio = (patch: Partial<Clip["audio"]>) =>
    onUpdateClip(selectedClip.id, { audio: { ...selectedClip.audio, ...patch } });

  const localTime = Math.max(0, Math.min(selectedClip.duration, currentTime - selectedClip.start));

  const addKeyframe = () => {
    const kf: Keyframe = {
      id: uid("kf"),
      time: Number(localTime.toFixed(2)),
      x: selectedClip.transform.x,
      y: selectedClip.transform.y,
      scale: selectedClip.transform.scale,
      rotation: selectedClip.transform.rotation,
      opacity: selectedClip.transform.opacity,
      easing: selectedEasing,
    };
    const next = [...selectedClip.keyframes.filter((k) => Math.abs(k.time - kf.time) > 0.08), kf].sort(
      (a, b) => a.time - b.time
    );
    onUpdateClip(selectedClip.id, { keyframes: next }, true);
  };

  const handleExportLut = () => {
    const lutText = exportColorGradeAsCubeLut(selectedClip.color, selectedClip.name.replace(/\W+/g, "_"));
    const blob = new Blob([lutText], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${selectedClip.name.replace(/[^a-z0-9-_]+/gi, "_")}.cube`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <aside className="w-[276px] lg:w-[296px] shrink-0 bg-[#11151B] border-l border-white/[0.08] flex flex-col overflow-hidden">
      {/* Header */}
      <div className="px-3.5 py-2.5 border-b border-white/[0.07] shrink-0">
        <p className="text-xs font-semibold text-white truncate">{selectedClip.name}</p>
        <p className="text-[11px] text-neutral-500 font-mono tabular-nums capitalize">
          {selectedClip.type} · {selectedClip.duration.toFixed(2)}s
        </p>
      </div>

      {/* Tabs */}
      <div className="flex items-center border-b border-white/[0.07] px-1 shrink-0 overflow-x-auto">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`px-2.5 py-2 text-[11px] font-medium border-b-2 whitespace-nowrap transition-colors ${
              activeTab === id ? "border-amber-400 text-amber-300" : "border-transparent text-neutral-400 hover:text-white"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
        {/* TRANSFORM */}
        {activeTab === "transform" && (
          <>
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-neutral-300">Transform</span>
              <button
                onClick={() => updateTransform({ ...DEFAULT_TRANSFORM })}
                className="inline-flex items-center gap-1 text-[11px] text-neutral-400 hover:text-white"
              >
                <RotateCcw className="w-3 h-3" /> Reset
              </button>
            </div>
            <SliderRow label="Position X" value={Math.round(selectedClip.transform.x * 100)} min={-100} max={100} unit="%" onChange={(v) => updateTransform({ x: v / 100 })} />
            <SliderRow label="Position Y" value={Math.round(selectedClip.transform.y * 100)} min={-100} max={100} unit="%" onChange={(v) => updateTransform({ y: v / 100 })} />
            <SliderRow label="Scale" value={selectedClip.transform.scale} min={0.1} max={4} step={0.05} unit="x" onChange={(v) => updateTransform({ scale: v })} />
            <SliderRow label="Rotation" value={selectedClip.transform.rotation} min={-180} max={180} unit="°" onChange={(v) => updateTransform({ rotation: v })} />
            <SliderRow label="Opacity" value={Math.round(selectedClip.transform.opacity * 100)} min={0} max={100} unit="%" onChange={(v) => updateTransform({ opacity: v / 100 })} />

            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => updateTransform({ flipH: !selectedClip.transform.flipH })}
                className={`py-1.5 text-xs rounded border ${selectedClip.transform.flipH ? "bg-amber-400/15 border-amber-400/50 text-amber-300" : "bg-[#181D24] border-white/[0.1] text-neutral-300"}`}
              >
                Flip Horizontal
              </button>
              <button
                onClick={() => updateTransform({ flipV: !selectedClip.transform.flipV })}
                className={`py-1.5 text-xs rounded border ${selectedClip.transform.flipV ? "bg-amber-400/15 border-amber-400/50 text-amber-300" : "bg-[#181D24] border-white/[0.1] text-neutral-300"}`}
              >
                Flip Vertical
              </button>
            </div>

            <div className="pt-3 border-t border-white/[0.07] space-y-3">
              <span className="text-xs font-semibold text-neutral-300">Speed &amp; Playback</span>
              <SliderRow label="Speed" value={selectedClip.speed} min={0.25} max={4} step={0.05} unit="x" onChange={(v) => onUpdateClip(selectedClip.id, { speed: v })} />
              <label className="flex items-center justify-between text-xs text-neutral-300">
                <span>Reverse Playback Flag</span>
                <input
                  type="checkbox"
                  checked={selectedClip.reversed}
                  onChange={(e) => onUpdateClip(selectedClip.id, { reversed: e.target.checked })}
                  className="w-4 h-4 accent-amber-400"
                />
              </label>
            </div>

            <div className="pt-3 border-t border-white/[0.07] space-y-2.5">
              <span className="text-xs font-semibold text-neutral-300">Crop</span>
              <SliderRow label="Top" value={selectedClip.transform.cropTop} min={0} max={45} unit="%" onChange={(v) => updateTransform({ cropTop: v })} />
              <SliderRow label="Bottom" value={selectedClip.transform.cropBottom} min={0} max={45} unit="%" onChange={(v) => updateTransform({ cropBottom: v })} />
              <SliderRow label="Left" value={selectedClip.transform.cropLeft} min={0} max={45} unit="%" onChange={(v) => updateTransform({ cropLeft: v })} />
              <SliderRow label="Right" value={selectedClip.transform.cropRight} min={0} max={45} unit="%" onChange={(v) => updateTransform({ cropRight: v })} />
            </div>

            <div className="pt-3 border-t border-white/[0.07] space-y-2.5">
              <span className="text-xs font-semibold text-neutral-300">Perspective &amp; Border</span>
              <SliderRow label="3D Tilt X" value={selectedClip.transform.perspectiveX} min={-45} max={45} unit="°" onChange={(v) => updateTransform({ perspectiveX: v })} />
              <SliderRow label="3D Tilt Y" value={selectedClip.transform.perspectiveY} min={-45} max={45} unit="°" onChange={(v) => updateTransform({ perspectiveY: v })} />
              <SliderRow label="Corner Radius" value={selectedClip.transform.borderRadius} min={0} max={200} unit="px" onChange={(v) => updateTransform({ borderRadius: v })} />
              <SliderRow label="Border Width" value={selectedClip.transform.borderWidth} min={0} max={40} unit="px" onChange={(v) => updateTransform({ borderWidth: v })} />
              {selectedClip.transform.borderWidth > 0 && (
                <div className="flex items-center justify-between text-xs">
                  <span className="text-neutral-400">Border Color</span>
                  <input
                    type="color"
                    value={selectedClip.transform.borderColor}
                    onChange={(e) => updateTransform({ borderColor: e.target.value })}
                    className="w-7 h-6 rounded bg-transparent border border-white/[0.15]"
                  />
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-white/[0.07] space-y-2.5">
              <span className="text-xs font-semibold text-neutral-300">Compositing &amp; Mask</span>
              <select
                value={selectedClip.blendMode}
                onChange={(e) => onUpdateClip(selectedClip.id, { blendMode: e.target.value as BlendMode })}
                className="w-full bg-[#181D24] border border-white/[0.1] rounded-md px-2.5 py-1.5 text-xs text-white"
              >
                <option value="source-over">Normal</option>
                <option value="screen">Screen</option>
                <option value="multiply">Multiply</option>
                <option value="overlay">Overlay</option>
                <option value="lighten">Lighten</option>
                <option value="darken">Darken</option>
                <option value="color-dodge">Color Dodge</option>
                <option value="hard-light">Hard Light</option>
                <option value="difference">Difference</option>
              </select>
              <select
                value={selectedClip.mask}
                onChange={(e) => onUpdateClip(selectedClip.id, { mask: e.target.value as MaskShape })}
                className="w-full bg-[#181D24] border border-white/[0.1] rounded-md px-2.5 py-1.5 text-xs text-white"
              >
                <option value="none">No Mask</option>
                <option value="rect">Rectangle Frame</option>
                <option value="circle">Circle / Spotlight</option>
                <option value="diamond">Diamond</option>
                <option value="split">Horizontal Split</option>
                <option value="vignette">Radial Vignette</option>
              </select>
            </div>
          </>
        )}

        {/* COLOR */}
        {activeTab === "color" && (
          <>
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-neutral-300">Color Grading</span>
              <button
                onClick={() => updateColor({ ...DEFAULT_COLOR })}
                className="inline-flex items-center gap-1 text-[11px] text-neutral-400 hover:text-white"
              >
                <RotateCcw className="w-3 h-3" /> Reset
              </button>
            </div>
            <select
              value={selectedClip.color.filterId}
              onChange={(e) => updateColor({ filterId: e.target.value as Clip["color"]["filterId"] })}
              className="w-full bg-[#181D24] border border-white/[0.1] rounded-md px-2.5 py-1.5 text-xs text-white"
            >
              {FILTER_PRESETS.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name} ({f.category})
                </option>
              ))}
            </select>
            <SliderRow label="Filter Strength" value={selectedClip.color.filterStrength} min={0} max={100} unit="%" onChange={(v) => updateColor({ filterStrength: v })} />
            {selectedClip.color.lutName && (
              <div className="flex items-center justify-between text-[11px] bg-[#181D24] px-2.5 py-1.5 rounded border border-white/[0.08]">
                <span className="text-amber-300 truncate">LUT: {selectedClip.color.lutName}</span>
                <button
                  onClick={() => updateColor({ lutName: undefined, lutTint: undefined, lutContrast: undefined })}
                  className="text-neutral-400 hover:text-rose-400"
                >
                  Clear
                </button>
              </div>
            )}
            <SliderRow label="Brightness" value={selectedClip.color.brightness} min={-100} max={100} onChange={(v) => updateColor({ brightness: v })} />
            <SliderRow label="Contrast" value={selectedClip.color.contrast} min={-100} max={100} onChange={(v) => updateColor({ contrast: v })} />
            <SliderRow label="Saturation" value={selectedClip.color.saturation} min={-100} max={100} onChange={(v) => updateColor({ saturation: v })} />
            <SliderRow label="Exposure" value={selectedClip.color.exposure} min={-100} max={100} onChange={(v) => updateColor({ exposure: v })} />
            <SliderRow label="Highlights" value={selectedClip.color.highlights} min={-100} max={100} onChange={(v) => updateColor({ highlights: v })} />
            <SliderRow label="Shadows" value={selectedClip.color.shadows} min={-100} max={100} onChange={(v) => updateColor({ shadows: v })} />
            <SliderRow label="Temperature" value={selectedClip.color.temperature} min={-100} max={100} onChange={(v) => updateColor({ temperature: v })} />
            <SliderRow label="Tint" value={selectedClip.color.tint} min={-100} max={100} onChange={(v) => updateColor({ tint: v })} />
            <button
              onClick={handleExportLut}
              className="w-full py-2 text-xs font-medium text-neutral-200 bg-[#181D24] hover:bg-[#202731] border border-white/[0.1] rounded-md inline-flex items-center justify-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              Export Grade as .cube LUT
            </button>
          </>
        )}

        {/* CHROMA, EFFECTS & TRANSITIONS */}
        {activeTab === "effects" && (
          <>
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-neutral-300">Chroma Key</span>
                <input
                  type="checkbox"
                  checked={selectedClip.chromaKey.enabled}
                  onChange={(e) =>
                    onUpdateClip(selectedClip.id, {
                      chromaKey: { ...selectedClip.chromaKey, enabled: e.target.checked },
                    })
                  }
                  className="w-4 h-4 accent-amber-400"
                />
              </div>
              {selectedClip.chromaKey.enabled && (
                <div className="space-y-2.5 pt-1">
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => onUpdateClip(selectedClip.id, { chromaKey: { ...selectedClip.chromaKey, color: "#00ff00" } })}
                      className="flex-1 py-1 text-[11px] bg-emerald-950/70 border border-emerald-500/40 text-emerald-200 rounded"
                    >
                      Green Screen
                    </button>
                    <button
                      onClick={() => onUpdateClip(selectedClip.id, { chromaKey: { ...selectedClip.chromaKey, color: "#0000ff" } })}
                      className="flex-1 py-1 text-[11px] bg-blue-950/70 border border-blue-500/40 text-blue-200 rounded"
                    >
                      Blue Screen
                    </button>
                    <input
                      type="color"
                      value={selectedClip.chromaKey.color}
                      onChange={(e) => onUpdateClip(selectedClip.id, { chromaKey: { ...selectedClip.chromaKey, color: e.target.value } })}
                      className="w-7 h-6 rounded border border-white/[0.15] bg-transparent"
                    />
                  </div>
                  <SliderRow
                    label="Tolerance"
                    value={selectedClip.chromaKey.tolerance}
                    min={5}
                    max={100}
                    unit="%"
                    onChange={(v) => onUpdateClip(selectedClip.id, { chromaKey: { ...selectedClip.chromaKey, tolerance: v } })}
                  />
                  <SliderRow
                    label="Edge Softness"
                    value={selectedClip.chromaKey.softness}
                    min={0}
                    max={100}
                    unit="%"
                    onChange={(v) => onUpdateClip(selectedClip.id, { chromaKey: { ...selectedClip.chromaKey, softness: v } })}
                  />
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-white/[0.07] space-y-2.5">
              <span className="text-xs font-semibold text-neutral-300">Active Effects ({selectedClip.effects.length})</span>
              {selectedClip.effects.length === 0 ? (
                <p className="text-xs text-neutral-500">Add effects from the left Effects tab to tune their intensity here.</p>
              ) : (
                selectedClip.effects.map((eff) => {
                  const meta = EFFECT_PRESETS.find((p) => p.id === eff.id);
                  return (
                    <div key={eff.id} className="space-y-1 bg-[#181D24] p-2.5 rounded-md border border-white/[0.07]">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-white font-medium">{meta?.name || eff.id}</span>
                        <button
                          onClick={() =>
                            onUpdateClip(selectedClip.id, {
                              effects: selectedClip.effects.filter((x) => x.id !== eff.id),
                            })
                          }
                          className="text-neutral-500 hover:text-rose-400"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                      <SliderRow
                        label="Intensity"
                        value={eff.intensity}
                        min={0}
                        max={100}
                        unit="%"
                        onChange={(v) =>
                          onUpdateClip(selectedClip.id, {
                            effects: selectedClip.effects.map((x) => (x.id === eff.id ? { ...x, intensity: v } : x)),
                          })
                        }
                      />
                    </div>
                  );
                })
              )}
            </div>

            <div className="pt-3 border-t border-white/[0.07] space-y-2.5">
              <span className="text-xs font-semibold text-neutral-300">Transitions</span>
              <div className="space-y-1">
                <span className="text-[11px] text-neutral-400">Transition In</span>
                <select
                  value={selectedClip.transitionIn}
                  onChange={(e) => onUpdateClip(selectedClip.id, { transitionIn: e.target.value as Clip["transitionIn"] })}
                  className="w-full bg-[#181D24] border border-white/[0.1] rounded-md px-2.5 py-1.5 text-xs text-white"
                >
                  {TRANSITION_PRESETS.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
                <SliderRow label="In Duration" value={selectedClip.transitionInDuration} min={0.1} max={2.5} step={0.1} unit="s" onChange={(v) => onUpdateClip(selectedClip.id, { transitionInDuration: v })} />
              </div>
              <div className="space-y-1">
                <span className="text-[11px] text-neutral-400">Transition Out</span>
                <select
                  value={selectedClip.transitionOut}
                  onChange={(e) => onUpdateClip(selectedClip.id, { transitionOut: e.target.value as Clip["transitionOut"] })}
                  className="w-full bg-[#181D24] border border-white/[0.1] rounded-md px-2.5 py-1.5 text-xs text-white"
                >
                  {TRANSITION_PRESETS.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
                <SliderRow label="Out Duration" value={selectedClip.transitionOutDuration} min={0.1} max={2.5} step={0.1} unit="s" onChange={(v) => onUpdateClip(selectedClip.id, { transitionOutDuration: v })} />
              </div>
            </div>
          </>
        )}

        {/* AUDIO */}
        {activeTab === "audio" && (
          <div className="space-y-3.5">
            <SliderRow label="Volume" value={Math.round(selectedClip.audio.volume * 100)} min={0} max={200} unit="%" onChange={(v) => updateAudio({ volume: v / 100 })} />
            <SliderRow label="Fade In" value={selectedClip.audio.fadeIn} min={0} max={4} step={0.1} unit="s" onChange={(v) => updateAudio({ fadeIn: v })} />
            <SliderRow label="Fade Out" value={selectedClip.audio.fadeOut} min={0} max={4} step={0.1} unit="s" onChange={(v) => updateAudio({ fadeOut: v })} />
            <SliderRow label="Pitch Shift" value={selectedClip.audio.pitch} min={-12} max={12} unit=" st" onChange={(v) => updateAudio({ pitch: v })} />
            <SliderRow label="Noise Reduction" value={selectedClip.audio.noiseReduction} min={0} max={100} unit="%" onChange={(v) => updateAudio({ noiseReduction: v })} />

            <div className="pt-2 border-t border-white/[0.07] space-y-2.5">
              <span className="text-xs font-semibold text-neutral-300">Voice Changer</span>
              <select
                value={selectedClip.audio.voicePreset}
                onChange={(e) => updateAudio({ voicePreset: e.target.value as VoicePreset })}
                className="w-full bg-[#181D24] border border-white/[0.1] rounded-md px-2.5 py-1.5 text-xs text-white"
              >
                <option value="normal">Natural Voice</option>
                <option value="deep">Deep Cinema</option>
                <option value="chipmunk">High / Bright</option>
                <option value="radio">Vintage Radio</option>
                <option value="cathedral">Ambient Hall</option>
              </select>
            </div>

            <div className="pt-2 border-t border-white/[0.07] space-y-2.5">
              <span className="text-xs font-semibold text-neutral-300">3-Band Equalizer</span>
              <SliderRow label="Bass (120Hz)" value={selectedClip.audio.bass} min={-12} max={12} unit=" dB" onChange={(v) => updateAudio({ bass: v })} />
              <SliderRow label="Mid (1kHz)" value={selectedClip.audio.mid} min={-12} max={12} unit=" dB" onChange={(v) => updateAudio({ mid: v })} />
              <SliderRow label="Treble (6kHz)" value={selectedClip.audio.treble} min={-12} max={12} unit=" dB" onChange={(v) => updateAudio({ treble: v })} />
            </div>

            <button
              onClick={() => onDetectBeats(selectedClip)}
              className="w-full py-2 text-xs font-medium text-amber-300 bg-amber-400/10 hover:bg-amber-400/20 border border-amber-400/30 rounded-md inline-flex items-center justify-center gap-1.5"
            >
              <Activity className="w-3.5 h-3.5" />
              Detect Beats on Timeline
            </button>
          </div>
        )}

        {/* TEXT */}
        {activeTab === "text" && selectedClip.text && (
          <div className="space-y-3">
            <label className="block space-y-1">
              <span className="text-[11px] text-neutral-400">Caption Text (English / বাংলা / हिन्दी / العربية)</span>
              <textarea
                rows={3}
                dir={selectedClip.text.rtl ? "rtl" : "ltr"}
                value={selectedClip.text.content}
                onChange={(e) =>
                  onUpdateClip(selectedClip.id, { text: { ...selectedClip.text!, content: e.target.value } })
                }
                className="w-full bg-[#181D24] border border-white/[0.1] rounded-md p-2 text-xs text-white focus:outline-none focus:border-amber-400"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-[11px] text-neutral-400">Font Family</span>
              <select
                value={selectedClip.text.fontFamily}
                onChange={(e) => {
                  const chosen = FONT_OPTIONS.find((f) => f.value === e.target.value);
                  onUpdateClip(selectedClip.id, {
                    text: {
                      ...selectedClip.text!,
                      fontFamily: e.target.value,
                      rtl: Boolean(chosen?.rtl),
                    },
                  });
                }}
                className="w-full bg-[#181D24] border border-white/[0.1] rounded-md px-2.5 py-1.5 text-xs text-white"
              >
                {FONT_OPTIONS.map((f) => (
                  <option key={f.value} value={f.value}>{f.label}</option>
                ))}
                {customFonts.map((cf) => (
                  <option key={cf.id} value={cf.family}>{cf.family} (Imported)</option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-[11px] text-neutral-400">Animation</span>
              <select
                value={selectedClip.text.animation}
                onChange={(e) =>
                  onUpdateClip(selectedClip.id, {
                    text: { ...selectedClip.text!, animation: e.target.value as TextAnimation },
                  })
                }
                className="w-full bg-[#181D24] border border-white/[0.1] rounded-md px-2.5 py-1.5 text-xs text-white"
              >
                <option value="none">Static</option>
                <option value="fade">Fade In / Out</option>
                <option value="pop">Pop Bounce</option>
                <option value="slideUp">Slide Up</option>
                <option value="typewriter">Typewriter</option>
                <option value="karaoke">Karaoke Highlight</option>
              </select>
            </label>

            <SliderRow
              label="Font Size"
              value={selectedClip.text.fontSize}
              min={20}
              max={180}
              unit="px"
              onChange={(v) => onUpdateClip(selectedClip.id, { text: { ...selectedClip.text!, fontSize: v } })}
            />
            <SliderRow
              label="Outline Width"
              value={selectedClip.text.outlineWidth}
              min={0}
              max={16}
              unit="px"
              onChange={(v) => onUpdateClip(selectedClip.id, { text: { ...selectedClip.text!, outlineWidth: v } })}
            />
            <SliderRow
              label="Shadow Blur"
              value={selectedClip.text.shadowBlur}
              min={0}
              max={48}
              unit="px"
              onChange={(v) => onUpdateClip(selectedClip.id, { text: { ...selectedClip.text!, shadowBlur: v } })}
            />

            <div className="grid grid-cols-3 gap-2 text-[11px]">
              <label className="space-y-1">
                <span className="text-neutral-400 block">Text</span>
                <input
                  type="color"
                  value={selectedClip.text.color}
                  onChange={(e) => onUpdateClip(selectedClip.id, { text: { ...selectedClip.text!, color: e.target.value } })}
                  className="w-full h-7 rounded bg-transparent border border-white/[0.15]"
                />
              </label>
              <label className="space-y-1">
                <span className="text-neutral-400 block">Karaoke</span>
                <input
                  type="color"
                  value={selectedClip.text.highlightColor}
                  onChange={(e) => onUpdateClip(selectedClip.id, { text: { ...selectedClip.text!, highlightColor: e.target.value } })}
                  className="w-full h-7 rounded bg-transparent border border-white/[0.15]"
                />
              </label>
              <label className="space-y-1">
                <span className="text-neutral-400 block">Outline</span>
                <input
                  type="color"
                  value={selectedClip.text.outlineColor}
                  onChange={(e) => onUpdateClip(selectedClip.id, { text: { ...selectedClip.text!, outlineColor: e.target.value } })}
                  className="w-full h-7 rounded bg-transparent border border-white/[0.15]"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() =>
                  onUpdateClip(selectedClip.id, {
                    text: {
                      ...selectedClip.text!,
                      backgroundColor:
                        selectedClip.text!.backgroundColor === "transparent" ? "rgba(11,13,16,0.72)" : "transparent",
                    },
                  })
                }
                className="py-1.5 text-xs rounded border bg-[#181D24] border-white/[0.1] text-neutral-200 hover:bg-[#202731]"
              >
                {selectedClip.text.backgroundColor === "transparent" ? "Add Box BG" : "Remove Box BG"}
              </button>
              <button
                onClick={() =>
                  onUpdateClip(selectedClip.id, {
                    text: { ...selectedClip.text!, rtl: !selectedClip.text!.rtl },
                  })
                }
                className={`py-1.5 text-xs rounded border ${
                  selectedClip.text.rtl ? "bg-amber-400/15 border-amber-400/40 text-amber-300" : "bg-[#181D24] border-white/[0.1] text-neutral-300"
                }`}
              >
                RTL Mode
              </button>
            </div>

            <button
              onClick={() =>
                onGenerateTtsFromText(
                  selectedClip.text!.content,
                  selectedClip.text!.rtl ? "ar-XA" : "en-US"
                )
              }
              className="w-full py-2 text-xs font-medium text-[#0B0D10] bg-amber-400 hover:bg-amber-300 rounded-md inline-flex items-center justify-center gap-1.5"
            >
              <Volume2 className="w-3.5 h-3.5" />
              Speak Caption (AI TTS)
            </button>
          </div>
        )}

        {/* KEYFRAMES + GRAPH EDITOR */}
        {activeTab === "keyframes" && (
          <div className="space-y-3.5">
            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-neutral-300">Easing Curve</span>
              <select
                value={selectedEasing}
                onChange={(e) => setSelectedEasing(e.target.value as EasingType)}
                className="w-full bg-[#181D24] border border-white/[0.1] rounded-md px-2.5 py-1.5 text-xs text-white"
              >
                <option value="linear">Linear</option>
                <option value="easeIn">Ease In</option>
                <option value="easeOut">Ease Out</option>
                <option value="easeInOut">Ease In-Out</option>
                <option value="bounce">Bounce</option>
                <option value="elastic">Elastic</option>
              </select>
              <EasingGraph easing={selectedEasing} />
            </div>

            <button
              onClick={addKeyframe}
              className="w-full py-2 text-xs font-semibold text-[#0B0D10] bg-amber-400 hover:bg-amber-300 rounded-md inline-flex items-center justify-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Keyframe at {localTime.toFixed(2)}s
            </button>

            <div className="space-y-1.5 pt-2 border-t border-white/[0.07]">
              <span className="text-xs text-neutral-400">
                Keyframes ({selectedClip.keyframes.length})
              </span>
              {selectedClip.keyframes.length === 0 ? (
                <p className="text-xs text-neutral-500">
                  Adjust Position, Scale, Rotation, or Opacity, then click Add Keyframe to animate smoothly over time.
                </p>
              ) : (
                selectedClip.keyframes.map((kf) => (
                  <div
                    key={kf.id}
                    className="flex items-center justify-between gap-2 p-2 rounded bg-[#181D24] border border-white/[0.07] text-[11px]"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Diamond className="w-3 h-3 text-amber-400 fill-amber-400 shrink-0" />
                      <div className="min-w-0">
                        <span className="font-mono text-white tabular-nums">{kf.time.toFixed(2)}s</span>
                        <span className="text-neutral-400 ml-1.5">{kf.easing}</span>
                        <p className="text-[10px] text-neutral-500 font-mono truncate">
                          s:{(kf.scale ?? 1).toFixed(2)} r:{Math.round(kf.rotation ?? 0)}° o:{Math.round((kf.opacity ?? 1) * 100)}%
                        </p>
                      </div>
                    </div>
                    <button
                      onClick={() =>
                        onUpdateClip(selectedClip.id, {
                          keyframes: selectedClip.keyframes.filter((k) => k.id !== kf.id),
                        })
                      }
                      className="text-neutral-500 hover:text-rose-400 p-1"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
