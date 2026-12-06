import { describe, expect, it } from 'vitest';
import { DEFAULT_RELEASE_SCENARIO } from '../engine/plumeField';
import { decodeShareHash, encodeShareHash, type ShareableConfig } from './urlHashCodec';

const SAMPLE_CONFIG: ShareableConfig = {
  presetId: 'LEGACY_RBMK',
  mode: 'impact',
  userControls: {
    rodInsertion: 0.45,
    pumpFlowMultiplier: 0.25,
    scram: false,
    pumpFailed: true,
    heatSinkDisconnected: false,
  },
  placed: [
    { id: 'block-reactor-core', kind: 'reactor-core', x: 200, y: 220 },
    { id: 'block-heat-sink', kind: 'heat-sink', x: 460, y: 220 },
  ],
  connections: [
    {
      from: { blockId: 'block-reactor-core', portId: 'coolant-out' },
      to: { blockId: 'block-heat-sink', portId: 'hot-in' },
    },
  ],
  scenario: {
    ...DEFAULT_RELEASE_SCENARIO,
    stabilityClass: 'F',
    windDirectionDeg: 180,
  },
};

describe('urlHashCodec', () => {
  it('round-trips a valid workbench + scenario configuration through #cfg=', () => {
    const hash = encodeShareHash(SAMPLE_CONFIG);
    expect(hash.startsWith('#cfg=')).toBe(true);
    expect(decodeShareHash(hash)).toEqual(SAMPLE_CONFIG);
  });

  it('returns null for malformed hashes, unknown presets, or invalid connections', () => {
    expect(decodeShareHash('')).toBeNull();
    expect(decodeShareHash('#cfg=not-valid-base64!!!')).toBeNull();
    expect(
      decodeShareHash(encodeShareHash({ ...SAMPLE_CONFIG, presetId: 'UNKNOWN_REACTOR' })),
    ).toBeNull();
    expect(
      decodeShareHash(
        encodeShareHash({
          ...SAMPLE_CONFIG,
          connections: [
            {
              from: { blockId: 'block-reactor-core', portId: 'coolant-out' },
              to: { blockId: 'block-heat-sink', portId: 'cold-out' }, // out -> out invalid
            },
          ],
        }),
      ),
    ).toBeNull();
  });
});
