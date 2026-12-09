import { useEffect, useRef, useState, type JSX } from 'react';
import './mcp-guide.css';

interface McpGuideModalProps {
  open: boolean;
  onClose: () => void;
}

const SERVER_PATH = '<absolute-path>/mcp-server/.dist/index.js';

const CLIENT_CONFIG = JSON.stringify(
  {
    mcpServers: {
      reactorbench: {
        command: 'node',
        args: [SERVER_PATH],
      },
    },
  },
  null,
  2,
);

const LOOPBACK_URL = 'http://127.0.0.1:3000';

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

const FOCUSABLE_SELECTOR =
  'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

export default function McpGuideModal({
  open,
  onClose,
}: McpGuideModalProps): JSX.Element | null {
  const dialogRef = useRef<HTMLDivElement>(null);
  const firstFocusRef = useRef<HTMLButtonElement>(null);
  const previousActiveRef = useRef<HTMLElement | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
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

  const handleCopy = (label: string, text: string): void => {
    setCopied(label);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => setCopied(null), 2000);

    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).catch(() => {});
    }
  };

  if (!open) return null;

  return (
    <div
      className="mcp-guide-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="mcp-guide-title"
      onClick={handleBackdropClick}
      onKeyDown={handleKeyDown}
    >
      <div ref={dialogRef} className="mcp-guide-card" tabIndex={-1}>
        <div className="mcp-guide__header">
          <h2 id="mcp-guide-title" className="mcp-guide__title">
            MCP connection
          </h2>
          <button
            ref={firstFocusRef}
            type="button"
            className="mcp-guide__close"
            onClick={onClose}
            aria-label="Close MCP connection guide"
          >
            Close
          </button>
        </div>

        <div className="mcp-guide__body">
          <p className="mcp-guide__text">
            The local MCP server runs the same physics engine as this page. Build it once with{' '}
            <code className="mcp-guide__code-inline">npm run mcp:build</code>, then point any MCP
            client at it.
          </p>

          <div className="mcp-guide__section">
            <div className="mcp-guide__section-head">
              <h3 className="mcp-guide__section-title">Client configuration</h3>
              <button
                type="button"
                className="mcp-guide__copy-btn"
                onClick={() => handleCopy('config', CLIENT_CONFIG)}
                aria-label="Copy MCP client configuration"
              >
                {copied === 'config' ? 'COPIED' : 'COPY JSON'}
              </button>
            </div>
            <pre className="mcp-guide__code">{CLIENT_CONFIG}</pre>
          </div>

          <div className="mcp-guide__section">
            <h3 className="mcp-guide__section-title">URL transport</h3>
            <div className="mcp-guide__row">
              <code className="mcp-guide__code-inline">{LOOPBACK_URL}</code>
              <button
                type="button"
                className="mcp-guide__copy-btn"
                onClick={() => handleCopy('url', LOOPBACK_URL)}
                aria-label="Copy loopback URL"
              >
                {copied === 'url' ? 'COPIED' : 'COPY'}
              </button>
            </div>
            <p className="mcp-guide__hint">
              Start it with{' '}
              <code className="mcp-guide__code-inline">npm run mcp -- --http --port 3000</code>.
            </p>
          </div>

          <div className="mcp-guide__section">
            <h3 className="mcp-guide__section-title">Supported clients</h3>
            <p className="mcp-guide__text">{SUPPORTED_CLIENTS.join(' · ')}</p>
          </div>

          <p className="mcp-guide__note">
            Exposes <code className="mcp-guide__code-inline">reactor://presets</code> plus the
            simulate, surrogate-validate, and guarded preset-update tools. API keys stay in this
            browser tab and are never sent to the server.
          </p>
        </div>
      </div>
    </div>
  );
}
