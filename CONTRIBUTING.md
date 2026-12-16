# Contributing

Thanks for helping. Bug reports and small, focused pull requests are welcome.

## Before you start

- For anything larger than a fix, open an issue first so we can agree on the approach.
- The server offers what the [public API](https://eased.ai/docs/) documents and nothing else. A tool for a call that is not in the public docs will not be merged.

## Making a change

```sh
npm install
npm test
```

- `npm test` must pass. It type-checks with strict settings and runs the tests, which need no API key.
- Add a test for each change in behaviour.
- When a tool is added or changed, update the table in `README.md` and add a line to `CHANGELOG.md`.
- Keep dependencies to the two the project has unless there is a strong reason.

## What must never be in a commit, an issue or a log

- API keys, live view links or `eased_token` values.
- Sandbox ids, hostnames or output that belong to someone else.

## Releasing (maintainers)

1. Bump `version` in `package.json` and both versions in `server.json`, and add a section for it to `CHANGELOG.md`.
2. Commit, then tag and push: `git tag v0.1.2 && git push origin main v0.1.2`.
3. The `release` workflow tests, publishes to npm through trusted publishing (no token is stored), and creates the GitHub release from the changelog.
4. The `mcp-registry` workflow waits for the version to appear on npm and lists it in the official MCP registry.
