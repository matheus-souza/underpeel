import { readFile, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { Agent } from './commands/init.ts';

const MAX_CONFIG = 32 * 1024 * 1024;

/** The text of a regular file, or null when it is not there. */
export async function read(path: string): Promise<string | null> {
  const stats = await stat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
    throw error;
  });
  if (!stats) return null;
  if (!stats.isFile() || stats.size > MAX_CONFIG) throw new Error('not a file to read');
  return readFile(path, 'utf8');
}

const object = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? value as Record<string, unknown> : {};

/** True when a server of this list runs underpeel. */
const runsUnderpeel = (servers: unknown): boolean => Object.entries(object(servers)).some(([name, server]) => {
  const { command, args } = object(server);
  const parts = [command, ...(Array.isArray(args) ? args : [])];
  return name === 'underpeel' || parts.some(part => typeof part === 'string' && /(^|[\\/])underpeel([\\/@]|$)/.test(part));
});

/** The agents that have an MCP configuration with underpeel, and the number of configuration files not read. */
export async function mcpConfigs(home: string, cwd: string): Promise<{ agents: Set<Agent>; unread: number }> {
  const files: [Agent, string][] = [
    ['claude', join(home, '.claude.json')], ['claude', join(cwd, '.mcp.json')],
    ['copilot', join(home, '.copilot', 'mcp-config.json')], ['copilot', join(cwd, '.mcp.json')],
    ['copilot', join(cwd, '.github', 'mcp.json')], ['copilot', join(cwd, '.vscode', 'mcp.json')],
    ['kiro', join(home, '.kiro', 'settings', 'mcp.json')], ['kiro', join(cwd, '.kiro', 'settings', 'mcp.json')],
    ['codex', join(home, '.codex', 'config.toml')], ['codex', join(cwd, '.codex', 'config.toml')],
    ['antigravity', join(home, '.gemini', 'config', 'mcp_config.json')], ['antigravity', join(cwd, '.agents', 'mcp_config.json')],
  ];
  const agents = new Set<Agent>();
  // One file can serve two agents.
  const unread = new Set<string>();
  for (const [agent, file] of files) {
    try {
      const content = await read(file);
      if (!content?.trim()) continue;
      if (agent === 'codex') {
        // TOML: the name of the table is enough.
        if (/^\s*\[mcp_servers\.["']?underpeel["']?\]/m.test(content)) agents.add(agent);
        continue;
      }
      const config = object(JSON.parse(content));
      // ~/.claude.json also has the servers of each project: only those of this one count.
      const lists = [config['mcpServers'], config['servers'], object(object(config['projects'])[resolve(cwd)])['mcpServers']];
      if (lists.some(runsUnderpeel)) agents.add(agent);
    } catch {
      unread.add(file);
    }
  }
  return { agents, unread: unread.size };
}
