import { useEffect, useRef, useState, type JSX } from 'react';
import { appStore, useAppSnapshot } from '../../store/useAppStore';
import { GUIDED_MISSIONS, type MissionId } from '../../engine/missions';
import { encodeShareHash } from '../../utils/urlHashCodec';

interface TopBarProps {
  snapshot: ReturnType<typeof useAppSnapshot>;
  onOpenMcpGuide?: () => void;
  onOpenGuide?: () => void;
  panels: PanelVisibility;
  onTogglePanel: (panel: PanelKey) => void;
}

export type PanelKey = 'left' | 'bottom' | 'right';

export interface PanelVisibility {
  left: boolean;
  bottom: boolean;
  right: boolean;
}

const PRESETS: { id: string; label: string }[] = [
  { id: 'MODERN_PWR', label: 'MODERN PWR' },
  { id: 'LEGACY_RBMK', label: 'LEGACY RBMK' },
];

export default function TopBar({
  snapshot,
  onOpenMcpGuide,
  onOpenGuide,
  panels,
  onTogglePanel,
}: TopBarProps): JSX.Element {
  const { presetId, mode, paused, userControls, activeMissionId, aiConfig } = snapshot;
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
        <span className="top-bar__brand-text">REACTORBENCH</span>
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

      <div className="top-bar__section top-bar__panels" role="group" aria-label="Panel visibility">
        <span className="top-bar__panels-label">PANELS</span>
        <button
          type="button"
          className={`panel-toggle ${panels.left ? 'panel-toggle--active' : ''}`}
          aria-pressed={panels.left}
          aria-label="Left panel"
          title={panels.left ? 'Hide left panel' : 'Show left panel'}
          onClick={() => onTogglePanel('left')}
        >
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <rect x="3" y="4" width="18" height="16" rx="2" stroke="currentColor" strokeWidth="1.6" />
            <path d="M9 4v16" stroke="currentColor" strokeWidth="1.6" />
          </svg>
        </button>
        {mode === 'workbench' && (
          <button
            type="button"
            className={`panel-toggle ${panels.bottom ? 'panel-toggle--active' : ''}`}
            aria-pressed={panels.bottom}
            aria-label="Bottom panel"
            title={panels.bottom ? 'Hide bottom panel' : 'Show bottom panel'}
            onClick={() => onTogglePanel('bottom')}
          >
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <rect x="3" y="4" width="18" height="16" rx="2" stroke="currentColor" strokeWidth="1.6" />
              <path d="M3 16h18" stroke="currentColor" strokeWidth="1.6" />
            </svg>
          </button>
        )}
        <button
          type="button"
          className={`panel-toggle ${panels.right ? 'panel-toggle--active' : ''}`}
          aria-pressed={panels.right}
          aria-label="Right panel"
          title={panels.right ? 'Hide right panel' : 'Show right panel'}
          onClick={() => onTogglePanel('right')}
        >
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <rect x="3" y="4" width="18" height="16" rx="2" stroke="currentColor" strokeWidth="1.6" />
            <path d="M15 4v16" stroke="currentColor" strokeWidth="1.6" />
          </svg>
        </button>
      </div>

      <div className="top-bar__section top-bar__primary" data-tour="top-bar-primary">
        <label htmlFor="top-bar-preset-select" className="preset-select__label">
          Preset
        </label>
        <select
          id="top-bar-preset-select"
          name="preset-select"
          className="preset-select top-bar__select--preset"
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
          className="preset-select top-bar__select--mission"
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
      </div>

      <div className="top-bar__section top-bar__utilities">
        <button
          type="button"
          className="button button--compact"
          onClick={handleShare}
          title="Encode current configuration into URL hash"
        >
          {copied ? 'COPIED' : 'SHARE'}
        </button>

        <button
          type="button"
          className="button button--compact"
          onClick={() => appStore.setAiModalOpen(true)}
          title="Configure the AI provider"
        >
          {keyBadge}
        </button>

        {onOpenMcpGuide && (
          <button
            type="button"
            className="button button--compact"
            onClick={onOpenMcpGuide}
            aria-label="Open MCP connection guide"
          >
            MCP
          </button>
        )}

        {onOpenGuide && (
          <button
            type="button"
            className="button button--compact"
            onClick={onOpenGuide}
            aria-label="Open usage guide and live tour"
            title="Usage guide and interactive live tour"
          >
            GUIDE
          </button>
        )}
      </div>
    </header>
  );
}
