/**
 * Universal local MCP server for ReactorBench.
 *
 * Uses the official SDK v2 API: McpServer from @modelcontextprotocol/server,
 * StdioServerTransport from @modelcontextprotocol/server/stdio.
 * Imports src/engine/* and src/data/* directly, reusing the same code the browser runs.
 */
import { McpServer } from '@modelcontextprotocol/server';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { z } from 'zod/v4';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import {
  REACTOR_PRESETS,
  createInitialState,
  type Controls,
  type ReactorPreset,
  simulate,
} from '../src/engine/rk4Solver.js';
import { reactorStatus, type SafetyStatus } from '../src/engine/reactorStatus.js';
import { predictSurrogate } from '../src/engine/neuralPredictor.js';
import { SURROGATE_LABEL_HORIZON_S } from '../src/engine/surrogateFeatures.js';
import {
  SURROGATE_SUB_STEP_S,
  drawSurrogateControls,
  drawSurrogatePreConditionS,
  integrateState,
  insideEnvelope,
  mulberry32,
} from '../src/engine/surrogateScenarios.js';
import presetsData from '../src/data/reactorPresets.json';
// The built server lives in mcp-server/.dist, so the repository root is two
// directories up from here.
const __dirname = dirname(fileURLToPath(import.meta.url));
const PACKAGE_JSON_PATH = join(__dirname, '..', '..', 'package.json');
let PACKAGE_VERSION = '0.1.0';
try {
  const pkgContent = readFileSync(PACKAGE_JSON_PATH, 'utf-8');
  const pkg = JSON.parse(pkgContent);
  PACKAGE_VERSION = pkg.version;
} catch {
  // fallback to default
}
const SERVER_NAME = 'reactorbench';
const SERVER_INSTRUCTIONS = `\nThe deterministic RK4 solver is the physics ground truth and decides safety status.\nThe neural surrogate only advises, shown with confidence and out-of-distribution score.\nreactor://presets holds the shipped constants for both MODERN_PWR and LEGACY_RBMK architectures.\nThe preset update tool (reactor_update_preset) is a dry run unless told to apply.\n`.trim();
const SIMULATE_DURATION_SCHEMA = z.object({
  presetId: z.string().default('MODERN_PWR').describe('Reactor preset ID (MODERN_PWR or LEGACY_RBMK)'),
  durationS: z.number().min(0.1).max(600).default(30).describe('Simulation duration in seconds'),
  rodInsertion: z.number().min(0).max(1).optional().describe('Control rod insertion fraction [0, 1]'),
  pumpFlowMultiplier: z.number().min(0).max(1).optional().describe('Pump flow multiplier [0, 1]'),
  scram: z.boolean().optional().describe('SCRAM the reactor'),
});
const VALIDATE_SURROGATE_SCHEMA = z.object({
  scenarios: z.number().min(1).max(1000).default(50).describe('Number of seeded scenarios to evaluate'),
});
const UPDATE_PRESET_SCHEMA = z.object({
  architecture: z.enum(['MODERN_PWR', 'LEGACY_RBMK']).describe('Reactor architecture to update'),
  patch: z
    .record(z.string(), z.number())
    .describe('Numeric constants to change, e.g. {"initialFuelTempC": 652}'),
  apply: z.boolean().default(false).describe('Whether to apply the change (default: dry run)'),
});
interface ReactorSimulationResult {
  finalState: {
    timeS: number;
    thermalPowerW: number;
    fuelTempC: number;
    coolantTempC: number;
    reactivity: number;
    electricPowerW: number;
    coreDamaged: boolean;
  };
  extremes: {
    maxFuelTempC: number;
    maxThermalPowerW: number;
    minReactivity: number;
    maxReactivity: number;
  };
  reactorStatus: SafetyStatus;
  stability: {
    stable: boolean;
    offendingQuantity?: string;
  };
}
interface SurrogateValidationResult {
  scenarios: number;
  attempts: number;
  meanAbsoluteErrorC: number;
  baselineMaeC: number;
  withinBudget: boolean;
}
const VALIDATION_BUDGET = {
  maxMaeC: 35,
  maxMaeVsBaselineRatio: 0.5,
};
const LCG_SEED = 20261202;
async function reactorSimulate(args: unknown): Promise<{
  content: Array<{ type: 'text'; text: string }>;
}> {
  const parsed = SIMULATE_DURATION_SCHEMA.parse(args);
  const presetId = parsed.presetId;
  const preset = REACTOR_PRESETS[presetId];
  if (!preset) {
    throw new Error(`Unknown preset: ${presetId}`);
  }
  const controls: Controls = {
    rodInsertion: parsed.rodInsertion ?? 0,
    pumpFlowMultiplier: parsed.pumpFlowMultiplier ?? 1,
    scram: parsed.scram ?? false,
  };
  const samples = simulate(preset, controls, {
    durationS: parsed.durationS,
  });
  let maxFuelTempC = samples[0].fuelTempC;
  let maxThermalPowerW = samples[0].thermalPowerW;
  let minReactivity = samples[0].reactivity;
  let maxReactivity = samples[0].reactivity;
  for (const sample of samples) {
    if (sample.fuelTempC > maxFuelTempC) maxFuelTempC = sample.fuelTempC;
    if (sample.thermalPowerW > maxThermalPowerW) maxThermalPowerW = sample.thermalPowerW;
    if (sample.reactivity < minReactivity) minReactivity = sample.reactivity;
    if (sample.reactivity > maxReactivity) maxReactivity = sample.reactivity;
  }
  const finalState = samples[samples.length - 1];
  const status = reactorStatus(preset, finalState, controls);
  let stable = true;
  let offendingQuantity: string | undefined;
  if (!Number.isFinite(finalState.fuelTempC) || !Number.isFinite(finalState.thermalPowerW)) {
    stable = false;
    offendingQuantity = !Number.isFinite(finalState.fuelTempC)
      ? 'fuelTempC'
      : 'thermalPowerW';
  } else if (finalState.fuelTempC > preset.coreDamageTempC) {
    stable = false;
  }
  const result: ReactorSimulationResult = {
    finalState: {
      timeS: finalState.timeS,
      thermalPowerW: finalState.thermalPowerW,
      fuelTempC: finalState.fuelTempC,
      coolantTempC: finalState.coolantTempC,
      reactivity: finalState.reactivity,
      electricPowerW: finalState.electricPowerW,
      coreDamaged: finalState.coreDamaged,
    },
    extremes: {
      maxFuelTempC,
      maxThermalPowerW,
      minReactivity,
      maxReactivity,
    },
    reactorStatus: status,
    stability: { stable, offendingQuantity },
  };
  return {
    content: [
      { type: 'text', text: JSON.stringify(result, null, 2) },
    ],
  };
}
async function reactorValidateSurrogate(args: unknown): Promise<{
  content: Array<{ type: 'text'; text: string }>;
}> {
  const parsed = VALIDATE_SURROGATE_SCHEMA.parse(args);
  const scenarioCount = parsed.scenarios;
  const prng = mulberry32(LCG_SEED);
  const errors: number[] = [];
  const baselineErrors: number[] = [];
  let attempts = 0;

  // The draw loop mirrors the dataset generator: the same architecture draw,
  // the same control and pre-conditioning draws, and the same rejection of
  // samples outside the surrogate envelope.
  while (errors.length < scenarioCount) {
    attempts += 1;
    const arch = prng() < 0.5 ? 'MODERN_PWR' : 'LEGACY_RBMK';
    const preset = REACTOR_PRESETS[arch];
    const controls = drawSurrogateControls(prng);
    const preConditionS = drawSurrogatePreConditionS(prng);

    const sampleState = integrateState(
      preset,
      controls,
      createInitialState(preset),
      preConditionS,
      SURROGATE_SUB_STEP_S,
    );
    const predictedTemp = predictSurrogate(preset, sampleState, controls).predictedFuelTemp10sC;
    const horizonState = integrateState(
      preset,
      controls,
      sampleState,
      SURROGATE_LABEL_HORIZON_S,
      SURROGATE_SUB_STEP_S,
    );
    if (!insideEnvelope(preset, sampleState, horizonState.fuelTempC)) {
      continue;
    }

    errors.push(Math.abs(predictedTemp - horizonState.fuelTempC));
    // Baseline: the constant predictor that assumes nothing changes from now.
    baselineErrors.push(Math.abs(sampleState.fuelTempC - horizonState.fuelTempC));
  }

  const meanAbsError = errors.reduce((sum, value) => sum + value, 0) / errors.length;
  const baselineMae = baselineErrors.reduce((sum, value) => sum + value, 0) / baselineErrors.length;
  // Both criteria must be satisfied: MAE < 35 C AND MAE < 0.5 x baseline
  const withinBudget =
    meanAbsError < VALIDATION_BUDGET.maxMaeC &&
    meanAbsError < baselineMae * VALIDATION_BUDGET.maxMaeVsBaselineRatio;
  const result: SurrogateValidationResult = {
    scenarios: scenarioCount,
    attempts,
    meanAbsoluteErrorC: meanAbsError,
    baselineMaeC: baselineMae,
    withinBudget,
  };
  return {
    content: [
      { type: 'text', text: JSON.stringify(result, null, 2) },
    ],
  };
}
interface DerivedValues {
  fuelHeatCapacityJPerK: number;
  coolantHeatCapacityJPerK: number;
}
/** Heat capacities that follow Rule 3 from the preset's own time constants. */
function computeDerivedValues(preset: ReactorPreset): DerivedValues {
  return {
    fuelHeatCapacityJPerK: preset.tauFuelS * preset.coreHeatTransferWPerK,
    coolantHeatCapacityJPerK: preset.tauCoolantS * preset.coreHeatTransferWPerK,
  };
}
type PresetData = {
  _meta: Record<string, unknown>;
  architectures: Record<string, ReactorPreset>;
};
// The env override lets the test suite patch a copy instead of the repository
// file; production runs use the shipped preset file.
const PRESETS_FILE_PATH =
  process.env.REACTORBENCH_PRESET_FILE ?? join(__dirname, '..', '..', 'src', 'data', 'reactorPresets.json');/** Relative tolerance for the steady-state invariants; the shipped values are exact. */
function closeEnough(actual: number, expected: number): boolean {
  const scale = Math.max(Math.abs(actual), Math.abs(expected), 1);
  return Math.abs(actual - expected) <= 1e-6 * scale;
}

async function reactorUpdatePreset(
  args: unknown
): Promise<{
  content: Array<{ type: 'text'; text: string }>;
}> {
  const parsed = UPDATE_PRESET_SCHEMA.parse(args);
  const architecture = parsed.architecture;
  const patch = parsed.patch;
  const apply = parsed.apply;
  const content = readFileSync(PRESETS_FILE_PATH, 'utf-8');
  const data: PresetData = JSON.parse(content);
  if (!data.architectures[architecture]) {
    throw new Error(`Unknown architecture: ${architecture}`);
  }
  const preset = data.architectures[architecture];
  const violations: string[] = [];

  // The patch may only touch documented numeric constants of the architecture.
  for (const [field, value] of Object.entries(patch)) {
    const current = (preset as unknown as Record<string, unknown>)[field];
    if (current === undefined) {
      violations.push(`Unknown field ${field}`);
    } else if (typeof current !== 'number') {
      violations.push(`Field ${field} is not a numeric constant`);
    } else if (!Number.isFinite(value)) {
      violations.push(`Field ${field} is not a finite number`);
    }
  }
  if (violations.length === 0) {
    // The patch is checked, not repaired: a patch that breaks a documented rule
    // is refused instead of silently rewriting the other constants.
    const patched: ReactorPreset = { ...preset, ...patch };
    data.architectures[architecture] = patched;

    // Both architectures are checked, so a patch cannot leave one of them
    // inconsistent with the documented rules.
    for (const [id, entry] of Object.entries(data.architectures)) {
      const fuelBalance =
        entry.coreHeatTransferWPerK * (entry.initialFuelTempC - entry.coolantNominalTempC);
      if (!Number.isFinite(fuelBalance)) {
        violations.push(`${id} Rule 1 (fuel balance): the fuel balance is not a finite number`);
      } else if (!closeEnough(entry.thermalPowerNominalW, fuelBalance)) {
        violations.push(
          `${id} Rule 1 (fuel balance): thermalPowerNominalW != coreHeatTransferWPerK * (initialFuelTempC - coolantNominalTempC)`,
        );
      }
      const coolantBalance =
        entry.pumpMassFlowKgPerS *
        entry.coolantSpecificHeatJPerKgK *
        (entry.coolantNominalTempC - entry.coolantInletTempC);
      if (!Number.isFinite(coolantBalance)) {
        violations.push(`${id} Rule 2 (coolant balance): the coolant balance is not a finite number`);
      } else if (!closeEnough(entry.thermalPowerNominalW, coolantBalance)) {
        violations.push(
          `${id} Rule 2 (coolant balance): thermalPowerNominalW != pumpMassFlowKgPerS * coolantSpecificHeatJPerKgK * (coolantNominalTempC - coolantInletTempC)`,
        );
      }
      const derived = computeDerivedValues(entry);
      if (!closeEnough(entry.fuelHeatCapacityJPerK, derived.fuelHeatCapacityJPerK)) {
        violations.push(
          `${id} Rule 3 (fuel heat capacity): fuelHeatCapacityJPerK != tauFuelS * coreHeatTransferWPerK`,
        );
      }
      if (!closeEnough(entry.coolantHeatCapacityJPerK, derived.coolantHeatCapacityJPerK)) {
        violations.push(
          `${id} Rule 3 (coolant heat capacity): coolantHeatCapacityJPerK != tauCoolantS * coreHeatTransferWPerK`,
        );
      }
      for (const [key, constant] of Object.entries(entry)) {
        if (typeof constant === 'number' && !Number.isFinite(constant)) {
          violations.push(`${id} field ${key} is not a finite number`);
        }
      }
    }
    data.architectures[architecture] = preset;
  }

  if (violations.length > 0) {
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            success: false,
            dryRun: !apply,
            violations,
            message: 'Patch would violate steady-state invariants. File unchanged.',
          }, null, 2),
        },
      ],
    };
  }

  const patched: ReactorPreset = { ...preset, ...patch };
  data.architectures[architecture] = patched;
  const newContent = `${JSON.stringify(data, null, 2)}\n`;
  if (!apply) {
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            success: true,
            dryRun: true,
            applied: false,
            message:
              'Dry run. File would be updated. Run with apply: true to apply, then verify with `npm run test:run`.',
            filePath: PRESETS_FILE_PATH,
            architecture,
            patch,
            verificationCommand: 'npm run test:run',
          }, null, 2),
        },
      ],
    };
  }
  // Atomic write: write to a temp file in the same directory, then rename.
  const dir = dirname(PRESETS_FILE_PATH);
  const tempPath = join(dir, `.reactor_presets_${randomUUID()}.tmp`);
  writeFileSync(tempPath, newContent, 'utf-8');
  renameSync(tempPath, PRESETS_FILE_PATH);
  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify({
          success: true,
          dryRun: false,
          applied: true,
          filePath: PRESETS_FILE_PATH,
          architecture,
          patch,
          message: 'Preset updated. Run `npm run test:run` to verify.',
          verificationCommand: 'npm run test:run',
        }, null, 2),
      },
    ],
  };
}
async function reactorPresetsResource(): Promise<{
  contents: Array<{
    uri: string;
    mimeType: string;
    text: string;
  }>;
}> {
  const result = {
    _meta: presetsData._meta,
    architectures: presetsData.architectures,
  };
  return {
    contents: [
      {
        uri: 'reactor://presets',
        mimeType: 'application/json',
        text: JSON.stringify(result, null, 2),
      },
    ],
  };
}
function createServerFactory() {
  return async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const server = new McpServer({
      name: SERVER_NAME,
      version: PACKAGE_VERSION,
      instructions: SERVER_INSTRUCTIONS,
      capabilities: {
        tools: {},
        resources: {},
      },
    } as any);
    // Register tools
    server.registerTool(
      'reactor_simulate',
      {
        title: 'Reactor Simulation',
        description: 'Run a headless reactor simulation using the deterministic RK4 solver',
        inputSchema: SIMULATE_DURATION_SCHEMA,
        annotations: { readOnlyHint: true },
      },
      async (args) => reactorSimulate(args)
    );
    server.registerTool(
      'reactor_validate_surrogate',
      {
        title: 'Surrogate Validation',
        description: 'Validate the neural surrogate against the exact solver over seeded scenarios',
        inputSchema: VALIDATE_SURROGATE_SCHEMA,
        annotations: { readOnlyHint: true },
      },
      async (args) => reactorValidateSurrogate(args)
    );
    server.registerTool(
      'reactor_update_preset',
      {
        title: 'Update Reactor Preset',
        description: 'Update reactor constants with invariant validation (dry run unless apply: true)',
        inputSchema: UPDATE_PRESET_SCHEMA,
        annotations: { destructiveHint: true },
      },
      async (args) => reactorUpdatePreset(args)
    );
    // Register resource
    server.registerResource(
      'reactor://presets',
      'reactor://presets',
      {
        title: 'Reactor Presets',
        description: 'Shipped reactor constants for MODERN_PWR and LEGACY_RBMK architectures',
      },
      async () => reactorPresetsResource()
    );
    return server;
  };
}
async function startStdio() {
  const factory = createServerFactory();
  const transport = new StdioServerTransport();
  const server = await factory();
  await server.connect(transport);
  console.error(`${SERVER_NAME} v${PACKAGE_VERSION} started`);
}
async function startHttp(host: string, port: number) {
  const { WebStandardStreamableHTTPServerTransport } = await import('@modelcontextprotocol/server');
  const factory = createServerFactory();
  const server = await factory();
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: () => randomUUID(),
  });
  await server.connect(transport);
  const httpServer = require('node:http').createServer(async (req: any, res: any) => {
    // Host validation
    const hosts = ['127.0.0.1', 'localhost'];
    if (host !== '127.0.0.1' && host !== 'localhost') {
      hosts.push(host);
    }
    const hostHeader = req.headers.host || '';
    const isHostAllowed = hosts.some(h => hostHeader === h || hostHeader === `${h}:${port}`);
    if (!isHostAllowed) {
      res.writeHead(400);
      res.end('Invalid host');
      return;
    }
    // Origin validation  
    const originHeader = req.headers.origin || '';
    const isOriginAllowed = !originHeader || 
      originHeader.startsWith('http://localhost') || 
      originHeader.startsWith('http://127.0.0.1');
    if (!isOriginAllowed) {
      res.writeHead(403);
      res.end('Invalid origin');
      return;
    }
    // Read request body if needed
    let body: string | undefined;
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      const chunks: Buffer[] = [];
      for await (const chunk of req) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      body = Buffer.concat(chunks).toString();
    }
    // Build a web-standard Request
    const url = `http://${hostHeader}${req.url}`;
    const init: RequestInit = {
      method: req.method,
      headers: req.headers as Record<string, string>,
      body: body || undefined,
    };
    const webRequest = new Request(url, init);
    // Handle the request
    const response = await transport.handleRequest(webRequest);
    // Write response
    res.writeHead(response.status, Object.fromEntries(response.headers.entries()));
    if (response.body) {
      const reader = response.body.getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          res.write(value);
        }
      } finally {
        reader.releaseLock();
      }
    }
    res.end();
  });
  return new Promise<void>((resolve) => {
    httpServer.listen(port, host, () => {
      console.error(`${SERVER_NAME} v${PACKAGE_VERSION} listening on http://${host}:${port}`);
      resolve();
    });
  });
}
// Parse command line args
const args = process.argv.slice(2);
const isHttp = args.includes('--http');
const httpIndex = args.indexOf('--http');
const httpArgs = args.slice(httpIndex);
if (isHttp) {
  let host = '127.0.0.1';
  let port = 3000;
  for (let i = 1; i < httpArgs.length; i++) {
    if (httpArgs[i] === '--host' && i + 1 < httpArgs.length) {
      host = httpArgs[++i];
    }
    if (httpArgs[i] === '--port' && i + 1 < httpArgs.length) {
      port = parseInt(httpArgs[++i], 10);
    }
  }
  startHttp(host, port).catch((e) => {
    console.error('Failed to start HTTP server:', e);
    process.exit(1);
  });
} else {
  startStdio().catch((e) => {
    console.error('Failed to start stdio server:', e);
    process.exit(1);
  });
}
