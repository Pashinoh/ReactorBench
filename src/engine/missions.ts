/**
 * Pure TypeScript definitions and deterministic evaluators for the three
 * Guided Missions.
 */

import type { StabilityClass } from './gaussianPlume';
import type { SafetyStatus } from './reactorStatus';

export type MissionId =
  | 'mission-closed-loop'
  | 'mission-inherent-safety'
  | 'mission-iaea-zoning';

export interface MissionContext {
  presetId: string;
  mode: 'workbench' | 'impact';
  status: SafetyStatus;
  closedCoolantLoop: boolean;
  rodControlConnected: boolean;
  gridConnected: boolean;
  pumpFailed: boolean;
  scram: boolean;
  thermalPowerMW: number;
  stabilityClass: StabilityClass;
  windDirectionDeg: number;
  inspectedPoint: boolean;
}

export interface MissionStep {
  id: string;
  label: string;
  isSatisfied: (ctx: MissionContext) => boolean;
}

export interface GuidedMission {
  id: MissionId;
  title: string;
  summary: string;
  initialPresetId: string;
  initialMode: 'workbench' | 'impact';
  steps: readonly MissionStep[];
}

export const GUIDED_MISSIONS: readonly GuidedMission[] = [
  {
    id: 'mission-closed-loop',
    title: '01 · Closed Loop & Nominal Grid',
    summary: 'Verify a complete closed coolant loop and steady-state electricity delivery.',
    initialPresetId: 'MODERN_PWR',
    initialMode: 'workbench',
    steps: [
      {
        id: 'loop-closed',
        label: 'Keep the primary coolant loop closed (Core -> Sink -> Pump -> Core)',
        isSatisfied: (ctx) => ctx.closedCoolantLoop,
      },
      {
        id: 'controls-grid-wired',
        label: 'Wire Control Rods and Power Grid to the Reactor Core',
        isSatisfied: (ctx) => ctx.rodControlConnected && ctx.gridConnected,
      },
      {
        id: 'nominal-steady',
        label: 'Hold nominal status on MODERN_PWR with no pump fault',
        isSatisfied: (ctx) =>
          ctx.presetId === 'MODERN_PWR' &&
          ctx.closedCoolantLoop &&
          ctx.gridConnected &&
          ctx.status === 'nominal' &&
          !ctx.pumpFailed,
      },
    ],
  },
  {
    id: 'mission-inherent-safety',
    title: '02 · Passive Safety: PWR vs RBMK',
    summary: 'Compare pump failure between negative-void PWR and positive-void RBMK.',
    initialPresetId: 'MODERN_PWR',
    initialMode: 'workbench',
    steps: [
      {
        id: 'pwr-pump-fail',
        label: 'Inject Pump Failure on MODERN_PWR and watch power fall below 1500 MW',
        isSatisfied: (ctx) =>
          ctx.presetId === 'MODERN_PWR' && ctx.pumpFailed && ctx.thermalPowerMW < 1500,
      },
      {
        id: 'rbmk-pump-fail',
        label: 'Switch preset to LEGACY_RBMK while Pump Failure is active',
        isSatisfied: (ctx) => ctx.presetId === 'LEGACY_RBMK' && ctx.pumpFailed,
      },
      {
        id: 'rbmk-scram',
        label: 'Press SCRAM on LEGACY_RBMK to arrest the positive void transient',
        isSatisfied: (ctx) => ctx.presetId === 'LEGACY_RBMK' && ctx.scram,
      },
    ],
  },
  {
    id: 'mission-iaea-zoning',
    title: '03 · Weather & IAEA Dose Zoning',
    summary: 'Observe how atmospheric stability and wind direction reshape IAEA zones.',
    initialPresetId: 'MODERN_PWR',
    initialMode: 'impact',
    steps: [
      {
        id: 'open-impact-mode',
        label: 'Switch workspace to 02 Impact & Map',
        isSatisfied: (ctx) => ctx.mode === 'impact',
      },
      {
        id: 'set-class-f-wind',
        label: 'Set Stability Class to F and change Wind From direction',
        isSatisfied: (ctx) =>
          ctx.mode === 'impact' && ctx.stabilityClass === 'F' && ctx.windDirectionDeg !== 270,
      },
      {
        id: 'inspect-map-point',
        label: 'Click any point on the survey map to inspect its dose and IAEA zone',
        isSatisfied: (ctx) => ctx.inspectedPoint,
      },
    ],
  },
];

export function findMission(missionId: MissionId): GuidedMission {
  const mission = GUIDED_MISSIONS.find((candidate) => candidate.id === missionId);
  if (!mission) throw new Error(`unknown mission id: ${missionId}`);
  return mission;
}

/**
 * Evaluate cumulative completion for the active mission so steps earned
 * earlier remain completed after switching preset or mode.
 */
export function evaluateMissionProgress(
  missionId: MissionId,
  ctx: MissionContext,
  previouslyCompleted: readonly string[],
): string[] {
  const mission = findMission(missionId);
  const completed = new Set(
    previouslyCompleted.filter((id) => mission.steps.some((step) => step.id === id)),
  );
  for (const step of mission.steps) {
    if (step.isSatisfied(ctx)) {
      completed.add(step.id);
    }
  }
  return mission.steps.map((step) => step.id).filter((id) => completed.has(id));
}
