/**
 * URL hash codec (#cfg=...) for sharing workbench configurations and Mode 02
 * release scenarios without a backend or login.
 *
 * Strictly validates and clamps every decoded field so malformed or stale
 * links are safely ignored. Never encodes API keys or secrets.
 */

import type { StabilityClass } from '../engine/gaussianPlume';
import type { PlumeScenario } from '../engine/plumeField';
import { REACTOR_PRESETS } from '../engine/rk4Solver';
import {
  BLOCK_SPECS,
  checkConnection,
  type BlockKind,
  type Connection,
  type PlacedBlock,
  type UserControls,
} from '../engine/topologyEvaluator';

export type ShareWorkMode = 'workbench' | 'impact';

export interface ShareableConfig {
  presetId: string;
  mode: ShareWorkMode;
  userControls: UserControls;
  placed: PlacedBlock[];
  connections: Connection[];
  scenario: PlumeScenario;
}

const HASH_PREFIX = '#cfg=';
const VALID_STABILITY: readonly StabilityClass[] = ['A', 'B', 'C', 'D', 'E', 'F'];
const VALID_KINDS = new Set<string>(BLOCK_SPECS.map((s) => s.kind));

function toBase64Url(json: string): string {
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function fromBase64Url(encoded: string): string | null {
  try {
    const padded = encoded.replaceAll('-', '+').replaceAll('_', '/');
    const padLen = (4 - (padded.length % 4)) % 4;
    const binary = atob(padded + '='.repeat(padLen));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

function snap20(value: number): number {
  return Math.round(value / 20) * 20;
}

export function encodeShareHash(config: ShareableConfig): string {
  return `${HASH_PREFIX}${toBase64Url(JSON.stringify(config))}`;
}

export function decodeShareHash(hash: string): ShareableConfig | null {
  if (!hash.startsWith(HASH_PREFIX)) return null;
  const rawJson = fromBase64Url(hash.slice(HASH_PREFIX.length));
  if (!rawJson) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return null;
  }

  if (typeof parsed !== 'object' || parsed === null) return null;
  const obj = parsed as Record<string, unknown>;

  if (typeof obj.presetId !== 'string' || !REACTOR_PRESETS[obj.presetId]) return null;
  const mode: ShareWorkMode = obj.mode === 'impact' ? 'impact' : 'workbench';

  const uc = obj.userControls as Record<string, unknown> | undefined;
  if (!uc || typeof uc !== 'object') return null;
  if (typeof uc.rodInsertion !== 'number' || !Number.isFinite(uc.rodInsertion)) return null;
  if (typeof uc.pumpFlowMultiplier !== 'number' || !Number.isFinite(uc.pumpFlowMultiplier)) return null;

  const userControls: UserControls = {
    rodInsertion: clamp(uc.rodInsertion, 0, 1),
    pumpFlowMultiplier: clamp(uc.pumpFlowMultiplier, 0, 1),
    scram: Boolean(uc.scram),
    pumpFailed: Boolean(uc.pumpFailed),
    heatSinkDisconnected: Boolean(uc.heatSinkDisconnected),
  };

  if (!Array.isArray(obj.placed) || !Array.isArray(obj.connections)) return null;

  const seenIds = new Set<string>();
  const placed: PlacedBlock[] = [];
  for (const candidate of obj.placed) {
    if (typeof candidate !== 'object' || candidate === null) return null;
    const item = candidate as Record<string, unknown>;
    if (
      typeof item.id !== 'string' ||
      !item.id ||
      seenIds.has(item.id) ||
      typeof item.kind !== 'string' ||
      !VALID_KINDS.has(item.kind) ||
      typeof item.x !== 'number' ||
      !Number.isFinite(item.x) ||
      typeof item.y !== 'number' ||
      !Number.isFinite(item.y)
    ) {
      return null;
    }
    seenIds.add(item.id);
    placed.push({
      id: item.id,
      kind: item.kind as BlockKind,
      x: snap20(clamp(item.x, -10000, 10000)),
      y: snap20(clamp(item.y, -10000, 10000)),
    });
  }

  const connections: Connection[] = [];
  for (const candidate of obj.connections) {
    if (typeof candidate !== 'object' || candidate === null) return null;
    const item = candidate as Record<string, unknown>;
    const from = item.from as Record<string, unknown> | undefined;
    const to = item.to as Record<string, unknown> | undefined;
    if (
      !from ||
      !to ||
      typeof from.blockId !== 'string' ||
      typeof from.portId !== 'string' ||
      typeof to.blockId !== 'string' ||
      typeof to.portId !== 'string'
    ) {
      return null;
    }
    const next: Connection = {
      from: { blockId: from.blockId, portId: from.portId },
      to: { blockId: to.blockId, portId: to.portId },
    };
    if (checkConnection(placed, connections, next.from, next.to) !== null) {
      return null;
    }
    connections.push(next);
  }

  const sc = obj.scenario as Record<string, unknown> | undefined;
  if (!sc || typeof sc !== 'object') return null;
  if (
    typeof sc.releaseRateBq !== 'number' ||
    !Number.isFinite(sc.releaseRateBq) ||
    sc.releaseRateBq < 0 ||
    typeof sc.releaseHeightM !== 'number' ||
    !Number.isFinite(sc.releaseHeightM) ||
    sc.releaseHeightM < 0 ||
    typeof sc.windSpeedMs !== 'number' ||
    !Number.isFinite(sc.windSpeedMs) ||
    sc.windSpeedMs <= 0 ||
    typeof sc.windDirectionDeg !== 'number' ||
    !Number.isFinite(sc.windDirectionDeg) ||
    !VALID_STABILITY.includes(sc.stabilityClass as StabilityClass)
  ) {
    return null;
  }

  const scenario: PlumeScenario = {
    releaseRateBq: clamp(sc.releaseRateBq, 0, 1e22),
    releaseHeightM: clamp(sc.releaseHeightM, 0, 1000),
    windSpeedMs: clamp(sc.windSpeedMs, 0.5, 50),
    windDirectionDeg: ((Math.round(sc.windDirectionDeg) % 360) + 360) % 360,
    stabilityClass: sc.stabilityClass as StabilityClass,
  };

  return {
    presetId: obj.presetId,
    mode,
    userControls,
    placed,
    connections,
    scenario,
  };
}
