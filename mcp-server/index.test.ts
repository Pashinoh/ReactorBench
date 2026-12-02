/**
 * Tests for the ReactorBench MCP server.
 *
 * The suite attaches the official MCP client to the built server over stdio
 * and over Streamable HTTP, so the handshake, the tool surface, the tool
 * annotations, and the preset guard are exercised the way a real client
 * exercises them.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync, copyFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const PACKAGE_ROOT = process.cwd();
const SERVER_BUILD_PATH = join(PACKAGE_ROOT, 'mcp-server', '.dist', 'index.js');
const REPO_PRESET_PATH = join(PACKAGE_ROOT, 'src', 'data', 'reactorPresets.json');

async function buildServer(): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    // npm is a shell script on Windows, so it needs a shell there to run.
    const isWindows = process.platform === 'win32';
    const proc = spawn(isWindows ? 'npm.cmd' : 'npm', ['run', 'mcp:build'], {
      cwd: PACKAGE_ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: isWindows,
    });
    let output = '';
    proc.stdout.on('data', (chunk) => (output += chunk.toString()));
    proc.stderr.on('data', (chunk) => (output += chunk.toString()));
    proc.on('close', (code) =>
      code === 0 ? resolve() : reject(new Error(`npm run mcp:build failed: ${output}`)),
    );
    proc.on('error', reject);
  });
}

async function attachStdio(env?: Record<string, string>): Promise<Client> {
  const client = new Client({ name: 'reactorbench-test', version: '1.0.0' });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [SERVER_BUILD_PATH],
    env: env ? { ...(process.env as Record<string, string>), ...env } : undefined,
  });
  await client.connect(transport);
  return client;
}

function parseToolResult(result: { content?: unknown }): Record<string, unknown> {
  const content = result.content as Array<{ type: string; text?: string }>;
  const text = content.find((item) => item.type === 'text')?.text;
  if (!text) throw new Error('tool result carried no text content');
  return JSON.parse(text) as Record<string, unknown>;
}

beforeAll(async () => {
  if (!existsSync(SERVER_BUILD_PATH)) await buildServer();
}, 120_000);

describe('MCP server over stdio', () => {
  let client: Client;

  beforeAll(async () => {
    client = await attachStdio();
  }, 60_000);

  afterAll(async () => {
    await client?.close();
  });

  it('lists the documented tools with their annotations', async () => {
    const { tools } = await client.listTools();
    const names = tools.map((tool) => tool.name).sort();
    expect(names).toEqual(['reactor_simulate', 'reactor_update_preset', 'reactor_validate_surrogate']);

    const simulate = tools.find((tool) => tool.name === 'reactor_simulate');
    const validate = tools.find((tool) => tool.name === 'reactor_validate_surrogate');
    const update = tools.find((tool) => tool.name === 'reactor_update_preset');
    expect(simulate?.annotations?.readOnlyHint).toBe(true);
    expect(validate?.annotations?.readOnlyHint).toBe(true);
    expect(update?.annotations?.destructiveHint).toBe(true);
  });

  it('runs a headless simulation and reports the solver verdict', async () => {
    const result = await client.callTool({
      name: 'reactor_simulate',
      arguments: { presetId: 'MODERN_PWR', durationS: 5 },
    });
    const payload = parseToolResult(result) as {
      finalState: { fuelTempC: number; thermalPowerW: number };
      reactorStatus: string;
      stability: { stable: boolean };
    };

    expect(payload.finalState.fuelTempC).toBeCloseTo(650, 3);
    expect(payload.finalState.thermalPowerW / 1e6).toBeCloseTo(3000, 3);
    expect(payload.reactorStatus).toBe('nominal');
    expect(payload.stability.stable).toBe(true);
  });

  it('serves the shipped preset constants as a resource', async () => {
    const { contents } = await client.readResource({ uri: 'reactor://presets' });
    const text = (contents[0] as { text: string }).text;
    expect(text).toContain('MODERN_PWR');
    expect(text).toContain('LEGACY_RBMK');
    expect(text).toContain('coreDamageTempC');
  });

  it('measures the surrogate against the exact solver', async () => {
    const result = await client.callTool({
      name: 'reactor_validate_surrogate',
      arguments: { scenarios: 10 },
    });
    const payload = parseToolResult(result) as {
      scenarios: number;
      meanAbsoluteErrorC: number;
      baselineMaeC: number;
      withinBudget: boolean;
    };

    expect(payload.scenarios).toBe(10);
    expect(payload.meanAbsoluteErrorC).toBeGreaterThan(0);
    expect(payload.baselineMaeC).toBeGreaterThan(payload.meanAbsoluteErrorC);
    expect(typeof payload.withinBudget).toBe('boolean');
  });

  it('leaves the preset file untouched on a dry run', async () => {
    const before = readFileSync(REPO_PRESET_PATH, 'utf-8');
    const result = await client.callTool({
      name: 'reactor_update_preset',
      arguments: { architecture: 'MODERN_PWR', patch: { coolantBoilTempC: 336 } },
    });
    const payload = parseToolResult(result) as {
      success: boolean;
      dryRun: boolean;
      applied: boolean;
      verificationCommand: string;
    };

    expect(payload.success).toBe(true);
    expect(payload.dryRun).toBe(true);
    expect(payload.applied).toBe(false);
    expect(payload.verificationCommand).toContain('npm run test:run');
    expect(readFileSync(REPO_PRESET_PATH, 'utf-8')).toBe(before);
  });

  it('refuses a patch that breaks a steady-state invariant', async () => {
    const before = readFileSync(REPO_PRESET_PATH, 'utf-8');
    const result = await client.callTool({
      name: 'reactor_update_preset',
      arguments: { architecture: 'MODERN_PWR', patch: { initialFuelTempC: 900 } },
    });
    const payload = parseToolResult(result) as { success: boolean; violations: string[] };

    expect(payload.success).toBe(false);
    expect(payload.violations.join(' ')).toContain('Rule 1');
    expect(readFileSync(REPO_PRESET_PATH, 'utf-8')).toBe(before);
  });

  it('refuses a patch that touches an unknown field', async () => {
    const result = await client.callTool({
      name: 'reactor_update_preset',
      arguments: { architecture: 'MODERN_PWR', patch: { notAConstant: 1 } },
    });
    const payload = parseToolResult(result) as { success: boolean; violations: string[] };

    expect(payload.success).toBe(false);
    expect(payload.violations.join(' ')).toContain('Unknown field');
  });
});

describe('MCP server over Streamable HTTP', () => {
  let server: ChildProcess;
  let client: Client;
  const port = 27341;

  beforeAll(async () => {
    server = spawn(
      process.execPath,
      [SERVER_BUILD_PATH, '--http', '--host', '127.0.0.1', '--port', String(port)],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('HTTP server did not start in time')), 15_000);
      server.stderr?.on('data', (chunk: Buffer) => {
        if (chunk.toString().includes(`listening on http://127.0.0.1:${port}`)) {
          clearTimeout(timer);
          resolve();
        }
      });
    });

    client = new Client({ name: 'reactorbench-http-test', version: '1.0.0' });
    await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`)));
  }, 60_000);

  afterAll(async () => {
    await client?.close();
    server?.kill();
  });

  it('serves the same tool surface over HTTP', async () => {
    const { tools } = await client.listTools();
    const names = tools.map((tool) => tool.name).sort();
    expect(names).toEqual(['reactor_simulate', 'reactor_update_preset', 'reactor_validate_surrogate']);
  });
});

describe('preset update on a copy', () => {
  let tempDir: string;
  let copyPath: string;
  let client: Client;

  beforeAll(async () => {
    tempDir = mkdtempSync(join(tmpdir(), 'reactorbench-preset-'));
    copyPath = join(tempDir, 'reactorPresets.json');
    copyFileSync(REPO_PRESET_PATH, copyPath);
    client = await attachStdio({ REACTORBENCH_PRESET_FILE: copyPath });
  }, 60_000);

  afterAll(async () => {
    await client?.close();
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('writes a valid patch atomically and names the verification command', async () => {
    const result = await client.callTool({
      name: 'reactor_update_preset',
      arguments: {
        architecture: 'MODERN_PWR',
        patch: { coolantBoilTempC: 336 },
        apply: true,
      },
    });
    const payload = parseToolResult(result) as {
      success: boolean;
      applied: boolean;
      verificationCommand: string;
    };

    expect(payload.success).toBe(true);
    expect(payload.applied).toBe(true);
    expect(payload.verificationCommand).toContain('npm run test:run');

    const patched = JSON.parse(readFileSync(copyPath, 'utf-8')) as {
      architectures: { MODERN_PWR: { coolantBoilTempC: number } };
    };
    expect(patched.architectures.MODERN_PWR.coolantBoilTempC).toBe(336);
  });

  it('leaves no temporary file behind in the target directory', () => {
    const leftovers = readdirSync(tempDir).filter((name) => name.includes('.tmp'));
    expect(leftovers).toEqual([]);
  });
});
