import { useEffect, useState, type JSX } from 'react';
import type { WorkMode } from '../../store/useAppStore';
import type { PanelVisibility } from './TopBar';
import './guide.css';

interface TourStep {
  id: string;
  mode: WorkMode;
  selector: string;
  panels: Partial<PanelVisibility>;
  ensureSafetyTab?: boolean;
  title: string;
  body: string;
  tip: string;
}

const TOUR_STEPS: readonly TourStep[] = [
  {
    id: 'presets-missions',
    mode: 'workbench',
    selector: '[data-tour="top-bar-primary"]',
    panels: {},
    title: 'Reactor Architecture & Missions',
    body: 'Switch between MODERN PWR and LEGACY RBMK, launch step-by-step Guided Missions, pause the fixed-step simulation, or arm SCRAM.',
    tip: 'Try switching to LEGACY RBMK and triggering Pump Failure next to see positive void feedback in real time.',
  },
  {
    id: 'dock-controls',
    mode: 'workbench',
    selector: '.left-sidebar',
    panels: { left: true },
    title: 'Components & Fault Injection',
    body: 'Drag any of the 8 P&ID components onto the canvas. Selecting a block exposes its sliders here, right above quick fault switches and Reset Core & Faults.',
    tip: 'Click Pump Failure or Heat Sink Cut at any time to test reactor stability without editing code.',
  },
  {
    id: 'pid-canvas',
    mode: 'workbench',
    selector: '.workbench-canvas-wrap',
    panels: {},
    title: 'Unboxed P&ID Canvas & 1.5s Hover Detail',
    body: 'Wire color-coded ports (coolant cyan, steam amber, control violet), scroll to zoom, drag background to pan, or click FIT ALL / RESET.',
    tip: 'Rest your cursor over any component for 1.5 seconds to view a live telemetry and port-connection popover.',
  },
  {
    id: 'telemetry-scope',
    mode: 'workbench',
    selector: '.workbench-telemetry-wrap',
    panels: { bottom: true },
    title: 'Live 60 Hz Telemetry & Oscilloscope',
    body: 'Tracks fuel temperature, thermal power, coolant temperature, and net reactivity across a 4-channel rolling buffer.',
    tip: 'Use Collapse or the PANELS toggles in the top bar anytime to reclaim canvas space.',
  },
  {
    id: 'safety-guard',
    mode: 'workbench',
    selector: '[data-tour="safety-guard"]',
    panels: { right: true },
    ensureSafetyTab: true,
    title: 'Predictive Safety Guard',
    body: 'The deterministic RK4 solver always decides safety status. Beneath it, the client-side MLP surrogate predicts fuel temperature +10 s ahead and flags OOD inputs.',
    tip: 'Click Auto-Stabilize to apply the neural surrogate rod target whenever Control Rods are wired.',
  },
  {
    id: 'analyst-verify',
    mode: 'workbench',
    selector: '[data-tour="safety-analyst"]',
    panels: { right: true },
    ensureSafetyTab: true,
    title: 'Grounded Safety Analyst & VERIFY',
    body: 'Ask telemetry questions in plain text using the live proxy or your own API KEY (Gemini/Groq), or open the VERIFY tab to run in-browser solver & OOD self-tests.',
    tip: 'Press Analyze with an optional question to get an IAEA-grounded brief built directly from current solver telemetry.',
  },
  {
    id: 'impact-map',
    mode: 'impact',
    selector: '.impact-view__map',
    panels: { left: true, right: true },
    title: 'Mode 02 — Gaussian Plume Survey Map',
    body: 'Switch to 02 Impact & Map to simulate atmospheric dispersion with adjustable release rate, height, wind vector, and Pasquill–Gifford stability classes A–F.',
    tip: 'Scroll to zoom, drag to pan, and click anywhere on the survey grid to sample point dose in mSv/h.',
  },
  {
    id: 'iaea-decarb',
    mode: 'impact',
    selector: '.impact-view__rail--right',
    panels: { right: true },
    title: 'IAEA Zones & Decarbonization Ledger',
    body: 'Displays peak ground dose, IAEA evacuation action zones (RED / ORANGE / YELLOW), and cumulative clean MWh plus avoided CO2 emissions (IPCC AR5/AR6 & OWID).',
    tip: 'Use SHARE in the top bar to copy a #cfg= URL that restores both your Mode 01 topology and Mode 02 scenario.',
  },
];

interface LiveTourOverlayProps {
  stepIndex: number | null;
  onStepChange: (index: number) => void;
  onClose: () => void;
  onEnsureContext: (
    mode: WorkMode,
    panels: Partial<PanelVisibility>,
    ensureSafetyTab?: boolean,
  ) => void;
}

interface RectBox {
  top: number;
  left: number;
  width: number;
  height: number;
}

export default function LiveTourOverlay({
  stepIndex,
  onStepChange,
  onClose,
  onEnsureContext,
}: LiveTourOverlayProps): JSX.Element | null {
  const [targetRect, setTargetRect] = useState<RectBox | null>(null);
  const [viewportSize, setViewportSize] = useState({ width: 1280, height: 720 });

  const step = stepIndex !== null ? TOUR_STEPS[stepIndex] : undefined;

  useEffect(() => {
    if (stepIndex === null || !step) return;
    onEnsureContext(step.mode, step.panels, step.ensureSafetyTab);

    let rafId = 0;
    const measure = (): void => {
      const winW = window.innerWidth;
      const winH = window.innerHeight;
      setViewportSize({ width: winW, height: winH });
      const el = document.querySelector(step.selector);
      if (!el) {
        setTargetRect(null);
        return;
      }
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) {
        setTargetRect(null);
        return;
      }
      setTargetRect({
        top: rect.top,
        left: rect.left,
        width: rect.width,
        height: rect.height,
      });
    };

    rafId = window.requestAnimationFrame(() => {
      measure();
      window.setTimeout(measure, 120);
    });
    window.addEventListener('resize', measure);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', measure);
    };
  }, [stepIndex, step, onEnsureContext]);

  useEffect(() => {
    if (stepIndex === null) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        onClose();
      } else if (event.key === 'ArrowRight') {
        if (stepIndex >= TOUR_STEPS.length - 1) onClose();
        else onStepChange(stepIndex + 1);
      } else if (event.key === 'ArrowLeft' && stepIndex > 0) {
        onStepChange(stepIndex - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [stepIndex, onClose, onStepChange]);

  if (stepIndex === null || !step) return null;

  const CARD_WIDTH = Math.min(320, viewportSize.width - 24);
  const CARD_EST_HEIGHT = 230;
  const GAP = 14;

  let cardTop = Math.round((viewportSize.height - CARD_EST_HEIGHT) / 2);
  let cardLeft = Math.round((viewportSize.width - CARD_WIDTH) / 2);

  if (targetRect) {
    const spaceBelow = viewportSize.height - (targetRect.top + targetRect.height);
    const spaceAbove = targetRect.top;
    const spaceRight = viewportSize.width - (targetRect.left + targetRect.width);
    const spaceLeft = targetRect.left;

    if (spaceBelow >= CARD_EST_HEIGHT + GAP) {
      cardTop = targetRect.top + targetRect.height + GAP;
      cardLeft = targetRect.left + targetRect.width / 2 - CARD_WIDTH / 2;
    } else if (spaceAbove >= CARD_EST_HEIGHT + GAP) {
      cardTop = targetRect.top - CARD_EST_HEIGHT - GAP;
      cardLeft = targetRect.left + targetRect.width / 2 - CARD_WIDTH / 2;
    } else if (spaceRight >= CARD_WIDTH + GAP) {
      cardLeft = targetRect.left + targetRect.width + GAP;
      cardTop = targetRect.top + 12;
    } else if (spaceLeft >= CARD_WIDTH + GAP) {
      cardLeft = targetRect.left - CARD_WIDTH - GAP;
      cardTop = targetRect.top + 12;
    } else {
      cardTop = viewportSize.height - CARD_EST_HEIGHT - 16;
      cardLeft = 16;
    }

    cardLeft = Math.max(12, Math.min(viewportSize.width - CARD_WIDTH - 12, cardLeft));
    cardTop = Math.max(12, Math.min(viewportSize.height - CARD_EST_HEIGHT - 12, cardTop));
  }

  const isLast = stepIndex === TOUR_STEPS.length - 1;

  return (
    <div
      className="tour-layer"
      role="dialog"
      aria-modal="true"
      aria-label={`Interactive tour step ${stepIndex + 1} of ${TOUR_STEPS.length}`}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      {!targetRect && <div className="tour-layer__scrim" onClick={onClose} />}
      {targetRect && (
        <div
          className="tour-spotlight"
          style={{
            top: Math.max(2, targetRect.top - 4),
            left: Math.max(2, targetRect.left - 4),
            width: Math.min(viewportSize.width - 4, targetRect.width + 8),
            height: Math.min(viewportSize.height - 4, targetRect.height + 8),
          }}
        />
      )}
      <div className="tour-card" style={{ top: cardTop, left: cardLeft }}>
        <div className="tour-card__meta">
          <span className="tour-card__step">
            STEP {stepIndex + 1} / {TOUR_STEPS.length}
          </span>
          <span className="tour-card__mode">
            {step.mode === 'workbench' ? '01 Workbench' : '02 Impact & Map'}
          </span>
        </div>

        <h3 className="tour-card__title">{step.title}</h3>
        <p className="tour-card__body">{step.body}</p>
        <p className="tour-card__tip">{step.tip}</p>

        <div className="tour-card__dots" aria-hidden="true">
          {TOUR_STEPS.map((item, idx) => (
            <span
              key={item.id}
              className={`tour-card__dot ${idx <= stepIndex ? 'tour-card__dot--active' : ''}`}
            />
          ))}
        </div>

        <div className="tour-card__footer">
          <button type="button" className="button button--compact" onClick={onClose}>
            End Tour
          </button>
          <div className="tour-card__nav">
            <button
              type="button"
              className="button button--compact"
              disabled={stepIndex === 0}
              onClick={() => onStepChange(stepIndex - 1)}
            >
              Back
            </button>
            <button
              type="button"
              className="button button--compact button--primary"
              onClick={() => {
                if (isLast) onClose();
                else onStepChange(stepIndex + 1);
              }}
            >
              {isLast ? 'Finish' : 'Next'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
