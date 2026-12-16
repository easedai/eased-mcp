// The tools this server offers, one per call of the Eased API.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { EasedClient } from './client.js';

export interface ToolOptions {
  /** Offer only the tools that change nothing. */
  readOnly?: boolean;
  /** The most characters of stdout, stderr or a file returned to the model. */
  maxOutput?: number;
}

export const INSTRUCTIONS = `Eased gives you private Linux sandboxes in the cloud, some with a web browser.

Typical browser task:
1. create_sandbox with template "chrome-stealth" (or "chrome", "firefox", "lite"; list_templates shows all).
2. write_file a Python script that attaches to the browser already running, for example
   chromium.connect_over_cdp("http://127.0.0.1:9222"), then uses browser.contexts[0].pages[0].
   Do not launch a second browser and do not close the browser.
3. exec_command "python /root/task.py" and read what the script printed.
4. get_sandbox_url with port 8080 gives a live view where a person can watch and take over
   (sign-ins, two-factor codes). That link opens the browser to whoever has it: give it only to the user.

A sandbox sleeps by itself when idle and wakes on the next call with everything where it was,
so there is nothing to stop. Delete a sandbox only when the user no longer needs its files.
Never print API keys, and pass secrets to a sandbox through "env", not inside commands.`;

const id = z
  .string()
  .regex(/^sb-[A-Za-z0-9]{4,64}$/, 'a sandbox id looks like sb-3f9a1c7e2b40')
  .describe('The sandbox id, such as sb-3f9a1c7e2b40');
const strings = z.record(z.string(), z.string());

/** Keeps the start and the end of long output, where the useful lines usually are. */
export function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = Math.floor(max / 4);
  const tail = max - head;
  return `${text.slice(0, head)}\n[… ${text.length - max} characters left out …]\n${text.slice(-tail)}`;
}

const shown = (value: unknown): CallToolResult => ({
  content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }],
});

export function registerTools(server: McpServer, client: EasedClient, options: ToolOptions = {}): void {
  const max = options.maxOutput ?? 60_000;

  // Every failure becomes a tool error the model can read, never a crash,
  // and never carries the API key.
  const guard =
    <A>(run: (args: A) => Promise<CallToolResult>) =>
    async (args: A): Promise<CallToolResult> => {
      try {
        return await run(args);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return { content: [{ type: 'text', text: client.redact(message) }], isError: true };
      }
    };

  const read = { readOnlyHint: true, openWorldHint: true };
  const write = { readOnlyHint: false, destructiveHint: false, openWorldHint: true };

  const exec = async (sandbox: string, body: Record<string, unknown>): Promise<Record<string, unknown>> => {
    const seconds = typeof body.timeout_s === 'number' ? body.timeout_s : 60;
    const answer = (await client.request('POST', `/sandboxes/${sandbox}/exec`, body, (seconds + 30) * 1000)) as Record<string, unknown>;
    for (const stream of ['stdout', 'stderr']) {
      if (typeof answer[stream] === 'string') answer[stream] = clip(answer[stream] as string, max);
    }
    return answer;
  };

  server.registerTool(
    'list_templates',
    { title: 'List templates', description: 'List the templates a sandbox can start from (browsers, languages, coding agents).', annotations: read },
    guard(async () => shown(await client.request('GET', '/templates'))),
  );

  server.registerTool(
    'list_exit_countries',
    { title: 'List exit countries', description: "List the countries a sandbox's traffic can leave from, and whether this account may choose one.", annotations: read },
    guard(async () => shown(await client.request('GET', '/exits'))),
  );

  server.registerTool(
    'list_sandboxes',
    { title: 'List sandboxes', description: "List this account's sandboxes with their state (running, asleep, stopped).", annotations: read },
    guard(async () => shown(await client.request('GET', '/sandboxes'))),
  );

  server.registerTool(
    'get_sandbox',
    { title: 'Get a sandbox', description: 'Show one sandbox: state, CPU cores, memory, usage and when it was last active.', inputSchema: { sandbox: id }, annotations: read },
    guard(async ({ sandbox }) => shown(await client.request('GET', `/sandboxes/${sandbox}`))),
  );

  server.registerTool(
    'get_usage',
    { title: 'Get usage', description: 'Show time awake and CPU time per day for this account.', annotations: read },
    guard(async () => shown(await client.request('GET', '/usage'))),
  );

  if (options.readOnly) return;

  server.registerTool(
    'create_sandbox',
    {
      title: 'Create a sandbox',
      description:
        'Create a private Linux sandbox from a template and return its id. Browser templates (chrome-stealth, chrome, firefox, lite) have the browser running when this returns. The sandbox sleeps by itself when idle.',
      inputSchema: {
        template: z.string().min(1).max(64).describe('A name from list_templates, such as chrome-stealth or python'),
        start_cmd: z.string().max(4096).optional().describe('A shell command started in the background after create and after every fresh boot'),
        env: strings.optional().describe('Environment variables for every command. Put secrets here, not in commands; they are never returned'),
        metadata: strings.optional().describe('Your own labels, returned with the sandbox'),
        exit_country: z.string().length(2).optional().describe('Paid plans: two-letter country the traffic leaves from, one of list_exit_countries'),
      },
      annotations: write,
    },
    guard(async (args) => shown(await client.request('POST', '/sandboxes', args, 180_000))),
  );

  server.registerTool(
    'exec_command',
    {
      title: 'Run a command',
      description:
        'Run a shell command in a sandbox as root and return exit_code, stdout and stderr. A failed command is still a successful call: check exit_code. Output arrives when the command ends, so keep work in the foreground.',
      inputSchema: {
        sandbox: id,
        cmd: z.string().min(1).describe('Run with sh -c'),
        timeout_s: z.number().int().min(1).max(3600).optional().describe('The command is killed after this many seconds. Default 60'),
        cwd: z.string().optional().describe('Working directory. Default /root'),
        env: strings.optional().describe('Extra environment variables for this command'),
        stdin: z.string().optional().describe("Text fed to the command's input"),
      },
      annotations: { ...write, destructiveHint: true },
    },
    guard(async ({ sandbox, ...body }) => shown(await exec(sandbox, body))),
  );

  server.registerTool(
    'write_file',
    {
      title: 'Write a file',
      description: 'Write text to a file in a sandbox, creating its folder. Replaces a file that is already there.',
      inputSchema: { sandbox: id, path: z.string().min(1).describe('Absolute path in the sandbox, such as /root/task.py'), content: z.string() },
      annotations: { ...write, destructiveHint: true, idempotentHint: true },
    },
    guard(async ({ sandbox, path, content }) => {
      // The path travels as an environment variable, so nothing in it is read as shell.
      const answer = await exec(sandbox, { cmd: 'mkdir -p -- "$(dirname -- "$EASED_MCP_PATH")" && cat > "$EASED_MCP_PATH"', env: { EASED_MCP_PATH: path }, stdin: content });
      if (answer.exit_code !== 0) throw new Error(`could not write ${path}: ${String(answer.stderr ?? '').trim() || `exit code ${String(answer.exit_code)}`}`);
      return shown(`wrote ${content.length} characters to ${path}`);
    }),
  );

  server.registerTool(
    'read_file',
    {
      title: 'Read a file',
      description: 'Read a text file from a sandbox. Long files are cut to their start and end.',
      inputSchema: { sandbox: id, path: z.string().min(1).describe('Absolute path in the sandbox') },
      annotations: read,
    },
    guard(async ({ sandbox, path }) => {
      const answer = await exec(sandbox, { cmd: 'cat -- "$EASED_MCP_PATH"', env: { EASED_MCP_PATH: path } });
      if (answer.exit_code !== 0) throw new Error(`could not read ${path}: ${String(answer.stderr ?? '').trim() || `exit code ${String(answer.exit_code)}`}`);
      return shown(String(answer.stdout ?? ''));
    }),
  );

  server.registerTool(
    'get_sandbox_url',
    {
      title: 'Get a link to a port',
      description:
        "Get a private link to a web app on a sandbox port. Port 8080 of a browser sandbox is the live view, where a person can watch the browser and take over. The link signs in whoever opens it, so give it only to the user and treat it as a secret.",
      inputSchema: { sandbox: id, port: z.number().int().min(1).max(65535).default(8080) },
      annotations: read,
    },
    guard(async ({ sandbox, port }) => shown(await client.request('GET', `/sandboxes/${sandbox}/url?port=${port}`))),
  );

  server.registerTool(
    'update_sandbox',
    {
      title: 'Update a sandbox',
      description: "Change a sandbox's start command, labels or environment variables. New env values add to or replace the old ones.",
      inputSchema: { sandbox: id, start_cmd: z.string().max(4096).optional(), metadata: strings.optional(), env: strings.optional() },
      annotations: { ...write, idempotentHint: true },
    },
    guard(async ({ sandbox, ...body }) => shown(await client.request('PATCH', `/sandboxes/${sandbox}`, body))),
  );

  server.registerTool(
    'set_sandbox_state',
    {
      title: 'Sleep, wake or restart',
      description: 'Put a sandbox to sleep, wake it, or restart it. Sleep and wake are rarely needed, as both happen on their own. A restart keeps files and starts programs clean.',
      inputSchema: { sandbox: id, action: z.enum(['sleep', 'wake', 'restart']) },
      annotations: write,
    },
    guard(async ({ sandbox, action }) => shown(await client.request('POST', `/sandboxes/${sandbox}/${action}`, undefined, 120_000))),
  );

  server.registerTool(
    'delete_sandbox',
    {
      title: 'Delete a sandbox',
      description: 'Remove a sandbox and all its files for good. This cannot be undone: do it only when the user asked for it or no longer needs the sandbox.',
      inputSchema: { sandbox: id },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    },
    guard(async ({ sandbox }) => shown(await client.request('DELETE', `/sandboxes/${sandbox}`))),
  );
}
