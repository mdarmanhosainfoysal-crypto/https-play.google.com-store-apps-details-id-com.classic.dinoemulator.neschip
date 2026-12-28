import React, { useMemo, useRef, useState } from "react";
import { Download, Loader2, X, CheckCircle2, Film } from "lucide-react";
import { ExportOptions, Project } from "../types/editor";
import { ASPECT_RATIOS } from "../lib/presets";
import { getProjectDuration, MediaCache, renderFrameToCanvas } from "../lib/renderer";
import { encodeAnimatedGif } from "../lib/lutAndGif";

interface ExportModalProps {
  project: Project;
  mediaCache: MediaCache;
  onClose: () => void;
}

const RES_HEIGHT: Record<Exclude<ExportOptions["resolution"], "custom">, number> = {
  "480p": 480,
  "720p": 720,
  "1080p": 1080,
  "2k": 1440,
  "4k": 2160,
};

function pickMimeType(format: ExportOptions["format"], codec: ExportOptions["codec"]): { mime: string; ext: string; note?: string } {
  if (typeof MediaRecorder === "undefined") {
    return { mime: "video/webm", ext: "webm", note: "MediaRecorder unavailable in this browser." };
  }
  const candidates: Array<{ mime: string; ext: string; note?: string }> = [];
  if (format === "mp4" || format === "mov") {
    if (codec === "hevc") {
      candidates.push({ mime: "video/mp4;codecs=hvc1", ext: format });
      candidates.push({ mime: "video/mp4;codecs=hev1", ext: format });
    }
    candidates.push({ mime: "video/mp4;codecs=avc1.42E01E,mp4a.40.2", ext: format });
    candidates.push({ mime: "video/mp4;codecs=avc1", ext: format });
    candidates.push({ mime: "video/mp4", ext: format });
    candidates.push({
      mime: "video/webm;codecs=vp9,opus",
      ext: "webm",
      note: `Browser encoder exports ${format.toUpperCase()} via WebM VP9 fallback for universal playback.`,
    });
    candidates.push({
      mime: "video/webm;codecs=vp8,opus",
      ext: "webm",
      note: `Browser encoder exports ${format.toUpperCase()} via WebM VP8 fallback.`,
    });
  } else {
    if (codec === "h264") candidates.push({ mime: "video/webm;codecs=h264", ext: "webm" });
    candidates.push({ mime: "video/webm;codecs=vp9,opus", ext: "webm" });
    candidates.push({ mime: "video/webm;codecs=vp8,opus", ext: "webm" });
    candidates.push({ mime: "video/webm", ext: "webm" });
  }

  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c.mime)) return c;
  }
  return { mime: "", ext: "webm", note: "Using default browser video container." };
}

export function ExportModal({ project, mediaCache, onClose }: ExportModalProps) {
  const baseDims = ASPECT_RATIOS[project.aspectRatio];
  const [opts, setOpts] = useState<ExportOptions>({
    resolution: "1080p",
    customWidth: baseDims.width,
    customHeight: baseDims.height,
    fps: 30,
    format: "mp4",
    codec: "h264",
    bitrateMbps: 12,
  });

  const [rendering, setRendering] = useState(false);
  const [progress, setProgress] = useState(0);
  const [resultUrl, setResultUrl] = useState<string | null>(null);
  const [resultExt, setResultExt] = useState("mp4");
  const [resultSizeMB, setResultSizeMB] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [encoderNote, setEncoderNote] = useState<string | null>(null);
  const cancelRef = useRef(false);

  const duration = useMemo(() => getProjectDuration(project), [project]);

  const targetDims = useMemo(() => {
    if (opts.resolution === "custom") {
      return {
        width: Math.max(160, Math.min(3840, opts.customWidth)),
        height: Math.max(160, Math.min(3840, opts.customHeight)),
      };
    }
    const shortSide = RES_HEIGHT[opts.resolution];
    const ratio = baseDims.width / baseDims.height;
    if (ratio >= 1) {
      return { width: Math.round((shortSide * ratio) / 2) * 2, height: shortSide };
    }
    return { width: shortSide, height: Math.round((shortSide / ratio) / 2) * 2 };
  }, [opts.resolution, opts.customWidth, opts.customHeight, baseDims]);

  const startExport = async () => {
    setErrorMsg(null);
    setResultUrl(null);
    setEncoderNote(null);
    cancelRef.current = false;
    setRendering(true);
    setProgress(0);

    try {
      const offscreen = document.createElement("canvas");

      if (opts.format === "gif") {
        // Real Animated GIF89a export
        const gifW = Math.min(480, targetDims.width);
        const gifH = Math.max(120, Math.round((gifW * targetDims.height) / targetDims.width));
        offscreen.width = gifW;
        offscreen.height = gifH;
        const ctx = offscreen.getContext("2d", { willReadFrequently: true })!;
        const gifFps = Math.min(12, opts.fps);
        const maxDur = Math.min(duration, 15);
        const totalFrames = Math.max(2, Math.floor(maxDur * gifFps));
        const frames: ImageData[] = [];

        for (let i = 0; i < totalFrames; i++) {
          if (cancelRef.current) {
            setRendering(false);
            return;
          }
          const t = (i / totalFrames) * maxDur;
          renderFrameToCanvas(ctx, project, t, gifW, gifH, mediaCache, false);
          frames.push(ctx.getImageData(0, 0, gifW, gifH));
          setProgress(Math.round(((i + 1) / totalFrames) * 85));
          await new Promise((r) => setTimeout(r, 0));
        }

        const gifBlob = encodeAnimatedGif(frames, 1000 / gifFps);
        setProgress(100);
        setResultExt("gif");
        setResultSizeMB(Number((gifBlob.size / (1024 * 1024)).toFixed(2)));
        setResultUrl(URL.createObjectURL(gifBlob));
        if (duration > 15) setEncoderNote("Animated GIF export capped at first 15 seconds for browser memory safety.");
        setRendering(false);
        return;
      }

      // Real Video export via Canvas captureStream + MediaRecorder
      offscreen.width = targetDims.width;
      offscreen.height = targetDims.height;
      const ctx = offscreen.getContext("2d")!;
      const picked = pickMimeType(opts.format, opts.codec);
      if (picked.note) setEncoderNote(picked.note);

      const stream = offscreen.captureStream(opts.fps);
      const mrOpts: MediaRecorderOptions = {
        videoBitsPerSecond: Math.max(500_000, opts.bitrateMbps * 1_000_000),
      };
      if (picked.mime) mrOpts.mimeType = picked.mime;

      const recorder = new MediaRecorder(stream, mrOpts);
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };

      const donePromise = new Promise<Blob>((resolve) => {
        recorder.onstop = () => {
          resolve(new Blob(chunks, { type: picked.mime || "video/webm" }));
        };
      });

      recorder.start(100);

      // Drive real-time frame rendering across duration
      const startPerf = performance.now();
      const frameInterval = 1000 / opts.fps;
      let t = 0;

      // Sync video elements to start
      mediaCache.videos.forEach((v) => {
        try {
          v.currentTime = 0;
          v.play().catch(() => {});
        } catch {
          // ignore
        }
      });

      while (t < duration) {
        if (cancelRef.current) {
          recorder.stop();
          setRendering(false);
          return;
        }
        renderFrameToCanvas(ctx, project, t, targetDims.width, targetDims.height, mediaCache, false);
        setProgress(Math.min(99, Math.round((t / duration) * 100)));
        const elapsed = performance.now() - startPerf;
        t = elapsed / 1000;
        await new Promise((r) => setTimeout(r, Math.max(8, frameInterval * 0.85)));
      }

      renderFrameToCanvas(ctx, project, duration, targetDims.width, targetDims.height, mediaCache, false);
      recorder.stop();
      mediaCache.videos.forEach((v) => v.pause());

      const blob = await donePromise;
      setProgress(100);
      setResultExt(picked.ext);
      setResultSizeMB(Number((blob.size / (1024 * 1024)).toFixed(2)));
      setResultUrl(URL.createObjectURL(blob));
      setRendering(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Export failed.");
      setRendering(false);
    }
  };

  const handleDownload = () => {
    if (!resultUrl) return;
    const a = document.createElement("a");
    a.href = resultUrl;
    a.download = `${project.name.replace(/[^a-z0-9-_]+/gi, "_") || "capcat_export"}.${resultExt}`;
    a.click();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-xl bg-[#12161B] border border-white/[0.12] shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Film className="w-4 h-4 text-amber-400" />
            <h2 className="text-sm font-semibold text-white">Export Video · Watermark-Free</h2>
          </div>
          <button
            onClick={() => {
              cancelRef.current = true;
              onClose();
            }}
            className="p-1 text-neutral-400 hover:text-white rounded"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {!resultUrl ? (
            <>
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-xs text-neutral-400">Resolution</span>
                  <select
                    disabled={rendering}
                    value={opts.resolution}
                    onChange={(e) => setOpts({ ...opts, resolution: e.target.value as ExportOptions["resolution"] })}
                    className="w-full bg-[#181D24] border border-white/[0.1] rounded-lg px-3 py-2 text-xs text-white"
                  >
                    <option value="480p">480p SD</option>
                    <option value="720p">720p HD</option>
                    <option value="1080p">1080p Full HD</option>
                    <option value="2k">2K QHD</option>
                    <option value="4k">4K UHD</option>
                    <option value="custom">Custom Size</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-xs text-neutral-400">Frame Rate</span>
                  <select
                    disabled={rendering}
                    value={opts.fps}
                    onChange={(e) => setOpts({ ...opts, fps: Number(e.target.value) as 24 | 30 | 60 })}
                    className="w-full bg-[#181D24] border border-white/[0.1] rounded-lg px-3 py-2 text-xs text-white"
                  >
                    <option value={24}>24 FPS (Film)</option>
                    <option value={30}>30 FPS (Standard)</option>
                    <option value={60}>60 FPS (Smooth)</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-xs text-neutral-400">Container Format</span>
                  <select
                    disabled={rendering}
                    value={opts.format}
                    onChange={(e) => setOpts({ ...opts, format: e.target.value as ExportOptions["format"] })}
                    className="w-full bg-[#181D24] border border-white/[0.1] rounded-lg px-3 py-2 text-xs text-white"
                  >
                    <option value="mp4">MP4</option>
                    <option value="webm">WebM</option>
                    <option value="mov">MOV</option>
                    <option value="gif">Animated GIF</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-xs text-neutral-400">Video Codec</span>
                  <select
                    disabled={rendering || opts.format === "gif"}
                    value={opts.codec}
                    onChange={(e) => setOpts({ ...opts, codec: e.target.value as ExportOptions["codec"] })}
                    className="w-full bg-[#181D24] border border-white/[0.1] rounded-lg px-3 py-2 text-xs text-white disabled:opacity-50"
                  >
                    <option value="h264">H.264 / AVC</option>
                    <option value="hevc">H.265 / HEVC</option>
                    <option value="vp9">VP9</option>
                  </select>
                </label>
              </div>

              {opts.resolution === "custom" && (
                <div className="grid grid-cols-2 gap-3">
                  <label className="space-y-1">
                    <span className="text-xs text-neutral-400">Width (px)</span>
                    <input
                      type="number"
                      value={opts.customWidth}
                      onChange={(e) => setOpts({ ...opts, customWidth: Number(e.target.value) })}
                      className="w-full bg-[#181D24] border border-white/[0.1] rounded-lg px-3 py-1.5 text-xs text-white font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-xs text-neutral-400">Height (px)</span>
                    <input
                      type="number"
                      value={opts.customHeight}
                      onChange={(e) => setOpts({ ...opts, customHeight: Number(e.target.value) })}
                      className="w-full bg-[#181D24] border border-white/[0.1] rounded-lg px-3 py-1.5 text-xs text-white font-mono"
                    />
                  </label>
                </div>
              )}

              {opts.format !== "gif" && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-neutral-400">Target Bitrate</span>
                    <span className="font-mono tabular-nums text-neutral-200">{opts.bitrateMbps} Mbps</span>
                  </div>
                  <input
                    type="range"
                    disabled={rendering}
                    min={2}
                    max={40}
                    value={opts.bitrateMbps}
                    onChange={(e) => setOpts({ ...opts, bitrateMbps: Number(e.target.value) })}
                    className="w-full h-1"
                  />
                </div>
              )}

              <div className="p-3 rounded-lg bg-[#0D1014] border border-white/[0.07] text-xs text-neutral-400 flex items-center justify-between">
                <span className="font-mono tabular-nums">
                  {targetDims.width}×{targetDims.height} · {opts.fps} FPS · {duration.toFixed(1)}s
                </span>
                <span className="text-emerald-400 font-medium">No Watermark</span>
              </div>

              {errorMsg && <p className="text-xs text-rose-400">{errorMsg}</p>}
              {encoderNote && <p className="text-[11px] text-amber-300">{encoderNote}</p>}

              {rendering && (
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs text-neutral-300 font-mono tabular-nums">
                    <span className="inline-flex items-center gap-1.5">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />
                      Rendering frames...
                    </span>
                    <span>{progress}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-[#181D24] overflow-hidden">
                    <div
                      className="h-full bg-amber-400 transition-all duration-150"
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  onClick={() => {
                    cancelRef.current = true;
                    onClose();
                  }}
                  className="px-4 py-2 text-xs text-neutral-300 hover:text-white rounded-lg"
                >
                  Cancel
                </button>
                <button
                  disabled={rendering}
                  onClick={startExport}
                  className="px-5 py-2 text-xs font-semibold text-[#0B0D10] bg-amber-400 hover:bg-amber-300 disabled:opacity-50 rounded-lg inline-flex items-center gap-1.5"
                >
                  {rendering ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                  {rendering ? "Exporting..." : `Export ${opts.format.toUpperCase()}`}
                </button>
              </div>
            </>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-emerald-400 text-sm font-semibold">
                <CheckCircle2 className="w-5 h-5" />
                Export complete · {resultSizeMB} MB ({resultExt.toUpperCase()})
              </div>
              {encoderNote && <p className="text-[11px] text-amber-300">{encoderNote}</p>}
              <div className="rounded-lg overflow-hidden bg-black border border-white/[0.08] max-h-[260px] flex items-center justify-center">
                {resultExt === "gif" ? (
                  <img src={resultUrl} alt="Exported GIF preview" className="max-h-[260px] object-contain" />
                ) : (
                  <video src={resultUrl} controls className="max-h-[260px] w-full" />
                )}
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  onClick={() => setResultUrl(null)}
                  className="px-4 py-2 text-xs text-neutral-300 hover:text-white rounded-lg"
                >
                  Export Again
                </button>
                <button
                  onClick={handleDownload}
                  className="px-5 py-2 text-xs font-semibold text-[#0B0D10] bg-amber-400 hover:bg-amber-300 rounded-lg inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download .{resultExt}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
