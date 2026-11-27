import { memo, useEffect, useMemo, useState } from 'react';
import type { Timeline } from '../playback/Timeline';
import { EXPORT_PRESETS, type ExportSettings } from '../models/RenderSettings';
import type { MidiProject } from '../models/MidiProject';
import { formatSeconds } from '../utils/formatting';
import { ffmpegCommand, supportedVideoMimeType, supportsFrameSequence } from '../export/VideoExporter';
import { evenDimensions, supportsMp4 } from '../export/Mp4Exporter';
import { SVG_NOTE_WARNING_THRESHOLD } from '../export/SvgExporter';
import { Field, Section, Slider, Toggle } from './controls';
import { PositionPad } from './PositionPad';
import type { ThumbnailExportSize } from './ThumbnailPanel';

interface Props {
  project: MidiProject;
  /** True when a recording is loaded, so it can be offered as the sound track. */
  hasAudio: boolean;
  /** The session span: the MIDI, plus a recording's intro and tail. The default range. */
  timeline: Timeline;
  exportSettings: ExportSettings;
  onExportSettings: (patch: Partial<ExportSettings>) => void;
  busy: boolean;
  onExportPng: () => void;
  onExportSvg: () => void;
  onExportVideo: () => void;
  onExportMp4: () => void;
  onExportFrames: () => void;
  /** Saves the thumbnail from the Thumbnail tab; absent until it is ready. */
  onExportThumbnail?: (size: ThumbnailExportSize) => void;
  /** Where the Short starts: your choice, or the strongest moment found automatically. */
  shortsStart: number;
  onExportShort: () => void;
  /** Plays the song from the Short's start, to hear the hook. */
  onPreviewShort: () => void;
  /** The playhead, to start the Short where you are. */
  position: number;
  /** Fills the pop-up texts with suggestions timed to the music. */
  onAutoCues: () => void;
  /** Opens the live vertical preview of the Short. */
  onOpenShortPreview: () => void;
  onCancel: () => void;
}

export const ExportPanel = memo(function ExportPanel(props: Props) {
  const { exportSettings: settings, onExportSettings, project } = props;

  const videoSupported = useMemo(() => supportedVideoMimeType() !== null, []);
  const framesSupported = useMemo(() => supportsFrameSequence(), []);
  const mp4Supported = useMemo(() => supportsMp4(), []);
  const evenSize = evenDimensions(settings.width, settings.height);
  const oddSize = evenSize.width !== settings.width || evenSize.height !== settings.height;

  const rangeStart = settings.rangeStart ?? props.timeline.start;
  const rangeEnd = settings.rangeEnd ?? props.timeline.end;
  const rangeDuration = Math.max(rangeEnd - rangeStart, 0);
  const frameCount = Math.ceil(rangeDuration * settings.fps);
  const digits = String(Math.max(frameCount, 1)).length + 1;
  const estimatedMb = (rangeDuration * settings.bitrateMbps) / 8;

  const activePreset = EXPORT_PRESETS.find(
    (preset) => preset.width === settings.width && preset.height === settings.height,
  );

  return (
    <div className="panel">
      <Section title="Resolution">
        <div className="preset-grid">
          {EXPORT_PRESETS.map((preset) => (
            <button
              key={preset.label}
              className={`preset${activePreset?.label === preset.label ? ' active' : ''}`}
              onClick={() => onExportSettings({ width: preset.width, height: preset.height })}
            >
              <span className="preset-name">{preset.label}</span>
              <span className="track-name-sub">
                {preset.width} × {preset.height}
              </span>
            </button>
          ))}
        </div>
        <div className="field-row" style={{ marginTop: 10, gap: 6 }}>
          <input
            className="number-input"
            type="number"
            min={16}
            max={16384}
            value={settings.width}
            onChange={(event) => onExportSettings({ width: Math.round(Number(event.target.value)) })}
          />
          <span style={{ color: 'var(--ui-text-faint)' }}>×</span>
          <input
            className="number-input"
            type="number"
            min={16}
            max={16384}
            value={settings.height}
            onChange={(event) => onExportSettings({ height: Math.round(Number(event.target.value)) })}
          />
        </div>
      </Section>

      <Section title="Framing">
        <div className="segmented" style={{ display: 'flex', marginBottom: 8 }}>
          <button
            className={settings.fitWholeArrangement ? '' : 'on'}
            style={{ flex: 1 }}
            onClick={() => onExportSettings({ fitWholeArrangement: false })}
          >
            Match the view
          </button>
          <button
            className={settings.fitWholeArrangement ? 'on' : ''}
            style={{ flex: 1 }}
            onClick={() => onExportSettings({ fitWholeArrangement: true })}
          >
            Whole song
          </button>
        </div>
        <Toggle
          label="Opaque background"
          checked={settings.opaqueBackground}
          onChange={(opaqueBackground) => onExportSettings({ opaqueBackground })}
        />
      </Section>

      <Section title="Still image">
        <div className="field-row" style={{ gap: 6 }}>
          <button className="btn primary" disabled={props.busy} onClick={props.onExportPng}>
            Export PNG
          </button>
          <button className="btn" disabled={props.busy} onClick={props.onExportSvg}>
            Export SVG
          </button>
        </div>
        {project.totalNotes > SVG_NOTE_WARNING_THRESHOLD && (
          <p className="hint">{project.totalNotes.toLocaleString()} notes — the SVG will be very large.</p>
        )}
      </Section>

      <Section title="Video">
        <Field label="Frame rate">
          <select
            className="select"
            value={settings.fps}
            onChange={(event) => onExportSettings({ fps: Number(event.target.value) })}
          >
            {[24, 25, 30, 50, 60].map((fps) => (
              <option key={fps} value={fps}>
                {fps} fps
              </option>
            ))}
          </select>
        </Field>
        <Field label="Bitrate">
          <select
            className="select"
            value={settings.bitrateMbps}
            onChange={(event) => onExportSettings({ bitrateMbps: Number(event.target.value) })}
          >
            {[8, 16, 24, 40, 60, 90].map((rate) => (
              <option key={rate} value={rate}>
                {rate} Mbps
              </option>
            ))}
          </select>
        </Field>
        <Field label="From">
          <input
            className="number-input"
            type="number"
            min={0}
            step={0.5}
            value={Number(rangeStart.toFixed(2))}
            onChange={(event) =>
              onExportSettings({ rangeStart: Math.max(props.timeline.start, Number(event.target.value)) })
            }
          />
        </Field>
        <Field label="To">
          <input
            className="number-input"
            type="number"
            min={0}
            step={0.5}
            value={Number(rangeEnd.toFixed(2))}
            onChange={(event) => onExportSettings({ rangeEnd: Number(event.target.value) })}
          />
        </Field>
        <div className="field-row" style={{ gap: 6, marginBottom: 8 }}>
          <button
            className="btn"
            onClick={() => onExportSettings({ rangeStart: null, rangeEnd: null })}
          >
            Whole song
          </button>
          <span className="hint" style={{ margin: 0 }}>
            {formatSeconds(rangeDuration)} · {frameCount.toLocaleString()} frames · ~{estimatedMb.toFixed(0)} MB
          </span>
        </div>

        <div className="field-row" style={{ gap: 6, flexWrap: 'wrap' }}>
          <button
            className="btn primary"
            disabled={props.busy || !mp4Supported}
            onClick={props.onExportMp4}
          >
            Export MP4
          </button>
          <button
            className="btn"
            disabled={props.busy || !videoSupported}
            onClick={props.onExportVideo}
          >
            WebM
          </button>
          <button
            className="btn"
            disabled={props.busy || !framesSupported}
            onClick={props.onExportFrames}
          >
            PNG frames
          </button>
        </div>

        {props.hasAudio && (
          <Toggle
            label="Include audio (MP4)"
            checked={settings.includeAudio}
            onChange={(includeAudio) => onExportSettings({ includeAudio })}
          />
        )}

        {oddSize && (
          <p className="hint">MP4 will encode at {evenSize.width} × {evenSize.height}.</p>
        )}
        {(!mp4Supported || !videoSupported || !framesSupported) && (
          <p className="hint">
            Not available in this browser:{' '}
            {[!mp4Supported && 'MP4', !videoSupported && 'WebM', !framesSupported && 'PNG frames']
              .filter(Boolean)
              .join(', ')}
            .
          </p>
        )}
        <p className="hint" style={{ userSelect: 'text' }}>
          <code>{ffmpegCommand('frame', settings.fps, digits)}</code>
        </p>
      </Section>

      <Section title="YouTube Short">
        <Slider
          label="Length"
          min={15}
          max={60}
          step={5}
          value={settings.shortsSeconds ?? 30}
          format={(value) => `${value}s`}
          onChange={(shortsSeconds) => onExportSettings({ shortsSeconds })}
        />
        <Field label="Hook caption">
          <input
            className="text-input"
            value={settings.shortsCaption ?? ''}
            placeholder={`e.g. Wait for it… (empty: ${(project.title || 'song title').slice(0, 24)})`}
            onChange={(event) => onExportSettings({ shortsCaption: event.target.value })}
          />
        </Field>
        <PositionPad
          label="Caption position"
          variant="short"
          width={130}
          aspect={9 / 16}
          align="center"
          x={settings.shortsCaptionX ?? 0.5}
          y={settings.shortsCaptionY ?? 0.3}
          onChange={(shortsCaptionX, shortsCaptionY) => onExportSettings({ shortsCaptionX, shortsCaptionY })}
        />
        <div className="cue-list">
          <label>Pop-up texts</label>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, width: '100%' }}>
            {(settings.shortsCues ?? []).map((cue, i) => {
              const cues = settings.shortsCues ?? [];
              const set = (patch: Partial<{ at: number; text: string }>) =>
                onExportSettings({ shortsCues: cues.map((c, j) => (j === i ? { ...c, ...patch } : c)) });
              return (
                <div key={i} className="field-row" style={{ gap: 4 }}>
                  <input
                    className="text-input"
                    type="number"
                    min={0}
                    max={settings.shortsSeconds ?? 30}
                    step={0.5}
                    style={{ width: 58, flex: 'none' }}
                    title="Seconds into the Short"
                    value={cue.at}
                    onChange={(event) => set({ at: Math.max(0, Number(event.target.value) || 0) })}
                  />
                  <input
                    className="text-input"
                    style={{ flex: 1, minWidth: 0 }}
                    value={cue.text}
                    placeholder="Wait for it…"
                    onChange={(event) => set({ text: event.target.value })}
                  />
                  <button className="mini-btn" style={{ flex: 'none' }} title="Remove" onClick={() => onExportSettings({ shortsCues: cues.filter((_, j) => j !== i) })}>
                    ×
                  </button>
                </div>
              );
            })}
            <div className="field-row" style={{ gap: 6, flexWrap: 'wrap' }}>
              <button
                className="btn"
                onClick={() => {
                  const cues = settings.shortsCues ?? [];
                  const last = cues.length ? Math.max(...cues.map((c) => c.at)) : 0;
                  const at = Math.min(settings.shortsSeconds ?? 30, cues.length ? last + 5 : 3);
                  onExportSettings({ shortsCues: [...cues, { at, text: '' }] });
                }}
              >
                + Add text
              </button>
              <button className="btn" onClick={props.onAutoCues} title="Replaces the list with suggestions timed to the music">
                Auto-fill
              </button>
              {(settings.shortsCues ?? []).length > 0 && (
                <button className="btn" onClick={() => onExportSettings({ shortsCues: [] })}>
                  Clear
                </button>
              )}
            </div>
            {(settings.shortsCues ?? []).length === 0 && (
              <p className="hint" style={{ margin: 0 }}>
                Texts that pop up at moments of the Short. Add your own, or let Auto-fill time them to the music.
              </p>
            )}
          </div>
        </div>
        {(settings.shortsCues ?? []).length > 0 && (
          <Slider
            label="Pop-up height"
            min={0.1}
            max={0.78}
            step={0.01}
            value={settings.shortsCueY ?? 0.58}
            format={(value) => `${Math.round(value * 100)}% down`}
            onChange={(shortsCueY) => onExportSettings({ shortsCueY })}
          />
        )}
        <div className="field-row" style={{ gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          <span className="hint" style={{ margin: 0 }}>Start</span>
          <StartInput
            seconds={props.shortsStart}
            max={Math.max(0, project.durationSeconds - 1)}
            onChange={(shortsStart) => onExportSettings({ shortsStart })}
          />
          {settings.shortsStart == null && (
            <span className="hint" style={{ margin: 0 }}>
              strongest moment
            </span>
          )}
          <button className="btn" disabled={props.busy} onClick={props.onPreviewShort}>
            Hear it
          </button>
          <button className="btn" disabled={props.busy} onClick={() => onExportSettings({ shortsStart: props.position })}>
            Start at playhead
          </button>
          {settings.shortsStart != null && (
            <button className="btn" disabled={props.busy} onClick={() => onExportSettings({ shortsStart: null })}>
              Auto
            </button>
          )}
        </div>
        <div className="field-row" style={{ gap: 6, flexWrap: 'wrap' }}>
          <button className="btn" disabled={props.busy} onClick={props.onOpenShortPreview}>
            Preview Short
          </button>
          <button className="btn primary" disabled={props.busy || !mp4Supported} onClick={props.onExportShort}>
            Export Short (MP4)
          </button>
        </div>
        <p className="hint">
          Vertical 1080×1920 with sound, starting right on the hardest-hitting part of the song. The caption stays on screen
          the whole time, white on a see-through black band; drag it on the pad (the hatched areas are where the Shorts
          buttons and description sit). Pop-up texts appear at the second you set (counted from the Short's start) for about
          2.5 s each; Auto-fill times them to the music, and you can edit, add or remove any of them. No intro or end card, so
          it loops cleanly.
        </p>
      </Section>

      <Section title="Thumbnail">
        {props.onExportThumbnail ? (
          <>
            <div className="field-row" style={{ gap: 6, flexWrap: 'wrap' }}>
              <button className="btn primary" disabled={props.busy} onClick={() => props.onExportThumbnail?.('youtube')}>
                YouTube 1280×720
              </button>
              <button className="btn" disabled={props.busy} onClick={() => props.onExportThumbnail?.('hd')}>
                1920×1080
              </button>
              <button className="btn" disabled={props.busy} onClick={() => props.onExportThumbnail?.('uhd')}>
                4K
              </button>
              <button className="btn" disabled={props.busy} onClick={() => props.onExportThumbnail?.('square')}>
                1000×1000
              </button>
            </div>
            <p className="hint">The design from the Thumbnail tab, with your edits and filter. YouTube size stays under the 2 MB limit. 1000×1000 lays the design out again for a square (cover art, socials).</p>
          </>
        ) : (
          <p className="hint">The thumbnail is still being prepared.</p>
        )}
      </Section>

      {props.busy && (
        <Section title="Running">
          <button className="btn danger" onClick={props.onCancel}>
            Cancel export
          </button>
        </Section>
      )}
    </div>
  );
});

/** Reads "1:23.5" or "83.5" as seconds. */
function parseTime(text: string): number | null {
  const parts = text.trim().split(':');
  if (parts.length > 2 || parts.some((part) => part.trim() === '' || Number.isNaN(Number(part)))) return null;
  return parts.length === 2 ? Number(parts[0]) * 60 + Number(parts[1]) : Number(parts[0]);
}

function showTime(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  const whole = Math.abs(s - Math.round(s)) < 0.05;
  return `${m}:${(whole ? String(Math.round(s)) : s.toFixed(1)).padStart(whole ? 2 : 4, '0')}`;
}

/** The Short's start: type a time (1:23 or 83.5), applied on Enter or when you leave the box. */
function StartInput({ seconds, max, onChange }: { seconds: number; max: number; onChange: (seconds: number) => void }) {
  const [draft, setDraft] = useState(showTime(seconds));
  useEffect(() => setDraft(showTime(seconds)), [seconds]);
  const commit = () => {
    const value = parseTime(draft);
    if (value === null) {
      setDraft(showTime(seconds));
      return;
    }
    const clamped = Math.min(max, Math.max(0, value));
    onChange(Math.round(clamped * 10) / 10);
    setDraft(showTime(clamped));
  };
  return (
    <input
      className="text-input"
      style={{ width: 64, flex: 'none' }}
      value={draft}
      title="Where the Short starts in the song: 1:23 or 83.5"
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') (event.target as HTMLInputElement).blur();
        if (event.key === 'Escape') setDraft(showTime(seconds));
        // Arrows nudge by half a second.
        if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
          event.preventDefault();
          const next = Math.min(max, Math.max(0, seconds + (event.key === 'ArrowUp' ? 0.5 : -0.5)));
          onChange(next);
        }
      }}
    />
  );
}
