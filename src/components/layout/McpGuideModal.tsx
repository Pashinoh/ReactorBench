import { useEffect, useRef, useState, type JSX } from 'react';
import './mcp-guide.css';

interface McpGuideModalProps {
  open: boolean;
  onClose: () => void;
}

interface Step {
  number: number;
  label: string;
  command: string;
  hint?: string;
}

const STEPS: Step[] = [
  {
    number: 1,
    label: 'Build the server.',
    command: 'npm run mcp:build',
  },
  {
    number: 2,
    label: 'Point an AI client at it.',
    command: 'npm run mcp:setup -- --write <client>',
    hint: 'Use --print <client> to only show the configuration.',
  },
  {
    number: 3,
    label: 'For clients that need a URL instead of a command.',
    command: 'npm run mcp -- --http --port 3000',
    hint: 'URL: http://127.0.0.1:3000',
  },
];

const SUPPORTED_CLIENTS: readonly string[] = [
  'Claude Desktop',
  'Claude Code',
  'Cursor',
  'VS Code',
  'Windsurf',
  'Gemini CLI',
  'Antigravity',
  'OpenCode',
  'Codex CLI',
  'Zed',
  'Cline',
] as const;

const EXPOSES = [
  {
    name: 'reactor://presets',
    description: 'Resource: the shipped preset constants for MODERN_PWR and LEGACY_RBMK.',
  },
  {
    name: 'reactor_simulate',
    description: 'Tool: run the RK4 solver for a preset and duration.',
  },
  {
    name: 'reactor_validate_surrogate',
    description: 'Tool: check the neural surrogate against seeded scenarios.',
  },
  {
    name: 'reactor_update_preset',
    description: 'Tool: patch preset constants. A preset write is a dry run unless the agent explicitly applies it.',
  },
] as const;

const FOCUSABLE_SELECTOR =
  'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

export default function McpGuideModal({
  open,
  onClose,
}: McpGuideModalProps): JSX.Element | null {
  const backdropRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const firstFocusRef = useRef<HTMLButtonElement>(null);
  const previousActiveRef = useRef<HTMLElement | null>(null);
  const [copiedCommand, setCopiedCommand] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!open) return;

    previousActiveRef.current = document.activeElement as HTMLElement | null;

    const focusTarget = firstFocusRef.current ?? dialogRef.current;
    focusTarget?.focus({ preventScroll: true });

    return () => {
      previousActiveRef.current?.focus({ preventScroll: true });
      previousActiveRef.current = null;
    };
  }, [open]);

  const handleBackdropClick = (event: React.MouseEvent): void => {
    if (event.target === event.currentTarget) onClose();
  };

  const handleKeyDown = (event: React.KeyboardEvent): void => {
    if (event.key === 'Escape') {
      onClose();
      return;
    }
    if (event.key !== 'Tab') return;

    event.preventDefault();
    const focusables = dialogRef.current?.querySelectorAll<HTMLElement>(
      FOCUSABLE_SELECTOR,
    );
    if (!focusables || focusables.length === 0) return;

    const nodes = Array.from(focusables);
    const currentIndex = nodes.indexOf(
      document.activeElement as HTMLElement,
    );
    let nextIndex: number;

    if (event.shiftKey) {
      nextIndex = currentIndex <= 0 ? nodes.length - 1 : currentIndex - 1;
    } else {
      nextIndex = currentIndex >= nodes.length - 1 ? 0 : currentIndex + 1;
    }

    nodes[nextIndex]?.focus({ preventScroll: true });
  };

  const handleCopy = (command: string): void => {
    setCopiedCommand(command);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(
      () => setCopiedCommand(null),
      2000,
    );

    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(command).catch(() => {});
    }
  };

  if (!open) return null;

  return (
    <div
      ref={backdropRef}
      className="mcp-guide-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="mcp-guide-title"
      onClick={handleBackdropClick}
      onKeyDown={handleKeyDown}
    >
      <div
        ref={dialogRef}
        className="mcp-guide-card"
        tabIndex={-1}
      >
        <div className="mcp-guide__header">
          <h2 id="mcp-guide-title" className="mcp-guide__title">
            MCP connection guide
          </h2>
          <button
            ref={firstFocusRef}
            type="button"
            className="mcp-guide__close"
            onClick={onClose}
            aria-label="Close MCP guide"
          >
            Close
          </button>
        </div>

        <div className="mcp-guide__body">
          <p className="mcp-guide__text">
            The MCP server is a separate local program that runs the same physics
            engine as this website. The page does not connect to it. An AI client
            on the same machine connects to the server.
          </p>

          <div className="mcp-guide__section">
            <h3 className="mcp-guide__section-title">Steps</h3>
            <div className="mcp-guide__steps">
              {STEPS.map((step) => (
                <div key={step.number} className="mcp-guide__step">
                  <div className="mcp-guide__step-head">
                    <span className="mcp-guide__step-number">
                      {step.number}
                    </span>
                    <span className="mcp-guide__step-label">{step.label}</span>
                  </div>
                  <div className="mcp-guide__command-wrap">
                    <div className="mcp-guide__command">{step.command}</div>
                    <button
                      type="button"
                      className="mcp-guide__copy-btn"
                      onClick={() => handleCopy(step.command)}
                      aria-label={
                        copiedCommand === step.command
                          ? 'Copied to clipboard'
                          : 'Copy command to clipboard'
                      }
                    >
                      {copiedCommand === step.command ? 'COPIED' : 'Copy'}
                    </button>
                  </div>
                  {step.hint && (
                    <p className="mcp-guide__hint">{step.hint}</p>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="mcp-guide__section">
            <h3 className="mcp-guide__section-title">Supported AI clients</h3>
            <p className="mcp-guide__text">
              {SUPPORTED_CLIENTS.join(', ')}.
            </p>
          </div>

          <div className="mcp-guide__section">
            <h3 className="mcp-guide__section-title">What the server exposes</h3>
            <div className="mcp-guide__exposes">
              {EXPOSES.map((item) => (
                <div key={item.name} className="mcp-guide__expose-item">
                  <span className="mcp-guide__expose-name">{item.name}:</span>
                  <span>{item.description}</span>
                </div>
              ))}
            </div>
          </div>

          <p className="mcp-guide__note">
            The server talks to the same solver as this page. API keys entered in
            this page stay in the browser tab and are never sent to the MCP
            server. The MCP server is a developer tool, not a hosted service.
          </p>
        </div>
      </div>
    </div>
  );
}
