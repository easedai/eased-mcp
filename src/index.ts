#!/usr/bin/env node
// eased-mcp: an MCP server for Eased (https://eased.ai), over stdio.
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { DEFAULT_BASE_URL, EasedClient } from './client.js';
import { createServer, version } from './server.js';

const HELP = `eased-mcp ${version}: an MCP server for Eased (https://eased.ai)

It speaks MCP over stdin and stdout; an MCP client starts it.

Environment:
  EASED_API_KEY          required. A key from https://app.eased.ai/ under "API keys"
  EASED_API_URL          the API address. Default ${DEFAULT_BASE_URL}
  EASED_MCP_READ_ONLY    1 offers only the tools that change nothing
  EASED_MCP_MAX_OUTPUT   most characters of command output returned. Default 60000
`;

async function main(): Promise<void> {
  const flag = process.argv[2];
  if (flag === '--version' || flag === '-v') return void console.log(version);
  if (flag === '--help' || flag === '-h') return void console.log(HELP);

  const apiKey = process.env.EASED_API_KEY?.trim();
  if (!apiKey) {
    // stdout belongs to the protocol, so messages for a person go to stderr.
    console.error('eased-mcp: EASED_API_KEY is not set. Create a key at https://app.eased.ai/ under "API keys".');
    process.exit(1);
  }
  const client = new EasedClient({ apiKey, baseUrl: process.env.EASED_API_URL || undefined, userAgent: `eased-mcp/${version}` });
  await createServer(client, process.env).connect(new StdioServerTransport());
}

main().catch((error: unknown) => {
  console.error(`eased-mcp: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
