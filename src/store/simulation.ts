/**
 * Frame advance of the deterministic simulation.
 *
 * One animation frame runs a fixed number of RK4 sub-steps, so the trajectory
 * depends on the number of sub-steps and never on wall-clock time or on how
 * the frames are grouped.
 */

import { step, type Controls, type ReactorPreset, type ReactorState } from '../engine/rk4Solver';

/** RK4 sub-steps per animation frame. */
export const FRAME_SUB_STEPS = 32;
/** Duration of one RK4 sub-step in seconds. */
export const FRAME_SUB_STEP_S = 5e-4;
/** Simulated seconds one animation frame advances. */
export const FRAME_SIMULATED_S = FRAME_SUB_STEPS * FRAME_SUB_STEP_S;

/** Advance the reactor by `subSteps` RK4 sub-steps. */
export function advanceFrame(
  state: ReactorState,
  preset: ReactorPreset,
  controls: Controls,
  subSteps: number = FRAME_SUB_STEPS,
): ReactorState {
  let next = state;
  for (let index = 0; index < subSteps; index += 1) {
    next = step(next, preset, controls, FRAME_SUB_STEP_S);
  }
  return next;
}
