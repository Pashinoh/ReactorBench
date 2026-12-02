import { describe, expect, it } from 'vitest';
import {
  MAX_ZOOM,
  MIN_ZOOM,
  clampZoom,
  fitAll,
  screenToWorld,
  snapToGrid,
  worldToScreen,
  zoomAtPointer,
} from './viewport';

describe('viewport math', () => {
  it('keeps the world point under the pointer while zooming', () => {
    const viewport = { panX: 40, panY: -20, zoom: 1 };
    const pointer = { x: 300, y: 220 };
    const before = screenToWorld(viewport, pointer.x, pointer.y);

    const zoomed = zoomAtPointer(viewport, pointer, 1.8);
    const after = screenToWorld(zoomed, pointer.x, pointer.y);

    expect(after.x).toBeCloseTo(before.x, 9);
    expect(after.y).toBeCloseTo(before.y, 9);
  });

  it('clamps the zoom inside the documented range', () => {
    expect(clampZoom(0.01)).toBe(MIN_ZOOM);
    expect(clampZoom(9)).toBe(MAX_ZOOM);
    expect(clampZoom(1.4)).toBe(1.4);
    expect(zoomAtPointer({ panX: 0, panY: 0, zoom: 1 }, { x: 0, y: 0 }, 9).zoom).toBe(MAX_ZOOM);
    expect(zoomAtPointer({ panX: 0, panY: 0, zoom: 1 }, { x: 0, y: 0 }, 0.01).zoom).toBe(MIN_ZOOM);
  });

  it('snaps to the nearest grid intersection', () => {
    expect(snapToGrid(0)).toBe(0);
    expect(snapToGrid(9)).toBe(0);
    expect(snapToGrid(11)).toBe(20);
    expect(snapToGrid(-11)).toBe(-20);
  });

  it('round-trips between world and screen coordinates', () => {
    const viewport = { panX: 35, panY: 12, zoom: 1.6 };
    const screen = worldToScreen(viewport, 120, 80);
    const world = screenToWorld(viewport, screen.x, screen.y);
    expect(world.x).toBeCloseTo(120, 9);
    expect(world.y).toBeCloseTo(80, 9);
  });

  it('fits every block into the viewport', () => {
    const blocks = [
      { id: 'a', kind: 'reactor-core', x: 0, y: 0 },
      { id: 'b', kind: 'heat-sink', x: 400, y: 300 },
    ] as const;
    const viewport = fitAll([...blocks], 1200, 800, 160, 96);
    const first = worldToScreen(viewport, 0, 0);
    const last = worldToScreen(viewport, 560, 396);

    expect(first.x).toBeGreaterThanOrEqual(0);
    expect(first.y).toBeGreaterThanOrEqual(0);
    expect(last.x).toBeLessThanOrEqual(1200);
    expect(last.y).toBeLessThanOrEqual(800);
  });
});
