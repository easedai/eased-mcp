import { createRequire } from 'node:module';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { EasedClient } from './client.js';
import { INSTRUCTIONS, registerTools } from './tools.js';

export const { version } = createRequire(import.meta.url)('../../package.json') as { version: string };

/** Builds the server. `env` holds the EASED_MCP_* settings. */
export function createServer(client: EasedClient, env: NodeJS.ProcessEnv = {}): McpServer {
  const server = new McpServer({ name: 'eased', version }, { instructions: INSTRUCTIONS });
  const maxOutput = Number.parseInt(env.EASED_MCP_MAX_OUTPUT ?? '', 10);
  registerTools(server, client, {
    readOnly: ['1', 'true', 'yes'].includes((env.EASED_MCP_READ_ONLY ?? '').toLowerCase()),
    maxOutput: Number.isFinite(maxOutput) && maxOutput >= 1000 ? maxOutput : undefined,
  });
  return server;
}
