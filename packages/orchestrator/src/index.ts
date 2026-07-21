import { Hono } from 'hono';
import { cors } from 'hono/cors';

interface Env {
  DB: D1Database;
  PAPERCLIP_URL: string;
  ANTHROPIC_API_KEY: string;
}

// Company registry — pre-discovered IDs from Paperclip
const COMPANIES = [
  { id: 'b3d4404d-cd5b-43e4-8df8-706ee8ff771c', name: 'Ashford Legal Partners LLP', key: 'legal', keywords: ['legal', 'law', 'contract', 'compliance', 'regulation', 'ip', 'patent', 'trademark', 'liability', 'lawsuit', 'attorney', 'litigation', 'nda', 'terms', 'privacy policy'] },
  { id: '82ca78eb-ad7b-49f7-9de2-bdb92c2fa41e', name: 'marshal Capital Partners', key: 'capital', keywords: ['invest', 'funding', 'fundrais', 'capital', 'valuation', 'pitch', 'vc', 'angel', 'seed', 'series', 'equity', 'dilution', 'term sheet', 'cap table'] },
  { id: 'c3a2beb7-4c91-4695-8fc6-a7b7d358d006', name: 'marshal Growth', key: 'growth', keywords: ['marketing', 'growth', 'user acquisition', 'seo', 'social media', 'campaign', 'brand', 'content', 'pr', 'launch', 'audience', 'funnel', 'conversion', 'retention'] },
  { id: '0dc8ba29-d51d-4c1b-bc54-adf620d30653', name: 'marshal CFO', key: 'cfo', keywords: ['finance', 'budget', 'revenue', 'cost', 'pricing', 'cash flow', 'burn rate', 'forecast', 'tax', 'accounting', 'invoice', 'payroll', 'expense', 'profit', 'p&l', 'financial'] },
  { id: '7dec43c4-f99a-4a47-b96c-08e28f2315fe', name: 'marshal Consulting', key: 'consulting', keywords: ['strategy', 'roadmap', 'product', 'feature', 'architecture', 'tech stack', 'consulting', 'advice', 'review', 'audit', 'assessment', 'recommendation'] },
];

const app = new Hono<{ Bindings: Env }>();

app.use('*', cors({
  origin: (origin) => {
    if (!origin) return '*';
    if (origin.includes('localhost')) return origin;
    if (origin.endsWith('.pages.dev')) return origin;
    return '*';
  },
  allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowHeaders: ['Content-Type', 'Authorization'],
}));

// Rate limiting state (in-memory, resets on worker restart)
const rateLimits = new Map<string, { count: number; resetAt: number }>();
function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = rateLimits.get(ip);
  if (!entry || now > entry.resetAt) {
    rateLimits.set(ip, { count: 1, resetAt: now + 3600000 });
    return true;
  }
  if (entry.count >= 50) return false;
  entry.count++;
  return true;
}

// ─── Health ─────────────────────────────────────────────

app.get('/health', (c) => c.json({ status: 'ok', service: 'marshal-orchestrator', companies: COMPANIES.length }));

// ─── Companies ──────────────────────────────────────────

app.get('/companies', (c) => c.json(COMPANIES));

// ─── Classify command ───────────────────────────────────

async function classifyWithClaude(command: string, apiKey: string): Promise<{ company: string; confidence: number; reasoning: string }> {
  const companySummary = COMPANIES.map(c => `- ${c.key}: ${c.name} (handles: ${c.keywords.slice(0, 5).join(', ')})`).join('\n');

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 200,
      system: 'You classify business commands to the right company department. Return JSON only: {"company":"key","confidence":0.0-1.0,"reasoning":"brief reason"}',
      messages: [{ role: 'user', content: `Companies:\n${companySummary}\n\nCommand: "${command}"\n\nWhich company should handle this? JSON only.` }],
    }),
  });

  if (!res.ok) throw new Error(`Claude API error: ${res.status}`);
  const data = await res.json() as any;
  const text = data.content?.[0]?.text || '';
  const cleaned = text.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
  return JSON.parse(cleaned);
}

function classifyWithKeywords(command: string): { company: string; confidence: number; reasoning: string } {
  const lower = command.toLowerCase();
  let bestMatch = { company: 'consulting', confidence: 0.3, reasoning: 'Default fallback to consulting' };

  for (const co of COMPANIES) {
    let matchCount = 0;
    for (const kw of co.keywords) {
      if (lower.includes(kw)) matchCount++;
    }
    const confidence = Math.min(matchCount / 3, 1.0);
    if (confidence > bestMatch.confidence) {
      bestMatch = { company: co.key, confidence, reasoning: `Matched ${matchCount} keywords for ${co.name}` };
    }
  }
  return bestMatch;
}

app.post('/classify', async (c) => {
  const { command } = await c.req.json();
  if (!command) return c.json({ error: 'command is required' }, 400);

  let result;
  try {
    if (c.env.ANTHROPIC_API_KEY) {
      result = await classifyWithClaude(command, c.env.ANTHROPIC_API_KEY);
    } else {
      result = classifyWithKeywords(command);
    }
  } catch {
    result = classifyWithKeywords(command);
  }

  const company = COMPANIES.find(co => co.key === result.company);
  return c.json({ ...result, company_id: company?.id, company_name: company?.name });
});

// ─── Dispatch command to Paperclip ──────────────────────

app.post('/dispatch', async (c) => {
  const ip = c.req.header('cf-connecting-ip') || 'unknown';
  if (!checkRateLimit(ip)) return c.json({ error: 'Rate limit exceeded (50/hour)' }, 429);

  const { command, company_key, company_id } = await c.req.json();
  if (!command) return c.json({ error: 'command is required' }, 400);

  // Classify if no company specified
  let targetCompany = company_key ? COMPANIES.find(co => co.key === company_key) : null;
  let classification = null;

  if (!targetCompany && company_id) {
    targetCompany = COMPANIES.find(co => co.id === company_id);
  }

  if (!targetCompany) {
    try {
      classification = c.env.ANTHROPIC_API_KEY
        ? await classifyWithClaude(command, c.env.ANTHROPIC_API_KEY)
        : classifyWithKeywords(command);
      targetCompany = COMPANIES.find(co => co.key === classification.company);
    } catch {
      classification = classifyWithKeywords(command);
      targetCompany = COMPANIES.find(co => co.key === classification.company);
    }
  }

  if (!targetCompany) {
    targetCompany = COMPANIES.find(co => co.key === 'consulting')!;
  }

  // Send to Paperclip
  const paperclipUrl = c.env.PAPERCLIP_URL || '';
  if (!paperclipUrl) return c.json({ error: 'PAPERCLIP_URL is not configured for this worker' }, 400);
  let dispatchResult: any = null;
  let dispatchError: string | null = null;

  try {
    const res = await fetch(`${paperclipUrl}/api/companies/${targetCompany.id}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: command }),
    });
    if (res.ok) {
      dispatchResult = await res.json();
    } else {
      dispatchError = `Paperclip returned ${res.status}`;
    }
  } catch (e: any) {
    dispatchError = `Failed to reach Paperclip: ${e.message}`;
  }

  // Log dispatch
  try {
    const logId = crypto.randomUUID().replace(/-/g, '').substring(0, 16);
    await c.env.DB.prepare(
      "INSERT INTO orchestrator_dispatches (id, command, company_key, company_id, company_name, classification, status, response, error_message) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
    ).bind(logId, command, targetCompany.key, targetCompany.id, targetCompany.name, JSON.stringify(classification), dispatchError ? 'error' : 'success', JSON.stringify(dispatchResult)?.substring(0, 5000) || null, dispatchError).run();
  } catch { /* logging failure shouldn't block response */ }

  return c.json({
    company: targetCompany.name,
    company_key: targetCompany.key,
    company_id: targetCompany.id,
    classification,
    dispatched: !dispatchError,
    result: dispatchResult,
    error: dispatchError,
  });
});

// ─── Status dashboard ───────────────────────────────────

app.get('/status', async (c) => {
  const paperclipUrl = c.env.PAPERCLIP_URL || '';
  if (!paperclipUrl) return c.json({ error: 'PAPERCLIP_URL is not configured for this worker' }, 400);
  const results: any[] = [];

  for (const co of COMPANIES) {
    let status = 'unknown';
    let agents = 0;
    try {
      const res = await fetch(`${paperclipUrl}/api/companies/${co.id}`, { signal: AbortSignal.timeout(5000) });
      if (res.ok) {
        const data = await res.json() as any;
        status = 'online';
        agents = data.agents?.length || data.agentCount || 0;
      } else {
        status = 'error';
      }
    } catch {
      status = 'unreachable';
    }
    results.push({ ...co, status, agents });
  }

  return c.json({ companies: results, paperclip_url: paperclipUrl });
});

// ─── Dispatch history ───────────────────────────────────

app.get('/history', async (c) => {
  const limit = parseInt(c.req.query('limit') || '50');
  try {
    const result = await c.env.DB.prepare(
      'SELECT * FROM orchestrator_dispatches ORDER BY created_at DESC LIMIT ?'
    ).bind(limit).all();
    return c.json(result.results);
  } catch {
    return c.json([]);
  }
});

export default app;
