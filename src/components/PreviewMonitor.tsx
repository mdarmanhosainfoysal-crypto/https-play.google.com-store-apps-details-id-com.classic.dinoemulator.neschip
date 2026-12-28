import React, { useEffect, useRef } from "react";
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Grid,
  Maximize2,
  Pause,
  Play,
  Repeat,
  SkipBack,
  Snowflake,
  Volume2,
  VolumeX,
} from "lucide-react";
import { Project } from "../types/editor";
import { ASPECT_RATIOS } from "../lib/presets";
import { formatTimecode, MediaCache, renderFrameToCanvas } from "../lib/renderer";

interface PreviewMonitorProps {
  project: Project;
  currentTime: number;
  duration: number;
  isPlaying: boolean;
  isMuted: boolean;
  loop: boolean;
  previewQuality: 1 | 0.5 | 0.25;
  showSafeZones: boolean;
  mediaCache: MediaCache;
  onTogglePlay: () => void;
  onSeek: (t: number) => void;
  onToggleMute: () => void;
  onToggleLoop: () => void;
  onToggleSafeZones: () => void;
  onFreezeFrame: (dataUrl: string) => void;
}

export function PreviewMonitor({
  project,
  currentTime,
  duration,
  isPlaying,
  isMuted,
  loop,
  previewQuality,
  showSafeZones,
  mediaCache,
  onTogglePlay,
  onSeek,
  onToggleMute,
  onToggleLoop,
  onToggleSafeZones,
  onFreezeFrame,
}: PreviewMonitorProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const dims = ASPECT_RATIOS[project.aspectRatio];
  const renderW = Math.max(320, Math.round(dims.width * previewQuality));
  const renderH = Math.max(180, Math.round(dims.height * previewQuality));

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (canvas.width !== renderW || canvas.height !== renderH) {
      canvas.width = renderW;
      canvas.height = renderH;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    renderFrameToCanvas(ctx, project, currentTime, renderW, renderH, mediaCache, showSafeZones);
  }, [project, currentTime, renderW, renderH, mediaCache, showSafeZones]);

  const handleFullscreen = () => {
    const el = containerRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      el.requestFullscreen?.().catch(() => {});
    }
  };

  const handleSnapshot = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const url = canvas.toDataURL("image/png");
    const a = document.createElement("a");
    a.href = url;
    a.download = `${project.name.replace(/[^a-z0-9-_]+/gi, "_")}_${Math.round(currentTime * 100)}.png`;
    a.click();
  };

  const handleFreeze = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // Render cleanly without safe-zone guides for freeze frame capture
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    renderFrameToCanvas(ctx, project, currentTime, renderW, renderH, mediaCache, false);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.92);
    onFreezeFrame(dataUrl);
    if (showSafeZones) {
      renderFrameToCanvas(ctx, project, currentTime, renderW, renderH, mediaCache, true);
    }
  };

  const stepFrame = (dir: -1 | 1) => {
    const delta = 1 / project.fps;
    onSeek(Math.max(0, Math.min(duration, currentTime + dir * delta)));
  };

  return (
    <div ref={containerRef} className="flex-1 min-h-0 flex flex-col bg-[#080A0D] select-none">
      {/* Canvas viewport */}
      <div className="flex-1 min-h-0 flex items-center justify-center p-3 lg:p-5 overflow-hidden relative">
        <div
          className="relative shadow-2xl shadow-black/70 border border-white/[0.08] bg-black max-h-full max-w-full flex items-center justify-center"
          style={{ aspectRatio: `${dims.width} / ${dims.height}` }}
        >
          <canvas
            ref={canvasRef}
            onClick={onTogglePlay}
            className="w-full h-full object-contain cursor-pointer block"
          />
          {project.clips.length === 0 && (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center p-6 bg-black/40">
              <p className="text-sm font-medium text-neutral-200">Empty Canvas</p>
              <p className="text-xs text-neutral-400 mt-1 max-w-xs">
                Upload a video, image, or audio file from Media — or click any stock frame or template to start editing.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Transport bar */}
      <div className="h-11 shrink-0 px-4 bg-[#0E1116] border-t border-white/[0.07] flex items-center justify-between gap-4">
        <div className="flex items-center gap-2 text-xs font-mono tabular-nums min-w-[140px]">
          <span className="text-amber-400 font-semibold">{formatTimecode(currentTime, project.fps)}</span>
          <span className="text-neutral-600">/</span>
          <span className="text-neutral-400">{formatTimecode(duration, project.fps)}</span>
        </div>

        <div className="flex items-center gap-1">
          <button
            onClick={() => onSeek(0)}
            title="Go to start"
            className="p-1.5 rounded text-neutral-400 hover:text-white hover:bg-white/[0.06]"
          >
            <SkipBack className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => stepFrame(-1)}
            title="Previous frame"
            className="p-1.5 rounded text-neutral-400 hover:text-white hover:bg-white/[0.06]"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            onClick={onTogglePlay}
            title={isPlaying ? "Pause (Space)" : "Play (Space)"}
            className="mx-1 w-8 h-8 rounded-full bg-amber-400 hover:bg-amber-300 text-[#0B0D10] flex items-center justify-center transition-colors"
          >
            {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
          </button>
          <button
            onClick={() => stepFrame(1)}
            title="Next frame"
            className="p-1.5 rounded text-neutral-400 hover:text-white hover:bg-white/[0.06]"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <button
            onClick={onToggleLoop}
            title="Toggle loop"
            className={`p-1.5 rounded transition-colors ${
              loop ? "text-amber-400 bg-amber-400/10" : "text-neutral-400 hover:text-white hover:bg-white/[0.06]"
            }`}
          >
            <Repeat className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-1 min-w-[140px] justify-end">
          <button
            onClick={handleFreeze}
            title="Freeze frame (insert still clip at playhead)"
            className="p-1.5 rounded text-neutral-400 hover:text-white hover:bg-white/[0.06]"
          >
            <Snowflake className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={handleSnapshot}
            title="Download PNG frame snapshot"
            className="p-1.5 rounded text-neutral-400 hover:text-white hover:bg-white/[0.06]"
          >
            <Camera className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onToggleSafeZones}
            title="Toggle safe zones & rule-of-thirds grid"
            className={`p-1.5 rounded transition-colors ${
              showSafeZones ? "text-amber-400 bg-amber-400/10" : "text-neutral-400 hover:text-white hover:bg-white/[0.06]"
            }`}
          >
            <Grid className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onToggleMute}
            title={isMuted ? "Unmute" : "Mute"}
            className="p-1.5 rounded text-neutral-400 hover:text-white hover:bg-white/[0.06]"
          >
            {isMuted ? <VolumeX className="w-3.5 h-3.5 text-rose-400" /> : <Volume2 className="w-3.5 h-3.5" />}
          </button>
          <button
            onClick={handleFullscreen}
            title="Full-screen preview"
            className="p-1.5 rounded text-neutral-400 hover:text-white hover:bg-white/[0.06]"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
