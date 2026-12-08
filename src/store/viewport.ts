/**
 * Viewport math of the infinite canvas.
 *
 * Pure functions so the pan and zoom rules can be tested without a DOM.
 */

import type { PlacedBlock } from '../engine/topologyEvaluator';

export const MIN_ZOOM = 0.35;
export const MAX_ZOOM = 2.2;
/** World units of one grid cell; the spec calls this 20 pixels at 100 percent. */
export const GRID_SIZE_PX = 20;
/** Footprint of one block on the canvas, in world units. */
export const BLOCK_SIZE_PX = 120;

export interface Viewport {
  panX: number;
  panY: number;
  zoom: number;
}

export interface Point {
  x: number;
  y: number;
}

export function clampZoom(zoom: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

/** Nearest grid intersection of a world coordinate. */
export function snapToGrid(value: number, size: number = GRID_SIZE_PX): number {
  return Math.round(value / size) * size;
}

export function screenToWorld(viewport: Viewport, x: number, y: number): Point {
  return { x: (x - viewport.panX) / viewport.zoom, y: (y - viewport.panY) / viewport.zoom };
}

export function worldToScreen(viewport: Viewport, x: number, y: number): Point {
  return { x: x * viewport.zoom + viewport.panX, y: y * viewport.zoom + viewport.panY };
}

/**
 * Zoom that keeps the world point under the pointer in place.
 *
 * The pointer position is a screen coordinate; the world point under it must
 * not move while the zoom factor changes.
 */
export function zoomAtPointer(viewport: Viewport, pointer: Point, nextZoom: number): Viewport {
  const zoom = clampZoom(nextZoom);
  const world = screenToWorld(viewport, pointer.x, pointer.y);
  return {
    zoom,
    panX: pointer.x - world.x * zoom,
    panY: pointer.y - world.y * zoom,
  };
}

/** Viewport that shows every block with a margin, at 100 percent zoom. */
export function fitAll(
  blocks: PlacedBlock[],
  width: number,
  height: number,
  blockWidth: number,
  blockHeight: number,
): Viewport {
  if (blocks.length === 0) return { panX: 0, panY: 0, zoom: 1 };
  const minX = Math.min(...blocks.map((block) => block.x));
  const minY = Math.min(...blocks.map((block) => block.y));
  const maxX = Math.max(...blocks.map((block) => block.x + blockWidth));
  const maxY = Math.max(...blocks.map((block) => block.y + blockHeight));
  const margin = 40;
  const zoom = clampZoom(
    Math.min((width - margin * 2) / (maxX - minX), (height - margin * 2) / (maxY - minY), 1),
  );
  return {
    zoom,
    panX: (width - (maxX - minX) * zoom) / 2 - minX * zoom,
    panY: (height - (maxY - minY) * zoom) / 2 - minY * zoom,
  };
}
