// Drives the marshal MCP server over stdio with a real MCP client: connects,
// lists tools, and calls the standalone `council` tool (mock provider).
// Run: npx tsx packages/mcp/src/server.test.ts
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const serverPath = fileURLToPath(new URL('./server.ts', import.meta.url));

const transport = new StdioClientTransport({
  command: 'npx',
  args: ['tsx', serverPath],
  env: { ...process.env, MARSHAL_COUNCIL_PROVIDER: 'mock', NODE_NO_WARNINGS: '1' },
});
const client = new Client({ name: 'marshal-mcp-test', version: '0.0.0' });

let n = 0;
const ok = (s: string) => { n++; console.log(`  ✓ ${s}`); };

await client.connect(transport);
ok('connected to marshal MCP server over stdio');

const { tools } = await client.listTools();
const names = tools.map((t) => t.name).sort();
assert.deepEqual(names, ['council', 'create_project', 'enqueue_prompt', 'get_audit_log', 'list_projects']);
ok(`tools/list returns all 5 tools: ${names.join(', ')}`);

const res = (await client.callTool({
  name: 'council',
  arguments: { question: 'Should we open-source marshal?', provider: 'mock' },
})) as { content: { type: string; text: string }[] };
const body = res.content[0].text;
assert.ok(body.includes('## CEO Advisor') && body.includes('## Chairman'));
ok('council tool returns advisor views + Chairman synthesis');

await client.close();
console.log(`\n${n} MCP assertions passed.`);
