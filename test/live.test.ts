// Runs the server against the real Eased API. Skipped unless EASED_API_KEY is
// set; CI sets it from a repository secret. It creates one small sandbox and
// always deletes it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const key = process.env.EASED_API_KEY;
const TEMPLATE = process.env.EASED_TEST_TEMPLATE ?? 'python';

test('a sandbox end to end through the MCP server', { skip: !key && 'EASED_API_KEY is not set', timeout: 300_000 }, async () => {
  const server = fileURLToPath(new URL('../src/index.js', import.meta.url));
  const env: Record<string, string> = { EASED_API_KEY: key! };
  for (const name of ['PATH', 'SYSTEMROOT', 'EASED_API_URL']) if (process.env[name]) env[name] = process.env[name]!;
  const client = new Client({ name: 'eased-mcp-live-test', version: '0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [server], env }));

  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const result = await client.callTool({ name, arguments: args });
    const text = (result.content as { text: string }[]).map((c) => c.text).join('');
    assert.notEqual(result.isError, true, `${name}: ${text}`);
    return text;
  };

  let sandbox: string | undefined;
  try {
    assert.match(await call('list_templates'), new RegExp(TEMPLATE));
    const created = JSON.parse(await call('create_sandbox', { template: TEMPLATE, metadata: { purpose: 'eased-mcp-ci' } })) as { id: string };
    sandbox = created.id;
    assert.match(sandbox, /^sb-/);

    const ran = JSON.parse(await call('exec_command', { sandbox, cmd: 'echo hello from $EASED_TEST', env: { EASED_TEST: 'ci' } })) as { exit_code: number; stdout: string };
    assert.equal(ran.exit_code, 0);
    assert.equal(ran.stdout.trim(), 'hello from ci');

    const text = 'line one\nline "two" with $dollar\n';
    await call('write_file', { sandbox, path: '/root/ci dir/test.txt', content: text });
    assert.equal(await call('read_file', { sandbox, path: '/root/ci dir/test.txt' }), text);

    assert.match(await call('get_sandbox', { sandbox }), new RegExp(sandbox));
    assert.match(await call('get_sandbox_url', { sandbox, port: 8080 }), /https:\/\//);
  } finally {
    if (sandbox) await client.callTool({ name: 'delete_sandbox', arguments: { sandbox } });
    await client.close();
  }
});
