/**
 * Mutable workbench store.
 *
 * The render loop advances the solver in place; React receives a throttled
 * snapshot instead of a re-render per frame. No framework state library is
 * needed for one singleton with one snapshot.
 */

import { useSyncExternalStore } from 'react';
import { predictSurrogate, type SurrogatePrediction } from '../engine/neuralPredictor';
import {
  REACTOR_PRESETS,
  createInitialState,
  type ReactorPreset,
  type ReactorState,
} from '../engine/rk4Solver';
import { reactorStatus, type SafetyStatus } from '../engine/reactorStatus';
import { DEFAULT_RELEASE_SCENARIO, type PlumeScenario } from '../engine/plumeField';
import {
  checkConnection,
  evaluateTopology,
  solverControls,
  type Connection,
  type PlacedBlock,
  type TopologyEvaluation,
  type TopologyProblem,
  type UserControls,
} from '../engine/topologyEvaluator';
import { TelemetryBuffer } from './physicsBuffer';
import { advanceFrame } from './simulation';
import { snapToGrid } from './viewport';

/** React sees a new snapshot every fourth frame, about 15 times per second. */
export const SNAPSHOT_INTERVAL_FRAMES = 4;

/** The two work modes of the application. */
export type WorkMode = 'workbench' | 'impact';

export interface Telemetry {
  timeS: number;
  fuelTempC: number;
  thermalPowerW: number;
  coolantTempC: number;
  reactivity: number;
  electricPowerW: number;
  voidFraction: number;
}

export interface AppSnapshot {
  presetId: string;
  mode: WorkMode;
  scenario: PlumeScenario;
  status: SafetyStatus;
  prediction: SurrogatePrediction | null;
  telemetry: Telemetry;
  fps: number;
  paused: boolean;
  userControls: UserControls;
  placed: PlacedBlock[];
  connections: Connection[];
  topology: TopologyEvaluation;
  selectedBlockId: string | null;
}

const DEFAULT_PLACED: PlacedBlock[] = [
  { id: 'block-reactor-core', kind: 'reactor-core', x: 200, y: 220 },
  { id: 'block-control-rods', kind: 'control-rods', x: 200, y: 60 },
  { id: 'block-heat-sink', kind: 'heat-sink', x: 460, y: 220 },
  { id: 'block-coolant-pump', kind: 'coolant-pump', x: 460, y: 420 },
  { id: 'block-power-grid', kind: 'power-grid', x: 720, y: 220 },
];

const DEFAULT_CONNECTIONS: Connection[] = [
  { from: { blockId: 'block-reactor-core', portId: 'coolant-out' }, to: { blockId: 'block-heat-sink', portId: 'hot-in' } },
  { from: { blockId: 'block-heat-sink', portId: 'cold-out' }, to: { blockId: 'block-coolant-pump', portId: 'suction' } },
  { from: { blockId: 'block-coolant-pump', portId: 'discharge' }, to: { blockId: 'block-reactor-core', portId: 'coolant-in' } },
  { from: { blockId: 'block-control-rods', portId: 'rod-drive' }, to: { blockId: 'block-reactor-core', portId: 'rod-drive' } },
  { from: { blockId: 'block-reactor-core', portId: 'steam-out' }, to: { blockId: 'block-power-grid', portId: 'steam-in' } },
];

const DEFAULT_USER_CONTROLS: UserControls = {
  rodInsertion: 0,
  pumpFlowMultiplier: 1,
  scram: false,
  pumpFailed: false,
  heatSinkDisconnected: false,
};

class WorkbenchStore {
  private presetId = 'MODERN_PWR';
  private preset: ReactorPreset = REACTOR_PRESETS.MODERN_PWR;
  private state: ReactorState = createInitialState(this.preset);
  private prediction: SurrogatePrediction | null = null;
  private userControls: UserControls = { ...DEFAULT_USER_CONTROLS };
  private placed: PlacedBlock[] = DEFAULT_PLACED.map((block) => ({ ...block }));
  private connections: Connection[] = DEFAULT_CONNECTIONS.map((connection) => ({
    from: { ...connection.from },
    to: { ...connection.to },
  }));
  private topology: TopologyEvaluation = evaluateTopology(this.placed, this.connections);
  private selectedBlockId: string | null = null;
  private paused = false;
  private fps = 0;
  private mode: WorkMode = 'workbench';
  private scenario: PlumeScenario = { ...DEFAULT_RELEASE_SCENARIO };

  private readonly buffer = new TelemetryBuffer();
  private readonly listeners = new Set<() => void>();
  private readonly frameListeners = new Set<() => void>();
  private snapshot: AppSnapshot = this.buildSnapshot();

  private rafId: number | null = null;
  private frameCount = 0;
  private fpsWindowStart = 0;
  private fpsWindowFrames = 0;

  private buildSnapshot(): AppSnapshot {
    return {
      presetId: this.presetId,
      mode: this.mode,
      scenario: { ...this.scenario },
      status: reactorStatus(this.preset, this.state),
      prediction: this.prediction,
      telemetry: {
        timeS: this.state.timeS,
        fuelTempC: this.state.fuelTempC,
        thermalPowerW: this.state.thermalPowerW,
        coolantTempC: this.state.coolantTempC,
        reactivity: this.state.reactivity,
        electricPowerW: this.state.electricPowerW,
        voidFraction: this.state.voidFraction,
      },
      fps: this.fps,
      paused: this.paused,
      userControls: { ...this.userControls },
      placed: this.placed.map((block) => ({ ...block })),
      connections: this.connections.map((connection) => ({
        from: { ...connection.from },
        to: { ...connection.to },
      })),
      topology: { ...this.topology },
      selectedBlockId: this.selectedBlockId,
    };
  }

  private publish(): void {
    this.snapshot = this.buildSnapshot();
    for (const listener of this.listeners) listener();
  }

  getSnapshot = (): AppSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Called after every animation frame, for canvases that draw outside React. */
  subscribeFrame = (listener: () => void): (() => void) => {
    this.frameListeners.add(listener);
    return () => {
      this.frameListeners.delete(listener);
    };
  };

  getBuffer = (): TelemetryBuffer => this.buffer;

  getPreset = (): ReactorPreset => this.preset;

  start = (): void => {
    if (this.rafId !== null) return;
    this.fpsWindowStart = performance.now();
    this.rafId = requestAnimationFrame(this.frame);
  };

  stop = (): void => {
    if (this.rafId === null) return;
    cancelAnimationFrame(this.rafId);
    this.rafId = null;
  };

  private frame = (timestamp: number): void => {
    this.rafId = requestAnimationFrame(this.frame);

    this.fpsWindowFrames += 1;
    const windowMs = timestamp - this.fpsWindowStart;
    if (windowMs >= 1000) {
      this.fps = Math.round((this.fpsWindowFrames * 1000) / windowMs);
      this.fpsWindowFrames = 0;
      this.fpsWindowStart = timestamp;
    }

    if (!this.paused) {
      const controls = solverControls(this.topology, this.userControls);
      this.state = advanceFrame(this.state, this.preset, controls);
      this.prediction = predictSurrogate(this.preset, this.state, controls);
      this.buffer.push([
        this.state.fuelTempC,
        this.state.thermalPowerW,
        this.state.coolantTempC,
        this.state.reactivity,
      ]);
    }

    this.frameCount += 1;
    for (const listener of this.frameListeners) listener();
    if (this.frameCount % SNAPSHOT_INTERVAL_FRAMES === 0) this.publish();
  };

  private refreshTopology(): void {
    this.topology = evaluateTopology(this.placed, this.connections);
  }

  setPreset = (presetId: string): void => {
    const preset = REACTOR_PRESETS[presetId];
    if (!preset) return;
    this.presetId = presetId;
    this.preset = preset;
    this.state = createInitialState(preset);
    this.prediction = null;
    this.buffer.clear();
    this.publish();
  };

  setRodInsertion = (rodInsertion: number): void => {
    this.userControls = { ...this.userControls, rodInsertion };
    this.publish();
  };

  setPumpFlow = (pumpFlowMultiplier: number): void => {
    this.userControls = { ...this.userControls, pumpFlowMultiplier };
    this.publish();
  };

  togglePumpFailed = (): void => {
    this.userControls = { ...this.userControls, pumpFailed: !this.userControls.pumpFailed };
    this.publish();
  };

  toggleHeatSinkDisconnected = (): void => {
    this.userControls = { ...this.userControls, heatSinkDisconnected: !this.userControls.heatSinkDisconnected };
    this.publish();
  };

  toggleScram = (): void => {
    this.userControls = { ...this.userControls, scram: !this.userControls.scram };
    this.publish();
  };

  togglePause = (): void => {
    this.paused = !this.paused;
    this.publish();
  };

  setMode = (mode: WorkMode): void => {
    if (this.mode === mode) return;
    this.mode = mode;
    this.publish();
  };

  updateScenario = (patch: Partial<PlumeScenario>): void => {
    this.scenario = { ...this.scenario, ...patch };
    this.publish();
  };

  selectBlock = (blockId: string | null): void => {
    this.selectedBlockId = blockId;
    this.publish();
  };

  placeBlock = (kind: PlacedBlock['kind'], x: number, y: number): void => {
    const existing = this.placed.find((block) => block.kind === kind);
    if (existing) {
      this.moveBlock(existing.id, x, y);
      return;
    }
    this.placed = [
      ...this.placed,
      { id: `block-${kind}-${this.placed.length}`, kind, x: snapToGrid(x), y: snapToGrid(y) },
    ];
    this.refreshTopology();
    this.publish();
  };

  moveBlock = (blockId: string, x: number, y: number): void => {
    this.placed = this.placed.map((block) =>
      block.id === blockId ? { ...block, x: snapToGrid(x), y: snapToGrid(y) } : block,
    );
    this.publish();
  };

  removeBlock = (blockId: string): void => {
    this.placed = this.placed.filter((block) => block.id !== blockId);
    this.connections = this.connections.filter(
      (connection) => connection.from.blockId !== blockId && connection.to.blockId !== blockId,
    );
    if (this.selectedBlockId === blockId) this.selectedBlockId = null;
    this.refreshTopology();
    this.publish();
  };

  connect = (from: { blockId: string; portId: string }, to: { blockId: string; portId: string }): TopologyProblem | null => {
    const problem = checkConnection(this.placed, this.connections, from, to);
    if (problem) return problem;
    this.connections = [...this.connections, { from: { ...from }, to: { ...to } }];
    this.refreshTopology();
    this.publish();
    return null;
  };

  disconnect = (from: { blockId: string; portId: string }, to: { blockId: string; portId: string }): boolean => {
    const before = this.connections.length;
    this.connections = this.connections.filter(
      (connection) =>
        !(
          connection.from.blockId === from.blockId &&
          connection.from.portId === from.portId &&
          connection.to.blockId === to.blockId &&
          connection.to.portId === to.portId
        ),
    );
    if (this.connections.length === before) return false;
    this.refreshTopology();
    this.publish();
    return true;
  };

  resetLayout = (): void => {
    this.placed = DEFAULT_PLACED.map((block) => ({ ...block }));
    this.connections = DEFAULT_CONNECTIONS.map((connection) => ({
      from: { ...connection.from },
      to: { ...connection.to },
    }));
    this.userControls = { ...DEFAULT_USER_CONTROLS };
    this.selectedBlockId = null;
    this.refreshTopology();
    this.publish();
  };
}

export const appStore = new WorkbenchStore();

export function useAppSnapshot(): AppSnapshot {
  return useSyncExternalStore(appStore.subscribe, appStore.getSnapshot, appStore.getSnapshot);
}
