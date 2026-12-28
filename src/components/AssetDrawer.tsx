import React, { useRef, useState } from "react";
import {
  AudioLines,
  BookmarkPlus,
  Film,
  ImagePlus,
  Languages,
  LayoutTemplate,
  Loader2,
  Mic,
  Palette,
  Plus,
  Shapes,
  Sparkles,
  Square,
  Type,
  Upload,
  Volume2,
  Wand2,
  Zap,
  ArrowRightLeft,
} from "lucide-react";
import {
  Clip,
  CustomFont,
  EffectId,
  FilterId,
  MediaAsset,
  Project,
  TransitionId,
  UserTemplate,
} from "../types/editor";
import {
  BUILT_IN_TEMPLATES,
  EFFECT_PRESETS,
  FILTER_PRESETS,
  STICKER_EMOJIS,
  STOCK_MEDIA,
  STUDIO_IMAGES,
  TRANSITION_PRESETS,
} from "../lib/presets";
import { BUILT_IN_SFX, BuiltInSfxId } from "../lib/audioEngine";
import { parseCubeLut } from "../lib/lutAndGif";

export type DrawerTab =
  | "media"
  | "text"
  | "filters"
  | "effects"
  | "transitions"
  | "stickers"
  | "audio"
  | "templates"
  | "ai";

interface AssetDrawerProps {
  activeTab: DrawerTab;
  onTabChange: (tab: DrawerTab) => void;
  project: Project;
  selectedClip: Clip | undefined;
  customFonts: CustomFont[];
  userTemplates: UserTemplate[];
  aiConfigured: boolean | null;
  onUploadMedia: (files: FileList) => void;
  onAddMediaToTimeline: (asset: MediaAsset) => void;
  onAddTextPreset: (preset: "title" | "subtitle" | "lowerThird" | "karaoke" | "bengali" | "hindi" | "arabic") => void;
  onImportFont: (file: File) => void;
  onApplyFilter: (filterId: FilterId) => void;
  onApplyCustomLut: (name: string, lutTint: [number, number, number], lutContrast: number) => void;
  onAddEffect: (effectId: EffectId) => void;
  onApplyTransition: (transitionId: TransitionId, duration: number) => void;
  onAddEmojiSticker: (emoji: string) => void;
  onAddShape: (kind: "rect" | "circle" | "arrow" | "star" | "frame" | "badge") => void;
  onImportPngOverlay: (file: File) => void;
  onAddBuiltInSfx: (id: BuiltInSfxId) => void;
  onSaveVoiceoverBlob: (blob: Blob, durationSec: number) => void;
  onApplyTemplate: (tpl: UserTemplate) => void;
  onSaveCurrentAsTemplate: (name: string, category: string) => void;
  onAiTranscribeAudio: (assetId: string, language: string) => Promise<void>;
  onAiTranslateCaptions: (targetLang: string) => Promise<void>;
  onAiGenerateTts: (text: string, voice: string, style: string, language: string) => Promise<void>;
  onAiGenerateScript: (topic: string, tone: string, language: string) => Promise<string>;
  onAiApplyEditPlan: (goal: string, language: string) => Promise<string>;
  notify: (msg: string, isError?: boolean) => void;
}

const DRAWER_TABS: Array<{ id: DrawerTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: "media", label: "Media", icon: Film },
  { id: "text", label: "Text", icon: Type },
  { id: "filters", label: "Filters", icon: Palette },
  { id: "effects", label: "Effects", icon: Zap },
  { id: "transitions", label: "Trans.", icon: ArrowRightLeft },
  { id: "stickers", label: "Stickers", icon: Shapes },
  { id: "audio", label: "Audio", icon: AudioLines },
  { id: "templates", label: "Tmpl.", icon: LayoutTemplate },
  { id: "ai", label: "AI", icon: Sparkles },
];

export function AssetDrawer(props: AssetDrawerProps) {
  const { activeTab, onTabChange, project, notify } = props;

  const mediaRef = useRef<HTMLInputElement>(null);
  const fontRef = useRef<HTMLInputElement>(null);
  const lutRef = useRef<HTMLInputElement>(null);
  const pngRef = useRef<HTMLInputElement>(null);

  // Voiceover recorder state
  const [recording, setRecording] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recStartRef = useRef<number>(0);

  // Template save form
  const [tplName, setTplName] = useState("");
  const [tplCat, setTplCat] = useState("Custom");

  // AI states
  const [aiBusy, setAiBusy] = useState<string | null>(null);
  const [aiGoal, setAiGoal] = useState("Cinematic travel reel with warm highlights and punchy captions");
  const [aiLang, setAiLang] = useState("English");
  const [translateLang, setTranslateLang] = useState("Bengali");
  const [ttsText, setTtsText] = useState("Welcome to Cap Cat Premium. Every tool is ready for your story.");
  const [ttsVoice, setTtsVoice] = useState("Kore");
  const [ttsStyle, setTtsStyle] = useState("Warm, cinematic narrator");
  const [scriptTopic, setScriptTopic] = useState("A golden hour journey through misty coastal mountains");
  const [selectedAudioAssetId, setSelectedAudioAssetId] = useState<string>("");
  const [aiPlanSummary, setAiPlanSummary] = useState<string>("");

  const audioAssets = project.media.filter((m) => m.type === "audio" || m.type === "video");

  const startVoiceover = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      mr.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      mr.onstop = () => {
        const dur = Math.max(0.5, (Date.now() - recStartRef.current) / 1000);
        const blob = new Blob(chunks, { type: mr.mimeType || "audio/webm" });
        stream.getTracks().forEach((t) => t.stop());
        props.onSaveVoiceoverBlob(blob, dur);
        setRecording(false);
      };
      recStartRef.current = Date.now();
      recorderRef.current = mr;
      mr.start();
      setRecording(true);
    } catch {
      notify("Microphone permission denied or unavailable in this browser.", true);
    }
  };

  const stopVoiceover = () => {
    recorderRef.current?.stop();
  };

  const handleLutUpload = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = parseCubeLut(text);
      props.onApplyCustomLut(parsed.title, parsed.lutTint, parsed.lutContrast);
      notify(`Applied LUT "${parsed.title}" to clip.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not parse .cube LUT file.", true);
    }
  };

  const runAi = async (key: string, fn: () => Promise<void>) => {
    setAiBusy(key);
    try {
      await fn();
    } catch (err) {
      notify(err instanceof Error ? err.message : "AI request failed.", true);
    } finally {
      setAiBusy(null);
    }
  };

  return (
    <aside className="w-[300px] lg:w-[330px] shrink-0 flex bg-[#11151B] border-r border-white/[0.08] overflow-hidden">
      {/* Slim Vertical Tool Rail */}
      <nav className="w-[54px] shrink-0 bg-[#0D1014] border-r border-white/[0.07] flex flex-col items-center py-2 gap-1 overflow-y-auto">
        {DRAWER_TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            onClick={() => onTabChange(id)}
            className={`w-11 py-2 rounded-lg flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
              activeTab === id
                ? "bg-amber-400/15 text-amber-400"
                : "text-neutral-500 hover:text-neutral-200 hover:bg-white/[0.04]"
            }`}
          >
            <Icon className="w-4 h-4" />
            <span className="truncate max-w-full">{label}</span>
          </button>
        ))}
      </nav>

      {/* Hidden inputs */}
      <input
        ref={mediaRef}
        type="file"
        multiple
        accept="video/*,image/*,audio/*"
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            props.onUploadMedia(e.target.files);
            e.target.value = "";
          }
        }}
      />
      <input
        ref={fontRef}
        type="file"
        accept=".ttf,.otf,.woff,.woff2"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) {
            props.onImportFont(f);
            e.target.value = "";
          }
        }}
      />
      <input
        ref={lutRef}
        type="file"
        accept=".cube"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) {
            handleLutUpload(f);
            e.target.value = "";
          }
        }}
      />
      <input
        ref={pngRef}
        type="file"
        accept="image/png,image/webp,image/gif"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) {
            props.onImportPngOverlay(f);
            e.target.value = "";
          }
        }}
      />

      {/* Drawer Content */}
      <div className="flex-1 min-w-0 overflow-y-auto p-3.5 space-y-4">
        {/* MEDIA */}
        {activeTab === "media" && (
          <>
            <div className="space-y-2">
              <button
                onClick={() => mediaRef.current?.click()}
                className="w-full py-2.5 text-xs font-semibold text-[#0B0D10] bg-amber-400 hover:bg-amber-300 rounded-lg inline-flex items-center justify-center gap-2 transition-colors"
              >
                <Upload className="w-3.5 h-3.5" />
                Import Video / Audio / Image
              </button>
              <button
                onClick={recording ? stopVoiceover : startVoiceover}
                className={`w-full py-2 text-xs font-medium rounded-lg border inline-flex items-center justify-center gap-2 transition-colors ${
                  recording
                    ? "bg-rose-600/20 border-rose-500 text-rose-300"
                    : "bg-[#181D24] border-white/[0.1] text-neutral-200 hover:bg-[#202731]"
                }`}
              >
                {recording ? <Square className="w-3.5 h-3.5 fill-current" /> : <Mic className="w-3.5 h-3.5" />}
                {recording ? "Stop Recording Voiceover" : "Record Voiceover"}
              </button>
            </div>

            <div className="space-y-2">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                Project Library ({project.media.length})
              </h3>
              <div className="grid grid-cols-2 gap-2">
                {project.media.map((asset) => {
                  const thumbUrl = asset.url || STOCK_MEDIA.find((s) => s.id === asset.id)?.url;
                  return (
                    <button
                      key={asset.id}
                      onClick={() => props.onAddMediaToTimeline(asset)}
                      className="group rounded-lg bg-[#181D24] border border-white/[0.08] hover:border-amber-400/50 overflow-hidden text-left transition-colors"
                    >
                      <div className="aspect-video bg-[#0D1014] relative flex items-center justify-center overflow-hidden">
                        {asset.type === "image" && thumbUrl ? (
                          <img src={thumbUrl} alt={asset.name} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                        ) : asset.type === "video" ? (
                          <Film className="w-5 h-5 text-sky-400" />
                        ) : (
                          <AudioLines className="w-5 h-5 text-emerald-400" />
                        )}
                        <span className="absolute bottom-1 right-1 bg-black/75 text-[9px] font-mono text-white px-1 rounded tabular-nums">
                          {asset.duration.toFixed(1)}s
                        </span>
                      </div>
                      <p className="p-1.5 text-[10px] text-neutral-300 truncate group-hover:text-white">{asset.name}</p>
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}

        {/* TEXT & MULTILINGUAL CAPTIONS */}
        {activeTab === "text" && (
          <div className="space-y-3">
            <h3 className="text-xs font-semibold text-white">Add Text &amp; Captions</h3>
            <div className="grid grid-cols-1 gap-2">
              {[
                { id: "title", label: "Display Title", sample: "CINEMATIC STORY", font: "Playfair Display" },
                { id: "subtitle", label: "Clean Subtitle", sample: "Tap to edit caption", font: "Plus Jakarta Sans" },
                { id: "lowerThird", label: "Lower Third Box", sample: "Chapter 01 · Dhaka", font: "Plus Jakarta Sans" },
                { id: "karaoke", label: "Karaoke Highlight", sample: "SYNC EVERY SINGLE BEAT", font: "Oswald" },
                { id: "bengali", label: "Bengali Caption (বাংলা)", sample: "নতুন গল্পের শুরু এখানে", font: "Noto Sans Bengali" },
                { id: "hindi", label: "Hindi Caption (हिन्दी)", sample: "आपकी कहानी यहाँ से शुरू होती है", font: "Noto Sans Devanagari" },
                { id: "arabic", label: "Arabic Caption (العربية)", sample: "ابدأ قصتك السينمائية الآن", font: "Noto Sans Arabic" },
              ].map((t) => (
                <button
                  key={t.id}
                  onClick={() => props.onAddTextPreset(t.id as Parameters<typeof props.onAddTextPreset>[0])}
                  className="p-2.5 rounded-lg bg-[#181D24] hover:bg-[#202731] border border-white/[0.08] hover:border-amber-400/50 text-left transition-colors"
                >
                  <p className="text-[10px] text-neutral-400">{t.label}</p>
                  <p
                    className="text-sm font-semibold text-white mt-0.5 truncate"
                    style={{ fontFamily: `"${t.font}", sans-serif` }}
                    dir={t.id === "arabic" ? "rtl" : "ltr"}
                  >
                    {t.sample}
                  </p>
                </button>
              ))}
            </div>

            <div className="pt-3 border-t border-white/[0.07] space-y-2">
              <button
                onClick={() => fontRef.current?.click()}
                className="w-full py-2 text-xs font-medium text-neutral-200 bg-[#181D24] hover:bg-[#202731] border border-white/[0.1] rounded-lg inline-flex items-center justify-center gap-1.5"
              >
                <Upload className="w-3.5 h-3.5" />
                Import Custom Font (.ttf/.otf/.woff2)
              </button>
              {props.customFonts.length > 0 && (
                <p className="text-[11px] text-neutral-400">
                  Loaded: {props.customFonts.map((f) => f.family).join(", ")}
                </p>
              )}
            </div>
          </div>
        )}

        {/* FILTERS & LUTS */}
        {activeTab === "filters" && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-white">Color Filters</h3>
              <button
                onClick={() => lutRef.current?.click()}
                className="text-[11px] font-medium text-amber-400 hover:text-amber-300"
              >
                Import .cube LUT
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {FILTER_PRESETS.map((f) => (
                <button
                  key={f.id}
                  onClick={() => props.onApplyFilter(f.id)}
                  className={`rounded-lg overflow-hidden border text-left transition-colors ${
                    props.selectedClip?.color.filterId === f.id
                      ? "border-amber-400"
                      : "border-white/[0.08] hover:border-white/[0.25]"
                  }`}
                >
                  <div className="aspect-video relative bg-black overflow-hidden">
                    <img
                      src={STUDIO_IMAGES.cinematic}
                      alt={f.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                      style={{ filter: f.cssFilter }}
                    />
                    {f.tintOverlay && (
                      <div className="absolute inset-0 pointer-events-none" style={{ background: f.tintOverlay }} />
                    )}
                  </div>
                  <div className="px-2 py-1.5 bg-[#181D24]">
                    <p className="text-[11px] font-medium text-white truncate">{f.name}</p>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* EFFECTS */}
        {activeTab === "effects" && (
          <div className="space-y-3">
            <h3 className="text-xs font-semibold text-white">Video Effects</h3>
            <p className="text-[11px] text-neutral-500">Click an effect to add it to the selected clip. Stack multiple effects freely.</p>
            <div className="grid grid-cols-1 gap-1.5">
              {EFFECT_PRESETS.map((eff) => (
                <button
                  key={eff.id}
                  onClick={() => props.onAddEffect(eff.id)}
                  className="p-2.5 rounded-lg bg-[#181D24] hover:bg-[#202731] border border-white/[0.08] hover:border-amber-400/50 flex items-center justify-between gap-2 text-left"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-white">{eff.name}</p>
                    <p className="text-[10px] text-neutral-400 truncate">{eff.description}</p>
                  </div>
                  <Plus className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                </button>
              ))}
            </div>
          </div>
        )}

        {/* TRANSITIONS */}
        {activeTab === "transitions" && (
          <div className="space-y-3">
            <h3 className="text-xs font-semibold text-white">Clip Transitions</h3>
            <p className="text-[11px] text-neutral-500">Applies as the entry transition on the selected clip.</p>
            <div className="grid grid-cols-2 gap-2">
              {TRANSITION_PRESETS.map((tr) => (
                <button
                  key={tr.id}
                  onClick={() => props.onApplyTransition(tr.id, tr.defaultDuration)}
                  className={`p-2.5 rounded-lg border text-left transition-colors ${
                    props.selectedClip?.transitionIn === tr.id
                      ? "bg-amber-400/15 border-amber-400 text-amber-200"
                      : "bg-[#181D24] border-white/[0.08] hover:bg-[#202731] text-neutral-200"
                  }`}
                >
                  <p className="text-xs font-medium">{tr.name}</p>
                  <p className="text-[10px] text-neutral-400 font-mono tabular-nums">
                    {tr.defaultDuration > 0 ? `${tr.defaultDuration}s` : "Instant"}
                  </p>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* STICKERS, SHAPES & PNG OVERLAYS */}
        {activeTab === "stickers" && (
          <div className="space-y-4">
            <button
              onClick={() => pngRef.current?.click()}
              className="w-full py-2 text-xs font-medium text-neutral-200 bg-[#181D24] hover:bg-[#202731] border border-white/[0.1] rounded-lg inline-flex items-center justify-center gap-1.5"
            >
              <ImagePlus className="w-3.5 h-3.5" />
              Import PNG / GIF Overlay
            </button>

            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-white">Shapes &amp; Frames</h3>
              <div className="grid grid-cols-3 gap-1.5">
                {(["rect", "circle", "arrow", "star", "frame", "badge"] as const).map((shape) => (
                  <button
                    key={shape}
                    onClick={() => props.onAddShape(shape)}
                    className="py-2 text-[11px] font-medium capitalize rounded bg-[#181D24] hover:bg-[#202731] border border-white/[0.08] text-neutral-200"
                  >
                    {shape}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-white">Emoji Stickers</h3>
              <div className="grid grid-cols-6 gap-1">
                {STICKER_EMOJIS.map((em) => (
                  <button
                    key={em}
                    onClick={() => props.onAddEmojiSticker(em)}
                    className="h-9 rounded bg-[#181D24] hover:bg-[#202731] text-lg flex items-center justify-center transition-transform hover:scale-110"
                  >
                    {em}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* AUDIO & SFX */}
        {activeTab === "audio" && (
          <div className="space-y-3">
            <h3 className="text-xs font-semibold text-white">Built-in SFX &amp; Loops</h3>
            <p className="text-[11px] text-neutral-500">
              Synthesized live as clean WAV clips with zero watermarks or licensing restrictions.
            </p>
            <div className="space-y-1.5">
              {BUILT_IN_SFX.map((sfx) => (
                <button
                  key={sfx.id}
                  onClick={() => props.onAddBuiltInSfx(sfx.id)}
                  className="w-full p-2.5 rounded-lg bg-[#181D24] hover:bg-[#202731] border border-white/[0.08] hover:border-amber-400/50 flex items-center justify-between gap-2 text-left"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-white truncate">{sfx.name}</p>
                    <p className="text-[10px] text-neutral-400">
                      {sfx.category} · {sfx.duration.toFixed(1)}s · {sfx.description}
                    </p>
                  </div>
                  <Plus className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                </button>
              ))}
            </div>
          </div>
        )}

        {/* TEMPLATES */}
        {activeTab === "templates" && (
          <div className="space-y-4">
            <div className="p-3 rounded-lg bg-[#181D24] border border-white/[0.08] space-y-2">
              <p className="text-xs font-semibold text-white flex items-center gap-1.5">
                <BookmarkPlus className="w-3.5 h-3.5 text-amber-400" />
                Save Current as Template
              </p>
              <input
                value={tplName}
                onChange={(e) => setTplName(e.target.value)}
                placeholder="Template name..."
                className="w-full bg-[#0D1014] border border-white/[0.1] rounded px-2.5 py-1.5 text-xs text-white"
              />
              <div className="flex items-center gap-2">
                <select
                  value={tplCat}
                  onChange={(e) => setTplCat(e.target.value)}
                  className="flex-1 bg-[#0D1014] border border-white/[0.1] rounded px-2 py-1.5 text-xs text-white"
                >
                  <option>Custom</option>
                  <option>Social 9:16</option>
                  <option>Cinematic</option>
                  <option>Travel</option>
                  <option>Wedding</option>
                  <option>Gaming</option>
                </select>
                <button
                  onClick={() => {
                    if (!tplName.trim()) {
                      notify("Enter a template name first.", true);
                      return;
                    }
                    props.onSaveCurrentAsTemplate(tplName.trim(), tplCat);
                    setTplName("");
                  }}
                  className="px-3 py-1.5 text-xs font-semibold bg-amber-400 text-[#0B0D10] rounded hover:bg-amber-300"
                >
                  Save
                </button>
              </div>
            </div>

            <div className="space-y-2">
              {[...props.userTemplates, ...BUILT_IN_TEMPLATES].map((tpl) => (
                <button
                  key={tpl.id}
                  onClick={() => props.onApplyTemplate(tpl)}
                  className="w-full rounded-lg overflow-hidden bg-[#181D24] border border-white/[0.08] hover:border-amber-400/50 text-left"
                >
                  <div className="aspect-video bg-black overflow-hidden">
                    <img src={tpl.thumbnail} alt={tpl.name} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                  </div>
                  <div className="p-2">
                    <p className="text-xs font-semibold text-white truncate">{tpl.name}</p>
                    <p className="text-[10px] text-neutral-400">{tpl.category} · {tpl.aspectRatio}</p>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* AI TOOLS */}
        {activeTab === "ai" && (
          <div className="space-y-4">
            {props.aiConfigured === false && (
              <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-200 leading-relaxed">
                AI endpoints need a server GEMINI_API_KEY in Settings &gt; Secrets. Local editing tools remain fully free and offline.
              </div>
            )}

            {/* 1. AI Auto-Edit Director */}
            <div className="p-3 rounded-lg bg-[#181D24] border border-white/[0.08] space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                <Wand2 className="w-3.5 h-3.5 text-amber-400" />
                AI Auto-Edit Plan
              </div>
              <textarea
                rows={2}
                value={aiGoal}
                onChange={(e) => setAiGoal(e.target.value)}
                className="w-full bg-[#0D1014] border border-white/[0.1] rounded p-2 text-xs text-white"
              />
              <div className="flex gap-2">
                <select
                  value={aiLang}
                  onChange={(e) => setAiLang(e.target.value)}
                  className="flex-1 bg-[#0D1014] border border-white/[0.1] rounded px-2 py-1.5 text-xs text-white"
                >
                  <option>English</option>
                  <option>Bengali</option>
                  <option>Hindi</option>
                  <option>Arabic</option>
                  <option>Spanish</option>
                </select>
                <button
                  disabled={aiBusy !== null}
                  onClick={() =>
                    runAi("plan", async () => {
                      const summary = await props.onAiApplyEditPlan(aiGoal, aiLang);
                      setAiPlanSummary(summary);
                    })
                  }
                  className="px-3 py-1.5 text-xs font-semibold bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-[#0B0D10] rounded inline-flex items-center gap-1"
                >
                  {aiBusy === "plan" && <Loader2 className="w-3 h-3 animate-spin" />}
                  Apply
                </button>
              </div>
              {aiPlanSummary && <p className="text-[11px] text-neutral-300 leading-relaxed">{aiPlanSummary}</p>}
            </div>

            {/* 2. AI Auto Captions */}
            <div className="p-3 rounded-lg bg-[#181D24] border border-white/[0.08] space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                <Mic className="w-3.5 h-3.5 text-amber-400" />
                AI Auto-Captions (Transcribe)
              </div>
              <select
                value={selectedAudioAssetId}
                onChange={(e) => setSelectedAudioAssetId(e.target.value)}
                className="w-full bg-[#0D1014] border border-white/[0.1] rounded px-2 py-1.5 text-xs text-white"
              >
                <option value="">Select uploaded audio / video...</option>
                {audioAssets.map((a) => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </select>
              <button
                disabled={!selectedAudioAssetId || aiBusy !== null}
                onClick={() => runAi("transcribe", () => props.onAiTranscribeAudio(selectedAudioAssetId, aiLang))}
                className="w-full py-1.5 text-xs font-medium bg-[#202731] hover:bg-[#2a3340] disabled:opacity-40 text-white border border-white/[0.1] rounded inline-flex items-center justify-center gap-1.5"
              >
                {aiBusy === "transcribe" && <Loader2 className="w-3 h-3 animate-spin" />}
                Transcribe to Captions
              </button>
            </div>

            {/* 3. AI Translate Subtitles */}
            <div className="p-3 rounded-lg bg-[#181D24] border border-white/[0.08] space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                <Languages className="w-3.5 h-3.5 text-amber-400" />
                Translate All Subtitles
              </div>
              <div className="flex gap-2">
                <select
                  value={translateLang}
                  onChange={(e) => setTranslateLang(e.target.value)}
                  className="flex-1 bg-[#0D1014] border border-white/[0.1] rounded px-2 py-1.5 text-xs text-white"
                >
                  <option>Bengali</option>
                  <option>Hindi</option>
                  <option>Arabic</option>
                  <option>English</option>
                  <option>Spanish</option>
                  <option>French</option>
                  <option>Japanese</option>
                </select>
                <button
                  disabled={aiBusy !== null}
                  onClick={() => runAi("translate", () => props.onAiTranslateCaptions(translateLang))}
                  className="px-3 py-1.5 text-xs font-medium bg-[#202731] hover:bg-[#2a3340] disabled:opacity-50 text-white border border-white/[0.1] rounded inline-flex items-center gap-1"
                >
                  {aiBusy === "translate" && <Loader2 className="w-3 h-3 animate-spin" />}
                  Translate
                </button>
              </div>
            </div>

            {/* 4. AI Script & Voiceover TTS */}
            <div className="p-3 rounded-lg bg-[#181D24] border border-white/[0.08] space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                <Volume2 className="w-3.5 h-3.5 text-amber-400" />
                AI Script &amp; Voiceover (TTS)
              </div>
              <input
                value={scriptTopic}
                onChange={(e) => setScriptTopic(e.target.value)}
                placeholder="Topic for auto-written script..."
                className="w-full bg-[#0D1014] border border-white/[0.1] rounded px-2 py-1.5 text-xs text-white"
              />
              <button
                disabled={aiBusy !== null}
                onClick={() =>
                  runAi("script", async () => {
                    const out = await props.onAiGenerateScript(scriptTopic, "cinematic", aiLang);
                    if (out) setTtsText(out);
                  })
                }
                className="w-full py-1.5 text-[11px] font-medium bg-[#0D1014] hover:bg-[#1a2028] border border-white/[0.1] text-amber-300 rounded inline-flex items-center justify-center gap-1.5"
              >
                {aiBusy === "script" && <Loader2 className="w-3 h-3 animate-spin" />}
                Write Script from Topic
              </button>
              <textarea
                rows={3}
                value={ttsText}
                onChange={(e) => setTtsText(e.target.value)}
                className="w-full bg-[#0D1014] border border-white/[0.1] rounded p-2 text-xs text-white"
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={ttsVoice}
                  onChange={(e) => setTtsVoice(e.target.value)}
                  className="bg-[#0D1014] border border-white/[0.1] rounded px-2 py-1.5 text-xs text-white"
                >
                  <option value="Kore">Kore (Balanced)</option>
                  <option value="Puck">Puck (Energetic)</option>
                  <option value="Charon">Charon (Deep)</option>
                  <option value="Fenrir">Fenrir (Strong)</option>
                  <option value="Zephyr">Zephyr (Soft)</option>
                </select>
                <input
                  value={ttsStyle}
                  onChange={(e) => setTtsStyle(e.target.value)}
                  placeholder="Tone style"
                  className="bg-[#0D1014] border border-white/[0.1] rounded px-2 py-1.5 text-xs text-white"
                />
              </div>
              <button
                disabled={aiBusy !== null || !ttsText.trim()}
                onClick={() =>
                  runAi("tts", () => props.onAiGenerateTts(ttsText, ttsVoice, ttsStyle, "en-US"))
                }
                className="w-full py-2 text-xs font-semibold bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-[#0B0D10] rounded inline-flex items-center justify-center gap-1.5"
              >
                {aiBusy === "tts" && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Generate Voiceover to Timeline
              </button>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
