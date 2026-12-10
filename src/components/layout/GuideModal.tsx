import { useEffect, useRef, type JSX } from 'react';
import './guide.css';

interface GuideModalProps {
  open: boolean;
  onClose: () => void;
  onStartTour: () => void;
}

const FOCUSABLE_SELECTOR =
  'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

export default function GuideModal({
  open,
  onClose,
  onStartTour,
}: GuideModalProps): JSX.Element | null {
  const dialogRef = useRef<HTMLDivElement>(null);
  const startButtonRef = useRef<HTMLButtonElement>(null);
  const previousActiveRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    previousActiveRef.current = document.activeElement as HTMLElement | null;
    startButtonRef.current?.focus({ preventScroll: true });
    return () => {
      previousActiveRef.current?.focus({ preventScroll: true });
      previousActiveRef.current = null;
    };
  }, [open]);

  if (!open) return null;

  const handleKeyDown = (event: React.KeyboardEvent): void => {
    if (event.key === 'Escape') {
      onClose();
      return;
    }
    if (event.key !== 'Tab') return;
    event.preventDefault();
    const focusables = dialogRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
    if (!focusables || focusables.length === 0) return;
    const nodes = Array.from(focusables);
    const currentIndex = nodes.indexOf(document.activeElement as HTMLElement);
    const nextIndex = event.shiftKey
      ? currentIndex <= 0
        ? nodes.length - 1
        : currentIndex - 1
      : currentIndex >= nodes.length - 1
        ? 0
        : currentIndex + 1;
    nodes[nextIndex]?.focus({ preventScroll: true });
  };

  return (
    <div
      className="guide-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="guide-modal-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onKeyDown={handleKeyDown}
    >
      <div ref={dialogRef} className="guide-card" tabIndex={-1}>
        <div className="guide-card__header">
          <h2 id="guide-modal-title" className="guide-card__title">
            ReactorBench Usage Guide &amp; Live Tour
          </h2>
          <button
            type="button"
            className="button button--compact"
            onClick={onClose}
            aria-label="Close usage guide"
          >
            Close
          </button>
        </div>

        <div className="guide-card__body">
          <div className="guide-hero">
            <div className="guide-hero__text">
              <span className="guide-hero__eyebrow">Interactive 8-Step Walkthrough</span>
              <p className="guide-hero__summary">
                Take a guided tour directly across live panels, the P&amp;ID canvas, the neural
                surrogate, and the Mode 02 radiation dispersion map.
              </p>
            </div>
            <button
              ref={startButtonRef}
              type="button"
              className="button button--primary"
              onClick={() => {
                onClose();
                onStartTour();
              }}
            >
              Start Live Tour
            </button>
          </div>

          <div className="guide-sections">
            <section className="guide-section">
              <h3 className="guide-section__title">1. Physics Comparison (PWR vs RBMK)</h3>
              <ul className="guide-section__list">
                <li>
                  Switch preset in the top bar between <strong>MODERN PWR</strong> (negative void
                  coefficient — self-damping) and <strong>LEGACY RBMK</strong> (positive void
                  coefficient — power spikes as coolant boils).
                </li>
                <li>
                  Trigger <strong>Pump Failure</strong> under <em>Fault Injection</em> in the left
                  sidebar and compare thermal power and fuel temperature on the oscilloscope.
                </li>
                <li>
                  Run <strong>Guided Missions</strong> (01–03) from the top dropdown for step-by-step
                  safety experiments.
                </li>
              </ul>
            </section>

            <section className="guide-section">
              <h3 className="guide-section__title">2. P&amp;ID Canvas &amp; 8 Components</h3>
              <ul className="guide-section__list">
                <li>
                  Drag components from <strong>Components</strong> onto the canvas; duplicates create
                  independent instances.
                </li>
                <li>
                  Click matching-medium ports (<code>coolant</code> cyan, <code>steam</code> amber,{' '}
                  <code>control</code> violet) to wire loops. Open coolant loops stop flow
                  automatically.
                </li>
                <li>
                  Hover any block for <strong>1.5 s</strong> to view live status, temperatures, and
                  port connections, or click to tune/remove it.
                </li>
              </ul>
            </section>

            <section className="guide-section">
              <h3 className="guide-section__title">3. Neural Surrogate &amp; Safety Analyst</h3>
              <ul className="guide-section__list">
                <li>
                  <strong>Predictive Safety Guard</strong> shows the authoritative RK4 solver status
                  alongside the client-side MLP <code>+10 s</code> temperature forecast and{' '}
                  <code>OOD</code> score.
                </li>
                <li>
                  Click <strong>Auto-Stabilize</strong> to apply the surrogate&apos;s rod insertion
                  recommendation when Control Rods are wired.
                </li>
                <li>
                  Press <strong>Analyze</strong> under <em>Safety Analyst</em> for telemetry-grounded
                  advice (uses auto proxy <code>/api/analyze</code> on live web or optional{' '}
                  <code>API KEY</code> BYOK).
                </li>
              </ul>
            </section>

            <section className="guide-section">
              <h3 className="guide-section__title">4. Mode 02 Plume, Verify &amp; Share</h3>
              <ul className="guide-section__list">
                <li>
                  Open <strong>02 Impact &amp; Map</strong> to test release rate, height, wind speed/bearing,
                  and stability classes <code>A–F</code>. Scroll to zoom, drag to pan, and click any
                  location to inspect local <code>mSv/h</code> dose.
                </li>
                <li>
                  Check the <strong>VERIFY</strong> tab and click{' '}
                  <strong>Run In-Browser Verification</strong> to execute live solver/OOD self-tests.
                </li>
                <li>
                  Use <strong>SHARE</strong> for a zero-backend <code>#cfg=</code> URL snapshot, and{' '}
                  <strong>MCP</strong> to connect local AI agents (Claude Desktop, Cursor, VS Code).
                </li>
              </ul>
            </section>
          </div>

          <div className="guide-shortcuts" aria-label="Canvas shortcuts">
            <span className="guide-shortcut">
              <kbd className="guide-kbd">Drag</kbd> Move block / pan canvas
            </span>
            <span className="guide-shortcut">
              <kbd className="guide-kbd">Wheel</kbd> Cursor zoom
            </span>
            <span className="guide-shortcut">
              <kbd className="guide-kbd">Right-click</kbd> Cut wire / delete block / reset view
            </span>
            <span className="guide-shortcut">
              <kbd className="guide-kbd">Del</kbd> Remove selected block
            </span>
            <span className="guide-shortcut">
              <kbd className="guide-kbd">Esc</kbd> Cancel wiring or menu
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
