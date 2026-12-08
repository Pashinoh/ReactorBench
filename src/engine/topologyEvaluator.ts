/**
 * Block graph of the eight-component workbench.
 *
 * Pure TypeScript: the canvas asks this module what the graph means, and the
 * answer is the solver's input. No physics lives here, and an open thermal
 * loop maps onto the pump-failure input the solver already understands.
 */

import type { Controls } from './rk4Solver';

export type BlockKind =
  | 'reactor-core'
  | 'control-rods'
  | 'coolant-pump'
  | 'heat-sink'
  | 'power-grid'
  | 'turbine-generator'
  | 'condenser'
  | 'feedwater-pump';
export type PortMedium = 'coolant' | 'steam' | 'control';

export interface PortSpec {
  id: string;
  label: string;
  medium: PortMedium;
  direction: 'in' | 'out';
}

export interface BlockSpec {
  kind: BlockKind;
  label: string;
  summary: string;
  ports: PortSpec[];
}

export const BLOCK_SPECS: readonly BlockSpec[] = [
  {
    kind: 'reactor-core',
    label: 'Reactor Core',
    summary: 'Point kinetics with lumped fuel and coolant.',
    ports: [
      { id: 'coolant-out', label: 'Coolant out', medium: 'coolant', direction: 'out' },
      { id: 'steam-out', label: 'Steam out', medium: 'steam', direction: 'out' },
      { id: 'coolant-in', label: 'Coolant in', medium: 'coolant', direction: 'in' },
      { id: 'rod-drive', label: 'Rod drive', medium: 'control', direction: 'in' },
    ],
  },
  {
    kind: 'control-rods',
    label: 'Control Rods',
    summary: "Sets the core's negative reactivity.",
    ports: [{ id: 'rod-drive', label: 'Rod drive', medium: 'control', direction: 'out' }],
  },
  {
    kind: 'coolant-pump',
    label: 'Coolant Pump',
    summary: 'Moves coolant back into the core.',
    ports: [
      { id: 'discharge', label: 'Discharge', medium: 'coolant', direction: 'out' },
      { id: 'suction', label: 'Suction', medium: 'coolant', direction: 'in' },
    ],
  },
  {
    kind: 'heat-sink',
    label: 'Heat Sink',
    summary: 'Dumps coolant heat to the environment.',
    ports: [
      { id: 'cold-out', label: 'Cold out', medium: 'coolant', direction: 'out' },
      { id: 'hot-in', label: 'Hot in', medium: 'coolant', direction: 'in' },
    ],
  },
  {
    kind: 'power-grid',
    label: 'Power Grid',
    summary: 'Takes the steam and delivers electricity.',
    ports: [{ id: 'steam-in', label: 'Steam in', medium: 'steam', direction: 'in' }],
  },
  {
    kind: 'turbine-generator',
    label: 'Turbine-Gen',
    summary: 'Expands steam to drive the AC generator.',
    ports: [
      { id: 'steam-in', label: 'Steam in', medium: 'steam', direction: 'in' },
      { id: 'steam-out', label: 'Exhaust', medium: 'steam', direction: 'out' },
    ],
  },
  {
    kind: 'condenser',
    label: 'Condenser',
    summary: 'Condenses exhaust steam back into feedwater.',
    ports: [
      { id: 'exhaust-in', label: 'Exhaust in', medium: 'steam', direction: 'in' },
      { id: 'condensate-out', label: 'Condensate', medium: 'coolant', direction: 'out' },
    ],
  },
  {
    kind: 'feedwater-pump',
    label: 'Feedwater Pump',
    summary: 'Returns condensed water to the steam generator.',
    ports: [
      { id: 'suction', label: 'Suction', medium: 'coolant', direction: 'in' },
      { id: 'discharge', label: 'Discharge', medium: 'coolant', direction: 'out' },
    ],
  },
];

export function blockSpec(kind: BlockKind): BlockSpec {
  const spec = BLOCK_SPECS.find((candidate) => candidate.kind === kind);
  if (!spec) throw new Error(`unknown block kind: ${kind}`);
  return spec;
}

export interface PlacedBlock {
  id: string;
  kind: BlockKind;
  x: number;
  y: number;
}

export interface PortRef {
  blockId: string;
  portId: string;
}

export interface Connection {
  from: PortRef;
  to: PortRef;
}

export type TopologyProblemCode =
  | 'unknown-block'
  | 'unknown-port'
  | 'self-connection'
  | 'media-mismatch'
  | 'direction-mismatch'
  | 'duplicate-connection'
  | 'port-occupied';

export interface TopologyProblem {
  code: TopologyProblemCode;
  message: string;
  from: PortRef;
  to: PortRef;
}

export function findBlock(placed: PlacedBlock[], blockId: string): PlacedBlock | undefined {
  return placed.find((block) => block.id === blockId);
}

export function portSpecOf(block: PlacedBlock, portId: string): PortSpec | undefined {
  return blockSpec(block.kind).ports.find((port) => port.id === portId);
}

function sameRef(a: PortRef, b: PortRef): boolean {
  return a.blockId === b.blockId && a.portId === b.portId;
}

function sameEndpoints(connection: Connection, from: PortRef, to: PortRef): boolean {
  return sameRef(connection.from, from) && sameRef(connection.to, to);
}

export function isPortOccupied(connections: Connection[], ref: PortRef): boolean {
  return connections.some(
    (connection) => sameRef(connection.from, ref) || sameRef(connection.to, ref),
  );
}

/**
 * Why a connection is refused, or null when it is allowed.
 *
 * The checks run from the most specific reason to the least specific one, so a
 * repeated connection reports the duplicate instead of the occupied port.
 */
export function checkConnection(
  placed: PlacedBlock[],
  connections: Connection[],
  from: PortRef,
  to: PortRef,
): TopologyProblem | null {
  const reject = (code: TopologyProblemCode, message: string): TopologyProblem => ({
    code,
    message,
    from,
    to,
  });

  if (from.blockId === to.blockId) {
    return reject('self-connection', 'A block cannot be wired to itself.');
  }

  const fromBlock = findBlock(placed, from.blockId);
  const toBlock = findBlock(placed, to.blockId);
  if (!fromBlock || !toBlock) {
    return reject('unknown-block', 'One of the blocks is no longer on the canvas.');
  }

  const fromPort = portSpecOf(fromBlock, from.portId);
  const toPort = portSpecOf(toBlock, to.portId);
  if (!fromPort || !toPort) {
    return reject('unknown-port', 'One of the ports does not exist on that block.');
  }

  if (fromPort.medium !== toPort.medium) {
    return reject(
      'media-mismatch',
      `${fromPort.label} carries ${fromPort.medium}, ${toPort.label} carries ${toPort.medium}.`,
    );
  }

  if (fromPort.direction !== 'out' || toPort.direction !== 'in') {
    return reject(
      'direction-mismatch',
      `${fromPort.label} is an ${fromPort.direction} port and ${toPort.label} is an ${toPort.direction} port.`,
    );
  }

  if (connections.some((connection) => sameEndpoints(connection, from, to))) {
    return reject('duplicate-connection', 'These two ports are already wired together.');
  }

  if (isPortOccupied(connections, from) || isPortOccupied(connections, to)) {
    return reject('port-occupied', 'A port takes one cable only.');
  }

  return null;
}

function linkedBlocks(
  placed: PlacedBlock[],
  connections: Connection[],
  from: { kind: BlockKind; portId: string },
  to: { kind: BlockKind; portId: string },
): PlacedBlock[] {
  return placed.filter(
    (block) => block.kind === from.kind && connections.some(
      (connection) =>
        connection.from.blockId === block.id &&
        connection.from.portId === from.portId &&
        findBlock(placed, connection.to.blockId)?.kind === to.kind &&
        connection.to.portId === to.portId,
    ),
  );
}

export interface TopologyEvaluation {
  /** True only for the directed cycle core to heat sink to pump to core. */
  closedCoolantLoop: boolean;
  /** Block ids of the closed loop in flow order; empty while the loop is open. */
  coolantCycle: string[];
  /** True when the core feeds the power grid through the steam port. */
  gridConnected: boolean;
  /** True when the rod drive is wired to the core. */
  rodControlConnected: boolean;
  /** Pump flow the topology alone allows: 1 for a closed loop, 0 for an open one. */
  basePumpFlowMultiplier: number;
}

/**
 * Check if there's any valid coolant cycle among the placed blocks.
 * Returns the cycle block IDs if found, or null if no consistent cycle exists.
 * A valid cycle requires: core(coolant-out) -> sink(hot-in) -> pump(suction) -> core(coolant-in)
 * using the SAME instances for all three links.
 */
function findClosedCoolantCycle(
  placed: PlacedBlock[],
  connections: Connection[],
): { coreId: string; sinkId: string; pumpId: string } | null {
  // Get all cores with their coolant-out connections
  const cores = placed.filter((b) => b.kind === 'reactor-core');
  for (const core of cores) {
    // Find heat sinks connected to this core's coolant-out
    const sinks = placed.filter((b) => b.kind === 'heat-sink');
    for (const sink of sinks) {
      if (!connections.some(
        (c) => c.from.blockId === core.id && c.from.portId === 'coolant-out' &&
             c.to.blockId === sink.id && c.to.portId === 'hot-in',
      )) continue;

      // Find pumps connected to this sink's cold-out
      const pumps = placed.filter((b) => b.kind === 'coolant-pump');
      for (const pump of pumps) {
        if (!connections.some(
          (c) => c.from.blockId === sink.id && c.from.portId === 'cold-out' &&
               c.to.blockId === pump.id && c.to.portId === 'suction',
        )) continue;

        // Check if this pump's discharge connects back to this core's coolant-in
        if (connections.some(
          (c) => c.from.blockId === pump.id && c.from.portId === 'discharge' &&
               c.to.blockId === core.id && c.to.portId === 'coolant-in',
        )) {
          return { coreId: core.id, sinkId: sink.id, pumpId: pump.id };
        }
      }
    }
  }
  return null;
}

export function evaluateTopology(placed: PlacedBlock[], connections: Connection[]): TopologyEvaluation {
  const cycle = findClosedCoolantCycle(placed, connections);

  return {
    closedCoolantLoop: cycle !== null,
    coolantCycle: cycle ? [cycle.coreId, cycle.sinkId, cycle.pumpId] : [],
    gridConnected: linkedBlocks(placed, connections, { kind: 'reactor-core', portId: 'steam-out' }, { kind: 'power-grid', portId: 'steam-in' }).length > 0,
    rodControlConnected: linkedBlocks(placed, connections, { kind: 'control-rods', portId: 'rod-drive' }, { kind: 'reactor-core', portId: 'rod-drive' }).length > 0,
    basePumpFlowMultiplier: cycle ? 1 : 0,
  };
}

export interface UserControls {
  /** 0 = rods withdrawn, 1 = fully inserted. */
  rodInsertion: number;
  /** 0 = pump stopped, 1 = nominal flow. */
  pumpFlowMultiplier: number;
  scram: boolean;
  /** Injected fault: the pump stops regardless of the topology. */
  pumpFailed: boolean;
  /** Injected fault: the heat sink is cut out of the loop. */
  heatSinkDisconnected: boolean;
}

/**
 * Solver input for the current topology and the operator's controls.
 *
 * An open thermal loop and a disconnected heat sink both mean that no coolant
 * leaves the system, which is exactly the pump-failure input of the solver.
 */
export function solverControls(topology: TopologyEvaluation, user: UserControls): Controls {
  const coolantLost = user.pumpFailed || user.heatSinkDisconnected || !topology.closedCoolantLoop;
  return {
    rodInsertion: topology.rodControlConnected ? user.rodInsertion : 0,
    pumpFlowMultiplier: coolantLost ? 0 : user.pumpFlowMultiplier,
    scram: user.scram,
  };
}
