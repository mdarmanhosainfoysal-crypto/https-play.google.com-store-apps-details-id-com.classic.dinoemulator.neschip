import { useEffect, useState } from "react";
import { AppSettings, AspectRatioId, CustomFont, FilterId, Project, UserTemplate } from "./types/editor";
import {
  BUILT_IN_TEMPLATES,
  createEmptyProject,
  DEFAULT_COLOR,
  instantiateTemplate,
  makeDefaultClip,
  STUDIO_IMAGES,
  uid,
} from "./lib/presets";
import {
  deleteProject,
  deleteUserTemplate,
  duplicateProject,
  importProjectFile,
  listCustomFonts,
  listProjects,
  listUserTemplates,
  loadBlob,
  loadSettings,
  registerFontFromBlob,
  saveProject,
  saveSettings,
  storeBlob,
} from "./lib/storage";
import { extractWaveformAndBeats } from "./lib/audioEngine";
import { HomeView } from "./components/HomeView";
import { EditorView } from "./components/EditorView";
import { DrawerTab } from "./components/AssetDrawer";

export default function App() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [userTemplates, setUserTemplates] = useState<UserTemplate[]>([]);
  const [customFonts, setCustomFonts] = useState<CustomFont[]>([]);
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [activeProject, setActiveProject] = useState<Project | null>(null);
  const [editorInitialTab, setEditorInitialTab] = useState<DrawerTab>("media");
  const [aiConfigured, setAiConfigured] = useState<boolean | null>(null);
  const [booted, setBooted] = useState(false);

  const refreshData = async () => {
    const [projs, tpls, fonts] = await Promise.all([
      listProjects().catch(() => []),
      listUserTemplates().catch(() => []),
      listCustomFonts().catch(() => []),
    ]);

    // Seed one inspiring editable starter project on very first visit so users can immediately click & edit
    if (projs.length === 0 && !localStorage.getItem("capcat_seeded_v1")) {
      const starter = instantiateTemplate(BUILT_IN_TEMPLATES[0], "Mountain Horizon Demo");
      await saveProject(starter).catch(() => {});
      localStorage.setItem("capcat_seeded_v1", "1");
      setProjects([starter]);
    } else {
      setProjects(projs);
    }

    setUserTemplates(tpls);
    setCustomFonts(fonts);

    // Re-register imported custom fonts into document.fonts
    for (const f of fonts) {
      const blob = await loadBlob(f.blobKey).catch(() => undefined);
      if (blob) {
        await registerFontFromBlob(f.family, blob).catch(() => {});
      }
    }
  };

  useEffect(() => {
    refreshData().finally(() => setBooted(true));
    fetch("/api/ai/status")
      .then((r) => r.json())
      .then((d) => setAiConfigured(Boolean(d.configured)))
      .catch(() => setAiConfigured(false));
  }, []);

  const handleUpdateSettings = (next: AppSettings) => {
    setSettings(next);
    saveSettings(next);
  };

  const handleNewProject = async (
    aspectRatio: AspectRatioId = settings.defaultAspectRatio,
    initialFilter?: FilterId,
    initialTab?: string
  ) => {
    const proj = createEmptyProject("Untitled Project", aspectRatio, settings.defaultFps);
    if (initialFilter && initialFilter !== "none") {
      proj.clips.push(
        makeDefaultClip({
          trackId: "track_video_1",
          type: "image",
          name: "Ridge Highway Aerial.jpg",
          mediaId: "stock_cinematic",
          src: STUDIO_IMAGES.cinematic,
          start: 0,
          duration: 5,
          color: { ...DEFAULT_COLOR, filterId: initialFilter, filterStrength: 100 },
        })
      );
    }
    await saveProject(proj);
    setEditorInitialTab((initialTab as DrawerTab) || "media");
    setActiveProject(proj);
    setProjects((prev) => [proj, ...prev]);
  };

  const handleImportMediaToNew = async (files: FileList) => {
    const proj = createEmptyProject(files[0]?.name.replace(/\.[^.]+$/, "") || "Imported Project", settings.defaultAspectRatio, settings.defaultFps);
    let cursorVideo = 0;
    let cursorAudio = 0;

    for (const file of Array.from(files)) {
      const blobKey = uid("blob");
      await storeBlob(blobKey, file);
      const assetId = uid("asset");
      const url = URL.createObjectURL(file);
      const kind = file.type.startsWith("video/") ? "video" : file.type.startsWith("audio/") ? "audio" : "image";
      let duration = 5;
      let waveform: number[] | undefined;

      if (kind === "video") {
        duration = await new Promise<number>((resolve) => {
          const v = document.createElement("video");
          v.preload = "metadata";
          v.onloadedmetadata = () => resolve(Math.max(0.5, v.duration || 5));
          v.onerror = () => resolve(5);
          v.src = url;
        });
      } else if (kind === "audio") {
        try {
          const ana = await extractWaveformAndBeats(file);
          duration = ana.duration;
          waveform = ana.waveform;
        } catch {
          duration = 10;
        }
      }

      proj.media.unshift({
        id: assetId,
        name: file.name,
        type: kind,
        mimeType: file.type,
        duration: Number(duration.toFixed(2)),
        size: file.size,
        blobKey,
        waveform,
        createdAt: Date.now(),
      });

      if (kind === "audio") {
        proj.clips.push(
          makeDefaultClip({
            trackId: "track_audio_1",
            type: "audio",
            name: file.name,
            mediaId: assetId,
            start: Number(cursorAudio.toFixed(2)),
            duration: Number(duration.toFixed(2)),
            waveform,
          })
        );
        cursorAudio += duration;
      } else {
        proj.clips.push(
          makeDefaultClip({
            trackId: "track_video_1",
            type: kind,
            name: file.name,
            mediaId: assetId,
            start: Number(cursorVideo.toFixed(2)),
            duration: Number(duration.toFixed(2)),
          })
        );
        cursorVideo += duration;
      }
      URL.revokeObjectURL(url);
    }

    await saveProject(proj);
    setEditorInitialTab("media");
    setActiveProject(proj);
    setProjects((prev) => [proj, ...prev]);
  };

  const handleImportProjectJson = async (file: File) => {
    try {
      const proj = await importProjectFile(file);
      setProjects((prev) => [proj, ...prev]);
      setActiveProject(proj);
    } catch {
      // Fallback: refresh stays clean
    }
  };

  if (!booted) {
    return (
      <div className="min-h-screen bg-[#0B0D10] flex items-center justify-center text-sm text-neutral-400">
        Loading Cap Cat Premium studio...
      </div>
    );
  }

  if (activeProject) {
    return (
      <EditorView
        initialProject={activeProject}
        initialTab={editorInitialTab}
        settings={settings}
        customFonts={customFonts}
        userTemplates={userTemplates}
        aiConfigured={aiConfigured}
        onUpdateSettings={handleUpdateSettings}
        onFontsChange={setCustomFonts}
        onTemplatesChange={setUserTemplates}
        onExit={async () => {
          setActiveProject(null);
          const refreshed = await listProjects().catch(() => []);
          setProjects(refreshed);
        }}
      />
    );
  }

  return (
    <HomeView
      projects={projects}
      userTemplates={userTemplates}
      settings={settings}
      aiConfigured={aiConfigured}
      onUpdateSettings={handleUpdateSettings}
      onNewProject={handleNewProject}
      onImportMediaToNew={handleImportMediaToNew}
      onImportProjectJson={handleImportProjectJson}
      onOpenProject={(p, tab) => {
        setEditorInitialTab((tab as DrawerTab) || "media");
        setActiveProject(p);
      }}
      onDuplicateProject={async (id) => {
        const copy = await duplicateProject(id);
        if (copy) setProjects((prev) => [copy, ...prev]);
      }}
      onRenameProject={async (id, name) => {
        const target = projects.find((p) => p.id === id);
        if (!target) return;
        const updated = { ...target, name, updatedAt: Date.now() };
        await saveProject(updated);
        setProjects((prev) => prev.map((p) => (p.id === id ? updated : p)));
      }}
      onDeleteProject={async (id) => {
        await deleteProject(id);
        setProjects((prev) => prev.filter((p) => p.id !== id));
      }}
      onUseTemplate={async (tpl) => {
        const proj = instantiateTemplate(tpl);
        await saveProject(proj);
        setEditorInitialTab("media");
        setActiveProject(proj);
        setProjects((prev) => [proj, ...prev]);
      }}
      onDeleteTemplate={async (id) => {
        await deleteUserTemplate(id);
        setUserTemplates((prev) => prev.filter((t) => t.id !== id));
      }}
      onRefreshProjects={refreshData}
    />
  );
}
