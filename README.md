# ReactorBench

Modular nuclear reactor physics workbench: deterministic point-kinetics simulation, atmospheric
dispersion and dose zoning, a Mode 01 workbench, an advisory client-side neural surrogate, a
grounded AI safety analyst, and a local MCP server that lets any AI agent drive the same solver.

The repository currently contains the **physics core** (sprint days 1-2), the **advisory surrogate**
(days 3-4), the **Mode 01 workbench plus the local MCP server** (days 5-6), the **Mode 02
impact map plus the data-driven micro-animations** (days 7-8), the **Safety Analyst
(Zero-Key Demo, Gemini & Groq BYOK, `/api/analyze` proxy, Offline Fallback) plus 3 Guided Missions**
(days 9-10), and the **IPCC/OWID Decarbonization Ledger, Verify & Math tab, URL Share (`#cfg=`),
and Tauri v2 desktop build** (days 11-12).

Release history lives in [CHANGELOG.md](CHANGELOG.md).

## Prerequisites

- Node.js 22.12 or newer (verified on Node 24; Vite 8 and Vitest 5 do not support Node 20)
- npm 10 or newer
- Python 3.13 for the offline training step only (the application itself needs no Python)

## Commands

```bash
npm install       # install dependencies
npm run dev       # start the Vite dev server
npm run build     # type-check both tsconfig projects and build to dist/
npm run preview   # serve the production build
npm run test      # watch mode
npm run test:run  # single run, used by CI and the Docker build
npm run dataset   # rebuild the surrogate training dataset from the solver
npm run train     # retrain the surrogate and rewrite src/data/modelWeights.json
npm run mcp:build # build the local MCP server into mcp-server/.dist/
npm run mcp       # run the built MCP server on stdio
npm run mcp:setup # print or write the MCP client configuration
npm run bundle:check # verify the production bundle stays under 250 KB gzipped
npm run tauri:dev # launch the Tauri v2 desktop window in dev mode (requires Rust)
npm run tauri:build # build the Windows .exe and installers into src-tauri/target/release/bundle/
```

`npm run dataset` and `npm run train` are the offline training pipeline. They are not needed to run
or build the application: the trained weights are committed.

`npm run mcp:build` is needed once before an agent can attach to the server, because every client
configuration launches the compiled server with plain `node <absolute path>`.

## Deploying

`vercel.json` sets the security headers for the public Vercel deployment, including the
`Content-Security-Policy` that allows outbound calls only to the two AI providers the app uses
(`generativelanguage.googleapis.com` and `api.groq.com`). The server keys `GROQ_API_KEY` and
`GEMINI_API_KEY` are set as Vercel environment variables; they are never prefixed with `VITE_`.

`Dockerfile`, `nginx.conf`, and `docker-compose.yml` build and serve the same static bundle for
self-hosting:

```bash
docker compose up -d   # serves the app on http://localhost:8080
```

The Docker build runs the same test suite and production build as CI, so a broken image never ships.

## Engine modules

| Module | Purpose |
| :--- | :--- |
| `src/engine/rk4Solver.ts` | One-group delayed-neutron point kinetics coupled to a lumped fuel/coolant energy balance, integrated with fixed-step RK4. Exposes `createInitialState`, `step`, and `simulate`; simulation time is derived from the step index, so repeated runs are bit-identical. |
| `src/engine/gaussianPlume.ts` | Briggs dispersion curves for Pasquill-Gifford classes A-F, ground-level concentration, gamma cloud-shine dose rate, and IAEA hazard-zone classification. |
| `src/engine/surrogateFeatures.ts` | The eight normalised surrogate inputs, shared by the dataset generator and the predictor so training and inference cannot drift apart. |
| `src/engine/neuralPredictor.ts` | Pure-TypeScript forward pass of the offline-trained MLP: fuel temperature 10 seconds ahead, time to the damage threshold, a recommended rod insertion, plus the out-of-distribution score and confidence. |
| `src/engine/reactorStatus.ts` | The solver-derived safety status (`nominal`, `caution`, `critical`) built from the preset thresholds. |
| `src/engine/topologyEvaluator.ts` | The eight-component catalogue (reactor core, control rods, coolant pump, heat sink, power grid, turbine generator, condenser, feedwater pump), the medium-tagged port catalogue, the connection rules, the closed-loop detection over any number of instances, and the mapping from a topology to the solver inputs. |
| `src/engine/plumeField.ts` | The ground-dose field of a release scenario over a metric survey grid: per-cell dose rate and IAEA zone, the highest-dose cell, and the dose at an arbitrary point. Pure TypeScript, no DOM. |
| `src/engine/safetyAnalyst.ts` | Pure telemetry grounding payload builder, prompt/JSON schema parser, calibrated Zero-Key Demo cache, and offline deterministic brief generator. |
| `src/engine/missions.ts` | Pure definitions and cumulative progress evaluators for the three Guided Missions. |
| `src/engine/climateLedger.ts` | IPCC AR5/AR6 and Our World in Data lifecycle emissions, mortality, land-use table, and session CO2-avoided calculator. |
| `src/engine/verificationSuite.ts` | Deterministic in-browser verification suite executing RK4 60 s fault stability, PWR vs RBMK pump-failure contrast, neural OOD guard, and grounding fallback checks. |
| `src/utils/urlHashCodec.ts` | Validated Base64URL `#cfg=...` encoder/decoder for sharing workbench topologies and Mode 02 scenarios without a backend. |

`src/data/reactorPresets.json` holds the `MODERN_PWR` and `LEGACY_RBMK` constant sets and is the
single source of truth for the physics. `src/data/modelWeights.json` holds the trained surrogate
(867 float32 parameters, under 25 KB).

## The Mode 01 workbench

The workbench is one screen: a top bar, a component dock with the eight components, an infinite canvas
with pan, cursor-centred zoom, 20 pixel grid snapping and port-to-port wiring, and a Smart
Inspector that carries the contextual controls, four telemetry cells, a four-channel oscilloscope,
and the Predictive Safety Guard.

The render loop is fixed-step and wall-clock free. Every animation frame advances the solver by
exactly 32 RK4 sub-steps of 0.5 ms, so one frame equals 16 ms of simulated time and a 60 Hz
display plays the simulation at 1x. Simulation time comes from the step counter, never from a
clock, so the trajectory is identical on every machine and matches the one the training pipeline
produced. React receives a throttled snapshot about 15 times per second; the oscilloscope canvas
is mutated through refs on every frame.

A coolant loop that is not closed is not a special case in the physics: the topology maps to a
pump flow of zero, which is exactly the pump-failure input the solver already had. The power grid
is optional, and the inspector reports that no electricity is being delivered.

Any component type can be placed more than once. The topology evaluator works over instances
rather than over kinds, so a second pump or a second heat sink is a normal part of the circuit
instead of a special case, and the closed-loop detection follows the instances that actually form
the cycle. A drop on a cell that already holds a block moves the new instance one block width to
the side, so it stays visible instead of hiding under the first one.

The five data-driven micro-animations read that same state: the core carries a thermal strip that
tracks the fuel temperature, four control rods follow the rod insertion and drop on SCRAM, void
bubbles appear over the core and the heat sink only past a void fraction of 0.02, and the coolant
connections animate their dashes at a speed proportional to the pump flow. The dash animation stops
when the pump stops, and the pipes turn critical at a fuel temperature of 1100 degrees Celsius. The
mapping from state to colour lives in one small pure module, `src/components/workbench/thermalScale.ts`.

## The Mode 02 impact map

Mode 02 draws the ground dose of a release scenario on a schematic radiation survey grid: 24 km by
24 km sampled at 200 m, with the release point in the middle and north up. It is a survey diagram,
not a geographic map: no tiles are fetched and no runtime dependency was added.

The release rate, release height, wind speed, wind direction, and Pasquill-Gifford stability class
are explicit user inputs. They are not derived from the Mode 01 reactor state, because the project
has no core inventory and no calibrated release fraction, and inventing one would present fiction as
a model. The panel on the right reports the peak ground dose over the grid, the dose and zone of
any point clicked on the map, the IAEA zone legend with its thresholds, the emergency action for
the reported zone, and the model limitation.

The dose conversion is the shipped external-gamma cloud-shine model: it excludes inhalation and
deposition, and the peak is the maximum over the 200 m grid, which the headline states so the number
is never read as more precise than it is.

## The local MCP server

`mcp-server/` exposes the shipped solver to any standard MCP client — Claude Desktop, Claude Code,
Cursor, VS Code, Windsurf, Gemini CLI, Antigravity, OpenCode, Codex CLI, Zed, Cline — over stdio,
the transport every one of them supports. The optional Streamable HTTP mode serves the same tool
surface on loopback for clients that are configured with a URL.

The server exposes one resource and three tools:

| Name | Kind | Purpose |
| :--- | :--- | :--- |
| `reactor://presets` | resource | The shipped constants of both architectures, with the derivation rules. |
| `reactor_simulate` | read-only | A headless solver run: final state, observed extremes, stability verdict, solver status. |
| `reactor_validate_surrogate` | read-only | The measured surrogate error against the exact solver over the same scenario distribution as the dataset, the constant-predictor baseline, and the budget verdict. |
| `reactor_update_preset` | destructive | A guarded preset update: dry run by default, refuses a patch that breaks a steady-state rule, atomic write. |

`npm run mcp:setup` prints the configuration block for every supported client, because the clients
disagree on the file location, the key name, and the entry fields. `--write <client>` merges one
block into that client's configuration file without touching unrelated settings.

```bash
npm run mcp:setup -- --print opencode
npm run mcp:setup -- --write claude-desktop
```

The website cannot spawn that server: it is a separate local program, and an AI client on the same
machine talks to it. The `MCP` button in the top bar opens an in-app guide with the three commands
above, the list of supported clients, and the loopback URL mode for clients that expect a URL
instead of a command.

## The AI safety analyst is grounded, and it is optional

The Safety Analyst reads the live solver state, the surrogate advisory, the topology, and the peak
dose, and sends that as a telemetry JSON payload to a model. The model may only cite numbers that
are present in that payload, and the deterministic solver status stays authoritative in every
answer.

Three modes are offered. **Zero-Key Demo** answers from a calibrated cache for the three guided
missions. **Gemini** and **Groq** use a bring-your-own key that is kept in `sessionStorage` only,
is sent straight to the provider, and is never written to disk or to a `VITE_` variable. When the
provider is unreachable, the key is rejected, or the model id is wrong, the app shows a
deterministic offline brief and says plainly why, instead of pretending an AI answered.

Model catalogues change faster than this repository does, so the API key dialog can load the
model list the provider actually serves for that key, and the proxy tries the flash-tier models in
order rather than betting on one id.

## The surrogate is advisory, the solver decides

The neural surrogate answers "what is about to happen" in under a millisecond: the fuel temperature
10 seconds ahead, the time until the core-damage threshold, and a recommended rod insertion. It never
decides safety status. The deterministic RK4 solver remains the only authority, and every consumer of
a prediction has to show the confidence and the out-of-distribution score next to the solver's own
verdict.

The surrogate is trained offline on 5,000 randomised scenarios generated by the solver itself
(`npm run dataset`, about 100 seconds), then fitted by a hand-written MLP trainer that uses only the
Python standard library (`npm run train`, about 3 minutes). The dataset and the SSR build output stay
untracked; the weights are committed, so a fresh clone runs the surrogate without Python.

Measured on 100 held-out scenarios, the ten-second fuel-temperature forecast is off by 19.1 degrees
Celsius on average, against 91.6 degrees Celsius for a predictor that assumes nothing changes. The
recommended rod insertion is off by 0.004 on average.

Two limitations are deliberate and visible in the code:

- The surrogate only operates inside a documented **operating envelope** (fuel temperature below 80
  percent of the damage threshold, fuel rate below 200 degrees Celsius per second, power below twice
  nominal). Outside it the ten-second forecast is too steep to learn, so those inputs are reported as
  `LOW CONFIDENCE (OOD)` with a confidence below 60 percent instead of a wrong number.
- The time-to-threshold head is trained on a rare event (roughly 7 percent of the scenarios reach the
  threshold inside the 30 second horizon), so its estimate is coarse. The solver's own core-damage
  flag stays authoritative.

## The constants are teaching-calibrated

The reactor constants are **not** taken from a licensed reactor design. They are derived from three
explicit steady-state rules so that every value can be reproduced and audited:

1. Fuel balance at nominal power: `P0 = U_A * (Tf_ss - Tc_ss)`
2. Coolant balance at nominal power: `P0 = m_dot * c_pump * (Tc_ss - T_in)`
3. Lumped time constants: `m_f c_f = tau_fuel * U_A` and `m_c c_c = tau_coolant * U_A`

The two architectures use different time constants because they are different reactor designs: a
compact SMR core holds far less coolant than a 1000 MWe RBMK. The file header records the rules and
units, and `src/data/reactorPresets.test.ts` checks that every architecture still satisfies the
balances.

Every threshold in this project is therefore a **simulation threshold, not an engineering prediction**.
The dose conversion is likewise an educational external-gamma cloud-shine model with named
constants; it excludes inhalation and deposition.

## Verification

`npm run test:run` covers numerical stability over 300 simulated seconds, the inherent-safety
contrast between the two architectures under pump failure, step-size convergence, and the plume
concentration, dose-rate, and IAEA zoning behaviour. It also covers the surrogate: the weight file
shape and size, deterministic and finite inference, the out-of-distribution behaviour, the inference
latency budget, and the accuracy of the ten-second fuel-temperature forecast against the exact
0.5 ms solver over 100 held-out scenarios.

The workbench and the MCP server are covered by the same suite: the status thresholds, the
topology rules, the viewport and snapping maths, the frame budget of one animation frame, the
wall-clock independence of the trajectory, the official MCP client attaching over stdio and over
Streamable HTTP, and the generated configuration of every supported client. The impact map adds the
plume field build, the peak search, the upwind zero case, and the zone boundaries, and the
workbench adds the thermal ramp stops, the pipe threshold, and the void threshold.
`npm run bundle:check` gzips the built assets and fails above 250 KB; CI runs it after the build.
