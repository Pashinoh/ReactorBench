import { useEffect, useRef, useState, type JSX } from 'react';
import { appStore, useAppSnapshot } from '../../store/useAppStore';
import { GUIDED_MISSIONS, type MissionId } from '../../engine/missions';
import { encodeShareHash } from '../../utils/urlHashCodec';

interface TopBarProps {
  snapshot: ReturnType<typeof useAppSnapshot>;
  onOpenMcpGuide?: () => void;
}

const PRESETS: { id: string; label: string }[] = [
  { id: 'MODERN_PWR', label: 'MODERN PWR' },
  { id: 'LEGACY_RBMK', label: 'LEGACY RBMK' },
];

export default function TopBar({ snapshot, onOpenMcpGuide }: TopBarProps): JSX.Element {
  const { presetId, mode, paused, userControls, topology, activeMissionId, aiConfig } = snapshot;
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const handleShare = (): void => {
    const hash = encodeShareHash(appStore.exportShareConfig());
    const nextUrl = `${window.location.origin}${window.location.pathname}${window.location.search}${hash}`;
    window.history.replaceState(null, '', hash);
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(nextUrl).catch(() => {});
    }
    setCopied(true);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopied(false), 2000);
  };

  const keyBadge =
    aiConfig.mode === 'groq-byok' && aiConfig.groqKey
      ? 'API KEY · GROQ'
      : aiConfig.mode === 'gemini-byok' && aiConfig.geminiKey
        ? 'API KEY · GEMINI'
        : 'API KEY';

  return (
    <header className="top-bar">
      <div className="top-bar__brand">
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M12 2L15 8H9L12 2ZM12 22L9 16H15L12 22ZM2 12H22M2 12L12 2M22 12L12 22"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        REACTORBENCH
      </div>

      <div className="top-bar__section top-bar__mode">
        <button
          type="button"
          className={`mode-button ${mode === 'workbench' ? 'mode-button--active' : ''}`}
          aria-pressed={mode === 'workbench'}
          onClick={() => appStore.setMode('workbench')}
        >
          01 Workbench
        </button>
        <button
          type="button"
          className={`mode-button ${mode === 'impact' ? 'mode-button--active' : ''}`}
          aria-pressed={mode === 'impact'}
          onClick={() => appStore.setMode('impact')}
        >
          02 Impact & Map
        </button>
      </div>

      <div className="top-bar__section">
        <label htmlFor="top-bar-preset-select" className="preset-select__label">
          Preset
        </label>
        <select
          id="top-bar-preset-select"
          name="preset-select"
          className="preset-select"
          value={presetId}
          onChange={(event) => appStore.setPreset(event.target.value)}
        >
          {PRESETS.map((preset) => (
            <option key={preset.id} value={preset.id}>
              {preset.label}
            </option>
          ))}
        </select>

        <label htmlFor="top-bar-mission-select" className="preset-select__label">
          Guided Mission
        </label>
        <select
          id="top-bar-mission-select"
          name="mission-select"
          className="preset-select"
          value={activeMissionId ?? ''}
          onChange={(event) => {
            const value = event.target.value;
            appStore.startMission(value ? (value as MissionId) : null);
          }}
        >
          <option value="">MISSIONS (FREE)</option>
          {GUIDED_MISSIONS.map((mission) => (
            <option key={mission.id} value={mission.id}>
              {mission.title}
            </option>
          ))}
        </select>

        <div
          className={`loop-pill ${topology.closedCoolantLoop ? '' : 'loop-pill--open'}`}
          data-loop={topology.closedCoolantLoop ? 'closed' : 'open'}
        >
          <span className="loop-pill__dot" aria-hidden="true"></span>
          {topology.closedCoolantLoop ? 'LOOP CLOSED' : 'LOOP OPEN'}
        </div>

        <button
          type="button"
          className="button"
          onClick={() => appStore.togglePause()}
          aria-pressed={paused}
        >
          {paused ? 'RUN' : 'PAUSE'}
        </button>

        <button
          type="button"
          className="button button--danger"
          onClick={() => appStore.toggleScram()}
          aria-pressed={userControls.scram}
          aria-label={
            userControls.scram
              ? 'SCRAM armed — press to disarm'
              : 'SCRAM — emergency reactor shutdown'
          }
        >
          SCRAM
        </button>

        <button
          type="button"
          className="button"
          onClick={handleShare}
          title="Encode current configuration into URL hash"
        >
          {copied ? 'COPIED' : 'SHARE'}
        </button>

        <button
          type="button"
          className="button"
          onClick={() => appStore.setAiModalOpen(true)}
        >
          {keyBadge}
        </button>

        {onOpenMcpGuide && (
          <button
            type="button"
            className="button"
            onClick={onOpenMcpGuide}
            aria-label="Open MCP connection guide"
          >
            MCP
          </button>
        )}
      </div>
    </header>
  );
}
