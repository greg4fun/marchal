// marshal MCP server — exposes the command centre + Board of Directors as tools
// so other agents (Claude Code, etc.) can drive marshal.
//
// Transport: stdio. Project/fleet tools call the self-host API (MARSHAL_API_URL,
// default http://localhost:8787); the council tool runs standalone (no API).
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { runCouncil } from '../../council/src/council';
import { selectProvider, type ProviderName } from '../../council/src/providers';

// Mirror scripts/lib/security.ts auditLogPath() without a cross-tree import.
const auditLogPath = () => process.env.MARSHAL_AUDIT_DIR
  ? join(process.env.MARSHAL_AUDIT_DIR, 'audit.log')
  : join(homedir(), '.marshal', 'audit.log');

const API = process.env.MARSHAL_API_URL || 'http://localhost:8787';
const TOKEN = process.env.MARSHAL_TOKEN || '';

async function api(path: string, init: RequestInit = {}): Promise<unknown> {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      'content-type': 'application/json',
      ...(TOKEN ? { authorization: `Bearer ${TOKEN}` } : {}),
      ...(init.headers || {}),
    },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`marshal API ${res.status}: ${text}`);
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

const text = (s: string) => ({ content: [{ type: 'text' as const, text: s }] });
const json = (v: unknown) => text(JSON.stringify(v, null, 2));

const server = new McpServer({ name: 'marshal', version: '0.1.0' });

server.registerTool(
  'council',
  {
    description:
      'Convene the marshal Board of Directors on a strategic question. Returns each advisor’s view plus the Chairman’s synthesis. Runs locally (Ollama) or on Claude.',
    inputSchema: {
      question: z.string().describe('The strategic question to put to the board.'),
      provider: z.enum(['anthropic', 'ollama', 'mock']).optional().describe('Override the LLM provider.'),
    },
  },
  async ({ question, provider }) => {
    const result = await runCouncil(question, { provider: selectProvider(provider as ProviderName | undefined) });
    const body =
      result.advisors.map((a) => `## ${a.persona.role}\n${a.text}`).join('\n\n') +
      `\n\n## Chairman\n${result.chairman}`;
    return text(body);
  },
);

server.registerTool(
  'list_projects',
  { description: 'List the projects in the marshal portfolio.', inputSchema: {} },
  async () => json(await api('/api/projects')),
);

server.registerTool(
  'create_project',
  {
    description: 'Create a new project in the portfolio.',
    inputSchema: {
      name: z.string(),
      tagline: z.string().optional(),
      status: z.string().optional().describe('idea | exploring | building | launched | paused'),
    },
  },
  async ({ name, tagline, status }) =>
    json(await api('/api/projects', { method: 'POST', body: JSON.stringify({ name, tagline, status: status || 'idea' }) })),
);

server.registerTool(
  'enqueue_prompt',
  {
    description: 'Enqueue an implementation prompt for the fleet to execute on a project.',
    inputSchema: {
      project_id: z.string(),
      prompt_md: z.string().describe('The implementation prompt (markdown).'),
      title: z.string().optional(),
    },
  },
  async ({ project_id, prompt_md, title }) =>
    json(
      await api('/api/execution-queue', {
        method: 'POST',
        body: JSON.stringify({ project_id, prompt_md, prompt_title: title }),
      }),
    ),
);

server.registerTool(
  'get_audit_log',
  {
    description: 'Return recent fleet execution audit-log entries from this machine.',
    inputSchema: { limit: z.number().optional().describe('How many recent entries (default 20).') },
  },
  async ({ limit }) => {
    const p = auditLogPath();
    if (!existsSync(p)) return text('No audit log yet on this machine.');
    const lines = readFileSync(p, 'utf8').trim().split('\n').filter(Boolean);
    return text(lines.slice(-(limit ?? 20)).join('\n') || 'Audit log is empty.');
  },
);

const transport = new StdioServerTransport();
await server.connect(transport);
console.error('[marshal-mcp] ready on stdio');
