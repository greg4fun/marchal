# @marshal/mcp — MCP server

Drive marshal from any MCP client (Claude Code, etc.). Exposes the command centre
and the Board of Directors as tools over stdio.

## Tools

| Tool | What it does | Needs the API? |
|---|---|---|
| `council` | Convene the Board of Directors on a question → advisor views + Chairman synthesis | No (runs standalone) |
| `list_projects` | List the portfolio | Yes |
| `create_project` | Create a project | Yes |
| `enqueue_prompt` | Queue an implementation prompt for the fleet | Yes |
| `get_audit_log` | Recent fleet execution audit entries (this machine) | No |

API-backed tools talk to the self-host control plane (`MARSHAL_API_URL`, default
`http://localhost:8787`). Start it with `npm run dev:selfhost` or `npx marshal`.

## Connect from Claude Code

```sh
claude mcp add marshal -- npx tsx /ABS/PATH/marshal/packages/mcp/src/server.ts
```

Or in your MCP client config:

```json
{
  "mcpServers": {
    "marshal": {
      "command": "npx",
      "args": ["tsx", "/ABS/PATH/marshal/packages/mcp/src/server.ts"],
      "env": {
        "MARSHAL_API_URL": "http://localhost:8787",
        "MARSHAL_TOKEN": "lp_...optional-bearer-token",
        "MARSHAL_COUNCIL_PROVIDER": "ollama"
      }
    }
  }
}
```

## Configuration

| Env var | Default | Effect |
|---|---|---|
| `MARSHAL_API_URL` | `http://localhost:8787` | Self-host control-plane URL |
| `MARSHAL_TOKEN` | _(none)_ | Bearer token for API tools |
| `MARSHAL_COUNCIL_PROVIDER` | auto | `anthropic` \| `ollama` \| `mock` for the council tool |

## Test

```sh
npx tsx src/server.test.ts   # spawns the server, lists tools, calls council
```
