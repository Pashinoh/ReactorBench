# ReactorBench — Agent Guide

Physics-grounded workbench for modular reactor simulation and radiological safety. The simulation is
the product: AI layers are diagnostics on top of a deterministic solver, never a replacement for it.

## Where things are

| Path | Contents |
| :--- | :--- |
| `src/engine/` | Pure-TypeScript physics and inference: `rk4Solver.ts` (point kinetics + lumped thermal model), `gaussianPlume.ts` (dispersion, dose, IAEA zoning), `surrogateFeatures.ts` + `neuralPredictor.ts` (advisory MLP surrogate), `surrogateScenarios.ts` (scenario sampling shared by the dataset generator and the MCP validation tool), `reactorStatus.ts` + `topologyEvaluator.ts` (solver verdict and workbench topology). No React, DOM, or Node imports allowed here. |
| `src/data/` | `reactorPresets.json` is the single source of truth for every physics constant; `modelWeights.json` holds the trained surrogate weights. |
| `src/store/` | Workbench runtime outside the engine: `useAppStore.ts` (mutable store with a throttled React snapshot), `simulation.ts` (fixed-step frame advance), `physicsBuffer.ts` (Float32Array ring buffer), `viewport.ts` (pan/zoom math). |
| `src/components/` | Mode 01 workbench UI: top bar, component dock, infinite canvas, Smart Inspector, oscilloscope canvas. |
| `mcp-server/` | Local MCP server for AI agents: stdio transport by default, optional Streamable HTTP on loopback. It imports `src/engine/*` and `src/data/*` directly and is never imported from `src/`, so it stays out of the web bundle. |
| `scripts/` | `mcp-setup.mjs` (per-client MCP configuration generator) and `check-bundle-size.mjs` (the 250 KB gzip budget guard). |
| `ml-training/` | Offline training pipeline: `generate_dataset.ts` (dataset from the shipped solver) and `train_surrogate.py` (standard-library trainer). Generated output stays untracked. |
| `docs/` | Long-form design documents in Indonesian. Read these before changing behaviour; they carry the rationale the code does not. |
| `openspec/` | Local-only OpenSpec workspace (gitignored on purpose). See the workflow section. |
| `.github/workflows/ci.yml` | Runs the test suite and the production build on every pull request. |

## Commands

```bash
npm install       # install
npm run dev       # dev server
npm run build     # type-check both tsconfig projects, then build to dist/
npm run test      # watch mode
npm run test:run  # single run (what CI runs)
npm run dataset   # rebuild the surrogate training dataset from the solver
npm run train     # retrain the surrogate and rewrite src/data/modelWeights.json
npm run mcp:build # build the local MCP server into mcp-server/.dist/
npm run mcp       # run the built MCP server on stdio
npm run mcp:setup # print or write the MCP client configuration
npm run bundle:check # verify the production bundle stays under 250 KB gzipped
```

Node 22.12 or newer (verified on Node 24; Vite 8 and Vitest 5 do not support Node 20). Python 3.13
is needed only for `npm run train`; the application itself needs no Python. `npm ci` is the
reproducible install used by CI and the Docker build.

## Rules that are not negotiable

1. **Engine modules stay pure.** `src/engine/**` must run unchanged in the browser, in Vitest under
   Node, and later in the local MCP server. No framework imports, no `Date.now()`, no `Math.random()`:
   simulation time comes from the step index so repeated runs are bit-identical.
2. **Constants live in one file.** Never hardcode a physical constant in a component or a test. Read
   it from `src/data/reactorPresets.json`. The header of that file states the derivation rules and
   units.
3. **The constants are teaching-calibrated, not a reactor design.** They follow three steady-state
   rules (fuel balance, coolant balance, chosen lumped time constants). If a threshold is missed,
   adjust within those rules and update the file header, the preset test, and `design.md` together.
   Do not tune numbers ad hoc to make a test pass, and do not present results as engineering
   predictions.
4. **Physics is ground truth.** The RK4 solver decides the safety status. The neural surrogate and
   the Gemini analyst may explain or advise; they never override the solver, and the UI must show
   their confidence (including the OOD score) next to the computed status.
5. **Bundle budget is 250 KB gzipped, total.** Do not add a runtime dependency for a few lines of
   code. No charting, 3D, auth, or AI SDK libraries. The impact map is a schematic survey grid with
   no basemap, so there is no heavy map dependency to keep.
6. **No secrets in the repository.** The Gemini BYOK key lives in `sessionStorage` only; the server
   key lives in a Vercel environment variable without a `VITE_` prefix. Run
   `grep -rn "AIza" .` before any release. Model ids change faster than this repository does, so the
   adapter loads the provider's live model list and tries candidate ids in order instead of betting on
   one hardcoded id.
7. **Scope discipline.** The product shape is 8 components, 2 modes, 1 inspector. New UI surfaces need a
   reason tied to one of them.
8. **The MCP server is a developer tool.** It speaks stdio by default, binds its optional HTTP
   transport to loopback, is never imported from `src/`, and treats a preset write as a dry run
   unless the agent explicitly applies it.
9. **The render loop is fixed-step and wall-clock free.** Simulation time comes from the step
   counter, React receives a throttled snapshot, and per-frame drawing mutates the DOM through refs.

## Testing expectations

- Every change under `src/engine/**` keeps `npm run test:run` green and adds a test for any new
  branch, parser, or boundary.
- Test files sit next to their source as `src/**/*.test.ts` and use explicit imports from `vitest`
  (no globals).
- Physics thresholds asserted in tests must match the capability spec, not a number copied from a
  previous run.
- The dose conversion is an external-gamma cloud-shine model with named constants. It excludes
  inhalation and deposition; keep that limitation visible in the UI and in the docs.

## OpenSpec workflow (local only)

`openspec/` is deliberately gitignored, so it stays on the developer machine and is never committed.

- Before implementing anything non-trivial, check `openspec list --json` for an active change and
  read its `proposal.md`, `specs/`, `design.md`, and `tasks.md`.
- Implement from `tasks.md` and tick each checkbox as the task is finished.
- Run `openspec validate <change> --strict` before reporting a change as complete.
- If a change is active and its tracked tasks are all done, say so and offer to archive it.
- Never `git add openspec/` or remove it from `.gitignore`.

## Code style

- TypeScript with `strict` on. No `any`, no non-null assertions without a comment explaining why.
- Two-space indent, single quotes, semicolons — match the existing files.
- Comments explain why a choice was made, not what the next line does. No banner comments.
- Prefer a pure function over a class; prefer deletion over abstraction.
- Code, comments, and commit messages are in English. The `docs/` documents are in Indonesian.

## Definition of done

- `npm run test:run` green and `npm run build` clean.
- `README.md` updated when commands, module responsibilities, or constants change.
- Active OpenSpec task checkboxes ticked, if a change is in flight.
- No new dependency, no unrelated refactor, no leftover debug files.
