import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { checkBaseUrl, EasedClient } from '../src/client.js';
import { createServer } from '../src/server.js';
import { clip } from '../src/tools.js';

const KEY = 'eak_test_0123456789';

interface Call {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: unknown;
}

/** A server joined to a client in memory, with the Eased API played by `answer`. */
async function setup(answer: (call: Call) => { status?: number; body: unknown }, env: NodeJS.ProcessEnv = {}) {
  const calls: Call[] = [];
  const fake: typeof fetch = async (input, init) => {
    const call: Call = {
      method: init?.method ?? 'GET',
      url: String(input),
      headers: init?.headers as Record<string, string>,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    };
    calls.push(call);
    const { status = 200, body } = answer(call);
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
  };
  const server = createServer(new EasedClient({ apiKey: KEY, fetch: fake }), env);
  const client = new Client({ name: 'test', version: '0' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const result = await client.callTool({ name, arguments: args });
    const text = (result.content as { text: string }[]).map((c) => c.text).join('');
    return { text, isError: result.isError === true };
  };
  return { client, calls, call };
}

test('lists every tool, each with a description', async () => {
  const { client } = await setup(() => ({ body: {} }));
  const { tools } = await client.listTools();
  assert.deepEqual(
    tools.map((t) => t.name).sort(),
    ['create_sandbox', 'delete_sandbox', 'exec_command', 'get_sandbox', 'get_sandbox_url', 'get_usage', 'list_exit_countries', 'list_sandboxes', 'list_templates', 'read_file', 'set_sandbox_state', 'update_sandbox', 'write_file'],
  );
  for (const tool of tools) assert.ok(tool.description && tool.description.length > 20, tool.name);
  assert.equal(tools.find((t) => t.name === 'delete_sandbox')?.annotations?.destructiveHint, true);
  assert.equal(tools.find((t) => t.name === 'list_sandboxes')?.annotations?.readOnlyHint, true);
});

test('read-only mode offers only tools that change nothing', async () => {
  const { client } = await setup(() => ({ body: {} }), { EASED_MCP_READ_ONLY: '1' });
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), ['get_sandbox', 'get_usage', 'list_exit_countries', 'list_sandboxes', 'list_templates']);
});

test('create sends the key and the body to the API', async () => {
  const { calls, call } = await setup(() => ({ body: { id: 'sb-3f9a1c7e2b40', state: 'running' } }));
  const result = await call('create_sandbox', { template: 'chrome-stealth', env: { TOKEN: 'x' } });
  assert.equal(result.isError, false);
  assert.match(result.text, /sb-3f9a1c7e2b40/);
  assert.equal(calls[0]?.method, 'POST');
  assert.equal(calls[0]?.url, 'https://app.eased.ai/v1/sandboxes');
  assert.equal(calls[0]?.headers.authorization, `Bearer ${KEY}`);
  assert.deepEqual(calls[0]?.body, { template: 'chrome-stealth', env: { TOKEN: 'x' } });
});

test('exec returns the output and cuts what is too long', async () => {
  const { calls, call } = await setup(() => ({ body: { ok: true, exit_code: 0, stdout: 'a'.repeat(5000), stderr: '' } }), { EASED_MCP_MAX_OUTPUT: '1000' });
  const result = await call('exec_command', { sandbox: 'sb-3f9a1c7e2b40', cmd: 'yes', timeout_s: 5 });
  assert.deepEqual(calls[0]?.body, { cmd: 'yes', timeout_s: 5 });
  assert.match(result.text, /4000 characters left out/);
  assert.ok(result.text.length < 1300);
});

test('write_file passes the path outside the command', async () => {
  const { calls, call } = await setup(() => ({ body: { exit_code: 0, stdout: '', stderr: '' } }));
  const path = '/root/a"; rm -rf / #.py';
  await call('write_file', { sandbox: 'sb-3f9a1c7e2b40', path, content: 'print(1)' });
  const body = calls[0]?.body as { cmd: string; env: Record<string, string>; stdin: string };
  assert.ok(!body.cmd.includes('rm -rf'));
  assert.equal(body.env.EASED_MCP_PATH, path);
  assert.equal(body.stdin, 'print(1)');
});

test('a failed write is a tool error', async () => {
  const { call } = await setup(() => ({ body: { exit_code: 1, stdout: '', stderr: 'Read-only file system' } }));
  const result = await call('write_file', { sandbox: 'sb-3f9a1c7e2b40', path: '/x', content: '' });
  assert.equal(result.isError, true);
  assert.match(result.text, /Read-only file system/);
});

test('a sandbox id that is not an id never reaches the API', async () => {
  const { calls, call } = await setup(() => ({ body: {} }));
  const result = await call('get_sandbox', { sandbox: '../usage' });
  assert.equal(result.isError, true);
  assert.equal(calls.length, 0);
});

test('an API error is shown without the key', async () => {
  const { call } = await setup(() => ({ status: 403, body: { error: `sandbox limit reached for ${KEY}` } }));
  const result = await call('create_sandbox', { template: 'python' });
  assert.equal(result.isError, true);
  assert.match(result.text, /403: sandbox limit reached/);
  assert.ok(!result.text.includes(KEY));
});

test('a 401 says where to look', async () => {
  const { call } = await setup(() => ({ status: 401, body: { error: 'unauthorized' } }));
  assert.match((await call('list_sandboxes')).text, /EASED_API_KEY/);
});

test('the live view link asks for port 8080 by default', async () => {
  const { calls, call } = await setup(() => ({ body: { url: 'https://sb-3f9a1c7e2b40-8080.example/?eased_token=t' } }));
  await call('get_sandbox_url', { sandbox: 'sb-3f9a1c7e2b40' });
  assert.equal(calls[0]?.url, 'https://app.eased.ai/v1/sandboxes/sb-3f9a1c7e2b40/url?port=8080');
});

test('the API address must be HTTPS unless it is this machine', () => {
  assert.equal(checkBaseUrl('https://app.eased.ai/v1/'), 'https://app.eased.ai/v1');
  assert.equal(checkBaseUrl('http://localhost:8080/v1'), 'http://localhost:8080/v1');
  assert.throws(() => checkBaseUrl('http://app.eased.ai/v1'), /https/);
  assert.throws(() => checkBaseUrl('https://user:pass@app.eased.ai/v1'), /login/);
  assert.throws(() => checkBaseUrl('nonsense'), /valid/);
});

test('clip keeps the start and the end', () => {
  assert.equal(clip('short', 100), 'short');
  const cut = clip('A'.repeat(50) + 'B'.repeat(50), 40);
  assert.ok(cut.startsWith('AAAAAAAAAA\n'));
  assert.ok(cut.endsWith('B'.repeat(30)));
});
