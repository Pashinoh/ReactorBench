import { describe, expect, it } from 'vitest';
import {
  BLOCK_SPECS,
  checkConnection,
  evaluateTopology,
  solverControls,
  type Connection,
  type PlacedBlock,
  type PortRef,
} from './topologyEvaluator';

const core: PlacedBlock = { id: 'b-core', kind: 'reactor-core', x: 0, y: 0 };
const rods: PlacedBlock = { id: 'b-rods', kind: 'control-rods', x: 0, y: 200 };
const pump: PlacedBlock = { id: 'b-pump', kind: 'coolant-pump', x: 300, y: 200 };
const sink: PlacedBlock = { id: 'b-sink', kind: 'heat-sink', x: 300, y: 0 };
const grid: PlacedBlock = { id: 'b-grid', kind: 'power-grid', x: 600, y: 0 };
const placed = [core, rods, pump, sink, grid];

function ref(blockId: string, portId: string): PortRef {
  return { blockId, portId };
}

const loopConnections: Connection[] = [
  { from: ref(core.id, 'coolant-out'), to: ref(sink.id, 'hot-in') },
  { from: ref(sink.id, 'cold-out'), to: ref(pump.id, 'suction') },
  { from: ref(pump.id, 'discharge'), to: ref(core.id, 'coolant-in') },
];

describe('block catalogue', () => {
  it('offers the eight reactor blocks', () => {
    expect(BLOCK_SPECS.map((spec) => spec.kind)).toEqual([
      'reactor-core',
      'control-rods',
      'coolant-pump',
      'heat-sink',
      'power-grid',
      'turbine-generator',
      'condenser',
      'feedwater-pump',
    ]);
  });

  it('gives every port a medium and a direction', () => {
    for (const spec of BLOCK_SPECS) {
      for (const port of spec.ports) {
        expect(['coolant', 'steam', 'control']).toContain(port.medium);
        expect(['in', 'out']).toContain(port.direction);
      }
    }
  });
});

describe('connection rules', () => {
  it('accepts two ports that carry the same medium', () => {
    const problem = checkConnection(placed, [], ref(core.id, 'coolant-out'), ref(sink.id, 'hot-in'));
    expect(problem).toBeNull();
  });

  it('refuses ports that carry different media', () => {
    const problem = checkConnection(placed, [], ref(core.id, 'coolant-out'), ref(grid.id, 'steam-in'));
    expect(problem?.code).toBe('media-mismatch');
  });

  it('refuses connections whose port directions do not go from out to in', () => {
    expect(checkConnection(placed, [], ref(sink.id, 'hot-in'), ref(core.id, 'coolant-out'))?.code).toBe(
      'direction-mismatch',
    );
    expect(checkConnection(placed, [], ref(core.id, 'coolant-in'), ref(sink.id, 'hot-in'))?.code).toBe(
      'direction-mismatch',
    );
    expect(checkConnection(placed, [], ref(core.id, 'coolant-out'), ref(sink.id, 'cold-out'))?.code).toBe(
      'direction-mismatch',
    );
  });

  it('refuses a connection to the same block', () => {
    const problem = checkConnection(placed, [], ref(core.id, 'coolant-out'), ref(core.id, 'coolant-in'));
    expect(problem?.code).toBe('self-connection');
  });

  it('refuses a second connection on an occupied port', () => {
    const connections: Connection[] = [{ from: ref(core.id, 'coolant-out'), to: ref(sink.id, 'hot-in') }];
    const problem = checkConnection(placed, connections, ref(core.id, 'coolant-out'), ref(pump.id, 'suction'));
    expect(problem?.code).toBe('port-occupied');
  });

  it('refuses a duplicated connection', () => {
    const connections: Connection[] = [{ from: ref(core.id, 'coolant-out'), to: ref(sink.id, 'hot-in') }];
    const problem = checkConnection(placed, connections, ref(core.id, 'coolant-out'), ref(sink.id, 'hot-in'));
    expect(problem?.code).toBe('duplicate-connection');
  });

  it('refuses a port that does not exist on the block', () => {
    const problem = checkConnection(placed, [], ref(core.id, 'steam-out'), ref(grid.id, 'not-a-port'));
    expect(problem?.code).toBe('unknown-port');
  });
});

describe('topology evaluation', () => {
  it('closes the coolant loop only on a full coolant path', () => {
    const topology = evaluateTopology(placed, loopConnections);
    expect(topology.closedCoolantLoop).toBe(true);
    expect(topology.coolantCycle).toEqual([core.id, sink.id, pump.id]);
    expect(topology.basePumpFlowMultiplier).toBe(1);
  });

  it('reports an open loop while the heat sink is missing', () => {
    const withoutSink = placed.filter((block) => block.kind !== 'heat-sink');
    const topology = evaluateTopology(withoutSink, []);
    expect(topology.closedCoolantLoop).toBe(false);
    expect(topology.coolantCycle).toEqual([]);
    expect(topology.basePumpFlowMultiplier).toBe(0);
  });

  it('reports the grid and the rod drive only when they are wired', () => {
    const topology = evaluateTopology(placed, loopConnections);
    expect(topology.gridConnected).toBe(false);
    expect(topology.rodControlConnected).toBe(false);

    const wired = evaluateTopology(placed, [
      ...loopConnections,
      { from: ref(core.id, 'steam-out'), to: ref(grid.id, 'steam-in') },
      { from: ref(rods.id, 'rod-drive'), to: ref(core.id, 'rod-drive') },
    ]);
    expect(wired.gridConnected).toBe(true);
    expect(wired.rodControlConnected).toBe(true);
  });
});

describe('solver input mapping', () => {
  const user = { rodInsertion: 0.5, pumpFlowMultiplier: 1, scram: false, pumpFailed: false, heatSinkDisconnected: false };

  it('keeps the coolant flow while the loop is closed', () => {
    const topology = evaluateTopology(placed, loopConnections);
    expect(solverControls(topology, user).pumpFlowMultiplier).toBe(1);
  });

  it('removes the coolant removal while the loop is open', () => {
    const topology = evaluateTopology(placed.filter((block) => block.kind !== 'heat-sink'), []);
    expect(solverControls(topology, user).pumpFlowMultiplier).toBe(0);
  });

  it('removes the coolant removal on an injected pump failure', () => {
    const topology = evaluateTopology(placed, loopConnections);
    expect(solverControls(topology, { ...user, pumpFailed: true }).pumpFlowMultiplier).toBe(0);
  });

  it('removes the coolant removal when the heat sink is disconnected', () => {
    const topology = evaluateTopology(placed, loopConnections);
    expect(solverControls(topology, { ...user, heatSinkDisconnected: true }).pumpFlowMultiplier).toBe(0);
  });

  it('withdraws the rods when the rod drive is not wired', () => {
    const topology = evaluateTopology(placed, loopConnections);
    expect(solverControls(topology, user).rodInsertion).toBe(0);

    const wired = evaluateTopology(placed, [
      ...loopConnections,
      { from: ref(rods.id, 'rod-drive'), to: ref(core.id, 'rod-drive') },
    ]);
    expect(solverControls(wired, user).rodInsertion).toBe(0.5);
  });

  it('passes SCRAM through', () => {
    const topology = evaluateTopology(placed, loopConnections);
    expect(solverControls(topology, { ...user, scram: true }).scram).toBe(true);
  });
});
