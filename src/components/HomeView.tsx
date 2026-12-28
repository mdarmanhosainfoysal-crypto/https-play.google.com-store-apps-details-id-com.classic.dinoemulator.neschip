import React, { useEffect, useRef, useState } from "react";
import {
  Copy,
  Download,
  Edit3,
  Film,
  FolderOpen,
  Mic,
  Plus,
  Sliders,
  Trash2,
  Upload,
  Wand2,
  Languages,
  Volume2,
  Sparkles,
  Check,
  X,
} from "lucide-react";
import { AppSettings, AspectRatioId, FilterId, Project, UserTemplate } from "../types/editor";
import {
  ASPECT_RATIOS,
  BUILT_IN_TEMPLATES,
  FILTER_PRESETS,
  STUDIO_IMAGES,
} from "../lib/presets";
import {
  clearAllLocalData,
  estimateStorageUsage,
  exportProjectFile,
} from "../lib/storage";
import { BrandLogo } from "./BrandLogo";

type HomeSection = "studio" | "templates" | "effects" | "ai" | "settings";

interface HomeViewProps {
  projects: Project[];
  userTemplates: UserTemplate[];
  settings: AppSettings;
  aiConfigured: boolean | null;
  onUpdateSettings: (next: AppSettings) => void;
  onNewProject: (aspectRatio?: AspectRatioId, initialFilter?: FilterId, initialTab?: string) => void;
  onImportMediaToNew: (files: FileList) => void;
  onImportProjectJson: (file: File) => void;
  onOpenProject: (project: Project, initialTab?: string) => void;
  onDuplicateProject: (id: string) => void;
  onRenameProject: (id: string, name: string) => void;
  onDeleteProject: (id: string) => void;
  onUseTemplate: (tpl: UserTemplate) => void;
  onDeleteTemplate: (id: string) => void;
  onRefreshProjects: () => void;
}

export function HomeView({
  projects,
  userTemplates,
  settings,
  aiConfigured,
  onUpdateSettings,
  onNewProject,
  onImportMediaToNew,
  onImportProjectJson,
  onOpenProject,
  onDuplicateProject,
  onRenameProject,
  onDeleteProject,
  onUseTemplate,
  onDeleteTemplate,
  onRefreshProjects,
}: HomeViewProps) {
  const [section, setSection] = useState<HomeSection>("studio");
  const [templateFilter, setTemplateFilter] = useState<string>("All");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [storageInfo, setStorageInfo] = useState<{ usedMB: number; quotaMB: number }>({ usedMB: 0, quotaMB: 0 });
  const [confirmClear, setConfirmClear] = useState(false);

  const mediaInputRef = useRef<HTMLInputElement>(null);
  const jsonInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (section === "settings") {
      estimateStorageUsage().then(setStorageInfo).catch(() => {});
    }
  }, [section, projects.length]);

  const allTemplates = [...userTemplates, ...BUILT_IN_TEMPLATES];
  const categories = ["All", ...Array.from(new Set(allTemplates.map((t) => t.category)))];
  const filteredTemplates =
    templateFilter === "All" ? allTemplates : allTemplates.filter((t) => t.category === templateFilter);

  const handleRenameSubmit = (id: string) => {
    const trimmed = renameDraft.trim();
    if (trimmed) onRenameProject(id, trimmed);
    setRenamingId(null);
  };

  const formatDate = (ts: number) =>
    new Date(ts).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

  const formatDuration = (p: Project) => {
    const end = p.clips.reduce((m, c) => Math.max(m, c.start + c.duration), 0);
    const s = Math.round(end);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  };

  return (
    <div className="min-h-screen bg-[#0B0D10] text-[#F3F4F6] flex flex-col">
      {/* Strict 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-30 flex items-center justify-between gap-8 px-6 lg:px-10 h-16 bg-[#0B0D10]/95 backdrop-blur-md border-b border-white/[0.08]">
        <button
          onClick={() => setSection("studio")}
          className="whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 rounded-md"
        >
          <BrandLogo />
        </button>

        <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-neutral-400">
          {(
            [
              ["studio", "Studio"],
              ["templates", "Templates"],
              ["effects", "Effects"],
              ["ai", "AI Tools"],
              ["settings", "Settings"],
            ] as Array<[HomeSection, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setSection(key)}
              className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                section === key
                  ? "text-white border-amber-400"
                  : "border-transparent hover:text-neutral-200"
              }`}
            >
              {label}
            </button>
          ))}
        </nav>

        <div className="flex items-center shrink-0">
          <button
            onClick={() => onNewProject(settings.defaultAspectRatio)}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#0B0D10] bg-amber-400 hover:bg-amber-300 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            New Project
          </button>
        </div>
      </header>

      {/* Mobile Nav Strip */}
      <div className="flex md:hidden items-center gap-1 px-4 py-2 border-b border-white/[0.06] overflow-x-auto">
        {(
          [
            ["studio", "Studio"],
            ["templates", "Templates"],
            ["effects", "Effects"],
            ["ai", "AI Tools"],
            ["settings", "Settings"],
          ] as Array<[HomeSection, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            onClick={() => setSection(key)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
              section === key ? "bg-[#181D24] text-amber-400" : "text-neutral-400"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Hidden File Inputs */}
      <input
        ref={mediaInputRef}
        type="file"
        multiple
        accept="video/*,image/*,audio/*"
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onImportMediaToNew(e.target.files);
            e.target.value = "";
          }
        }}
      />
      <input
        ref={jsonInputRef}
        type="file"
        accept=".json,.ccp.json"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            onImportProjectJson(file);
            e.target.value = "";
          }
        }}
      />

      <main className="flex-1 w-full max-w-[1360px] mx-auto px-6 lg:px-10 py-8 space-y-12">
        {/* STUDIO HOME */}
        {section === "studio" && (
          <>
            {/* Editorial Hero Banner */}
            <section className="relative overflow-hidden rounded-xl border border-white/[0.08] bg-[#12161B] min-h-[300px] lg:min-h-[340px] flex items-end">
              <img
                src={STUDIO_IMAGES.hero}
                alt="Cap Cat Premium dark color grading suite"
                referrerPolicy="no-referrer"
                className="absolute inset-0 w-full h-full object-cover object-center opacity-75"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#0B0D10] via-[#0B0D10]/70 to-[#0B0D10]/20" />
              <div className="relative z-10 w-full p-7 lg:p-10 flex flex-col lg:flex-row lg:items-end justify-between gap-6">
                <div className="max-w-2xl space-y-3">
                  <p className="text-xs font-medium text-amber-300/90 tracking-wide">
                    Multi-Track Studio · Watermark-Free Export · Every Tool Unlocked
                  </p>
                  <h1 className="text-3xl lg:text-5xl font-bold tracking-tight text-white leading-tight [text-wrap:balance]">
                    Edit cinema-grade video right in your studio.
                  </h1>
                  <p className="text-sm lg:text-base text-neutral-300 max-w-xl leading-relaxed">
                    Multi-layer timeline, real-time color grading, chroma key, keyframes, multilingual captions for Bengali, Hindi, Arabic &amp; English, and clean 4K/GIF exports.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3 shrink-0">
                  <button
                    onClick={() => mediaInputRef.current?.click()}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-[#0B0D10] bg-amber-400 hover:bg-amber-300 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <Upload className="w-4 h-4" />
                    Import Media
                  </button>
                  <button
                    onClick={() => jsonInputRef.current?.click()}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[#181D24]/90 hover:bg-[#202731] border border-white/[0.12] rounded-lg transition-colors whitespace-nowrap"
                  >
                    <FolderOpen className="w-4 h-4" />
                    Open Project File
                  </button>
                </div>
              </div>
            </section>

            {/* Quick Format Starters */}
            <section className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold text-white">Start by Format</h2>
                <span className="text-xs text-neutral-400">Free local storage · Automatic autosave</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                {(Object.keys(ASPECT_RATIOS) as AspectRatioId[]).map((ratio) => {
                  const info = ASPECT_RATIOS[ratio];
                  const isWide = info.width > info.height;
                  const isSq = info.width === info.height;
                  return (
                    <button
                      key={ratio}
                      onClick={() => onNewProject(ratio)}
                      className="group flex items-center gap-3.5 p-4 rounded-lg bg-[#12161B] hover:bg-[#181D24] border border-white/[0.08] hover:border-amber-400/50 transition-colors text-left"
                    >
                      <span
                        className={`shrink-0 rounded-sm border border-neutral-500 group-hover:border-amber-400 transition-colors ${
                          isSq ? "w-6 h-6" : isWide ? "w-8 h-5" : "w-4.5 h-7"
                        }`}
                      />
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold text-white tabular-nums">{ratio}</span>
                        <span className="block text-xs text-neutral-400 truncate">
                          {info.width}×{info.height}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Recent Projects */}
            <section className="space-y-4">
              <div className="flex items-center justify-between gap-4">
                <h2 className="text-lg font-semibold text-white">Recent Projects</h2>
                <span className="text-xs text-neutral-400 tabular-nums">
                  {projects.length} {projects.length === 1 ? "project" : "projects"} saved locally
                </span>
              </div>

              {projects.length === 0 ? (
                <div className="rounded-xl border border-dashed border-white/[0.12] bg-[#12161B]/60 p-10 text-center space-y-3">
                  <Film className="w-8 h-8 text-neutral-500 mx-auto" />
                  <p className="text-sm text-neutral-300 font-medium">No saved projects yet</p>
                  <p className="text-xs text-neutral-500 max-w-sm mx-auto">
                    Create a blank timeline, import your own video files, or start from one of the curated templates below.
                  </p>
                  <div className="pt-2">
                    <button
                      onClick={() => onNewProject(settings.defaultAspectRatio)}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#0B0D10] bg-amber-400 hover:bg-amber-300 rounded-lg transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Create First Project
                    </button>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                  {projects.map((p) => (
                    <article
                      key={p.id}
                      className="group rounded-xl bg-[#12161B] border border-white/[0.08] overflow-hidden flex flex-col hover:border-white/[0.18] transition-colors"
                    >
                      <button
                        onClick={() => onOpenProject(p)}
                        className="relative aspect-video bg-[#0E1115] overflow-hidden text-left"
                      >
                        <img
                          src={p.thumbnail || STUDIO_IMAGES.cinematic}
                          alt={p.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent" />
                        <span className="absolute bottom-2.5 right-2.5 text-[11px] font-mono tabular-nums text-white/95 bg-black/65 px-2 py-0.5 rounded">
                          {formatDuration(p)}
                        </span>
                      </button>

                      <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                        <div className="space-y-1">
                          {renamingId === p.id ? (
                            <div className="flex items-center gap-1.5">
                              <input
                                autoFocus
                                value={renameDraft}
                                onChange={(e) => setRenameDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") handleRenameSubmit(p.id);
                                  if (e.key === "Escape") setRenamingId(null);
                                }}
                                className="flex-1 bg-[#181D24] border border-amber-400/60 rounded px-2 py-1 text-sm text-white focus:outline-none"
                              />
                              <button
                                onClick={() => handleRenameSubmit(p.id)}
                                className="p-1 text-amber-400 hover:text-amber-300"
                                aria-label="Save name"
                              >
                                <Check className="w-4 h-4" />
                              </button>
                              <button
                                onClick={() => setRenamingId(null)}
                                className="p-1 text-neutral-400 hover:text-white"
                                aria-label="Cancel rename"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </div>
                          ) : (
                            <button
                              onClick={() => onOpenProject(p)}
                              className="text-sm font-semibold text-white hover:text-amber-300 transition-colors truncate block w-full text-left"
                            >
                              {p.name}
                            </button>
                          )}
                          <p className="text-xs text-neutral-400 tabular-nums">
                            {p.aspectRatio} · {p.fps} fps · {p.clips.length} clips · {formatDate(p.updatedAt)}
                          </p>
                        </div>

                        <div className="flex items-center justify-between pt-2 border-t border-white/[0.06]">
                          <button
                            onClick={() => onOpenProject(p)}
                            className="text-xs font-medium text-amber-400 hover:text-amber-300 transition-colors"
                          >
                            Open Editor
                          </button>
                          <div className="flex items-center gap-1">
                            <button
                              onClick={() => {
                                setRenamingId(p.id);
                                setRenameDraft(p.name);
                              }}
                              title="Rename project"
                              className="p-1.5 rounded text-neutral-400 hover:text-white hover:bg-white/[0.06]"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => onDuplicateProject(p.id)}
                              title="Duplicate project"
                              className="p-1.5 rounded text-neutral-400 hover:text-white hover:bg-white/[0.06]"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => exportProjectFile(p)}
                              title="Export project file (.ccp.json)"
                              className="p-1.5 rounded text-neutral-400 hover:text-white hover:bg-white/[0.06]"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => onDeleteProject(p.id)}
                              title="Delete project"
                              className="p-1.5 rounded text-neutral-400 hover:text-rose-400 hover:bg-white/[0.06]"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>

            {/* Templates Preview Row */}
            <section className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold text-white">Ready-to-Edit Templates</h2>
                <button
                  onClick={() => setSection("templates")}
                  className="text-xs font-medium text-amber-400 hover:text-amber-300"
                >
                  View all templates
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                {allTemplates.slice(0, 4).map((tpl) => (
                  <button
                    key={tpl.id}
                    onClick={() => onUseTemplate(tpl)}
                    className="group rounded-xl bg-[#12161B] border border-white/[0.08] overflow-hidden text-left hover:border-amber-400/50 transition-colors"
                  >
                    <div className="relative aspect-video bg-[#0E1115] overflow-hidden">
                      <img
                        src={tpl.thumbnail}
                        alt={tpl.name}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover group-hover:scale-[1.04] transition-transform duration-300"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent" />
                    </div>
                    <div className="p-4 space-y-1">
                      <p className="text-xs text-neutral-400">
                        {tpl.category} · {tpl.aspectRatio}
                      </p>
                      <h3 className="text-sm font-semibold text-white">{tpl.name}</h3>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          </>
        )}

        {/* TEMPLATES GALLERY */}
        {section === "templates" && (
          <section className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div className="space-y-1">
                <h1 className="text-2xl font-bold text-white">Templates</h1>
                <p className="text-sm text-neutral-400">
                  Launch a complete multi-track edit with color grading, transitions, keyframes, and captions pre-configured.
                </p>
              </div>
              <div className="flex items-center gap-1 p-1 bg-[#12161B] border border-white/[0.08] rounded-lg overflow-x-auto">
                {categories.map((cat) => (
                  <button
                    key={cat}
                    onClick={() => setTemplateFilter(cat)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                      templateFilter === cat
                        ? "bg-[#202731] text-white"
                        : "text-neutral-400 hover:text-neutral-200"
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {filteredTemplates.map((tpl) => (
                <div
                  key={tpl.id}
                  className="group rounded-xl bg-[#12161B] border border-white/[0.08] overflow-hidden flex flex-col hover:border-amber-400/40 transition-colors"
                >
                  <button
                    onClick={() => onUseTemplate(tpl)}
                    className="relative aspect-video bg-[#0E1115] overflow-hidden"
                  >
                    <img
                      src={tpl.thumbnail}
                      alt={tpl.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                    />
                  </button>
                  <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                    <div className="space-y-1">
                      <p className="text-xs text-neutral-400">
                        {tpl.category} · {tpl.aspectRatio} · {tpl.projectSnapshot.clips.length} clips
                      </p>
                      <h3 className="text-base font-semibold text-white">{tpl.name}</h3>
                      <p className="text-xs text-neutral-400 leading-relaxed">{tpl.description}</p>
                    </div>
                    <div className="flex items-center justify-between pt-2 border-t border-white/[0.06]">
                      <button
                        onClick={() => onUseTemplate(tpl)}
                        className="text-xs font-semibold text-amber-400 hover:text-amber-300"
                      >
                        Use Template
                      </button>
                      {!tpl.isBuiltIn && (
                        <button
                          onClick={() => onDeleteTemplate(tpl.id)}
                          className="p-1.5 text-neutral-400 hover:text-rose-400"
                          title="Delete saved template"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* EFFECTS & FILTERS SHOWCASE */}
        {section === "effects" && (
          <section className="space-y-6">
            <div className="space-y-1">
              <h1 className="text-2xl font-bold text-white">Filters &amp; Looks</h1>
              <p className="text-sm text-neutral-400">
                Preview color grades on real footage and open any look directly in the editor. Custom .cube LUT import and export are built in.
              </p>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
              {FILTER_PRESETS.map((f) => (
                <button
                  key={f.id}
                  onClick={() => onNewProject(settings.defaultAspectRatio, f.id, "filters")}
                  className="group rounded-xl bg-[#12161B] border border-white/[0.08] overflow-hidden text-left hover:border-amber-400/50 transition-colors"
                >
                  <div className="relative aspect-video overflow-hidden bg-black">
                    <img
                      src={STUDIO_IMAGES.cinematic}
                      alt={f.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      style={{ filter: f.cssFilter }}
                    />
                    {f.tintOverlay && (
                      <div className="absolute inset-0 pointer-events-none" style={{ background: f.tintOverlay }} />
                    )}
                  </div>
                  <div className="p-3.5">
                    <p className="text-xs text-neutral-400">{f.category}</p>
                    <p className="text-sm font-semibold text-white">{f.name}</p>
                  </div>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* AI TOOLS HUB */}
        {section === "ai" && (
          <section className="space-y-6">
            <div className="space-y-1">
              <h1 className="text-2xl font-bold text-white">AI Production Tools</h1>
              <p className="text-sm text-neutral-400">
                All local editing tools run entirely in your browser for free. Generative AI features below connect through the server-side Gemini endpoint
                {aiConfigured === false ? " — configure GEMINI_API_KEY in Settings > Secrets to enable live AI requests." : "."}
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {[
                {
                  icon: Mic,
                  title: "AI Auto-Captions",
                  desc: "Transcribe speech from any uploaded audio or video clip into timed subtitle blocks placed right on your text track.",
                  cta: "Open Auto-Captions",
                },
                {
                  icon: Languages,
                  title: "AI Multilingual Translation",
                  desc: "Translate timeline subtitles seamlessly between English, Bengali (বাংলা), Hindi (हिन्दी), Arabic (العربية), and more.",
                  cta: "Open Translator",
                },
                {
                  icon: Volume2,
                  title: "AI Voiceover & Text-to-Speech",
                  desc: "Generate natural spoken WAV narration with selectable voices and drop it directly onto an audio track with waveforms.",
                  cta: "Open Voiceover Studio",
                },
                {
                  icon: Wand2,
                  title: "AI Auto-Edit Director",
                  desc: "Describe your mood and pacing; receive a structured filter, transition, effect, and caption plan applied instantly to your timeline.",
                  cta: "Launch Auto-Edit",
                },
              ].map((tool) => {
                const Icon = tool.icon;
                return (
                  <div
                    key={tool.title}
                    className="p-6 rounded-xl bg-[#12161B] border border-white/[0.08] flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-2.5">
                      <Icon className="w-5 h-5 text-amber-400" />
                      <h3 className="text-base font-semibold text-white">{tool.title}</h3>
                      <p className="text-sm text-neutral-400 leading-relaxed">{tool.desc}</p>
                    </div>
                    <div>
                      <button
                        onClick={() => onNewProject(settings.defaultAspectRatio, undefined, "ai")}
                        className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#0B0D10] bg-amber-400 hover:bg-amber-300 rounded-lg transition-colors"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        {tool.cta}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* SETTINGS */}
        {section === "settings" && (
          <section className="max-w-2xl space-y-6">
            <div className="space-y-1">
              <h1 className="text-2xl font-bold text-white">Studio Settings</h1>
              <p className="text-sm text-neutral-400">
                Tune preview performance for your device, configure autosave behavior, and manage local project storage.
              </p>
            </div>

            <div className="divide-y divide-white/[0.08] rounded-xl bg-[#12161B] border border-white/[0.08]">
              <div className="p-5 flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-white">Preview Quality</p>
                  <p className="text-xs text-neutral-400">Lower resolution keeps playback smooth on low-end devices. Export always renders full quality.</p>
                </div>
                <select
                  value={settings.previewQuality}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, previewQuality: Number(e.target.value) as 1 | 0.5 | 0.25 })
                  }
                  className="bg-[#181D24] border border-white/[0.12] rounded-lg px-3 py-1.5 text-xs text-white"
                >
                  <option value={1}>Full (1x)</option>
                  <option value={0.5}>Half (0.5x)</option>
                  <option value={0.25}>Draft (0.25x)</option>
                </select>
              </div>

              <div className="p-5 flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-white">Default Aspect Ratio</p>
                  <p className="text-xs text-neutral-400">Used when creating a new blank project.</p>
                </div>
                <select
                  value={settings.defaultAspectRatio}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, defaultAspectRatio: e.target.value as AspectRatioId })
                  }
                  className="bg-[#181D24] border border-white/[0.12] rounded-lg px-3 py-1.5 text-xs text-white"
                >
                  {(Object.keys(ASPECT_RATIOS) as AspectRatioId[]).map((r) => (
                    <option key={r} value={r}>{ASPECT_RATIOS[r].label}</option>
                  ))}
                </select>
              </div>

              <div className="p-5 flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-white">Default Frame Rate</p>
                  <p className="text-xs text-neutral-400">Timeline frame snapping and export baseline.</p>
                </div>
                <select
                  value={settings.defaultFps}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, defaultFps: Number(e.target.value) as 24 | 30 | 60 })
                  }
                  className="bg-[#181D24] border border-white/[0.12] rounded-lg px-3 py-1.5 text-xs text-white"
                >
                  <option value={24}>24 FPS (Film)</option>
                  <option value={30}>30 FPS (Standard)</option>
                  <option value={60}>60 FPS (Smooth)</option>
                </select>
              </div>

              <div className="p-5 flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-white">Automatic Project Saving</p>
                  <p className="text-xs text-neutral-400">Saves edits silently to local browser storage every few seconds.</p>
                </div>
                <input
                  type="checkbox"
                  checked={settings.autosaveEnabled}
                  onChange={(e) => onUpdateSettings({ ...settings, autosaveEnabled: e.target.checked })}
                  className="w-4 h-4 accent-amber-400"
                />
              </div>

              <div className="p-5 flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-white">Magnetic Snapping</p>
                  <p className="text-xs text-neutral-400">Snap clip edges to playhead and adjacent clips while dragging.</p>
                </div>
                <input
                  type="checkbox"
                  checked={settings.snapEnabled}
                  onChange={(e) => onUpdateSettings({ ...settings, snapEnabled: e.target.checked })}
                  className="w-4 h-4 accent-amber-400"
                />
              </div>

              <div className="p-5 flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-white">Local Storage Usage</p>
                  <p className="text-xs text-neutral-400 tabular-nums">
                    {storageInfo.usedMB} MB used{storageInfo.quotaMB > 0 ? ` of ${storageInfo.quotaMB} MB available` : ""}
                  </p>
                </div>
                {confirmClear ? (
                  <div className="flex items-center gap-2">
                    <button
                      onClick={async () => {
                        await clearAllLocalData();
                        setConfirmClear(false);
                        onRefreshProjects();
                      }}
                      className="px-3 py-1.5 text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white rounded-lg"
                    >
                      Confirm Clear
                    </button>
                    <button
                      onClick={() => setConfirmClear(false)}
                      className="px-3 py-1.5 text-xs text-neutral-300 hover:text-white"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    onClick={() => setConfirmClear(true)}
                    className="px-3 py-1.5 text-xs font-medium text-rose-400 hover:text-rose-300 border border-rose-500/30 rounded-lg"
                  >
                    Clear Local Data
                  </button>
                )}
              </div>
            </div>

            <div className="p-5 rounded-xl bg-[#12161B] border border-white/[0.08] space-y-2 text-xs text-neutral-400 leading-relaxed">
              <div className="flex items-center gap-2 text-white font-medium text-sm">
                <Sliders className="w-4 h-4 text-amber-400" />
                Free Features &amp; Processing Policy
              </div>
              <p>
                Cap Cat Premium has no subscription, no locked editing tools, and no forced watermarks. Timeline editing, effects, filters, LUTs, chroma key, keyframes, audio mixing, beat detection, and MP4/WebM/GIF exports run locally in your browser.
              </p>
              <p>
                Server-side AI features (auto-captions transcription, multilingual subtitle translation, voiceover TTS, and auto-edit planning) use the connected Gemini API service when configured.
              </p>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
