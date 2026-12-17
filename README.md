# eased-mcp

[![ci](https://github.com/easedai/eased-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/easedai/eased-mcp/actions/workflows/ci.yml) [![live](https://github.com/easedai/eased-mcp/actions/workflows/live.yml/badge.svg)](https://github.com/easedai/eased-mcp/actions/workflows/live.yml)

An [MCP](https://modelcontextprotocol.io) server for [Eased](https://eased.ai): give an AI agent a cloud browser and a private Linux sandbox.

With it, an agent in Claude Code, Claude Desktop, Cursor, Codex or any other MCP client can:

- start a browser (Chrome, Chromium, Firefox, or a fast one with no window) in its own Linux machine,
- run commands and scripts there as root, with Python and Playwright installed,
- hand you a link to watch the browser live and take over for a sign-in.

Nothing runs on your computer except this small server, which turns tool calls into HTTPS calls to the [Eased API](https://eased.ai/docs/).

## Set up

You need Node.js 22 or newer and an Eased API key. Create a key at [app.eased.ai](https://app.eased.ai/) under **API keys**. Sign-up is open.

**Claude Code**

```sh
claude mcp add eased --env EASED_API_KEY=eak_... -- npx -y eased-mcp
```

**Claude Desktop, Cursor, and other clients** that read a JSON configuration:

```json
{
  "mcpServers": {
    "eased": {
      "command": "npx",
      "args": ["-y", "eased-mcp"],
      "env": { "EASED_API_KEY": "eak_..." }
    }
  }
}
```

**Codex** (`~/.codex/config.toml`):

```toml
[mcp_servers.eased]
command = "npx"
args = ["-y", "eased-mcp"]
env = { EASED_API_KEY = "eak_..." }
```

Then ask your agent something like: *"Open example.org in a browser on Eased, tell me the page title, and give me the live view link."*

## Run a Python test with Goose

The [Goose recipe](examples/goose/python-test.yaml) runs a self-contained Python
`unittest` file using the standard library. From a checkout of this repository,
configure a Goose model provider and set `EASED_API_KEY` in your environment:

```sh
goose run --recipe examples/goose/python-test.yaml --params test_file=./test_project.py
```

Goose reads the test file into the model prompt and writes it to a new Eased
sandbox. The recipe requests the test exit code and deletes that sandbox after
the run. If you interrupt Goose before deletion, remove the sandbox from your
Eased account.

## Tools

| Tool | What it does |
|---|---|
| `list_templates` | Templates a sandbox can start from |
| `list_exit_countries` | Countries a sandbox's traffic can leave from |
| `create_sandbox` | Create a sandbox; browser templates have the browser running on return |
| `list_sandboxes` | Your sandboxes and their state |
| `get_sandbox` | One sandbox: state, size, usage |
| `exec_command` | Run a shell command as root; returns exit code, stdout, stderr |
| `write_file` | Write a text file in a sandbox |
| `read_file` | Read a text file from a sandbox |
| `get_sandbox_url` | Private link to a port; port 8080 of a browser is the live view |
| `update_sandbox` | Change the start command, labels or environment |
| `set_sandbox_state` | Sleep, wake or restart (sleep and wake also happen on their own) |
| `delete_sandbox` | Remove a sandbox and its files |
| `get_usage` | Time awake and CPU time per day |

Each tool is one call of the public API, described at [eased.ai/docs](https://eased.ai/docs/). The server adds nothing the API does not offer.

## Settings

All settings are environment variables.

| Variable | Default | Meaning |
|---|---|---|
| `EASED_API_KEY` | required | Your API key |
| `EASED_API_URL` | `https://app.eased.ai/v1` | The API address. Must be HTTPS |
| `EASED_MCP_READ_ONLY` | off | `1` offers only the tools that change nothing: no create, run, write or delete |
| `EASED_MCP_MAX_OUTPUT` | `60000` | Most characters of command output or file text returned to the model; the middle of longer output is left out |

## Security

- **Your key stays in the environment.** It is sent only to the API address, never written to disk, never logged, and removed from any error text before the model sees it.
- **Live view links are secrets.** A link from `get_sandbox_url` signs in whoever opens it. The agent is told to give it only to you.
- **The sandbox is the boundary.** Commands run as root inside the sandbox, not on your machine. This server runs no commands locally and reads no local files.
- **Web pages can carry instructions.** A page the browser visits may try to steer the agent. Review what an agent is allowed to do, pass secrets to a sandbox through `env` and not inside commands, and use `EASED_MCP_READ_ONLY=1` when the agent should only look.
- **No telemetry.** The server talks to the Eased API and nothing else.

To report a vulnerability, see [SECURITY.md](SECURITY.md).

## Skills instead of a server

If your agent can run shell commands, the [Eased skills](https://eased.ai/skills/) teach it the same API with plain `curl` and no server to run:

```sh
npx skills add eased.ai
```

## Develop

```sh
npm install
npm test        # type-check, build, and run the tests
EASED_API_KEY=eak_... node dist/src/index.js   # speaks MCP on stdin and stdout
```

The tests use a stand-in for the API and need no key. With `EASED_API_KEY` set, `npm test` also runs `test/live.test.ts`, which creates one small sandbox on the real API and deletes it; CI runs it daily with a key kept as a repository secret. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
