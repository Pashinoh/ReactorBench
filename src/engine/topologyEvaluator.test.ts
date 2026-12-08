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

describe('multiple instances', () => {
  const core1: PlacedBlock = { id: 'core-1', kind: 'reactor-core', x: 0, y: 0 };
  const core2: PlacedBlock = { id: 'core-2', kind: 'reactor-core', x: 500, y: 0 };
  const sink1: PlacedBlock = { id: 'sink-1', kind: 'heat-sink', x: 300, y: 0 };
  const sink2: PlacedBlock = { id: 'sink-2', kind: 'heat-sink', x: 800, y: 0 };
  const pump1: PlacedBlock = { id: 'pump-1', kind: 'coolant-pump', x: 300, y: 200 };
  const pump2: PlacedBlock = { id: 'pump-2', kind: 'coolant-pump', x: 800, y: 200 };
  const rods1: PlacedBlock = { id: 'rods-1', kind: 'control-rods', x: 0, y: 200 };
  const rods2: PlacedBlock = { id: 'rods-2', kind: 'control-rods', x: 500, y: 200 };
  const grid1: PlacedBlock = { id: 'grid-1', kind: 'power-grid', x: 600, y: 0 };
  const grid2: PlacedBlock = { id: 'grid-2', kind: 'power-grid', x: 1000, y: 0 };

  it('detects a closed coolant loop built from the second instance of each kind', () => {
    const multiPlaced = [core1, core2, sink1, sink2, pump1, pump2, rods1, rods2, grid1, grid2];
    const multiConnections: Connection[] = [
      { from: ref(core2.id, 'coolant-out'), to: ref(sink2.id, 'hot-in') },
      { from: ref(sink2.id, 'cold-out'), to: ref(pump2.id, 'suction') },
      { from: ref(pump2.id, 'discharge'), to: ref(core2.id, 'coolant-in') },
    ];
    const topology = evaluateTopology(multiPlaced, multiConnections);
    expect(topology.closedCoolantLoop).toBe(true);
    expect(topology.coolantCycle).toEqual([core2.id, sink2.id, pump2.id]);
    expect(topology.basePumpFlowMultiplier).toBe(1);
  });

  it('does not report a mixed-instance loop as a closed cycle', () => {
    // Mix core1 -> sink2 -> pump2 -> core2 (pump connects to different core - not a cycle)
    const multiPlaced = [core1, core2, sink1, sink2, pump1, pump2];
    const mixedConnections: Connection[] = [
      { from: ref(core1.id, 'coolant-out'), to: ref(sink2.id, 'hot-in') },
      { from: ref(sink2.id, 'cold-out'), to: ref(pump2.id, 'suction') },
      // Pump2's discharge goes to core2, not back to core1 - this breaks the cycle
      { from: ref(pump2.id, 'discharge'), to: ref(core2.id, 'coolant-in') },
    ];
    const topology = evaluateTopology(multiPlaced, mixedConnections);
    expect(topology.closedCoolantLoop).toBe(false);
    expect(topology.coolantCycle).toEqual([]);
  });

  it('reports gridConnected true when any core is wired to any power grid', () => {
    const multiPlaced = [core1, rods1, pump1, sink1, grid1, grid2];
    const multiConnections: Connection[] = [
      { from: ref(core1.id, 'steam-out'), to: ref(grid2.id, 'steam-in') },
      { from: ref(core1.id, 'coolant-out'), to: ref(sink1.id, 'hot-in') },
      { from: ref(sink1.id, 'cold-out'), to: ref(pump1.id, 'suction') },
      { from: ref(pump1.id, 'discharge'), to: ref(core1.id, 'coolant-in') },
    ];
    const topology = evaluateTopology(multiPlaced, multiConnections);
    expect(topology.closedCoolantLoop).toBe(true);
    expect(topology.gridConnected).toBe(true);
  });

  it('reports rodControlConnected true when any control rods are wired to any core', () => {
    const multiPlaced = [core1, core2, rods1, rods2, pump1, sink1];
    const multiConnections: Connection[] = [
      { from: ref(rods2.id, 'rod-drive'), to: ref(core2.id, 'rod-drive') },
      { from: ref(core2.id, 'coolant-out'), to: ref(sink1.id, 'hot-in') },
      { from: ref(sink1.id, 'cold-out'), to: ref(pump1.id, 'suction') },
      { from: ref(pump1.id, 'discharge'), to: ref(core2.id, 'coolant-in') },
    ];
    const topology = evaluateTopology(multiPlaced, multiConnections);
    expect(topology.closedCoolantLoop).toBe(true);
    expect(topology.coolantCycle).toEqual([core2.id, sink1.id, pump1.id]);
    expect(topology.rodControlConnected).toBe(true);
  });
});
