import React, { useMemo, useRef, useState } from "react";
import {
  Copy,
  Eye,
  EyeOff,
  Film,
  Layers,
  Link2,
  Lock,
  Magnet,
  Merge,
  Music,
  Plus,
  Scissors,
  Trash2,
  Type,
  Unlock,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
  Unlink,
} from "lucide-react";
import { Clip, Project, Track, TrackType } from "../types/editor";

interface TimelinePanelProps {
  project: Project;
  currentTime: number;
  duration: number;
  selectedClipIds: string[];
  snapEnabled: boolean;
  onSeek: (time: number) => void;
  onSelectClips: (ids: string[]) => void;
  onToggleSnap: () => void;
  onSplit: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onMerge: () => void;
  onDetachAudio: () => void;
  onGroupToggle: () => void;
  onUpdateClip: (id: string, patch: Partial<Clip>, commitHistory?: boolean) => void;
  onMoveClip: (id: string, newStart: number, newTrackId?: string, commitHistory?: boolean) => void;
  onToggleTrackProp: (trackId: string, prop: "muted" | "hidden" | "locked") => void;
  onAddTrack: (type: TrackType) => void;
}

const TRACK_COLORS: Record<TrackType, { bg: string; border: string; label: string }> = {
  video: { bg: "bg-[#1F3A52]", border: "border-[#3B6D9A]", label: "text-sky-200" },
  overlay: { bg: "bg-[#2C2C4D]", border: "border-[#56568F]", label: "text-indigo-200" },
  text: { bg: "bg-[#4A3516]", border: "border-[#B47D2B]", label: "text-amber-100" },
  audio: { bg: "bg-[#194036]", border: "border-[#2D7A66]", label: "text-emerald-200" },
};

function trackIcon(type: TrackType) {
  if (type === "video") return <Film className="w-3.5 h-3.5 text-sky-400" />;
  if (type === "overlay") return <Layers className="w-3.5 h-3.5 text-indigo-400" />;
  if (type === "text") return <Type className="w-3.5 h-3.5 text-amber-400" />;
  return <Music className="w-3.5 h-3.5 text-emerald-400" />;
}

export function TimelinePanel({
  project,
  currentTime,
  duration,
  selectedClipIds,
  snapEnabled,
  onSeek,
  onSelectClips,
  onToggleSnap,
  onSplit,
  onDuplicate,
  onDelete,
  onMerge,
  onDetachAudio,
  onGroupToggle,
  onUpdateClip,
  onMoveClip,
  onToggleTrackProp,
  onAddTrack,
}: TimelinePanelProps) {
  const [pxPerSec, setPxPerSec] = useState(72);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const dragState = useRef<{
    mode: "scrub" | "move" | "trim-left" | "trim-right";
    clipId?: string;
    startX: number;
    origStart: number;
    origDuration: number;
    origOffset: number;
    trackId?: string;
  } | null>(null);

  const timelineSpan = Math.max(duration + 6, 20);
  const totalWidth = Math.max(900, Math.round(timelineSpan * pxPerSec));

  const rulerTicks = useMemo(() => {
    const step = pxPerSec >= 100 ? 1 : pxPerSec >= 55 ? 2 : 5;
    const ticks: number[] = [];
    for (let t = 0; t <= timelineSpan; t += step) ticks.push(t);
    return ticks;
  }, [timelineSpan, pxPerSec]);

  const snapTime = (candidate: number, excludeClipId?: string): number => {
    if (!snapEnabled) return Math.max(0, candidate);
    const threshold = 8 / pxPerSec;
    const points: number[] = [0, currentTime, ...project.beatMarkers];
    for (const c of project.clips) {
      if (c.id === excludeClipId) continue;
      points.push(c.start, c.start + c.duration);
    }
    let best = candidate;
    let bestDist = threshold;
    for (const p of points) {
      const d = Math.abs(candidate - p);
      if (d < bestDist) {
        bestDist = d;
        best = p;
      }
    }
    return Math.max(0, Number(best.toFixed(3)));
  };

  const timeFromClientX = (clientX: number): number => {
    const scroller = scrollRef.current;
    if (!scroller) return 0;
    const rect = scroller.getBoundingClientRect();
    const x = clientX - rect.left + scroller.scrollLeft;
    return Math.max(0, x / pxPerSec);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const st = dragState.current;
    if (!st) return;

    if (st.mode === "scrub") {
      onSeek(Math.min(timelineSpan, timeFromClientX(e.clientX)));
      return;
    }

    if (!st.clipId) return;
    const deltaSec = (e.clientX - st.startX) / pxPerSec;

    if (st.mode === "move") {
      const target = snapTime(st.origStart + deltaSec, st.clipId);
      onMoveClip(st.clipId, target, undefined, false);
    } else if (st.mode === "trim-left") {
      const rawStart = Math.max(0, Math.min(st.origStart + st.origDuration - 0.25, st.origStart + deltaSec));
      const newStart = snapTime(rawStart, st.clipId);
      const actualDelta = newStart - st.origStart;
      const newDuration = Math.max(0.25, st.origDuration - actualDelta);
      onUpdateClip(
        st.clipId,
        {
          start: Number(newStart.toFixed(3)),
          duration: Number(newDuration.toFixed(3)),
          sourceOffset: Math.max(0, Number((st.origOffset + actualDelta).toFixed(3))),
        },
        false
      );
    } else if (st.mode === "trim-right") {
      const rawEnd = Math.max(st.origStart + 0.25, st.origStart + st.origDuration + deltaSec);
      const snappedEnd = snapTime(rawEnd, st.clipId);
      onUpdateClip(st.clipId, { duration: Math.max(0.25, Number((snappedEnd - st.origStart).toFixed(3))) }, false);
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    const st = dragState.current;
    if (st && st.clipId && st.mode !== "scrub") {
      // Commit final state cleanly
      if (st.mode === "move") {
        const deltaSec = (e.clientX - st.startX) / pxPerSec;
        onMoveClip(st.clipId, snapTime(st.origStart + deltaSec, st.clipId), undefined, true);
      } else {
        const clip = project.clips.find((c) => c.id === st.clipId);
        if (clip) onUpdateClip(st.clipId, { start: clip.start, duration: clip.duration, sourceOffset: clip.sourceOffset }, true);
      }
    }
    dragState.current = null;
    (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
  };

  const selectedClip = project.clips.find((c) => c.id === selectedClipIds[0]);
  const hasGroup = selectedClip && selectedClip.groupId;

  return (
    <section
      className="h-[250px] lg:h-[272px] shrink-0 bg-[#0D1014] border-t border-white/[0.08] flex flex-col select-none"
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
    >
      {/* Timeline Action Toolbar */}
      <div className="h-10 shrink-0 px-3 bg-[#11151B] border-b border-white/[0.07] flex items-center justify-between gap-2 overflow-x-auto">
        <div className="flex items-center gap-1 shrink-0">
          <button
            onClick={onSplit}
            title="Split clip at playhead (S)"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-neutral-200 hover:text-white hover:bg-white/[0.07] rounded whitespace-nowrap"
          >
            <Scissors className="w-3.5 h-3.5" />
            Split
          </button>
          <button
            onClick={onMerge}
            disabled={!selectedClip}
            title="Merge selected clip with the next clip on the same track"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-neutral-200 hover:text-white hover:bg-white/[0.07] disabled:opacity-40 rounded whitespace-nowrap"
          >
            <Merge className="w-3.5 h-3.5" />
            Merge
          </button>
          <button
            onClick={onDuplicate}
            disabled={!selectedClip}
            title="Duplicate clip"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-neutral-200 hover:text-white hover:bg-white/[0.07] disabled:opacity-40 rounded whitespace-nowrap"
          >
            <Copy className="w-3.5 h-3.5" />
            Duplicate
          </button>
          <button
            onClick={onDetachAudio}
            disabled={!selectedClip || selectedClip.type !== "video"}
            title="Extract audio from selected video clip"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-neutral-200 hover:text-white hover:bg-white/[0.07] disabled:opacity-40 rounded whitespace-nowrap"
          >
            <Music className="w-3.5 h-3.5" />
            Extract Audio
          </button>
          <button
            onClick={onGroupToggle}
            disabled={selectedClipIds.length < 2 && !hasGroup}
            title={hasGroup ? "Ungroup clips" : "Group selected clips (Shift+Click)"}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-neutral-200 hover:text-white hover:bg-white/[0.07] disabled:opacity-40 rounded whitespace-nowrap"
          >
            {hasGroup ? <Unlink className="w-3.5 h-3.5" /> : <Link2 className="w-3.5 h-3.5" />}
            {hasGroup ? "Ungroup" : "Group"}
          </button>
          <button
            onClick={onDelete}
            disabled={selectedClipIds.length === 0}
            title="Delete selected clip (Del)"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 disabled:opacity-40 rounded whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Delete
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={onToggleSnap}
            title="Toggle magnetic snapping"
            className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
              snapEnabled ? "bg-amber-400/15 text-amber-300" : "text-neutral-400 hover:text-white"
            }`}
          >
            <Magnet className="w-3.5 h-3.5" />
            Snap
          </button>

          <div className="relative">
            <button
              onClick={() => setAddMenuOpen((v) => !v)}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-neutral-200 bg-[#181D24] hover:bg-[#202731] border border-white/[0.1] rounded whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Track
            </button>
            {addMenuOpen && (
              <div className="absolute right-0 bottom-full mb-1 w-36 rounded-lg bg-[#181D24] border border-white/[0.12] shadow-xl py-1 z-40">
                {(["video", "overlay", "text", "audio"] as TrackType[]).map((t) => (
                  <button
                    key={t}
                    onClick={() => {
                      onAddTrack(t);
                      setAddMenuOpen(false);
                    }}
                    className="w-full px-3 py-1.5 text-left text-xs text-neutral-200 hover:bg-white/[0.08] flex items-center gap-2 capitalize"
                  >
                    {trackIcon(t)}
                    {t} Track
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center gap-1 pl-2 border-l border-white/[0.08]">
            <button
              onClick={() => setPxPerSec((v) => Math.max(20, v - 16))}
              title="Zoom out timeline"
              className="p-1 text-neutral-400 hover:text-white"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <input
              type="range"
              min={20}
              max={180}
              value={pxPerSec}
              onChange={(e) => setPxPerSec(Number(e.target.value))}
              className="w-20 h-1 cursor-pointer"
              aria-label="Timeline zoom"
            />
            <button
              onClick={() => setPxPerSec((v) => Math.min(180, v + 16))}
              title="Zoom in timeline"
              className="p-1 text-neutral-400 hover:text-white"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Main Split: Fixed Track Headers + Scrollable Lanes */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Track headers */}
        <div className="w-40 lg:w-44 shrink-0 bg-[#11151B] border-r border-white/[0.08] flex flex-col">
          <div className="h-7 shrink-0 border-b border-white/[0.07] px-3 flex items-center text-[11px] font-mono text-neutral-500">
            Tracks
          </div>
          <div className="flex-1 overflow-y-hidden">
            {project.tracks.map((track: Track) => (
              <div
                key={track.id}
                className="h-11 px-2.5 border-b border-white/[0.05] flex items-center justify-between gap-1"
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  {trackIcon(track.type)}
                  <span className="text-xs text-neutral-300 truncate">{track.name}</span>
                </div>
                <div className="flex items-center shrink-0">
                  {track.type !== "audio" ? (
                    <button
                      onClick={() => onToggleTrackProp(track.id, "hidden")}
                      title={track.hidden ? "Show track" : "Hide track"}
                      className="p-1 text-neutral-500 hover:text-white"
                    >
                      {track.hidden ? <EyeOff className="w-3 h-3 text-rose-400" /> : <Eye className="w-3 h-3" />}
                    </button>
                  ) : (
                    <button
                      onClick={() => onToggleTrackProp(track.id, "muted")}
                      title={track.muted ? "Unmute track" : "Mute track"}
                      className="p-1 text-neutral-500 hover:text-white"
                    >
                      {track.muted ? <VolumeX className="w-3 h-3 text-rose-400" /> : <Volume2 className="w-3 h-3" />}
                    </button>
                  )}
                  <button
                    onClick={() => onToggleTrackProp(track.id, "locked")}
                    title={track.locked ? "Unlock track" : "Lock track"}
                    className="p-1 text-neutral-500 hover:text-white"
                  >
                    {track.locked ? <Lock className="w-3 h-3 text-amber-400" /> : <Unlock className="w-3 h-3" />}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Scrollable Ruler + Tracks */}
        <div ref={scrollRef} className="flex-1 min-w-0 overflow-x-auto overflow-y-auto relative">
          <div style={{ width: totalWidth }} className="min-h-full relative">
            {/* Time Ruler */}
            <div
              className="sticky top-0 z-20 h-7 bg-[#0E1116] border-b border-white/[0.08] cursor-ew-resize"
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture?.(e.pointerId);
                dragState.current = {
                  mode: "scrub",
                  startX: e.clientX,
                  origStart: 0,
                  origDuration: 0,
                  origOffset: 0,
                };
                onSeek(Math.min(timelineSpan, timeFromClientX(e.clientX)));
              }}
            >
              {rulerTicks.map((t) => (
                <div
                  key={t}
                  style={{ left: t * pxPerSec }}
                  className="absolute top-0 bottom-0 border-l border-white/[0.12] pl-1 text-[10px] font-mono tabular-nums text-neutral-500 pointer-events-none"
                >
                  {Math.floor(t / 60)}:{String(t % 60).padStart(2, "0")}
                </div>
              ))}
              {/* Beat Markers */}
              {project.beatMarkers.map((bt, idx) => (
                <div
                  key={`${bt}-${idx}`}
                  style={{ left: bt * pxPerSec }}
                  title={`Beat marker at ${bt.toFixed(2)}s`}
                  className="absolute bottom-0 w-1.5 h-2 -ml-[3px] bg-amber-400/90 rounded-t-sm pointer-events-none"
                />
              ))}
            </div>

            {/* Track Lanes */}
            {project.tracks.map((track) => {
              const clips = project.clips.filter((c) => c.trackId === track.id);
              const palette = TRACK_COLORS[track.type];
              return (
                <div
                  key={track.id}
                  onClick={(e) => {
                    if (e.target === e.currentTarget) {
                      onSelectClips([]);
                      onSeek(Math.min(timelineSpan, timeFromClientX(e.clientX)));
                    }
                  }}
                  className={`h-11 relative border-b border-white/[0.05] ${
                    track.hidden ? "opacity-40" : ""
                  }`}
                >
                  {clips.map((clip) => {
                    const isSelected = selectedClipIds.includes(clip.id);
                    const widthPx = Math.max(24, clip.duration * pxPerSec);
                    return (
                      <div
                        key={clip.id}
                        style={{ left: clip.start * pxPerSec, width: widthPx }}
                        onPointerDown={(e) => {
                          if (track.locked) return;
                          e.stopPropagation();
                          if (e.shiftKey) {
                            onSelectClips(
                              selectedClipIds.includes(clip.id)
                                ? selectedClipIds.filter((i) => i !== clip.id)
                                : [...selectedClipIds, clip.id]
                            );
                          } else {
                            onSelectClips([clip.id]);
                          }
                          e.currentTarget.setPointerCapture?.(e.pointerId);
                          dragState.current = {
                            mode: "move",
                            clipId: clip.id,
                            startX: e.clientX,
                            origStart: clip.start,
                            origDuration: clip.duration,
                            origOffset: clip.sourceOffset,
                            trackId: track.id,
                          };
                        }}
                        className={`group absolute top-1 bottom-1 rounded-md border overflow-hidden cursor-grab active:cursor-grabbing flex items-center ${palette.bg} ${
                          isSelected ? "border-amber-400 ring-1 ring-amber-400/70 z-10" : palette.border
                        }`}
                      >
                        {/* Left Trim Handle */}
                        {!track.locked && (
                          <div
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              onSelectClips([clip.id]);
                              dragState.current = {
                                mode: "trim-left",
                                clipId: clip.id,
                                startX: e.clientX,
                                origStart: clip.start,
                                origDuration: clip.duration,
                                origOffset: clip.sourceOffset,
                              };
                            }}
                            className="w-2 h-full absolute left-0 top-0 cursor-ew-resize bg-white/0 hover:bg-amber-400/80 z-20 transition-colors"
                          />
                        )}

                        {/* Waveform visualization for audio clips */}
                        {clip.waveform && clip.waveform.length > 0 && (
                          <div className="absolute inset-0 flex items-center gap-[1px] px-1 opacity-55 pointer-events-none">
                            {clip.waveform.map((amp, idx) => (
                              <span
                                key={idx}
                                className="flex-1 bg-emerald-300 rounded-full min-w-[1px]"
                                style={{ height: `${Math.max(10, Math.round(amp * 82))}%` }}
                              />
                            ))}
                          </div>
                        )}

                        {/* Label */}
                        <span className={`relative z-10 px-2.5 text-[11px] font-medium truncate ${palette.label}`}>
                          {clip.type === "text" ? clip.text?.content || clip.name : clip.name}
                          {clip.speed !== 1 ? ` · ${clip.speed}x` : ""}
                        </span>

                        {/* Transition markers */}
                        {clip.transitionIn !== "none" && (
                          <span
                            title={`In: ${clip.transitionIn}`}
                            className="w-2 h-2 rotate-45 bg-sky-300/90 absolute left-1.5 top-1 pointer-events-none"
                          />
                        )}

                        {/* Keyframe diamonds */}
                        {clip.keyframes.map((kf) => (
                          <span
                            key={kf.id}
                            style={{ left: `${Math.min(96, Math.max(4, (kf.time / Math.max(0.1, clip.duration)) * 100))}%` }}
                            title={`Keyframe @ ${kf.time.toFixed(2)}s`}
                            className="absolute bottom-1 w-2 h-2 -ml-1 rotate-45 bg-amber-400 border border-[#0B0D10] pointer-events-none z-10"
                          />
                        ))}

                        {/* Right Trim Handle */}
                        {!track.locked && (
                          <div
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              onSelectClips([clip.id]);
                              dragState.current = {
                                mode: "trim-right",
                                clipId: clip.id,
                                startX: e.clientX,
                                origStart: clip.start,
                                origDuration: clip.duration,
                                origOffset: clip.sourceOffset,
                              };
                            }}
                            className="w-2 h-full absolute right-0 top-0 cursor-ew-resize bg-white/0 hover:bg-amber-400/80 z-20 transition-colors"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })}

            {/* Playhead Needle */}
            <div
              style={{ left: currentTime * pxPerSec }}
              className="absolute top-0 bottom-0 w-[2px] bg-amber-400 pointer-events-none z-30"
            >
              <div className="w-3 h-3 bg-amber-400 -ml-[5px] rounded-b-sm shadow" />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
