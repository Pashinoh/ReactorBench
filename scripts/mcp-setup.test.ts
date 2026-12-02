/**
 * Tests for the MCP configuration generator.
 *
 * Every assertion is about the generator's own output: the suite spawns the
 * CLI and checks what it prints or writes.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';

const PACKAGE_ROOT = process.cwd();
const GENERATOR = join(PACKAGE_ROOT, 'scripts', 'mcp-setup.mjs');

interface GeneratorResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

// The generator refuses to run without a built server, and the build output is
// gitignored, so the suite points it at a placeholder file instead of relying
// on the build order of the test run.
let placeholderServer: string;

beforeAll(() => {
  const root = mkdtempSync(join(tmpdir(), 'reactorbench-mcp-server-'));
  placeholderServer = join(root, 'mcp-server', '.dist', 'index.js');
  mkdirSync(dirname(placeholderServer), { recursive: true });
  writeFileSync(placeholderServer, '');
});

afterAll(() => {
  rmSync(dirname(dirname(dirname(placeholderServer))), { recursive: true, force: true });
});

function runGenerator(args: string[]): Promise<GeneratorResult> {
  const withServerPath = args.includes('--server-path')
    ? args
    : [...args, '--server-path', placeholderServer];
  return new Promise((resolve) => {
    const proc = spawn(process.execPath, [GENERATOR, ...withServerPath], {
      cwd: PACKAGE_ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    proc.stdout.on('data', (chunk) => (stdout += chunk.toString()));
    proc.stderr.on('data', (chunk) => (stderr += chunk.toString()));
    proc.on('close', (code) => resolve({ code, stdout, stderr }));
    proc.on('error', (error) => resolve({ code: 1, stdout, stderr: error.message }));
  });
}

describe('generator output per client', () => {
  it('renders the OpenCode entry under mcp.servers', async () => {
    const result = await runGenerator(['--print', 'opencode']);
    expect(result.code).toBe(0);

    const config = JSON.parse(result.stdout) as {
      mcp: {
        servers: {
          reactorbench: {
            type: string;
            command: string[];
            cwd: string;
            environment: Record<string, string>;
            protocol: string;
          };
        };
      };
    };
    const entry = config.mcp.servers.reactorbench;
    expect(entry.type).toBe('local');
    expect(Array.isArray(entry.command)).toBe(true);
    expect(entry.command[1]).toContain('mcp-server');
    expect(entry.cwd).toContain('ReactorBench');
    expect(entry.environment).toEqual({});
    expect(entry.protocol).toBe('legacy');
  });

  it('renders the VS Code entry under servers with type stdio', async () => {
    const result = await runGenerator(['--print', 'vscode']);
    const config = JSON.parse(result.stdout) as {
      servers: { reactorbench: { type: string; command: string; args: string[] } };
    };
    expect(config.servers.reactorbench.type).toBe('stdio');
    expect(config.servers.reactorbench.command).toContain('node');
    expect(config.servers.reactorbench.args[0]).toContain('mcp-server');
  });

  it('renders the Codex CLI entry as a TOML block', async () => {
    const result = await runGenerator(['--print', 'codex-cli']);
    expect(result.stdout).toContain('[mcp_servers.reactorbench]');
    expect(result.stdout).toContain('command =');
    expect(result.stdout).toContain('args =');
  });

  it('renders the Zed entry under context_servers', async () => {
    const result = await runGenerator(['--print', 'zed']);
    const config = JSON.parse(result.stdout) as {
      context_servers: { reactorbench: { command: string; args: string[] } };
    };
    expect(config.context_servers.reactorbench.command).toContain('node');
    expect(config.context_servers.reactorbench.args[0]).toContain('mcp-server');
  });

  it('renders the Cline entry as the cline mcp add command', async () => {
    const result = await runGenerator(['--print', 'cline']);
    expect(result.stdout).toContain('cline mcp add');
  });

  it.each([
    ['claude-desktop', 'Claude Desktop'],
    ['claude-code', 'Claude Code'],
    ['cursor', 'Cursor'],
    ['windsurf', 'Windsurf'],
    ['gemini-cli', 'Gemini CLI'],
    ['antigravity', 'Antigravity'],
  ])('renders the %s entry with command and args', async (slug) => {
    const result = await runGenerator(['--print', slug]);
    const config = JSON.parse(result.stdout) as {
      mcpServers: { reactorbench: { command: string; args: string[] } };
    };
    expect(config.mcpServers.reactorbench.command).toContain('node');
    expect(config.mcpServers.reactorbench.args[0]).toContain('mcp-server');
  });

  it('writes nothing when only printing', async () => {
    const result = await runGenerator([]);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('reactorbench');
    expect(result.stdout).toContain('mcpServers');
  });
});

describe('generator write mode', () => {
  let root: string;

  beforeEach(() => {
    root = join(tmpdir(), `reactorbench-mcp-${process.pid}-${Math.random().toString(16).slice(2)}`);
    mkdirSync(root, { recursive: true });
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('merges a JSON client entry and keeps unrelated settings', async () => {
    const settingsPath = join(root, '.gemini', 'settings.json');
    mkdirSync(join(root, '.gemini'), { recursive: true });
    writeFileSync(settingsPath, JSON.stringify({ theme: 'dark', other: 1 }, null, 2));

    const result = await runGenerator(['--write', 'gemini-cli', '--root', root]);
    expect(result.code).toBe(0);

    const written = JSON.parse(readFileSync(settingsPath, 'utf-8')) as {
      theme: string;
      other: number;
      mcpServers: { reactorbench: { command: string; args: string[] } };
    };
    expect(written.theme).toBe('dark');
    expect(written.other).toBe(1);
    expect(written.mcpServers.reactorbench.command).toContain('node');
  });

  it('merges an OpenCode entry without dropping the existing mcp block', async () => {
    const openCodePath = join(root, '.config', 'opencode', 'opencode.json');
    mkdirSync(join(root, '.config', 'opencode'), { recursive: true });
    writeFileSync(
      openCodePath,
      JSON.stringify({ mcp: { unityMCP: { type: 'local' } } }, null, 2),
    );

    const result = await runGenerator(['--write', 'opencode', '--root', root]);
    expect(result.code).toBe(0);

    const written = JSON.parse(readFileSync(openCodePath, 'utf-8')) as {
      mcp: {
        unityMCP: { type: string };
        servers: { reactorbench: { type: string; protocol: string } };
      };
    };
    expect(written.mcp.unityMCP.type).toBe('local');
    expect(written.mcp.servers.reactorbench.type).toBe('local');
    expect(written.mcp.servers.reactorbench.protocol).toBe('legacy');
  });

  it('keeps unrelated TOML sections when writing the Codex CLI config', async () => {
    const tomlPath = join(root, '.codex', 'config.toml');
    mkdirSync(join(root, '.codex'), { recursive: true });
    writeFileSync(tomlPath, 'model = "gpt-5"\n\n[history]\npersistence = "none"\n');

    const result = await runGenerator(['--write', 'codex-cli', '--root', root]);
    expect(result.code).toBe(0);

    const written = readFileSync(tomlPath, 'utf-8');
    expect(written).toContain('model = "gpt-5"');
    expect(written).toContain('[history]');
    expect(written).toContain('[mcp_servers.reactorbench]');
  });
});

describe('missing build', () => {
  it('reports the build command when the server build is absent', async () => {
    const result = await runGenerator([
      '--print',
      'opencode',
      '--server-path',
      join(tmpdir(), 'reactorbench-missing-build', 'index.js'),
    ]);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('npm run mcp:build');
  });

  it('writes nothing when the server build is absent', async () => {
    const root = join(tmpdir(), `reactorbench-mcp-missing-${process.pid}`);
    rmSync(root, { recursive: true, force: true });
    mkdirSync(join(root, '.config', 'opencode'), { recursive: true });

    const result = await runGenerator([
      '--write',
      'opencode',
      '--root',
      root,
      '--server-path',
      join(root, 'missing', 'index.js'),
    ]);

    expect(result.code).toBe(1);
    expect(result.stderr).toContain('npm run mcp:build');
    expect(existsSync(join(root, '.config', 'opencode', 'opencode.json'))).toBe(false);
    rmSync(root, { recursive: true, force: true });
  });
});
