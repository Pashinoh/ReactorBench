import { type JSX, useCallback, useEffect, useRef, useState } from 'react';
import { appStore, type AppSnapshot } from '../../store/useAppStore';
import { BLOCK_SIZE_PX, clampZoom, screenToWorld, snapToGrid, type Viewport } from '../../store/viewport';
import {
  blockSpec,
  solverControls,
  type BlockKind,
  type PlacedBlock,
  type PortRef,
} from '../../engine/topologyEvaluator';
import { coolantPipeColour } from './thermalScale';
import { ReactorVesselSvg } from '../schematic/ReactorVesselSvg';
import { PrimaryPumpSvg } from '../schematic/PrimaryPumpSvg';
import { SteamGeneratorSvg } from '../schematic/SteamGeneratorSvg';
import { PowerGridSvg } from '../schematic/PowerGridSvg';
import { PressurizerSvg } from '../schematic/PressurizerSvg';
import { TurbineGeneratorSvg } from '../schematic/TurbineGeneratorSvg';
import { CondenserSvg } from '../schematic/CondenserSvg';
import { FeedwaterPumpSvg } from '../schematic/FeedwaterPumpSvg';

interface InfiniteCanvasProps {
  snapshot: AppSnapshot;
}

const BLOCK_WIDTH = BLOCK_SIZE_PX;
const BLOCK_HEIGHT = BLOCK_SIZE_PX;
const PORT_RADIUS = 6;
const GRID_SIZE = 20;
const HOVER_DETAIL_DELAY_MS = 3000;
const HOVER_CARD_WIDTH = 228;
const HOVER_CARD_HEIGHT = 168;

type PortSide = 'top' | 'bottom' | 'left' | 'right';

interface PortOffset {
  portId: string;
  cx: number;
  cy: number;
  side: PortSide;
}

interface PlacedBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function placedBounds(blocks: readonly PlacedBlock[]): PlacedBounds {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const block of blocks) {
    minX = Math.min(minX, block.x - 28);
    minY = Math.min(minY, block.y - 24);
    maxX = Math.max(maxX, block.x + BLOCK_WIDTH + 28);
    maxY = Math.max(maxY, block.y + BLOCK_HEIGHT + 52);
  }
  return { minX, minY, maxX, maxY };
}

function wirePath(
  from: PortOffset & { x: number; y: number },
  to: PortOffset & { x: number; y: number }
): string {
  const dx = Math.abs(to.x - from.x);
  const dy = Math.abs(to.y - from.y);
  const offset = Math.max(40, Math.min(120, Math.max(dx, dy) * 0.45));

  const c1x = from.x + (from.side === 'right' ? offset : from.side === 'left' ? -offset : 0);
  const c1y = from.y + (from.side === 'bottom' ? offset : from.side === 'top' ? -offset : 0);
  const c2x = to.x + (to.side === 'right' ? offset : to.side === 'left' ? -offset : 0);
  const c2y = to.y + (to.side === 'bottom' ? offset : to.side === 'top' ? -offset : 0);

  return `M${from.x},${from.y} C${c1x},${c1y} ${c2x},${c2y} ${to.x},${to.y}`;
}

export default function InfiniteCanvas({ snapshot }: InfiniteCanvasProps): JSX.Element {
  const { placed, connections, selectedBlockId, telemetry, userControls, topology } = snapshot;
  const svgRef = useRef<SVGSVGElement>(null);
  const worldRef = useRef<SVGGElement>(null);
  const gridPatternRef = useRef<SVGPatternElement>(null);
  const zoomLabelRef = useRef<HTMLSpanElement>(null);
  const blocksById = new Map(placed.map((block) => [block.id, block]));

  const controls = solverControls(topology, userControls);
  const rodInsertion = userControls.scram ? 1 : controls.rodInsertion;
  const pipeColour = coolantPipeColour(telemetry.fuelTempC);
  const flowDurationS = Math.min(6, 0.6 / Math.max(controls.pumpFlowMultiplier, 0.05));
  const thermalMw = telemetry.thermalPowerW / 1e6;
  const primaryPressureBar = Math.max(80, Math.min(175, 155 + (telemetry.coolantTempC - 315) * 0.4));

  const viewportRef = useRef<Viewport>({ panX: 0, panY: 0, zoom: 1 });
  const isPanning = useRef(false);
  const panStart = useRef({ x: 0, y: 0 });
  const viewportStart = useRef<Viewport>({ panX: 0, panY: 0, zoom: 1 });

  const wireMode = useRef(false);
  const wireFrom = useRef<(PortRef & { direction: 'in' | 'out' }) | null>(null);
  const [pendingPort, setPendingPort] = useState<(PortRef & { direction: 'in' | 'out' }) | null>(
    null
  );
  const [wireCursor, setWireCursor] = useState<{ x: number; y: number } | null>(null);
  const [hoveredWireKey, setHoveredWireKey] = useState<string | null>(null);
  const [cutHoverKey, setCutHoverKey] = useState<string | null>(null);
  const [connectionProblem, setConnectionProblem] = useState<string | null>(null);
  const [hoveredDetailBlockId, setHoveredDetailBlockId] = useState<string | null>(null);
  const hoverTimerRef = useRef<number | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    kind: 'wire' | 'block' | 'canvas';
    from?: PortRef;
    to?: PortRef;
    blockId?: string;
  } | null>(null);

  const clearHoverDetail = useCallback((): void => {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    setHoveredDetailBlockId(null);
  }, []);

  const scheduleHoverDetail = useCallback(
    (blockId: string): void => {
      if (hoverTimerRef.current !== null) {
        window.clearTimeout(hoverTimerRef.current);
      }
      setHoveredDetailBlockId((current) => (current === blockId ? current : null));
      hoverTimerRef.current = window.setTimeout(() => {
        hoverTimerRef.current = null;
        setHoveredDetailBlockId(blockId);
      }, HOVER_DETAIL_DELAY_MS);
    },
    [],
  );

  useEffect(() => {
    return () => {
      if (hoverTimerRef.current !== null) {
        window.clearTimeout(hoverTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        wireMode.current = false;
        wireFrom.current = null;
        setPendingPort(null);
        setWireCursor(null);
        setContextMenu(null);
      } else if (
        (event.key === 'Delete' || event.key === 'Backspace') &&
        selectedBlockId &&
        !(event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement)
      ) {
        appStore.removeBlock(selectedBlockId);
        appStore.selectBlock(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedBlockId]);

  const applyViewport = useCallback((): void => {
    const viewport = viewportRef.current;
    const transform = `translate(${viewport.panX},${viewport.panY}) scale(${viewport.zoom})`;
    if (worldRef.current) {
      worldRef.current.setAttribute('transform', transform);
    }
    if (gridPatternRef.current) {
      gridPatternRef.current.setAttribute('patternTransform', transform);
    }
    if (zoomLabelRef.current) {
      zoomLabelRef.current.textContent = `${Math.round(viewport.zoom * 100)}%`;
    }
  }, []);

  const handleResetView = useCallback((): void => {
    const svg = svgRef.current;
    const rect = svg?.getBoundingClientRect();
    if (!rect || placed.length === 0) {
      viewportRef.current = { panX: 0, panY: 0, zoom: 1 };
      applyViewport();
      return;
    }
    const { minX, minY, maxX, maxY } = placedBounds(placed);
    const worldCenterX = (minX + maxX) / 2;
    const worldCenterY = (minY + maxY) / 2;
    viewportRef.current = {
      zoom: 1,
      panX: rect.width / 2 - worldCenterX,
      panY: rect.height / 2 - worldCenterY,
    };
    applyViewport();
  }, [applyViewport, placed]);

  const handleFitAll = useCallback((): void => {
    const svg = svgRef.current;
    if (!svg || placed.length === 0) {
      handleResetView();
      return;
    }
    const rect = svg.getBoundingClientRect();
    const { minX, minY, maxX, maxY } = placedBounds(placed);
    const availW = Math.max(200, rect.width - 40);
    const availH = Math.max(200, rect.height - 56);
    const zoom = clampZoom(Math.min(1.15, Math.min(availW / (maxX - minX), availH / (maxY - minY))));
    const worldCenterX = (minX + maxX) / 2;
    const worldCenterY = (minY + maxY) / 2;
    viewportRef.current = {
      zoom,
      panX: rect.width / 2 - worldCenterX * zoom,
      panY: rect.height / 2 - worldCenterY * zoom,
    };
    applyViewport();
  }, [applyViewport, handleResetView, placed]);

  const didInitialFit = useRef(false);
  const fitAllRef = useRef(handleFitAll);
  fitAllRef.current = handleFitAll;

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const tryInitialFit = (): void => {
      if (didInitialFit.current) return;
      const rect = svg.getBoundingClientRect();
      if (rect.width <= 40 || rect.height <= 40) return;
      didInitialFit.current = true;
      fitAllRef.current();
    };
    tryInitialFit();
    const observer = new ResizeObserver(tryInitialFit);
    observer.observe(svg);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    applyViewport();
  }, [applyViewport, placed, connections]);

  const handleWheel = useCallback(
    (event: React.WheelEvent): void => {
      event.preventDefault();
      clearHoverDetail();
      const svg = svgRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      const screen = { x: event.clientX - rect.left, y: event.clientY - rect.top };
      const nextZoom = clampZoom(viewportRef.current.zoom * (event.deltaY > 0 ? 0.9 : 1 / 0.9));
      const world = screenToWorld(viewportRef.current, screen.x, screen.y);
      viewportRef.current = {
        zoom: nextZoom,
        panX: screen.x - world.x * nextZoom,
        panY: screen.y - world.y * nextZoom,
      };
      applyViewport();
    },
    [applyViewport]
  );

  useEffect(() => {
    const container = svgRef.current;
    if (!container) return;
    const handler = (event: WheelEvent): void => {
      handleWheel(event as unknown as React.WheelEvent);
    };
    container.addEventListener('wheel', handler, { passive: false });
    return () => container.removeEventListener('wheel', handler);
  }, [handleWheel]);

  const handlePointerDown = useCallback((event: React.PointerEvent): void => {
    if (event.button !== 0) return;
    clearHoverDetail();
    setContextMenu(null);
    const target = event.target as HTMLElement;
    if (target.closest('.port, .block-node, .context-menu, .wire-cut-btn, .viewport-hud')) return;
    wireMode.current = false;
    wireFrom.current = null;
    setPendingPort(null);
    setWireCursor(null);
    isPanning.current = true;
    panStart.current = { x: event.clientX, y: event.clientY };
    viewportStart.current = viewportRef.current;
    (event.target as Element).setPointerCapture(event.pointerId);
  }, []);

  const handlePointerMove = useCallback(
    (event: React.PointerEvent): void => {
      if (wireMode.current && svgRef.current) {
        const rect = svgRef.current.getBoundingClientRect();
        const world = screenToWorld(
          viewportRef.current,
          event.clientX - rect.left,
          event.clientY - rect.top
        );
        setWireCursor(world);
      }
      if (!isPanning.current) return;
      viewportRef.current = {
        zoom: viewportStart.current.zoom,
        panX: viewportStart.current.panX + (event.clientX - panStart.current.x),
        panY: viewportStart.current.panY + (event.clientY - panStart.current.y),
      };
      applyViewport();
    },
    [applyViewport]
  );

  const handlePointerUp = useCallback((event: React.PointerEvent): void => {
    if (!isPanning.current) return;
    isPanning.current = false;
    try {
      (event.target as Element).releasePointerCapture(event.pointerId);
    } catch {
      // ignore
    }
  }, []);

  const handleDragOver = (event: React.DragEvent): void => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  };

  const handleDrop = (event: React.DragEvent): void => {
    event.preventDefault();
    const kind = event.dataTransfer.getData('text/plain') as BlockKind;
    if (!kind) return;
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const world = screenToWorld(
      viewportRef.current,
      event.clientX - rect.left,
      event.clientY - rect.top
    );
    appStore.placeBlock(kind, snapToGrid(world.x), snapToGrid(world.y));
  };

  const handleBlockPointerDown = useCallback(
    (event: React.PointerEvent, block: PlacedBlock): void => {
      if (event.button !== 0) return;
      const target = event.target as HTMLElement;
      if (target.closest('.port, .block-remove')) return;
      event.stopPropagation();
      clearHoverDetail();
      setContextMenu(null);
      appStore.selectBlock(block.id);

      const startPointer = { x: event.clientX, y: event.clientY };
      const startPos = { x: block.x, y: block.y };

      const onMove = (pointer: PointerEvent): void => {
        const dx = (pointer.clientX - startPointer.x) / viewportRef.current.zoom;
        const dy = (pointer.clientY - startPointer.y) / viewportRef.current.zoom;
        appStore.moveBlock(
          block.id,
          snapToGrid(startPos.x + dx),
          snapToGrid(startPos.y + dy)
        );
      };

      const onUp = (): void => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    },
    []
  );

  const portOffsets = useCallback(
    (spec: ReturnType<typeof blockSpec>): PortOffset[] => {
      const custom: Record<string, Record<string, PortOffset>> = {
        'control-rods': {
          'rod-drive': { portId: 'rod-drive', cx: 60, cy: 112, side: 'bottom' },
        },
        'reactor-core': {
          'rod-drive': { portId: 'rod-drive', cx: 60, cy: 8, side: 'top' },
          'coolant-in': { portId: 'coolant-in', cx: 12, cy: 78, side: 'left' },
          'coolant-out': { portId: 'coolant-out', cx: 108, cy: 42, side: 'right' },
          'steam-out': { portId: 'steam-out', cx: 108, cy: 78, side: 'right' },
        },
        'heat-sink': {
          'hot-in': { portId: 'hot-in', cx: 12, cy: 60, side: 'left' },
          'cold-out': { portId: 'cold-out', cx: 60, cy: 106, side: 'bottom' },
        },
        'coolant-pump': {
          suction: { portId: 'suction', cx: 108, cy: 30, side: 'right' },
          discharge: { portId: 'discharge', cx: 12, cy: 60, side: 'left' },
        },
        'power-grid': {
          'steam-in': { portId: 'steam-in', cx: 12, cy: 60, side: 'left' },
        },
        'turbine-generator': {
          'steam-in': { portId: 'steam-in', cx: 14, cy: 60, side: 'left' },
          'steam-out': { portId: 'steam-out', cx: 60, cy: 106, side: 'bottom' },
        },
        condenser: {
          'exhaust-in': { portId: 'exhaust-in', cx: 60, cy: 14, side: 'top' },
          'condensate-out': { portId: 'condensate-out', cx: 14, cy: 60, side: 'left' },
        },
        'feedwater-pump': {
          suction: { portId: 'suction', cx: 106, cy: 60, side: 'right' },
          discharge: { portId: 'discharge', cx: 14, cy: 60, side: 'left' },
        },
      };

      const kindMap = custom[spec.kind];
      if (kindMap) {
        return spec.ports.map(
          (port) =>
            kindMap[port.id] ?? {
              portId: port.id,
              cx: 60,
              cy: port.direction === 'out' ? 112 : 8,
              side: port.direction === 'out' ? 'bottom' : 'top',
            }
        );
      }
      return spec.ports.map((port) => ({
        portId: port.id,
        cx: 60,
        cy: port.direction === 'out' ? 112 : 8,
        side: port.direction === 'out' ? 'bottom' : 'top',
      }));
    },
    []
  );

  const portPosition = useCallback(
    (block: PlacedBlock, portId: string): (PortOffset & { x: number; y: number }) | null => {
      const spec = blockSpec(block.kind);
      const entry = portOffsets(spec).find((o) => o.portId === portId);
      if (!entry) return null;
      return { ...entry, x: block.x + entry.cx, y: block.y + entry.cy };
    },
    [portOffsets]
  );

  const handlePortClick = useCallback(
    (event: React.PointerEvent, blockId: string, portId: string, direction: 'in' | 'out'): void => {
      event.stopPropagation();

      if (!wireMode.current) {
        wireMode.current = true;
        wireFrom.current = { blockId, portId, direction };
        setPendingPort({ blockId, portId, direction });
        const block = blocksById.get(blockId);
        const pos = block ? portPosition(block, portId) : null;
        if (pos) setWireCursor({ x: pos.x, y: pos.y });
        appStore.selectBlock(blockId);
        return;
      }

      const from = wireFrom.current;
      wireMode.current = false;
      wireFrom.current = null;
      setPendingPort(null);
      setWireCursor(null);
      if (!from || (from.blockId === blockId && from.portId === portId)) {
        const existing = connections.find(
          (c) =>
            (c.from.blockId === blockId && c.from.portId === portId) ||
            (c.to.blockId === blockId && c.to.portId === portId)
        );
        if (existing) appStore.disconnect(existing.from, existing.to);
        return;
      }

      const sourceBlock = blocksById.get(from.blockId);
      const targetBlock = blocksById.get(blockId);
      if (!sourceBlock || !targetBlock) return;

      const reversed = from.direction === 'in' && direction === 'out';
      const error = reversed
        ? appStore.connect({ blockId, portId }, { blockId: from.blockId, portId: from.portId })
        : appStore.connect({ blockId: from.blockId, portId: from.portId }, { blockId, portId });

      if (error) {
        setConnectionProblem(error.message);
        window.setTimeout(() => setConnectionProblem(null), 2600);
      }
    },
    [blocksById, connections, portPosition]
  );

  const connectionColour = (medium: string): string => {
    if (medium === 'coolant') return 'var(--medium-coolant)';
    if (medium === 'steam') return 'var(--medium-steam)';
    return 'var(--medium-control)';
  };

  return (
    <div
      className={`canvas-viewport ${pendingPort ? 'canvas-viewport--wiring' : ''}`}
      onDrop={handleDrop}
      onDragOver={handleDragOver}
      onPointerDown={handlePointerDown}
      onContextMenu={(event) => {
        event.preventDefault();
        if (wireMode.current) {
          wireMode.current = false;
          wireFrom.current = null;
          setPendingPort(null);
          setWireCursor(null);
          return;
        }
        const rect = event.currentTarget.getBoundingClientRect();
        setContextMenu({
          x: event.clientX - rect.left,
          y: event.clientY - rect.top,
          kind: 'canvas',
        });
      }}
      style={{ touchAction: 'none' }}
    >
      {connectionProblem && (
        <div className="connection-notice" role="alert" aria-live="polite">
          Connection refused: {connectionProblem}
        </div>
      )}
      <svg
        ref={svgRef}
        className="canvas-svg"
        width="100%"
        height="100%"
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerUp}
      >
        <defs>
          <pattern
            id="blueprint-minor-grid"
            width={GRID_SIZE}
            height={GRID_SIZE}
            patternUnits="userSpaceOnUse"
          >
            <path
              d={`M ${GRID_SIZE} 0 L 0 0 0 ${GRID_SIZE}`}
              fill="none"
              stroke="rgba(56, 189, 248, 0.10)"
              strokeWidth="0.75"
            />
          </pattern>
          <pattern
            ref={gridPatternRef}
            id="swiss-dot-grid"
            x="0"
            y="0"
            width={GRID_SIZE * 5}
            height={GRID_SIZE * 5}
            patternUnits="userSpaceOnUse"
          >
            <rect width={GRID_SIZE * 5} height={GRID_SIZE * 5} fill="url(#blueprint-minor-grid)" />
            <path
              d={`M ${GRID_SIZE * 5} 0 L 0 0 0 ${GRID_SIZE * 5}`}
              fill="none"
              stroke="rgba(56, 189, 248, 0.22)"
              strokeWidth="1"
            />
          </pattern>
        </defs>

        <rect x="0" y="0" width="100%" height="100%" fill="url(#swiss-dot-grid)" />

        <g ref={worldRef} className="world-layer">
          {connections.map((connection) => {
            const fromBlock = blocksById.get(connection.from.blockId);
            const toBlock = blocksById.get(connection.to.blockId);
            if (!fromBlock || !toBlock) return null;
            const fromPort = blockSpec(fromBlock.kind).ports.find(
              (p) => p.id === connection.from.portId
            );
            const toPort = blockSpec(toBlock.kind).ports.find(
              (p) => p.id === connection.to.portId
            );
            if (!fromPort || !toPort) return null;

            const fromPos = portPosition(fromBlock, connection.from.portId);
            const toPos = portPosition(toBlock, connection.to.portId);
            if (!fromPos || !toPos) return null;

            const colour =
              fromPort.medium === 'coolant' ? pipeColour : connectionColour(fromPort.medium);
            const flowing = fromPort.medium === 'coolant' && controls.pumpFlowMultiplier > 0;
            const wireKey = `${connection.from.blockId}-${connection.from.portId}-${connection.to.blockId}-${connection.to.portId}`;
            const isHovered = hoveredWireKey === wireKey;
            const isCutHovered = cutHoverKey === wireKey;
            const pathD = wirePath(fromPos, toPos);
            const midX = (fromPos.x + toPos.x) / 2;
            const midY = (fromPos.y + toPos.y) / 2;

            return (
              <g
                key={wireKey}
                className={`wire-group ${isHovered ? 'wire-group--hover' : ''}`}
                onPointerEnter={() => setHoveredWireKey(wireKey)}
                onPointerLeave={() => {
                  setHoveredWireKey((prev) => (prev === wireKey ? null : prev));
                  setCutHoverKey((prev) => (prev === wireKey ? null : prev));
                }}
                onContextMenu={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  const rect = svgRef.current?.getBoundingClientRect();
                  if (!rect) return;
                  setContextMenu({
                    x: event.clientX - rect.left,
                    y: event.clientY - rect.top,
                    kind: 'wire',
                    from: connection.from,
                    to: connection.to,
                  });
                }}
              >
                <path d={pathD} stroke="transparent" strokeWidth={14} fill="none" />
                <path
                  className={`connection-path ${flowing ? 'connection-path--flow' : ''} ${isCutHovered ? 'connection-path--cut' : ''}`}
                  d={pathD}
                  stroke={isCutHovered ? 'var(--status-critical)' : colour}
                  style={
                    flowing && !isCutHovered
                      ? { animationDuration: `${flowDurationS.toFixed(2)}s` }
                      : undefined
                  }
                />
                {isHovered && (
                  <g
                    className="wire-cut-btn"
                    transform={`translate(${midX}, ${midY})`}
                    role="button"
                    aria-label="Disconnect wire"
                    onPointerEnter={() => setCutHoverKey(wireKey)}
                    onPointerLeave={() => setCutHoverKey(null)}
                    onPointerDown={(event) => {
                      event.stopPropagation();
                      appStore.disconnect(connection.from, connection.to);
                      setHoveredWireKey(null);
                      setCutHoverKey(null);
                    }}
                  >
                    <circle r={9} fill="#1b2028" stroke="var(--status-critical)" strokeWidth={1.5} />
                    <path
                      d="M-3 -3 L3 3 M3 -3 L-3 3"
                      stroke="var(--status-critical)"
                      strokeWidth={1.8}
                      strokeLinecap="round"
                    />
                  </g>
                )}
              </g>
            );
          })}

          {pendingPort &&
            wireCursor &&
            (() => {
              const fromBlock = blocksById.get(pendingPort.blockId);
              const fromPos = fromBlock ? portPosition(fromBlock, pendingPort.portId) : null;
              if (!fromPos) return null;
              const fromPort = blockSpec(fromBlock!.kind).ports.find(
                (p) => p.id === pendingPort.portId
              );
              const colour = fromPort ? connectionColour(fromPort.medium) : 'var(--medium-coolant)';
              return (
                <path
                  className="connection-preview"
                  d={`M${fromPos.x},${fromPos.y} L${wireCursor.x},${wireCursor.y}`}
                  stroke={colour}
                />
              );
            })()}

          {placed.map((block) => {
            const spec = blockSpec(block.kind);
            const isSelected = selectedBlockId === block.id;
            const offsets = portOffsets(spec);

            return (
              <g
                key={block.id}
                className={`block-node pid-node pid-node--${block.kind} ${isSelected ? 'block-node--selected' : ''}`}
                transform={`translate(${block.x}, ${block.y})`}
                onPointerEnter={() => scheduleHoverDetail(block.id)}
                onPointerLeave={clearHoverDetail}
                onPointerDown={(event) => handleBlockPointerDown(event, block)}
                onContextMenu={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  const rect = svgRef.current?.getBoundingClientRect();
                  if (!rect) return;
                  appStore.selectBlock(block.id);
                  setContextMenu({
                    x: event.clientX - rect.left,
                    y: event.clientY - rect.top,
                    kind: 'block',
                    blockId: block.id,
                  });
                }}
              >
                {/* Transparent hit area so borderless SVGs (like Condenser) are always draggable */}
                <rect
                  x={0}
                  y={0}
                  width={BLOCK_WIDTH}
                  height={BLOCK_HEIGHT}
                  fill="transparent"
                  pointerEvents="all"
                />

                {/* Flat instrument card: transparent by default, crisp hairline on hover/select */}
                <rect
                  className="pid-node__card"
                  x={0}
                  y={0}
                  width={BLOCK_WIDTH}
                  height={BLOCK_HEIGHT}
                  rx={4}
                />

                {/* Subtle centered accent tick identifying component kind */}
                <rect
                  className="pid-node__accent"
                  x={24}
                  y={0}
                  width={BLOCK_WIDTH - 48}
                  height={2}
                  rx={1}
                />

                {/* Borderless P&ID SVG per real component */}
                {block.kind === 'reactor-core' && (
                  <ReactorVesselSvg temperature={telemetry.fuelTempC} rodInsertion={rodInsertion} />
                )}
                {block.kind === 'control-rods' && (
                  <PressurizerSvg pressure={primaryPressureBar} heaterActive={primaryPressureBar < 154} />
                )}
                {block.kind === 'coolant-pump' && (
                  <PrimaryPumpSvg
                    isActive={!userControls.pumpFailed && controls.pumpFlowMultiplier > 0}
                    flowRate={controls.pumpFlowMultiplier}
                  />
                )}
                {block.kind === 'heat-sink' && (
                  <SteamGeneratorSvg
                    heatTransfer={Math.max(0, Math.min(1, thermalMw / 3200))}
                    waterLevel={userControls.pumpFailed ? 0.35 : 0.65}
                  />
                )}
                {block.kind === 'power-grid' && (
                  <PowerGridSvg
                    gridConnected={topology.gridConnected}
                    loadMw={topology.gridConnected ? thermalMw * 0.33 : 0}
                  />
                )}
                {block.kind === 'turbine-generator' && (
                  <TurbineGeneratorSvg
                    rpm={
                      topology.gridConnected && thermalMw > 50
                        ? Math.min(3600, 1800 + ((thermalMw * 0.33) / 1000) * 1800)
                        : 0
                    }
                    outputMw={topology.gridConnected && thermalMw > 50 ? thermalMw * 0.33 : 0}
                    isSpinning={topology.gridConnected && thermalMw > 50}
                  />
                )}
                {block.kind === 'condenser' && (
                  <CondenserSvg
                    heatLoad={Math.max(0, Math.min(1, (telemetry.coolantTempC - 280) / 120))}
                    coolingActive={!userControls.heatSinkDisconnected}
                  />
                )}
                {block.kind === 'feedwater-pump' && (
                  <FeedwaterPumpSvg
                    isActive={!userControls.pumpFailed && controls.pumpFlowMultiplier > 0}
                    flowRate={controls.pumpFlowMultiplier}
                  />
                )}

                {/* Compact monospace label + live telemetry */}
                <text x={60} y={132} className="pid-node__label">
                  {spec.label.toUpperCase()}
                </text>
                <text x={60} y={146} className="pid-node__readout">
                  {block.kind === 'reactor-core' && `${telemetry.fuelTempC.toFixed(1)} °C`}
                  {block.kind === 'control-rods' && `${Math.round(rodInsertion * 100)}% ROD`}
                  {block.kind === 'coolant-pump' &&
                    (userControls.pumpFailed
                      ? 'TRIPPED'
                      : `${Math.round(controls.pumpFlowMultiplier * 100)}% FLOW`)}
                  {block.kind === 'heat-sink' && `${thermalMw.toFixed(0)} MWth`}
                  {block.kind === 'power-grid' &&
                    (topology.gridConnected ? `${(thermalMw * 0.33).toFixed(0)} MWe` : 'OFFLINE')}
                  {block.kind === 'turbine-generator' &&
                    (topology.gridConnected && thermalMw > 50
                      ? `${(thermalMw * 0.33).toFixed(0)} MWe`
                      : 'IDLE')}
                  {block.kind === 'condenser' &&
                    (!userControls.heatSinkDisconnected
                      ? `${telemetry.coolantTempC.toFixed(1)} °C`
                      : 'ISOLATED')}
                  {block.kind === 'feedwater-pump' &&
                    (!userControls.pumpFailed && controls.pumpFlowMultiplier > 0 ? 'ACTIVE' : 'OFF')}
                </text>

                {/* Interactive ports for wiring */}
                {offsets.map((offset) => {
                  const port = spec.ports.find((p) => p.id === offset.portId)!;
                  const isOutput = port.direction === 'out';
                  return (
                    <g
                      key={port.id}
                      className={`port ${isOutput ? 'port--out' : 'port--in'}`}
                      onPointerDown={(event) =>
                        handlePortClick(event, block.id, port.id, port.direction)
                      }
                    >
                      <circle
                        cx={offset.cx}
                        cy={offset.cy}
                        r={PORT_RADIUS + 5}
                        fill="transparent"
                        pointerEvents="all"
                      />
                      <circle
                        className="port__circle"
                        cx={offset.cx}
                        cy={offset.cy}
                        r={PORT_RADIUS}
                      />
                      <text
                        className="port__label"
                        x={
                          offset.cx +
                          (offset.side === 'right' ? 10 : offset.side === 'left' ? -10 : 0)
                        }
                        y={
                          offset.cy +
                          (offset.side === 'top' ? -10 : offset.side === 'bottom' ? 14 : 3)
                        }
                        textAnchor={
                          offset.side === 'right'
                            ? 'start'
                            : offset.side === 'left'
                            ? 'end'
                            : 'middle'
                        }
                        fill="var(--text-steel)"
                        fontSize="9"
                      >
                        {port.label}
                      </text>
                    </g>
                  );
                })}
              </g>
            );
          })}
        </g>
      </svg>

      {contextMenu && (
        <div
          className="context-menu"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          role="menu"
          onPointerDown={(event) => event.stopPropagation()}
        >
          {contextMenu.kind === 'wire' && contextMenu.from && contextMenu.to && (
            <button
              type="button"
              className="context-menu__item context-menu__item--danger"
              onClick={() => {
                appStore.disconnect(contextMenu.from!, contextMenu.to!);
                setContextMenu(null);
              }}
            >
              Disconnect wire
            </button>
          )}
          {contextMenu.kind === 'block' && contextMenu.blockId && (
            <>
              <button
                type="button"
                className="context-menu__item"
                onClick={() => {
                  appStore.selectBlock(contextMenu.blockId!);
                  setContextMenu(null);
                }}
              >
                Inspect block
              </button>
              <button
                type="button"
                className="context-menu__item context-menu__item--danger"
                onClick={() => {
                  appStore.removeBlock(contextMenu.blockId!);
                  appStore.selectBlock(null);
                  setContextMenu(null);
                }}
              >
                Delete block
              </button>
            </>
          )}
          {contextMenu.kind === 'canvas' && (
            <button
              type="button"
              className="context-menu__item"
              onClick={() => {
                handleResetView();
                setContextMenu(null);
              }}
            >
              Reset view (100%)
            </button>
          )}
        </div>
      )}

      <div
        className="viewport-hud"
        aria-label="Viewport navigation"
        onPointerDown={(event) => event.stopPropagation()}
      >
        <span ref={zoomLabelRef} className="viewport-hud__zoom">
          100%
        </span>
        <button type="button" className="button button--compact" onClick={handleFitAll}>
          FIT ALL
        </button>
        <button type="button" className="button button--compact" onClick={handleResetView}>
          RESET
        </button>
      </div>

      {(() => {
        const hoverBlock = hoveredDetailBlockId ? blocksById.get(hoveredDetailBlockId) : undefined;
        if (!hoverBlock || contextMenu || pendingPort) return null;
        const spec = blockSpec(hoverBlock.kind);
        const vp = viewportRef.current;
        const svgRect = svgRef.current?.getBoundingClientRect();
        const viewW = svgRect?.width || 800;
        const viewH = svgRect?.height || 600;
        const rightX = vp.panX + (hoverBlock.x + BLOCK_WIDTH + 14) * vp.zoom;
        const leftX = vp.panX + hoverBlock.x * vp.zoom - HOVER_CARD_WIDTH - 14;
        const cardX = rightX + HOVER_CARD_WIDTH <= viewW - 12 ? rightX : Math.max(12, leftX);
        const cardY = Math.max(
          12,
          Math.min(viewH - HOVER_CARD_HEIGHT - 12, vp.panY + hoverBlock.y * vp.zoom),
        );

        const wiredCount = connections.filter(
          (conn) => conn.from.blockId === hoverBlock.id || conn.to.blockId === hoverBlock.id,
        ).length;

        const detailStatus = (() => {
          switch (hoverBlock.kind) {
            case 'reactor-core':
              return userControls.scram ? 'SCRAM' : `${thermalMw.toFixed(0)} MWth`;
            case 'control-rods':
              return `${Math.round(rodInsertion * 100)}% IN`;
            case 'coolant-pump':
              return userControls.pumpFailed ? 'TRIPPED' : 'RUNNING';
            case 'heat-sink':
            case 'condenser':
              return userControls.heatSinkDisconnected ? 'ISOLATED' : 'ACTIVE';
            case 'power-grid':
            case 'turbine-generator':
              return topology.gridConnected ? 'ONLINE' : 'OFFLINE';
            case 'feedwater-pump':
              return !userControls.pumpFailed && controls.pumpFlowMultiplier > 0 ? 'ACTIVE' : 'OFF';
          }
        })();

        const detailMetrics: { label: string; value: string }[] = (() => {
          switch (hoverBlock.kind) {
            case 'reactor-core':
              return [
                { label: 'Fuel temp', value: `${telemetry.fuelTempC.toFixed(1)} °C` },
                { label: 'Coolant temp', value: `${telemetry.coolantTempC.toFixed(1)} °C` },
              ];
            case 'control-rods':
              return [
                { label: 'Insertion', value: `${Math.round(rodInsertion * 100)}%` },
                { label: 'Rod link', value: topology.rodControlConnected ? 'Wired' : 'Unwired' },
              ];
            case 'coolant-pump':
              return [
                { label: 'Pump flow', value: `${Math.round(controls.pumpFlowMultiplier * 100)}%` },
                { label: 'Coolant loop', value: topology.closedCoolantLoop ? 'Closed' : 'Open' },
              ];
            case 'heat-sink':
              return [
                { label: 'Thermal load', value: `${thermalMw.toFixed(0)} MWth` },
                { label: 'Loop', value: topology.closedCoolantLoop ? 'Closed' : 'Open' },
              ];
            case 'power-grid':
            case 'turbine-generator':
              return [
                {
                  label: 'Electric out',
                  value: topology.gridConnected ? `${(thermalMw * 0.33).toFixed(0)} MWe` : '0 MWe',
                },
                { label: 'Steam link', value: topology.gridConnected ? 'Connected' : 'Offline' },
              ];
            case 'condenser':
              return [
                { label: 'Coolant temp', value: `${telemetry.coolantTempC.toFixed(1)} °C` },
                { label: 'Cooling', value: userControls.heatSinkDisconnected ? 'Cut' : 'Active' },
              ];
            case 'feedwater-pump':
              return [
                { label: 'Feed flow', value: `${Math.round(controls.pumpFlowMultiplier * 100)}%` },
                { label: 'Trip state', value: userControls.pumpFailed ? 'Fault' : 'OK' },
              ];
          }
        })();

        return (
          <div
            className="canvas-hover-detail"
            role="tooltip"
            style={{ left: cardX, top: cardY }}
          >
            <div
              className="canvas-hover-detail__accent"
              style={{ background: `var(--kind-${hoverBlock.kind})` }}
            />
            <div className="canvas-hover-detail__head">
              <span className="canvas-hover-detail__title">{spec.label}</span>
              <span className="canvas-hover-detail__status">{detailStatus}</span>
            </div>
            <p className="canvas-hover-detail__summary">{spec.summary}</p>
            <dl className="canvas-hover-detail__metrics">
              {detailMetrics.map((row) => (
                <div key={row.label}>
                  <dt>{row.label}</dt>
                  <dd>{row.value}</dd>
                </div>
              ))}
              <div>
                <dt>Connections</dt>
                <dd>{wiredCount} / {spec.ports.length} ports</dd>
              </div>
            </dl>
            <div className="canvas-hover-detail__hint">Click to tune · Right-click for actions</div>
          </div>
        );
      })()}
    </div>
  );
}
