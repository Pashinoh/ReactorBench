# Changelog

All notable changes to ReactorBench are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project
follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html). The RK4 solver remains the
authority on safety status in every release; the surrogate and the language models advise only.

## [Unreleased]

### Planned

The first open item is not a feature but the last unverified path: the live AI paths, the Docker
image, and the Vercel deployment have never been exercised with real credentials or a real
container runtime on this machine.

- **Verify the live paths with real credentials.** Fill one real Gemini key, press
  `LOAD AVAILABLE MODELS`, and run an analysis; then repeat with one real Groq key. Both providers
  must answer with a model id the app actually ships.
- **Build the Docker image once.** `docker compose up -d` on any machine with Docker proves the
  nginx headers (gzip, immutable asset cache, SPA fallback) that the local static server could not.
- **Let the live model list win over the static one.** The provider model list is already fetched
  on demand; persisting it per provider with a short time-to-live would stop the app from offering
  an id that the provider has already retired.
- **Show the measured surrogate accuracy in the UI.** The held-out error (19.1 °C mean absolute
  error on the ten-second forecast) and the operating envelope belong next to the confidence badge,
  because the first question about a neural surrogate is always "how accurate is this?".
- **Share one exact scenario, not just a graph.** `#cfg=` carries the layout; a scenario deep link
  with the mission, weather, and fault state would make demoing on a projector a single click.
- **Check the shipped Windows `.exe` offline.** CI builds the desktop artifact; running it with no
  network is what proves the deterministic offline brief is a real fallback and not a label.

## [1.1.0] - 2026-12-11

### Added

- **Usage guide modal** (`src/components/layout/GuideModal.tsx`), reachable from the top bar: what
  every surface does, which credentials each AI mode needs, and which numbers the solver decides
  versus which ones the surrogate only advises.
- **Eight-step live tour** (`src/components/layout/LiveTourOverlay.tsx`) that highlights the real
  interface in place: reactor architecture and missions, components and fault injection, the
  unboxed P&ID canvas, telemetry and oscilloscope, the Predictive Safety Guard, the grounded Safety
  Analyst and the VERIFY tab, the Mode 02 plume map, and the IAEA zones with the decarbonization
  ledger.
- **`.vercelignore`**, so the Vercel upload skips `node_modules/`, `dist/`, `src-tauri/target/`,
  `ml-training/`, `openspec/`, and local secret files.
- **ReactorBench favicon and theme color** (`public/favicon.svg`, `index.html`): the product mark
  now shows in the browser tab and in mobile browser chrome.
- **`CHANGELOG.md`**: this file.

### Changed

- Package version `1.0.0` → `1.1.0`.

## [1.0.0] - 2026-12-09

### Added

- **Live AI analysis restored.** The dead `gemini-2.5-*` model ids are gone; the app now ships
  `gemini-3.6-flash`, `gemini-3-flash-preview`, and `gemini-3.5-flash-lite`, loads the provider's
  live model list through `LOAD AVAILABLE MODELS`, and tries the remaining known ids one by one
  when a request comes back as HTTP 404 — in the direct BYOK path and in the `/api/analyze` proxy
  alike. A rejected key (400/401/403), an exhausted quota (429), and a dead network stop
  immediately instead of retrying.
- **Actionable offline fallback.** The deterministic brief still labels itself as an offline brief,
  but the reason now names the failed model and says what to do about it.
- **Grounded Safety Analyst prompt.** The system prompt pins the solver as the authority, allows
  only numbers that exist in the telemetry payload, states the external-gamma cloud-shine
  limitation, forbids turning a nominal state into an emergency narrative, and caps every field at
  three sentences.
- **Duplicate component instances.** Every placement creates a new instance with a unique id, and
  dropping onto an occupied cell nudges the new instance one block width aside instead of moving
  the old one. Topology is evaluated over instances, so a second pump or heat sink is a normal
  case and the coolant cycle names the instances that actually close it.
- **Swiss visual language per component kind.** Each of the eight kinds has its own accent token
  used for a 2 px top edge and the SVG outline; the cards are flat instrument surfaces, the glow
  filter is gone, and the duplicated SVG element ids are gone with it. Colour never carries meaning
  alone — the label always names the kind.
- **MCP guide in the app.** The `MCP` button explains how to build the local server, how to point
  an agent client at it, and what the loopback URL mode changes.
- **Deployment configuration.** `vercel.json` sets the security headers and a Content Security
  Policy that allows both AI hosts; `Dockerfile`, `nginx.conf`, `docker-compose.yml`, and
  `.dockerignore` build and serve the same static bundle for self-hosting.
- **Canvas-first workbench.** The P&ID canvas is unboxed, the panels can be hidden and their sizes
  locked, removed blocks stay visible, Mode 02 is a three-rail analysis bench with a full-bleed
  map, and hovering a block for 1.5 s opens a live detail popover.

### Changed

- The P&ID schematic has eight component kinds and every kind may be placed more than once.
- The architecture and AI specifications now describe the code that actually runs: the full `src/`
  tree, the real layout, the live payload schema, and the measured weight size.

### Removed

- The `60 FPS` readout in the top bar, the `fps` field in the store snapshot, and the
  `.fps-readout` style. The simulation loop is unchanged: still 32 fixed-step RK4 sub-steps per
  frame at 60 Hz pacing.
- The `feGaussianBlur` glow and every duplicated SVG element id.

## [0.1.0] - 2026-12-07

The first public release of the hackathon build.

### Added

- **Deterministic physics core.** Point kinetics with one delayed-neutron group coupled to a lumped
  fuel and coolant thermal model, integrated with fixed-step RK4, with teaching-calibrated
  constants for a Modern PWR and a Legacy RBMK that satisfy the fuel balance, coolant balance, and
  chosen time constants.
- **Advisory client-side neural surrogate.** An 8-32-16-3 MLP trained offline from the solver
  itself, running in the browser with no ML dependency, reporting its confidence and its
  out-of-distribution score next to the solver verdict.
- **Mode 01 workbench.** An infinite pan and zoom canvas with grid snapping, eight P&ID component
  kinds, port-to-port wiring, an oscilloscope, and a Smart Inspector with contextual controls.
- **Local MCP server.** One resource and three tools over stdio by default, with an optional
  loopback Streamable HTTP transport and a guarded, dry-run-first preset write.
- **Mode 02 impact map.** A Gaussian plume on a 24 km survey grid with a 200 m resolution, peak
  dose search, point dose inspector, and IAEA hazard zoning from an external-gamma cloud-shine
  model.
- **Safety Analyst with four modes.** Zero-Key Demo with pre-calibrated mission briefs, Gemini and
  Groq BYOK, a rate-limited serverless `/api/analyze` proxy, and a deterministic offline brief.
- **Three Guided Missions**, an IPCC/OWID decarbonization ledger, a Verify & Math tab, URL sharing
  through `#cfg=`, a Tauri v2 Windows desktop build, and CI that runs the tests and the production
  build on every pull request.

[Unreleased]: https://github.com/Pashinoh/ReactorBench/compare/v1.1.0...HEAD
[1.1.0]: https://github.com/Pashinoh/ReactorBench/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/Pashinoh/ReactorBench/compare/v0.1.0...v1.0.0
[0.1.0]: https://github.com/Pashinoh/ReactorBench/releases/tag/v0.1.0
