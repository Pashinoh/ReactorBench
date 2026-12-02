/**
 * MCP client configuration generator for ReactorBench.
 *
 * Generates client-specific configuration for 11 MCP clients from a single data source.
 * Usage:
 *   node scripts/mcp-setup.mjs                    # print all configs (no files modified)
 *   node scripts/mcp-setup.mjs --print <client>    # print one config
 *   node scripts/mcp-setup.mjs --write <client>    # merge into client config file
 *   node scripts/mcp-setup.mjs --root <dir> ...    # override config root directory
 *   node scripts/mcp-setup.mjs --server-path <file> # override the built server path
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { platform } from 'node:os';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = join(__dirname, '..');
const RAW_ARGS = process.argv.slice(2);
const SERVER_PATH_FLAG = RAW_ARGS.indexOf('--server-path');
// The override lets the test suite point at a path that does not exist and
// check the missing-build message.
let SERVER_BUILD_PATH = join(PROJECT_ROOT, 'mcp-server', '.dist', 'index.js');
if (SERVER_PATH_FLAG !== -1 && SERVER_PATH_FLAG + 1 < RAW_ARGS.length) {
  SERVER_BUILD_PATH = resolve(RAW_ARGS[SERVER_PATH_FLAG + 1]);
}
const NODE_PATH = process.execPath;

const SERVER_NAME = 'reactorbench';
const MCP_RESOURCE = 'reactor://presets';

// Client configuration matrix - each entry defines how to configure a specific MCP client
const CLIENT_MATRIX = [
  {
    client: 'Claude Desktop',
    description: 'Desktop Claude app',
    config: {
      file: join(platform() === 'win32' ? process.env.AppData : getHomeDir(), 'Claude', 'claude_desktop_config.json'),
      key: 'mcpServers',
      entry: {
        command: NODE_PATH,
        args: [SERVER_BUILD_PATH],
      },
    },
  },
  {
    client: 'Claude Code',
    description: 'Claude Code CLI',
    config: {
      file: join(getHomeDir(), '.mcp.json'),
      key: 'mcpServers',
      entry: {
        command: NODE_PATH,
        args: [SERVER_BUILD_PATH],
      },
    },
  },
  {
    client: 'Cursor',
    description: 'Cursor IDE',
    config: {
      file: join(platform() === 'win32' ? process.env.AppData : getHomeDir(), '.cursor', 'mcp.json'),
      key: 'mcpServers',
      entry: {
        command: NODE_PATH,
        args: [SERVER_BUILD_PATH],
      },
    },
  },
  {
    client: 'VS Code',
    description: 'Visual Studio Code Copilot',
    config: {
      file: join(platform() === 'win32' ? process.env.AppData : getHomeDir(), '.vscode', 'mcp.json'),
      key: 'servers',
      entry: {
        type: 'stdio',
        command: NODE_PATH,
        args: [SERVER_BUILD_PATH],
      },
    },
  },
  {
    client: 'Windsurf',
    description: 'Windsurf IDE',
    config: {
      file: join(getHomeDir(), platform() === 'win32' ? 'AppData' : '.codeium', 'windsurf', 'mcp_config.json'),
      key: 'mcpServers',
      entry: {
        command: NODE_PATH,
        args: [SERVER_BUILD_PATH],
      },
    },
  },
  {
    client: 'Gemini CLI',
    description: 'Google Gemini CLI',
    config: {
      file: join(getHomeDir(), '.gemini', 'settings.json'),
      key: 'mcpServers',
      entry: {
        command: NODE_PATH,
        args: [SERVER_BUILD_PATH],
        timeout: 30000,
      },
    },
  },
  {
    client: 'Antigravity',
    description: 'Antigravity MCP',
    config: {
      file: join(getHomeDir(), '.gemini', 'config', 'mcp_config.json'),
      key: 'mcpServers',
      entry: {
        command: NODE_PATH,
        args: [SERVER_BUILD_PATH],
      },
    },
  },
  {
    client: 'OpenCode',
    description: 'OpenCode IDE',
    config: {
      file: join(getHomeDir(), '.config', 'opencode', 'opencode.json'),
      key: 'mcp.servers',
      entry: {
        type: 'local',
        command: [NODE_PATH, SERVER_BUILD_PATH],
        cwd: PROJECT_ROOT,
        environment: {},
        protocol: 'legacy',
      },
    },
  },
  {
    client: 'Codex CLI',
    description: 'ChatGPT Codex CLI',
    config: {
      file: join(getHomeDir(), '.codex', 'config.toml'),
      key: 'mcp_servers.reactorbench',
      entry: {
        command: NODE_PATH,
        args: [SERVER_BUILD_PATH],
        startup_timeout_sec: 30,
      },
    },
  },
  {
    client: 'Zed',
    description: 'Zed Editor',
    config: {
      file: join(getHomeDir(), '.config', 'zed', 'settings.json'),
      key: 'context_servers',
      entry: {
        command: NODE_PATH,
        args: [SERVER_BUILD_PATH],
      },
    },
  },
  {
    client: 'Cline',
    description: 'Cline extension for VS Code',
    config: {
      file: 'CLI_COMMAND',  // special marker - Cline uses CLI, not file
      key: 'mcpServers',
      entry: {
        command: `cline mcp add ${SERVER_NAME} -- ${NODE_PATH} "${SERVER_BUILD_PATH}"`,
      },
    },
  },
];

function getConfigRoot() {
  return process.env.MCP_CONFIG_ROOT || null;
}

function normalizeClientName(input) {
  // Normalize: lowercase, replace spaces/dashes with nothing, then find matching client
  const normalized = input.toLowerCase().replace(/[-\s]/g, '');
  for (const item of CLIENT_MATRIX) {
    const itemNormalized = item.client.toLowerCase().replace(/[-\s]/g, '');
    if (itemNormalized === normalized) {
      return item.client;
    }
  }
  return input;
}

function getHomeDir() {
  if (platform() === 'win32') {
    return process.env.HOME || (process.env.USERPROFILE || '');
  }
  return process.env.HOME || '/home/' + (process.env.USER || '');
}

function checkBuildExists() {
  return existsSync(SERVER_BUILD_PATH);
}

function getBuildCommand() {
  return 'npm run mcp:build';
}

function renderClientConfig(clientInfo) {
  const { client, config } = clientInfo;
  const entry = { ...config.entry, name: SERVER_NAME, command: NODE_PATH, args: [SERVER_BUILD_PATH] };

  return {
    client,
    configPath: config.file,
    configKey: config.key,
    entry,
    render: JSON.stringify(
      {
        [config.key]: {
          [SERVER_NAME]: entry,
        },
      },
      null,
      2
    ),
  };
}

function renderCodexConfig(clientInfo) {
  const lines = [
    `[mcp_servers.${SERVER_NAME}]`,
    `command = "${NODE_PATH}"`,
    `args = ["${SERVER_BUILD_PATH}"]`,
    `startup_timeout_sec = 30`,
    '',
  ];
  return lines.join('\n');
}

function renderClineCommand(clientInfo) {
  return `cline mcp add ${SERVER_NAME} --transport stdio --command "${NODE_PATH}" --args "${SERVER_BUILD_PATH}"`;
}

function renderZedConfig(clientInfo) {
  const entry = {
    name: SERVER_NAME,
    command: NODE_PATH,
    args: [SERVER_BUILD_PATH],
    description: 'ReactorBench: deterministic reactor physics simulation',
  };

  return JSON.stringify(
    {
      context_servers: {
        [SERVER_NAME]: entry,
      },
    },
    null,
    2
  );
}

function renderOpenCodeConfig(clientInfo) {
  const entry = {
    type: 'local',
    command: [NODE_PATH, SERVER_BUILD_PATH],
    cwd: PROJECT_ROOT,
    environment: {},
    protocol: 'legacy',
  };

  // OpenCode nests local servers under mcp.servers; a literal "mcp.servers" key
  // is ignored by the client.
  return JSON.stringify(
    {
      mcp: {
        servers: {
          [SERVER_NAME]: entry,
        },
      },
    },
    null,
    2
  );
}

function renderVSCodeConfig(clientInfo) {
  const entry = {
    type: 'stdio',
    command: NODE_PATH,
    args: [SERVER_BUILD_PATH],
    name: SERVER_NAME,
    description: 'ReactorBench MCP server',
  };

  return JSON.stringify(
    {
      servers: {
        [SERVER_NAME]: entry,
      },
    },
    null,
    2
  );
}

function renderClient(clientInfo) {
  const { client } = clientInfo;

  if (client === 'Codex CLI') {
    return renderCodexConfig(clientInfo);
  }
  if (client === 'Cline') {
    return renderClineCommand(clientInfo);
  }
  if (client === 'Zed') {
    return renderZedConfig(clientInfo);
  }
  if (client === 'OpenCode') {
    return renderOpenCodeConfig(clientInfo);
  }
  if (client === 'VS Code') {
    return renderVSCodeConfig(clientInfo);
  }

  const rendered = renderClientConfig(clientInfo);
  return rendered.render;
}

function mergeIntoConfig(clientInfo, configContent) {
  const { client, config } = clientInfo;

  if (client === 'Codex CLI') {
    // TOML format - textual merge
    return mergeTomlClient(clientInfo, configContent);
  }

  const newConfig = JSON.parse(configContent);

  let entry;
  if (client === 'VS Code') {
    entry = {
      type: 'stdio',
      command: NODE_PATH,
      args: [SERVER_BUILD_PATH],
      name: SERVER_NAME,
      description: 'ReactorBench MCP server',
    };
    if (!newConfig.servers) newConfig.servers = {};
    newConfig.servers[SERVER_NAME] = entry;
  } else if (client === 'OpenCode') {
    entry = {
      type: 'local',
      command: [NODE_PATH, SERVER_BUILD_PATH],
      cwd: PROJECT_ROOT,
      environment: {},
      protocol: 'legacy',
    };
    if (!newConfig.mcp) newConfig.mcp = {};
    if (!newConfig.mcp.servers) newConfig.mcp.servers = {};
    newConfig.mcp.servers[SERVER_NAME] = entry;
  } else {
    entry = {
      command: NODE_PATH,
      args: [SERVER_BUILD_PATH],
    };
    if (client === 'Gemini CLI' || client === 'Antigravity') {
      entry.timeout = 30000;
    } else if (client === 'Cursor' || client === 'Claude Desktop') {
      // These use 'env' field, we can skip
    }
    if (!newConfig[config.key]) newConfig[config.key] = {};
    newConfig[config.key][SERVER_NAME] = entry;
  }

  return JSON.stringify(newConfig, null, 2);
}

function mergeTomlClient(clientInfo, currentContent) {
  const lines = currentContent.split('\n');
  const serverSection = `[mcp_servers.${SERVER_NAME}]
command = "${NODE_PATH}"
args = ["${SERVER_BUILD_PATH}"]
startup_timeout_sec = 30
`;

  let found = false;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].startsWith(`[mcp_servers.${SERVER_NAME}]`)) {
      found = true;
      const start = i;
      let end = i + 1;
      while (end < lines.length && !lines[end].startsWith('[')) {
        end++;
      }
      lines.splice(start, end - start, serverSection.trim().split('\n'));
      break;
    }
  }

  if (!found) {
    lines.push('', serverSection.trim());
  }

  return lines.join('\n');
}

function printUsage() {
  console.error('MCP Configuration Generator for ReactorBench');
  console.error('');
  console.error('Usage:');
  console.error('  node scripts/mcp-setup.mjs                    # print all configs (no files modified)');
  console.error('  node scripts/mcp-setup.mjs --print <client>    # print one config');
  console.error('  node scripts/mcp-setup.mjs --write <client>    # merge into client config file');
  console.error('  node scripts/mcp-setup.mjs --root <dir> ...    # override config root directory');
  console.error('  node scripts/mcp-setup.mjs --server-path <file>  # override the built server path');
  console.error('');
  console.error('Supported clients: ' + CLIENT_MATRIX.map((c) => c.client).join(', '));
}

function main() {
  const args = process.argv.slice(2);

  if (args.includes('--help') || args.includes('-h')) {
    printUsage();
    process.exit(0);
  }

  // Parse --root flag first (can appear anywhere)
  let configRoot = getConfigRoot();
  const rootArgIndex = args.indexOf('--root');
  if (rootArgIndex !== -1 && rootArgIndex + 1 < args.length) {
    configRoot = args[rootArgIndex + 1];
    // Remove --root and its value from args
    args.splice(rootArgIndex, 2);
  }

  // The server path was already resolved at module load; drop the flag so its
  // value is not mistaken for a client name.
  const serverPathArgIndex = args.indexOf('--server-path');
  if (serverPathArgIndex !== -1) {
    args.splice(serverPathArgIndex, 2);
  }

  if (!checkBuildExists()) {
    console.error(`Error: MCP server build not found at ${SERVER_BUILD_PATH}`);
    console.error(`Run '${getBuildCommand()}' first.`);
    process.exit(1);
  }

  const printMode = args.includes('--print');
  const writeMode = args.includes('--write');
  
  // Find the client name - it's the first non-flag argument
  let printClient = null;
  for (let i = 0; i < args.length; i++) {
    if (!args[i].startsWith('--')) {
      printClient = normalizeClientName(args[i]);
      break;
    }
  }

  const matchingClients = CLIENT_MATRIX.filter((item) => item.client === printClient);

  if (!printClient && args.length === 0) {
    // Print all configs on stdout so the output can be piped.
    for (const clientInfo of CLIENT_MATRIX) {
      console.log(`# ${clientInfo.client}`);
      console.log(renderClient(clientInfo));
      console.log('');
    }
    process.exit(0);
  }

  if (printClient) {
    const match = matchingClients[0];
    if (!match) {
      console.error(`Unknown client: ${args[args.findIndex(a => !a.startsWith('--'))]}`);
      console.error('Accepted names: ' + CLIENT_MATRIX.map((c) => c.client.toLowerCase().replace(/[-\s]/g, '')).join(', '));
      printUsage();
      process.exit(1);
    }

    if (printMode && !writeMode) {
      console.log(renderClient(match));
    } else if (writeMode) {
      let configPath = match.config.file;
      if (configRoot) {
        // Extract relative path from home directory
        const homeDir = getHomeDir();
        if (configPath.startsWith(homeDir)) {
          configPath = join(configRoot, configPath.slice(homeDir.length));
        } else {
          // If path doesn't start with home, treat as relative within configRoot
          configPath = join(configRoot, configPath.replace(/^~\//, '').replace(/^~\/AppData/, platform() === 'win32' ? 'AppData' : ''));
        }
        configPath = configPath.replace(/\\/g, '/');
      }

      if (match.client === 'Cline') {
        console.log(renderClineCommand(match));
        process.exit(0);
      }

      if (!existsSync(configPath)) {
        console.error(`Config file not found: ${configPath}`);
        process.exit(1);
      }

      const current = readFileSync(configPath, 'utf-8');
      const updated = mergeIntoConfig(match, current);
      writeFileSync(configPath, updated);
      console.error(`Updated ${configPath}`);
    }
  }
}

main();