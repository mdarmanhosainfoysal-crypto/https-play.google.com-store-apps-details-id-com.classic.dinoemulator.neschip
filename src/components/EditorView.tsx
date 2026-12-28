import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeft,
  Download,
  Redo2,
  Save,
  Undo2,
} from "lucide-react";
import {
  AppSettings,
  AspectRatioId,
  Clip,
  CustomFont,
  EffectId,
  FilterId,
  MediaAsset,
  Project,
  TrackType,
  TransitionId,
  UserTemplate,
} from "../types/editor";
import {
  ASPECT_RATIOS,
  DEFAULT_TRANSFORM,
  EFFECT_PRESETS,
  instantiateTemplate,
  makeDefaultClip,
  STOCK_MEDIA,
  uid,
} from "../lib/presets";
import {
  exportProjectFile,
  loadBlob,
  registerFontFromBlob,
  saveCustomFont,
  saveProject,
  saveUserTemplate,
  storeBlob,
} from "../lib/storage";
import { extractWaveformAndBeats, generateBuiltInSfxBlob, BuiltInSfxId, getVoicePresetConfig } from "../lib/audioEngine";
import { getProjectDuration, MediaCache } from "../lib/renderer";
import { AssetDrawer, DrawerTab } from "./AssetDrawer";
import { PreviewMonitor } from "./PreviewMonitor";
import { InspectorPanel } from "./InspectorPanel";
import { TimelinePanel } from "./TimelinePanel";
import { ExportModal } from "./ExportModal";
import { BrandLogo } from "./BrandLogo";

interface EditorViewProps {
  initialProject: Project;
  initialTab?: DrawerTab;
  settings: AppSettings;
  customFonts: CustomFont[];
  userTemplates: UserTemplate[];
  aiConfigured: boolean | null;
  onUpdateSettings: (next: AppSettings) => void;
  onFontsChange: (fonts: CustomFont[]) => void;
  onTemplatesChange: (tpls: UserTemplate[]) => void;
  onExit: () => void;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = String(reader.result || "");
      const idx = res.indexOf(",");
      resolve(idx >= 0 ? res.slice(idx + 1) : res);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const bytes = atob(base64);
  const arr = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) arr[i] = bytes.charCodeAt(i);
  return new Blob([arr], { type: mimeType });
}

export function EditorView({
  initialProject,
  initialTab = "media",
  settings,
  customFonts,
  userTemplates,
  aiConfigured,
  onUpdateSettings,
  onFontsChange,
  onTemplatesChange,
  onExit,
}: EditorViewProps) {
  const [project, setProject] = useState<Project>(initialProject);
  const [history, setHistory] = useState<Project[]>([initialProject]);
  const [historyIdx, setHistoryIdx] = useState(0);
  const [selectedClipIds, setSelectedClipIds] = useState<string[]>(
    initialProject.clips[0] ? [initialProject.clips[0].id] : []
  );
  const [drawerTab, setDrawerTab] = useState<DrawerTab>(initialTab);
  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [loop, setLoop] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [toast, setToast] = useState<{ msg: string; isError?: boolean } | null>(null);
  const [saveState, setSaveState] = useState<"saved" | "saving">("saved");
  const [cacheTick, setCacheTick] = useState(0);

  const mediaCacheRef = useRef<MediaCache>({ images: new Map(), videos: new Map() });
  const audioElsRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const objectUrlsRef = useRef<Map<string, string>>(new Map());

  const duration = useMemo(() => getProjectDuration(project), [project]);
  const selectedClip = useMemo(
    () => project.clips.find((c) => c.id === selectedClipIds[0]),
    [project.clips, selectedClipIds]
  );

  const notify = useCallback((msg: string, isError = false) => {
    setToast({ msg, isError });
    window.setTimeout(() => {
      setToast((prev) => (prev?.msg === msg ? null : prev));
    }, 3600);
  }, []);

  const commitProject = useCallback(
    (updater: Project | ((prev: Project) => Project), recordHistory = true) => {
      setProject((prev) => {
        const next = typeof updater === "function" ? updater(prev) : updater;
        if (recordHistory) {
          setHistory((h) => {
            const trimmed = h.slice(0, historyIdx + 1);
            const updated = [...trimmed, next].slice(-50);
            setHistoryIdx(updated.length - 1);
            return updated;
          });
        }
        return next;
      });
    },
    [historyIdx]
  );

  const handleUndo = useCallback(() => {
    if (historyIdx > 0) {
      const nextIdx = historyIdx - 1;
      setHistoryIdx(nextIdx);
      setProject(history[nextIdx]);
    }
  }, [historyIdx, history]);

  const handleRedo = useCallback(() => {
    if (historyIdx < history.length - 1) {
      const nextIdx = historyIdx + 1;
      setHistoryIdx(nextIdx);
      setProject(history[nextIdx]);
    }
  }, [historyIdx, history]);

  // Autosave to IndexedDB
  useEffect(() => {
    if (!settings.autosaveEnabled) return;
    setSaveState("saving");
    const timer = window.setTimeout(() => {
      saveProject(project)
        .then(() => setSaveState("saved"))
        .catch(() => setSaveState("saved"));
    }, 900);
    return () => window.clearTimeout(timer);
  }, [project, settings.autosaveEnabled]);

  // Resolve media blobs/URLs into HTMLImageElement / HTMLVideoElement / HTMLAudioElement caches
  useEffect(() => {
    let cancelled = false;
    const ensureAssets = async () => {
      let changed = false;
      for (const asset of project.media) {
        let resolvedUrl = asset.url || objectUrlsRef.current.get(asset.id);
        if (!resolvedUrl && asset.blobKey) {
          const blob = await loadBlob(asset.blobKey);
          if (blob && !cancelled) {
            resolvedUrl = URL.createObjectURL(blob);
            objectUrlsRef.current.set(asset.id, resolvedUrl);
          }
        }
        if (!resolvedUrl) continue;

        if (asset.type === "image" && !mediaCacheRef.current.images.has(asset.id)) {
          const img = new Image();
          img.crossOrigin = "anonymous";
          img.onload = () => setCacheTick((n) => n + 1);
          img.src = resolvedUrl;
          mediaCacheRef.current.images.set(asset.id, img);
          mediaCacheRef.current.images.set(resolvedUrl, img);
          changed = true;
        } else if (asset.type === "video" && !mediaCacheRef.current.videos.has(asset.id)) {
          const vid = document.createElement("video");
          vid.crossOrigin = "anonymous";
          vid.playsInline = true;
          vid.preload = "auto";
          vid.onloadeddata = () => setCacheTick((n) => n + 1);
          vid.src = resolvedUrl;
          mediaCacheRef.current.videos.set(asset.id, vid);
          changed = true;
        } else if (asset.type === "audio" && !audioElsRef.current.has(asset.id)) {
          const aud = new Audio(resolvedUrl);
          aud.preload = "auto";
          audioElsRef.current.set(asset.id, aud);
        }
      }
      // Also cache direct data-URL freeze frames stored on clips
      for (const clip of project.clips) {
        if (clip.type === "image" && clip.src && !clip.mediaId && !mediaCacheRef.current.images.has(clip.src)) {
          const img = new Image();
          img.onload = () => setCacheTick((n) => n + 1);
          img.src = clip.src;
          mediaCacheRef.current.images.set(clip.src, img);
          changed = true;
        }
      }
      if (changed && !cancelled) setCacheTick((n) => n + 1);
    };
    ensureAssets();
    return () => {
      cancelled = true;
    };
  }, [project.media, project.clips]);

  // Playback RAF loop + Video/Audio synchronization
  const playStartWallRef = useRef(0);
  const playStartTimeRef = useRef(0);

  useEffect(() => {
    if (!isPlaying) {
      mediaCacheRef.current.videos.forEach((v) => v.pause());
      audioElsRef.current.forEach((a) => a.pause());
      return;
    }

    playStartWallRef.current = performance.now();
    playStartTimeRef.current = currentTime >= duration ? 0 : currentTime;

    let raf = 0;
    const tick = () => {
      const elapsed = (performance.now() - playStartWallRef.current) / 1000;
      const next = playStartTimeRef.current + elapsed;

      if (next >= duration) {
        if (loop) {
          playStartWallRef.current = performance.now();
          playStartTimeRef.current = 0;
          setCurrentTime(0);
        } else {
          setCurrentTime(duration);
          setIsPlaying(false);
          return;
        }
      } else {
        setCurrentTime(next);
      }

      // Sync active videos & audio elements
      for (const clip of project.clips) {
        const track = project.tracks.find((t) => t.id === clip.trackId);
        const active = next >= clip.start && next < clip.start + clip.duration && !track?.hidden;
        const local = Math.max(0, next - clip.start);

        // Compute fade envelope
        let fade = 1;
        if (clip.audio.fadeIn > 0 && local < clip.audio.fadeIn) fade = Math.min(fade, local / clip.audio.fadeIn);
        const rem = clip.duration - local;
        if (clip.audio.fadeOut > 0 && rem < clip.audio.fadeOut) fade = Math.min(fade, rem / clip.audio.fadeOut);

        const voiceCfg = getVoicePresetConfig(clip.audio.voicePreset);
        const pitchRate = Math.pow(2, clip.audio.pitch / 12);
        const rate = Math.max(0.25, Math.min(4, clip.speed * voiceCfg.playbackRateMul * pitchRate));

        if (clip.type === "video" && clip.mediaId) {
          const v = mediaCacheRef.current.videos.get(clip.mediaId);
          if (v) {
            if (active) {
              const targetSrcTime = clip.sourceOffset + local * clip.speed;
              if (Math.abs(v.currentTime - targetSrcTime) > 0.3) {
                v.currentTime = Math.max(0, Math.min(v.duration || 9999, targetSrcTime));
              }
              v.playbackRate = rate;
              v.muted = isMuted || Boolean(track?.muted) || clip.audio.muted;
              v.volume = Math.max(0, Math.min(1, clip.audio.volume * fade));
              if (v.paused) v.play().catch(() => {});
            } else if (!v.paused) {
              v.pause();
            }
          }
        }

        if (clip.type === "audio" && clip.mediaId) {
          const a = audioElsRef.current.get(clip.mediaId);
          if (a) {
            if (active && !track?.muted && !clip.audio.muted && !isMuted) {
              const targetSrcTime = clip.sourceOffset + local * clip.speed;
              if (Math.abs(a.currentTime - targetSrcTime) > 0.25) {
                a.currentTime = Math.max(0, Math.min(a.duration || 9999, targetSrcTime));
              }
              a.playbackRate = rate;
              a.volume = Math.max(0, Math.min(1, clip.audio.volume * fade));
              if (a.paused) a.play().catch(() => {});
            } else if (!a.paused) {
              a.pause();
            }
          }
        }
      }

      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlaying, duration, loop, isMuted, project.clips, project.tracks]);

  // Scrubbing updates video preview frame accurately when paused
  const handleSeek = useCallback(
    (t: number) => {
      const clamped = Math.max(0, t);
      setCurrentTime(clamped);
      if (isPlaying) {
        playStartWallRef.current = performance.now();
        playStartTimeRef.current = clamped;
      } else {
        for (const clip of project.clips) {
          if (clip.type === "video" && clip.mediaId && clamped >= clip.start && clamped <= clip.start + clip.duration) {
            const v = mediaCacheRef.current.videos.get(clip.mediaId);
            if (v && Number.isFinite(v.duration)) {
              v.currentTime = Math.max(0, Math.min(v.duration, clip.sourceOffset + (clamped - clip.start) * clip.speed));
            }
          }
        }
      }
    },
    [isPlaying, project.clips]
  );

  const ensureTrack = (p: Project, type: TrackType): { project: Project; trackId: string } => {
    const existing = p.tracks.find((t) => t.type === type);
    if (existing) return { project: p, trackId: existing.id };
    const trackId = uid(`track_${type}`);
    return {
      project: {
        ...p,
        tracks: [...p.tracks, { id: trackId, type, name: `${type[0].toUpperCase()}${type.slice(1)}`, muted: false, hidden: false, locked: false }],
      },
      trackId,
    };
  };

  // Clip actions
  const updateClip = (id: string, patch: Partial<Clip>, commit = true) => {
    commitProject((prev) => ({
      ...prev,
      clips: prev.clips.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    }), commit);
  };

  const moveClip = (id: string, newStart: number, newTrackId?: string, commit = true) => {
    commitProject((prev) => {
      const target = prev.clips.find((c) => c.id === id);
      if (!target) return prev;
      const delta = newStart - target.start;
      return {
        ...prev,
        clips: prev.clips.map((c) => {
          if (c.id === id) {
            return { ...c, start: Math.max(0, Number(newStart.toFixed(3))), trackId: newTrackId || c.trackId };
          }
          if (target.groupId && c.groupId === target.groupId) {
            return { ...c, start: Math.max(0, Number((c.start + delta).toFixed(3))) };
          }
          return c;
        }),
      };
    }, commit);
  };

  const handleSplit = useCallback(() => {
    commitProject((prev) => {
      const target =
        prev.clips.find((c) => selectedClipIds.includes(c.id) && currentTime > c.start + 0.15 && currentTime < c.start + c.duration - 0.15) ||
        prev.clips.find((c) => currentTime > c.start + 0.15 && currentTime < c.start + c.duration - 0.15);
      if (!target) {
        notify("Move the playhead inside a clip to split it.", true);
        return prev;
      }
      const leftDur = Number((currentTime - target.start).toFixed(3));
      const rightDur = Number((target.duration - leftDur).toFixed(3));
      const rightClip: Clip = {
        ...structuredClone(target),
        id: uid("clip"),
        start: Number(currentTime.toFixed(3)),
        duration: rightDur,
        sourceOffset: Number((target.sourceOffset + leftDur * target.speed).toFixed(3)),
        keyframes: [],
      };
      setSelectedClipIds([rightClip.id]);
      notify(`Split "${target.name}" at ${currentTime.toFixed(2)}s`);
      return {
        ...prev,
        clips: [
          ...prev.clips.map((c) => (c.id === target.id ? { ...c, duration: leftDur } : c)),
          rightClip,
        ],
      };
    }, true);
  }, [commitProject, selectedClipIds, currentTime, notify]);

  const handleDuplicate = () => {
    if (!selectedClip) return;
    const copy: Clip = {
      ...structuredClone(selectedClip),
      id: uid("clip"),
      start: Number((selectedClip.start + selectedClip.duration).toFixed(3)),
    };
    commitProject((prev) => ({ ...prev, clips: [...prev.clips, copy] }), true);
    setSelectedClipIds([copy.id]);
    notify(`Duplicated "${selectedClip.name}"`);
  };

  const handleDelete = useCallback(() => {
    if (selectedClipIds.length === 0) return;
    commitProject((prev) => ({
      ...prev,
      clips: prev.clips.filter((c) => !selectedClipIds.includes(c.id)),
    }), true);
    setSelectedClipIds([]);
  }, [selectedClipIds, commitProject]);

  const handleMerge = () => {
    if (!selectedClip) return;
    const sameTrack = project.clips
      .filter((c) => c.trackId === selectedClip.trackId && c.id !== selectedClip.id && c.start >= selectedClip.start)
      .sort((a, b) => a.start - b.start);
    const next = sameTrack[0];
    if (!next) {
      notify("No following clip on the same track to merge with.", true);
      return;
    }
    const mergedDuration = Number((Math.max(selectedClip.start + selectedClip.duration, next.start + next.duration) - selectedClip.start).toFixed(3));
    commitProject((prev) => ({
      ...prev,
      clips: prev.clips
        .filter((c) => c.id !== next.id)
        .map((c) => (c.id === selectedClip.id ? { ...c, duration: mergedDuration } : c)),
    }), true);
    notify(`Merged "${selectedClip.name}" with "${next.name}" (${mergedDuration.toFixed(1)}s)`);
  };

  const handleDetachAudio = () => {
    if (!selectedClip || selectedClip.type !== "video") return;
    commitProject((prev) => {
      const { project: pWithTrack, trackId } = ensureTrack(prev, "audio");
      const audioClip = makeDefaultClip({
        trackId,
        type: "audio",
        name: `${selectedClip.name} (Audio)`,
        mediaId: selectedClip.mediaId,
        start: selectedClip.start,
        duration: selectedClip.duration,
        sourceOffset: selectedClip.sourceOffset,
        audio: { ...selectedClip.audio, muted: false },
        waveform: selectedClip.waveform,
      });
      return {
        ...pWithTrack,
        clips: [
          ...pWithTrack.clips.map((c) => (c.id === selectedClip.id ? { ...c, audio: { ...c.audio, muted: true } } : c)),
          audioClip,
        ],
      };
    }, true);
    notify("Audio track extracted and original video muted.");
  };

  const handleGroupToggle = () => {
    if (!selectedClip) return;
    if (selectedClip.groupId) {
      const gid = selectedClip.groupId;
      commitProject((prev) => ({
        ...prev,
        clips: prev.clips.map((c) => (c.groupId === gid ? { ...c, groupId: undefined } : c)),
      }), true);
      notify("Clips ungrouped.");
    } else if (selectedClipIds.length >= 2) {
      const gid = uid("grp");
      commitProject((prev) => ({
        ...prev,
        clips: prev.clips.map((c) => (selectedClipIds.includes(c.id) ? { ...c, groupId: gid } : c)),
      }), true);
      notify(`Grouped ${selectedClipIds.length} clips.`);
    }
  };

  const handleFreezeFrame = (dataUrl: string) => {
    const clip = makeDefaultClip({
      trackId: project.tracks.find((t) => t.type === "video")?.id || project.tracks[0].id,
      type: "image",
      name: `Freeze Frame @ ${currentTime.toFixed(1)}s`,
      src: dataUrl,
      start: Number(currentTime.toFixed(2)),
      duration: 2.5,
    });
    commitProject((prev) => ({ ...prev, clips: [...prev.clips, clip] }), true);
    setSelectedClipIds([clip.id]);
    notify("Inserted 2.5s freeze frame at playhead.");
  };

  // Media Upload Pipeline (persistent IndexedDB + duration & waveform analysis)
  const handleUploadMedia = async (files: FileList) => {
    for (const file of Array.from(files)) {
      try {
        const blobKey = uid("blob");
        await storeBlob(blobKey, file);
        const objUrl = URL.createObjectURL(file);
        const assetId = uid("asset");
        objectUrlsRef.current.set(assetId, objUrl);

        let kind: MediaAsset["type"] = "image";
        if (file.type.startsWith("video/")) kind = "video";
        else if (file.type.startsWith("audio/")) kind = "audio";

        let dur = 5;
        let width: number | undefined;
        let height: number | undefined;
        let waveform: number[] | undefined;
        let beats: number[] | undefined;

        if (kind === "video") {
          const meta = await new Promise<{ dur: number; w: number; h: number }>((resolve) => {
            const v = document.createElement("video");
            v.preload = "metadata";
            v.onloadedmetadata = () => resolve({ dur: v.duration || 5, w: v.videoWidth, h: v.videoHeight });
            v.onerror = () => resolve({ dur: 5, w: 1920, h: 1080 });
            v.src = objUrl;
          });
          dur = Math.max(0.5, meta.dur);
          width = meta.w;
          height = meta.h;
        } else if (kind === "audio") {
          try {
            const analysis = await extractWaveformAndBeats(file);
            dur = analysis.duration;
            waveform = analysis.waveform;
            beats = analysis.beats;
          } catch {
            dur = 10;
          }
        }

        const asset: MediaAsset = {
          id: assetId,
          name: file.name,
          type: kind,
          mimeType: file.type,
          duration: Number(dur.toFixed(2)),
          width,
          height,
          size: file.size,
          blobKey,
          waveform,
          beats,
          createdAt: Date.now(),
        };

        commitProject((prev) => {
          const { project: pT, trackId } = ensureTrack(prev, kind === "audio" ? "audio" : "video");
          const trackClips = pT.clips.filter((c) => c.trackId === trackId);
          const endStart = trackClips.reduce((m, c) => Math.max(m, c.start + c.duration), 0);
          const newClip = makeDefaultClip({
            trackId,
            type: kind,
            name: file.name,
            mediaId: asset.id,
            start: Number(endStart.toFixed(2)),
            duration: asset.duration,
            waveform,
          });
          setSelectedClipIds([newClip.id]);
          return {
            ...pT,
            media: [asset, ...pT.media],
            clips: [...pT.clips, newClip],
            beatMarkers: beats && beats.length > 0 ? Array.from(new Set([...pT.beatMarkers, ...beats.map((b) => Number((endStart + b).toFixed(2)))])) : pT.beatMarkers,
          };
        }, true);

        notify(`Imported "${file.name}" onto timeline.`);
      } catch {
        notify(`Could not import "${file.name}".`, true);
      }
    }
  };

  const handleAddMediaToTimeline = (asset: MediaAsset) => {
    commitProject((prev) => {
      const targetType: TrackType = asset.type === "audio" ? "audio" : "video";
      const { project: pT, trackId } = ensureTrack(prev, targetType);
      const trackClips = pT.clips.filter((c) => c.trackId === trackId);
      const endStart = trackClips.reduce((m, c) => Math.max(m, c.start + c.duration), 0);
      const clip = makeDefaultClip({
        trackId,
        type: asset.type,
        name: asset.name,
        mediaId: asset.id,
        src: asset.url || STOCK_MEDIA.find((s) => s.id === asset.id)?.url,
        start: Number(endStart.toFixed(2)),
        duration: asset.duration,
        waveform: asset.waveform,
      });
      setSelectedClipIds([clip.id]);
      return { ...pT, clips: [...pT.clips, clip] };
    }, true);
  };

  const handleAddTextPreset = (preset: "title" | "subtitle" | "lowerThird" | "karaoke" | "bengali" | "hindi" | "arabic") => {
    const map: Record<typeof preset, NonNullable<Clip["text"]>> = {
      title: {
        content: "CINEMATIC STORY",
        fontFamily: "Playfair Display",
        fontSize: 92,
        fontWeight: 700,
        color: "#FFFFFF",
        highlightColor: "#F59E0B",
        backgroundColor: "transparent",
        outlineColor: "#000000",
        outlineWidth: 0,
        shadowBlur: 22,
        align: "center",
        rtl: false,
        animation: "slideUp",
        letterSpacing: 3,
      },
      subtitle: {
        content: "Edit your caption here",
        fontFamily: "Plus Jakarta Sans",
        fontSize: 44,
        fontWeight: 600,
        color: "#F8FAFC",
        highlightColor: "#F59E0B",
        backgroundColor: "rgba(11,13,16,0.68)",
        outlineColor: "#000000",
        outlineWidth: 0,
        shadowBlur: 8,
        align: "center",
        rtl: false,
        animation: "fade",
        letterSpacing: 0,
      },
      lowerThird: {
        content: "Chapter 01 · Dhaka Evening",
        fontFamily: "Plus Jakarta Sans",
        fontSize: 38,
        fontWeight: 600,
        color: "#FDE68A",
        highlightColor: "#F59E0B",
        backgroundColor: "rgba(11,13,16,0.8)",
        outlineColor: "#000000",
        outlineWidth: 0,
        shadowBlur: 12,
        align: "left",
        rtl: false,
        animation: "slideUp",
        letterSpacing: 1,
      },
      karaoke: {
        content: "SYNC EVERY SINGLE BEAT",
        fontFamily: "Oswald",
        fontSize: 76,
        fontWeight: 700,
        color: "#FFFFFF",
        highlightColor: "#F59E0B",
        backgroundColor: "rgba(0,0,0,0.45)",
        outlineColor: "#000000",
        outlineWidth: 4,
        shadowBlur: 16,
        align: "center",
        rtl: false,
        animation: "karaoke",
        letterSpacing: 2,
      },
      bengali: {
        content: "নতুন গল্পের শুরু এখানে",
        fontFamily: "Noto Sans Bengali",
        fontSize: 60,
        fontWeight: 700,
        color: "#FFFFFF",
        highlightColor: "#F59E0B",
        backgroundColor: "rgba(11,13,16,0.65)",
        outlineColor: "#000000",
        outlineWidth: 2,
        shadowBlur: 14,
        align: "center",
        rtl: false,
        animation: "pop",
        letterSpacing: 0,
      },
      hindi: {
        content: "आपकी कहानी यहाँ से शुरू होती है",
        fontFamily: "Noto Sans Devanagari",
        fontSize: 58,
        fontWeight: 700,
        color: "#FFFFFF",
        highlightColor: "#F59E0B",
        backgroundColor: "rgba(11,13,16,0.65)",
        outlineColor: "#000000",
        outlineWidth: 2,
        shadowBlur: 14,
        align: "center",
        rtl: false,
        animation: "pop",
        letterSpacing: 0,
      },
      arabic: {
        content: "ابدأ قصتك السينمائية الآن",
        fontFamily: "Noto Sans Arabic",
        fontSize: 60,
        fontWeight: 700,
        color: "#FFFFFF",
        highlightColor: "#F59E0B",
        backgroundColor: "rgba(11,13,16,0.65)",
        outlineColor: "#000000",
        outlineWidth: 2,
        shadowBlur: 14,
        align: "center",
        rtl: true,
        animation: "fade",
        letterSpacing: 0,
      },
    };

    commitProject((prev) => {
      const { project: pT, trackId } = ensureTrack(prev, "text");
      const clip = makeDefaultClip({
        trackId,
        type: "text",
        name: preset === "karaoke" ? "Karaoke Caption" : preset === "title" ? "Title" : "Caption",
        start: Number(currentTime.toFixed(2)),
        duration: 3.5,
        transform: { ...DEFAULT_TRANSFORM, y: preset === "title" ? 0 : preset === "lowerThird" ? 0.34 : 0.28 },
        text: map[preset],
      });
      setSelectedClipIds([clip.id]);
      return { ...pT, clips: [...pT.clips, clip] };
    }, true);
  };

  const handleImportFont = async (file: File) => {
    try {
      const family = file.name.replace(/\.(ttf|otf|woff2?)$/i, "").replace(/[^\w\s-]/g, "").trim() || "CustomFont";
      const blobKey = uid("font");
      await storeBlob(blobKey, file);
      await registerFontFromBlob(family, file);
      const cf: CustomFont = { id: uid("cf"), family, fileName: file.name, blobKey };
      await saveCustomFont(cf);
      onFontsChange([...customFonts, cf]);
      notify(`Font "${family}" imported and ready to use.`);
    } catch {
      notify("Failed to load custom font file.", true);
    }
  };

  const handleAddBuiltInSfx = async (id: BuiltInSfxId) => {
    try {
      const { blob, duration: dur, beats } = await generateBuiltInSfxBlob(id);
      const blobKey = uid("sfx");
      await storeBlob(blobKey, blob);
      const analysis = await extractWaveformAndBeats(blob).catch(() => ({ waveform: [], beats }));
      const assetId = uid("asset");
      const url = URL.createObjectURL(blob);
      objectUrlsRef.current.set(assetId, url);
      const asset: MediaAsset = {
        id: assetId,
        name: `${id}.wav`,
        type: "audio",
        mimeType: "audio/wav",
        duration: dur,
        size: blob.size,
        blobKey,
        waveform: analysis.waveform,
        beats: beats.length ? beats : analysis.beats,
        createdAt: Date.now(),
      };
      commitProject((prev) => {
        const { project: pT, trackId } = ensureTrack(prev, "audio");
        const clip = makeDefaultClip({
          trackId,
          type: "audio",
          name: asset.name,
          mediaId: asset.id,
          start: Number(currentTime.toFixed(2)),
          duration: dur,
          waveform: analysis.waveform,
        });
        setSelectedClipIds([clip.id]);
        return {
          ...pT,
          media: [asset, ...pT.media],
          clips: [...pT.clips, clip],
          beatMarkers: Array.from(new Set([...pT.beatMarkers, ...(asset.beats || []).map((b) => Number((currentTime + b).toFixed(2)))])),
        };
      }, true);
      notify(`Added "${id}" audio clip at playhead.`);
    } catch {
      notify("Failed to synthesize audio clip.", true);
    }
  };

  const handleSaveVoiceoverBlob = async (blob: Blob, durSec: number) => {
    const blobKey = uid("vo");
    await storeBlob(blobKey, blob);
    const assetId = uid("asset");
    objectUrlsRef.current.set(assetId, URL.createObjectURL(blob));
    const analysis = await extractWaveformAndBeats(blob).catch(() => ({ waveform: [], beats: [], duration: durSec }));
    const finalDur = Number((analysis.duration || durSec).toFixed(2));
    const asset: MediaAsset = {
      id: assetId,
      name: `Voiceover_${new Date().toLocaleTimeString().replace(/[:\s]/g, "")}.webm`,
      type: "audio",
      mimeType: blob.type || "audio/webm",
      duration: finalDur,
      size: blob.size,
      blobKey,
      waveform: analysis.waveform,
      createdAt: Date.now(),
    };
    commitProject((prev) => {
      const { project: pT, trackId } = ensureTrack(prev, "audio");
      const clip = makeDefaultClip({
        trackId,
        type: "audio",
        name: asset.name,
        mediaId: asset.id,
        start: Number(currentTime.toFixed(2)),
        duration: finalDur,
        waveform: analysis.waveform,
      });
      setSelectedClipIds([clip.id]);
      return { ...pT, media: [asset, ...pT.media], clips: [...pT.clips, clip] };
    }, true);
    notify("Voiceover saved to audio track.");
  };

  const handleDetectBeats = async (clip: Clip) => {
    if (!clip.mediaId) {
      notify("Select an audio or video clip with a media file.", true);
      return;
    }
    const asset = project.media.find((m) => m.id === clip.mediaId);
    if (!asset?.blobKey) {
      notify("Beat detection works on uploaded or generated audio clips.", true);
      return;
    }
    const blob = await loadBlob(asset.blobKey);
    if (!blob) return;
    try {
      const res = await extractWaveformAndBeats(blob);
      const markers = res.beats.map((b) => Number((clip.start + b).toFixed(2)));
      commitProject((prev) => ({
        ...prev,
        beatMarkers: Array.from(new Set([...prev.beatMarkers, ...markers])).sort((a, b) => a - b),
        clips: prev.clips.map((c) => (c.id === clip.id ? { ...c, waveform: res.waveform } : c)),
      }), true);
      notify(`Detected ${markers.length} beat markers on timeline.`);
    } catch {
      notify("Could not decode audio stream for beat detection.", true);
    }
  };

  // Real Server-Side Gemini AI Handlers
  const handleAiTranscribe = async (assetId: string, language: string) => {
    const asset = project.media.find((m) => m.id === assetId);
    if (!asset?.blobKey) throw new Error("Upload an audio or video file first to transcribe.");
    const blob = await loadBlob(asset.blobKey);
    if (!blob) throw new Error("Audio blob not found in local storage.");
    const audioBase64 = await blobToBase64(blob);
    const res = await fetch("/api/ai/transcribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        audioBase64,
        mimeType: asset.mimeType || "audio/webm",
        durationSec: asset.duration,
        language,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Transcription failed.");
    const segs: Array<{ start: number; end: number; text: string }> = data.segments || [];
    if (segs.length === 0) throw new Error("No speech detected in audio.");
    commitProject((prev) => {
      const { project: pT, trackId } = ensureTrack(prev, "text");
      const newClips = segs.map((s) =>
        makeDefaultClip({
          trackId,
          type: "text",
          name: s.text.slice(0, 20),
          start: Number(s.start.toFixed(2)),
          duration: Math.max(0.6, Number((s.end - s.start).toFixed(2))),
          transform: { ...DEFAULT_TRANSFORM, y: 0.34 },
          text: {
            content: s.text,
            fontFamily: language === "Bengali" ? "Noto Sans Bengali" : language === "Hindi" ? "Noto Sans Devanagari" : language === "Arabic" ? "Noto Sans Arabic" : "Plus Jakarta Sans",
            fontSize: 48,
            fontWeight: 700,
            color: "#FFFFFF",
            highlightColor: "#F59E0B",
            backgroundColor: "rgba(11,13,16,0.7)",
            outlineColor: "#000000",
            outlineWidth: 2,
            shadowBlur: 12,
            align: "center",
            rtl: language === "Arabic",
            animation: "karaoke",
            letterSpacing: 0,
          },
        })
      );
      return { ...pT, clips: [...pT.clips, ...newClips] };
    }, true);
    notify(`Generated ${segs.length} timed caption clips.`);
  };

  const handleAiTranslate = async (targetLang: string) => {
    const textClips = project.clips.filter((c) => c.type === "text" && c.text?.content);
    if (textClips.length === 0) throw new Error("Add subtitle or text clips to the timeline first.");
    const res = await fetch("/api/ai/translate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        items: textClips.map((c) => ({ id: c.id, text: c.text!.content })),
        targetLanguage: targetLang,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Translation failed.");
    const map = new Map<string, string>((data.items || []).map((it: { id: string; text: string }) => [it.id, it.text]));
    const fontForLang =
      targetLang === "Bengali"
        ? "Noto Sans Bengali"
        : targetLang === "Hindi"
          ? "Noto Sans Devanagari"
          : targetLang === "Arabic"
            ? "Noto Sans Arabic"
            : "Plus Jakarta Sans";
    commitProject((prev) => ({
      ...prev,
      clips: prev.clips.map((c) => {
        const tr = map.get(c.id);
        if (!tr || !c.text) return c;
        return {
          ...c,
          text: {
            ...c.text,
            content: tr,
            fontFamily: fontForLang,
            rtl: targetLang === "Arabic",
          },
        };
      }),
    }), true);
    notify(`Translated ${map.size} captions to ${targetLang}.`);
  };

  const handleAiTts = async (text: string, voice = "Kore", style = "Warm, clear narrator", language = "en-US") => {
    const res = await fetch("/api/ai/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, voice, style, language }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Voice generation failed.");
    const wavBlob = base64ToBlob(data.audioBase64, data.mimeType || "audio/wav");
    await handleSaveVoiceoverBlob(wavBlob, Math.max(2, text.split(/\s+/).length * 0.42));
  };

  const handleAiScript = async (topic: string, tone: string, language: string): Promise<string> => {
    const res = await fetch("/api/ai/script", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ topic, tone, language, durationSec: Math.round(duration) }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Script generation failed.");
    notify("Voiceover script generated.");
    return data.script || "";
  };

  const handleAiEditPlan = async (goal: string, language: string): Promise<string> => {
    const res = await fetch("/api/ai/edit-plan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        goal,
        clipCount: Math.max(1, project.clips.filter((c) => c.type === "video" || c.type === "image").length),
        totalDuration: duration,
        language,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "AI edit plan failed.");
    const plan = data.plan;
    if (!plan) throw new Error("Empty edit plan returned.");

    commitProject((prev) => {
      const { project: pT, trackId } = ensureTrack(prev, "text");
      const updatedClips = pT.clips.map((c) => {
        if (c.type !== "video" && c.type !== "image") return c;
        return {
          ...c,
          color: {
            ...c.color,
            filterId: (plan.filterId as FilterId) || c.color.filterId,
            brightness: typeof plan.brightness === "number" ? plan.brightness : c.color.brightness,
            contrast: typeof plan.contrast === "number" ? plan.contrast : c.color.contrast,
            saturation: typeof plan.saturation === "number" ? plan.saturation : c.color.saturation,
            temperature: typeof plan.temperature === "number" ? plan.temperature : c.color.temperature,
          },
          transitionIn: (plan.transitionId as TransitionId) || c.transitionIn,
          effects:
            plan.effectId && plan.effectId !== "none"
              ? [...c.effects.filter((e) => e.id !== plan.effectId), { id: plan.effectId as EffectId, intensity: Math.min(100, Math.max(15, Number(plan.effectIntensity) || 40)) }]
              : c.effects,
        };
      });
      const captionClips = Array.isArray(plan.captions)
        ? plan.captions.slice(0, 8).map((cap: { start: number; duration: number; text: string; animation: string }) =>
            makeDefaultClip({
              trackId,
              type: "text",
              name: cap.text.slice(0, 20),
              start: Math.max(0, Number(cap.start) || 0),
              duration: Math.max(1, Number(cap.duration) || 2.5),
              transform: { ...DEFAULT_TRANSFORM, y: 0.3 },
              text: {
                content: cap.text,
                fontFamily: language === "Bengali" ? "Noto Sans Bengali" : language === "Hindi" ? "Noto Sans Devanagari" : language === "Arabic" ? "Noto Sans Arabic" : "Oswald",
                fontSize: 58,
                fontWeight: 700,
                color: "#FFFFFF",
                highlightColor: "#F59E0B",
                backgroundColor: "rgba(11,13,16,0.58)",
                outlineColor: "#000000",
                outlineWidth: 2,
                shadowBlur: 14,
                align: "center",
                rtl: language === "Arabic",
                animation: (cap.animation as NonNullable<Clip["text"]>["animation"]) || "fade",
                letterSpacing: 1,
              },
            })
          )
        : [];
      return { ...pT, clips: [...updatedClips, ...captionClips] };
    }, true);

    notify(`Applied AI edit plan: ${plan.title || "Updated"}`);
    return plan.summary || "Applied filter, transition, effect, and captions.";
  };

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.code === "Space") {
        e.preventDefault();
        setIsPlaying((v) => !v);
      } else if (e.key === "s" || e.key === "S") {
        e.preventDefault();
        handleSplit();
      } else if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        handleDelete();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if (e.key === "ArrowLeft") {
        handleSeek(currentTime - 1 / project.fps);
      } else if (e.key === "ArrowRight") {
        handleSeek(currentTime + 1 / project.fps);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [handleSplit, handleDelete, handleUndo, handleRedo, handleSeek, currentTime, project.fps]);

  return (
    <div
      className="h-screen w-screen overflow-hidden bg-[#0B0D10] text-[#F3F4F6] flex flex-col"
      data-cache-tick={cacheTick}
    >
      {/* Editor Top Bar */}
      <header className="h-12 shrink-0 px-3 lg:px-4 bg-[#11151B] border-b border-white/[0.08] flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            onClick={async () => {
              await saveProject(project);
              onExit();
            }}
            className="inline-flex items-center gap-1 text-xs text-neutral-300 hover:text-white pr-2 border-r border-white/[0.1] shrink-0"
          >
            <ChevronLeft className="w-4 h-4" />
            <span className="hidden sm:inline">Projects</span>
          </button>
          <div className="hidden md:block shrink-0">
            <BrandLogo compact />
          </div>
          <input
            value={project.name}
            onChange={(e) => commitProject((p) => ({ ...p, name: e.target.value }), false)}
            aria-label="Project name"
            className="bg-transparent hover:bg-white/[0.05] focus:bg-[#181D24] border border-transparent focus:border-amber-400/50 rounded px-2 py-1 text-xs font-semibold text-white min-w-[110px] max-w-[200px] truncate focus:outline-none"
          />
          <span className="hidden xl:inline text-[11px] text-neutral-500 whitespace-nowrap">
            {saveState === "saving" ? "Saving..." : "Saved locally"}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <select
            value={project.aspectRatio}
            onChange={(e) => commitProject((p) => ({ ...p, aspectRatio: e.target.value as AspectRatioId }), true)}
            aria-label="Aspect Ratio"
            className="bg-[#181D24] border border-white/[0.1] rounded px-2 py-1 text-xs text-white font-mono"
          >
            {(Object.keys(ASPECT_RATIOS) as AspectRatioId[]).map((r) => (
              <option key={r} value={r}>{r}</option>
            ))}
          </select>

          <select
            value={settings.previewQuality}
            onChange={(e) => onUpdateSettings({ ...settings, previewQuality: Number(e.target.value) as 1 | 0.5 | 0.25 })}
            title="Preview render quality"
            className="hidden sm:block bg-[#181D24] border border-white/[0.1] rounded px-2 py-1 text-xs text-neutral-300"
          >
            <option value={1}>Full</option>
            <option value={0.5}>1/2</option>
            <option value={0.25}>1/4</option>
          </select>

          <button
            onClick={handleUndo}
            disabled={historyIdx === 0}
            title="Undo (Ctrl+Z)"
            className="p-1.5 rounded text-neutral-300 hover:text-white hover:bg-white/[0.07] disabled:opacity-35"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            onClick={handleRedo}
            disabled={historyIdx >= history.length - 1}
            title="Redo (Ctrl+Shift+Z)"
            className="p-1.5 rounded text-neutral-300 hover:text-white hover:bg-white/[0.07] disabled:opacity-35"
          >
            <Redo2 className="w-4 h-4" />
          </button>
          <button
            onClick={() => exportProjectFile(project)}
            title="Export .ccp.json project backup"
            className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-neutral-300 hover:text-white bg-[#181D24] hover:bg-[#202731] border border-white/[0.1] rounded-md"
          >
            <Save className="w-3.5 h-3.5" />
            Save File
          </button>
          <button
            onClick={() => {
              setIsPlaying(false);
              setExportOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[#0B0D10] bg-amber-400 hover:bg-amber-300 rounded-md transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export
          </button>
        </div>
      </header>

      {/* Main 3-Pane Studio */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        <AssetDrawer
          activeTab={drawerTab}
          onTabChange={setDrawerTab}
          project={project}
          selectedClip={selectedClip}
          customFonts={customFonts}
          userTemplates={userTemplates}
          aiConfigured={aiConfigured}
          onUploadMedia={handleUploadMedia}
          onAddMediaToTimeline={handleAddMediaToTimeline}
          onAddTextPreset={handleAddTextPreset}
          onImportFont={handleImportFont}
          onApplyFilter={(filterId) => {
            if (!selectedClip) {
              notify("Select a video or image clip first.", true);
              return;
            }
            updateClip(selectedClip.id, { color: { ...selectedClip.color, filterId } }, true);
          }}
          onApplyCustomLut={(lutName, lutTint, lutContrast) => {
            if (!selectedClip) {
              notify("Select a video or image clip first.", true);
              return;
            }
            updateClip(selectedClip.id, { color: { ...selectedClip.color, lutName, lutTint, lutContrast } }, true);
          }}
          onAddEffect={(effectId) => {
            if (!selectedClip) {
              notify("Select a clip on the timeline first.", true);
              return;
            }
            if (selectedClip.effects.some((e) => e.id === effectId)) return;
            const meta = EFFECT_PRESETS.find((e) => e.id === effectId);
            updateClip(
              selectedClip.id,
              { effects: [...selectedClip.effects, { id: effectId, intensity: meta?.defaultIntensity || 50 }] },
              true
            );
            notify(`Added ${meta?.name || effectId} effect.`);
          }}
          onApplyTransition={(transitionIn, dur) => {
            if (!selectedClip) {
              notify("Select a clip first to apply a transition.", true);
              return;
            }
            updateClip(selectedClip.id, { transitionIn, transitionInDuration: dur }, true);
          }}
          onAddEmojiSticker={(emoji) => {
            commitProject((prev) => {
              const { project: pT, trackId } = ensureTrack(prev, "overlay");
              const clip = makeDefaultClip({
                trackId,
                type: "sticker",
                name: `Sticker ${emoji}`,
                emoji,
                start: Number(currentTime.toFixed(2)),
                duration: 3,
              });
              setSelectedClipIds([clip.id]);
              return { ...pT, clips: [...pT.clips, clip] };
            }, true);
          }}
          onAddShape={(kind) => {
            commitProject((prev) => {
              const { project: pT, trackId } = ensureTrack(prev, "overlay");
              const clip = makeDefaultClip({
                trackId,
                type: "shape",
                name: `Shape (${kind})`,
                shape: {
                  kind,
                  fill: kind === "frame" ? "transparent" : "rgba(245, 158, 11, 0.85)",
                  stroke: "#FFFFFF",
                  strokeWidth: kind === "frame" ? 12 : 4,
                },
                start: Number(currentTime.toFixed(2)),
                duration: 3,
              });
              setSelectedClipIds([clip.id]);
              return { ...pT, clips: [...pT.clips, clip] };
            }, true);
          }}
          onImportPngOverlay={(file) => {
            const dt = new DataTransfer();
            dt.items.add(file);
            handleUploadMedia(dt.files);
          }}
          onAddBuiltInSfx={handleAddBuiltInSfx}
          onSaveVoiceoverBlob={handleSaveVoiceoverBlob}
          onApplyTemplate={(tpl) => {
            const next = instantiateTemplate(tpl, project.name);
            commitProject(next, true);
            setSelectedClipIds(next.clips[0] ? [next.clips[0].id] : []);
            setCurrentTime(0);
            notify(`Applied template "${tpl.name}".`);
          }}
          onSaveCurrentAsTemplate={async (name, category) => {
            const { id: _id, name: _n, createdAt: _c, updatedAt: _u, ...snap } = project;
            void _id; void _n; void _c; void _u;
            const tpl: UserTemplate = {
              id: uid("utpl"),
              name,
              category,
              aspectRatio: project.aspectRatio,
              thumbnail: project.thumbnail || STOCK_MEDIA[0].url || "",
              description: "Custom user-created template.",
              projectSnapshot: structuredClone(snap),
            };
            await saveUserTemplate(tpl);
            onTemplatesChange([tpl, ...userTemplates]);
            notify(`Saved template "${name}".`);
          }}
          onAiTranscribeAudio={handleAiTranscribe}
          onAiTranslateCaptions={handleAiTranslate}
          onAiGenerateTts={handleAiTts}
          onAiGenerateScript={handleAiScript}
          onAiApplyEditPlan={handleAiEditPlan}
          notify={notify}
        />

        <PreviewMonitor
          project={project}
          currentTime={currentTime}
          duration={duration}
          isPlaying={isPlaying}
          isMuted={isMuted}
          loop={loop}
          previewQuality={settings.previewQuality}
          showSafeZones={settings.showSafeZones}
          mediaCache={mediaCacheRef.current}
          onTogglePlay={() => setIsPlaying((v) => !v)}
          onSeek={handleSeek}
          onToggleMute={() => setIsMuted((v) => !v)}
          onToggleLoop={() => setLoop((v) => !v)}
          onToggleSafeZones={() => onUpdateSettings({ ...settings, showSafeZones: !settings.showSafeZones })}
          onFreezeFrame={handleFreezeFrame}
        />

        <InspectorPanel
          project={project}
          selectedClip={selectedClip}
          currentTime={currentTime}
          customFonts={customFonts}
          onUpdateClip={updateClip}
          onUpdateProject={(patch) => commitProject((p) => ({ ...p, ...patch }), true)}
          onGenerateTtsFromText={(text, lang) => {
            handleAiTts(text, "Kore", "Clear, natural caption narrator", lang).catch((err) =>
              notify(err instanceof Error ? err.message : "TTS failed.", true)
            );
          }}
          onDetectBeats={handleDetectBeats}
        />
      </div>

      {/* Multi-Track Timeline */}
      <TimelinePanel
        project={project}
        currentTime={currentTime}
        duration={duration}
        selectedClipIds={selectedClipIds}
        snapEnabled={settings.snapEnabled}
        onSeek={handleSeek}
        onSelectClips={setSelectedClipIds}
        onToggleSnap={() => onUpdateSettings({ ...settings, snapEnabled: !settings.snapEnabled })}
        onSplit={handleSplit}
        onDuplicate={handleDuplicate}
        onDelete={handleDelete}
        onMerge={handleMerge}
        onDetachAudio={handleDetachAudio}
        onGroupToggle={handleGroupToggle}
        onUpdateClip={updateClip}
        onMoveClip={moveClip}
        onToggleTrackProp={(trackId, prop) =>
          commitProject(
            (p) => ({
              ...p,
              tracks: p.tracks.map((t) => (t.id === trackId ? { ...t, [prop]: !t[prop] } : t)),
            }),
            true
          )
        }
        onAddTrack={(type) =>
          commitProject(
            (p) => ({
              ...p,
              tracks: [
                ...p.tracks,
                {
                  id: uid(`track_${type}`),
                  type,
                  name: `${type[0].toUpperCase()}${type.slice(1)} ${p.tracks.filter((t) => t.type === type).length + 1}`,
                  muted: false,
                  hidden: false,
                  locked: false,
                },
              ],
            }),
            true
          )
        }
      />

      {/* Export Modal */}
      {exportOpen && (
        <ExportModal
          project={project}
          mediaCache={mediaCacheRef.current}
          onClose={() => setExportOpen(false)}
        />
      )}

      {/* Subtle Toast Notification */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-[284px] left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-lg text-xs font-medium shadow-xl border ${
            toast.isError
              ? "bg-rose-950/95 border-rose-500/50 text-rose-100"
              : "bg-[#181D24]/95 border-amber-400/40 text-white"
          }`}
        >
          {toast.msg}
        </div>
      )}
    </div>
  );
}
