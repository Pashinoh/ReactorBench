# ReactorBench

Modular nuclear reactor physics workbench: deterministic point-kinetics simulation, atmospheric
dispersion and dose zoning, and (in later milestones) the 60 FPS workbench UI, the client-side
neural surrogate, and the Gemini safety analyst.

This repository currently contains the **physics core** (sprint days 1-2): the reactor solver, the
Gaussian plume module, and their verification suites.

## Prerequisites

- Node.js 20 or newer (verified on Node 24)
- npm 10 or newer

## Commands

```bash
npm install       # install dependencies
npm run dev       # start the Vite dev server
npm run build     # type-check both tsconfig projects and build to dist/
npm run preview   # serve the production build
npm run test      # watch mode
npm run test:run  # single run, used by CI and the Docker build
```

## Engine modules

| Module | Purpose |
| :--- | :--- |
| `src/engine/rk4Solver.ts` | One-group delayed-neutron point kinetics coupled to a lumped fuel/coolant energy balance, integrated with fixed-step RK4. Exposes `createInitialState`, `step`, and `simulate`; simulation time is derived from the step index, so repeated runs are bit-identical. |
| `src/engine/gaussianPlume.ts` | Briggs dispersion curves for Pasquill-Gifford classes A-F, ground-level concentration, gamma cloud-shine dose rate, and IAEA hazard-zone classification. |

`src/data/reactorPresets.json` holds the `MODERN_PWR` and `LEGACY_RBMK` constant sets and is the
single source of truth for the physics.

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
concentration, dose-rate, and IAEA zoning behaviour.
