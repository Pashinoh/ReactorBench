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
import {
  buildPlumeField,
  DEFAULT_RELEASE_SCENARIO,
  type PlumeScenario,
} from '../engine/plumeField';
import {
  evaluateMissionProgress,
  findMission,
  type MissionId,
} from '../engine/missions';
import {
  buildSafetyPayload,
  type SafetyGroundingPayload,
} from '../engine/safetyAnalyst';
import {
  clearAiConfig as clearStoredAiConfig,
  getAiConfig,
  saveAiConfig as persistAiConfig,
  type AiConfig,
} from '../services/aiAdapter';
import type { ShareableConfig } from '../utils/urlHashCodec';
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
import { BLOCK_SIZE_PX, snapToGrid } from './viewport';

/** React sees a new snapshot every sixth tick, about 10 times per second. */
export const SNAPSHOT_INTERVAL_FRAMES = 6;
/** Target simulation pacing interval (60 Hz) so high-refresh monitors stay at 1x speed. */
const TARGET_FRAME_INTERVAL_MS = 1000 / 60;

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
  paused: boolean;
  userControls: UserControls;
  placed: PlacedBlock[];
  connections: Connection[];
  topology: TopologyEvaluation;
  selectedBlockId: string | null;
  activeMissionId: MissionId | null;
  completedMissionStepIds: string[];
  inspectedImpactPoint: boolean;
  aiConfig: AiConfig;
  aiModalOpen: boolean;
  deliveredEnergyJ: number;
}

const DEFAULT_PLACED: PlacedBlock[] = [
  { id: 'block-reactor-core', kind: 'reactor-core', x: 180, y: 210 },
  { id: 'block-control-rods', kind: 'control-rods', x: 180, y: 30 },
  { id: 'block-heat-sink', kind: 'heat-sink', x: 440, y: 210 },
  { id: 'block-coolant-pump', kind: 'coolant-pump', x: 310, y: 380 },
  { id: 'block-power-grid', kind: 'power-grid', x: 700, y: 210 },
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
  private mode: WorkMode = 'workbench';
  private scenario: PlumeScenario = { ...DEFAULT_RELEASE_SCENARIO };
  private peakPlume = buildPlumeField(this.scenario).peak;
  private activeMissionId: MissionId | null = null;
  private completedMissionStepIds: string[] = [];
  private inspectedImpactPoint = false;
  private aiConfig: AiConfig = getAiConfig();
  private aiModalOpen = false;
  private deliveredEnergyJ = 0;

  /** Monotonic counter for generating unique block IDs. */
  private blockSeq = 0;

  private readonly buffer = new TelemetryBuffer();
  private readonly listeners = new Set<() => void>();
  private readonly frameListeners = new Set<() => void>();
  private snapshot: AppSnapshot = this.buildSnapshot();

  private rafId: number | null = null;
  private frameCount = 0;
  private lastFrameTimestamp = 0;
  private tickAccumulatorMs = 0;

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
      paused: this.paused,
      userControls: { ...this.userControls },
      placed: this.placed.map((block) => ({ ...block })),
      connections: this.connections.map((connection) => ({
        from: { ...connection.from },
        to: { ...connection.to },
      })),
      topology: { ...this.topology },
      selectedBlockId: this.selectedBlockId,
      activeMissionId: this.activeMissionId,
      completedMissionStepIds: [...this.completedMissionStepIds],
      inspectedImpactPoint: this.inspectedImpactPoint,
      aiConfig: { ...this.aiConfig },
      aiModalOpen: this.aiModalOpen,
      deliveredEnergyJ: this.deliveredEnergyJ,
    };
  }

  private refreshMissionProgress(): void {
    if (!this.activeMissionId) {
      this.completedMissionStepIds = [];
      return;
    }
    this.completedMissionStepIds = evaluateMissionProgress(
      this.activeMissionId,
      {
        presetId: this.presetId,
        mode: this.mode,
        status: reactorStatus(this.preset, this.state),
        closedCoolantLoop: this.topology.closedCoolantLoop,
        rodControlConnected: this.topology.rodControlConnected,
        gridConnected: this.topology.gridConnected,
        pumpFailed: this.userControls.pumpFailed,
        scram: this.userControls.scram,
        thermalPowerMW: this.state.thermalPowerW / 1e6,
        stabilityClass: this.scenario.stabilityClass,
        windDirectionDeg: this.scenario.windDirectionDeg,
        inspectedPoint: this.inspectedImpactPoint,
      },
      this.completedMissionStepIds,
    );
  }

  private publish(): void {
    this.refreshMissionProgress();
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
    this.lastFrameTimestamp = 0;
    this.tickAccumulatorMs = 0;
    this.rafId = requestAnimationFrame(this.frame);
  };

  stop = (): void => {
    if (this.rafId === null) return;
    cancelAnimationFrame(this.rafId);
    this.rafId = null;
  };

  private frame = (timestamp: number): void => {
    this.rafId = requestAnimationFrame(this.frame);

    // Pace high-refresh displays (e.g. 144 Hz) to an average of 60 ticks/sec
    // while each tick still advances a fixed 16 ms of deterministic RK4 time.
    const deltaMs =
      this.lastFrameTimestamp === 0
        ? TARGET_FRAME_INTERVAL_MS
        : Math.min(Math.max(0, timestamp - this.lastFrameTimestamp), 50);
    this.lastFrameTimestamp = timestamp;
    this.tickAccumulatorMs += deltaMs;
    if (this.tickAccumulatorMs < TARGET_FRAME_INTERVAL_MS) {
      return;
    }
    this.tickAccumulatorMs = Math.min(
      this.tickAccumulatorMs - TARGET_FRAME_INTERVAL_MS,
      TARGET_FRAME_INTERVAL_MS,
    );

    const controls = solverControls(this.topology, this.userControls);
    if (!this.paused) {
      const prevEnergyJ = this.state.energyJ;
      this.state = advanceFrame(this.state, this.preset, controls);
      if (this.topology.gridConnected) {
        this.deliveredEnergyJ += Math.max(0, this.state.energyJ - prevEnergyJ);
      }
      this.buffer.push([
        this.state.fuelTempC,
        this.state.thermalPowerW,
        this.state.coolantTempC,
        this.state.reactivity,
      ]);
    }

    this.frameCount += 1;
    for (const listener of this.frameListeners) listener();
    if (this.frameCount % SNAPSHOT_INTERVAL_FRAMES === 0) {
      if (!this.paused || this.prediction === null) {
        this.prediction = predictSurrogate(this.preset, this.state, controls);
      }
      this.publish();
    }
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
    this.deliveredEnergyJ = 0;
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
    this.peakPlume = buildPlumeField(this.scenario).peak;
    this.publish();
  };

  markImpactPointInspected = (): void => {
    this.inspectedImpactPoint = true;
    this.publish();
  };

  startMission = (missionId: MissionId | null): void => {
    if (!missionId) {
      this.activeMissionId = null;
      this.completedMissionStepIds = [];
      this.publish();
      return;
    }
    const mission = findMission(missionId);
    this.activeMissionId = missionId;
    this.completedMissionStepIds = [];
    this.inspectedImpactPoint = false;
    this.mode = mission.initialMode;

    const preset = REACTOR_PRESETS[mission.initialPresetId];
    if (preset) {
      this.presetId = mission.initialPresetId;
      this.preset = preset;
      this.state = createInitialState(preset);
      this.deliveredEnergyJ = 0;
      this.prediction = null;
      this.buffer.clear();
    }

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

  setAiModalOpen = (open: boolean): void => {
    this.aiModalOpen = open;
    this.publish();
  };

  saveAiConfig = (config: AiConfig): void => {
    this.aiConfig = persistAiConfig(config);
    this.publish();
  };

  clearAiConfig = (): void => {
    this.aiConfig = clearStoredAiConfig();
    this.publish();
  };

  exportShareConfig = (): ShareableConfig => ({
    presetId: this.presetId,
    mode: this.mode,
    userControls: { ...this.userControls },
    placed: this.placed.map((block) => ({ ...block })),
    connections: this.connections.map((connection) => ({
      from: { ...connection.from },
      to: { ...connection.to },
    })),
    scenario: { ...this.scenario },
  });

  applySharedConfig = (shared: ShareableConfig): void => {
    const preset = REACTOR_PRESETS[shared.presetId];
    if (!preset) return;
    this.presetId = shared.presetId;
    this.preset = preset;
    this.mode = shared.mode;
    this.userControls = { ...shared.userControls };
    this.placed = shared.placed.map((block) => ({ ...block }));
    this.connections = shared.connections.map((connection) => ({
      from: { ...connection.from },
      to: { ...connection.to },
    }));
    this.scenario = { ...shared.scenario };
    this.peakPlume = buildPlumeField(this.scenario).peak;
    this.state = createInitialState(preset);
    this.deliveredEnergyJ = 0;
    this.prediction = null;
    this.buffer.clear();
    this.selectedBlockId = null;
    this.activeMissionId = null;
    this.completedMissionStepIds = [];
    this.inspectedImpactPoint = false;
    this.refreshTopology();
    this.publish();
  };

  buildCurrentSafetyPayload = (): SafetyGroundingPayload => {
    return buildSafetyPayload({
      preset: this.preset,
      status: reactorStatus(this.preset, this.state),
      telemetry: {
        timeS: this.state.timeS,
        thermalPowerW: this.state.thermalPowerW,
        electricPowerW: this.state.electricPowerW,
        fuelTempC: this.state.fuelTempC,
        coolantTempC: this.state.coolantTempC,
        voidFraction: this.state.voidFraction,
        reactivity: this.state.reactivity,
      },
      prediction: this.prediction,
      userControls: this.userControls,
      topology: this.topology,
      scenario: this.scenario,
      peakPlume: this.peakPlume,
    });
  };

  selectBlock = (blockId: string | null): void => {
    this.selectedBlockId = blockId;
    this.publish();
  };

  placeBlock = (kind: PlacedBlock['kind'], x: number, y: number): void => {
    // Always create a new block with a unique ID
    let id: string;
    do {
      this.blockSeq += 1;
      id = `block-${kind}-${this.blockSeq}`;
    } while (this.placed.some((block) => block.id === id));

    // Snap to grid. A drop on a cell that already holds a block would hide
    // the new instance under it, so that one is moved a full block width to
    // the side instead of landing on top.
    const startX = snapToGrid(x);
    const startY = snapToGrid(y);
    let gridX = startX;
    let gridY = startY;
    const cellKey = (cx: number, cy: number): string => `${cx},${cy}`;
    const occupied = new Set(this.placed.map((block) => cellKey(block.x, block.y)));

    for (let attempt = 0; attempt < 64 && occupied.has(cellKey(gridX, gridY)); attempt += 1) {
      const column = Math.floor(attempt / 4) + 1;
      const row = attempt % 4;
      gridX = startX + column * BLOCK_SIZE_PX;
      gridY = startY + row * BLOCK_SIZE_PX;
    }

    this.placed = [
      ...this.placed,
      { id, kind, x: gridX, y: gridY },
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

  resetSimulation = (): void => {
    this.state = createInitialState(this.preset);
    this.userControls = { ...DEFAULT_USER_CONTROLS };
    this.deliveredEnergyJ = 0;
    this.prediction = null;
    this.buffer.clear();
    this.publish();
  };
}

export const appStore = new WorkbenchStore();

export function useAppSnapshot(): AppSnapshot {
  return useSyncExternalStore(appStore.subscribe, appStore.getSnapshot, appStore.getSnapshot);
}
