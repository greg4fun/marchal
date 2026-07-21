// Provider-agnostic LLM backends for the standalone Board of Directors.
//
// No SDK dependency — a minimal fetch client so the council runs anywhere with
// just Node. Ollama is the local hero path (no cloud key); Anthropic is the
// hosted path; Mock is deterministic for tests/offline demos.

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface CompleteOptions {
  system: string;
  messages: ChatMessage[];
  maxTokens?: number;
}

export interface Provider {
  readonly name: string;
  complete(opts: CompleteOptions): Promise<string>;
}

/** Anthropic Messages API via raw fetch (no SDK). Default model: claude-opus-4-8. */
export class AnthropicProvider implements Provider {
  readonly name = 'anthropic';
  constructor(
    private readonly apiKey: string,
    private readonly model: string = process.env.MARSHAL_COUNCIL_MODEL || 'claude-opus-4-8',
  ) {}

  async complete({ system, messages, maxTokens = 2048 }: CompleteOptions): Promise<string> {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': this.apiKey,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ model: this.model, max_tokens: maxTokens, system, messages }),
    });
    if (!res.ok) throw new Error(`Anthropic API ${res.status}: ${await res.text()}`);
    const data = (await res.json()) as { content?: { type: string; text?: string }[] };
    return (data.content ?? [])
      .filter((b) => b.type === 'text')
      .map((b) => b.text ?? '')
      .join('')
      .trim();
  }
}

/** Local Ollama via /api/chat. Default model: llama3.2. No cloud key required. */
export class OllamaProvider implements Provider {
  readonly name = 'ollama';
  constructor(
    private readonly model: string = process.env.OLLAMA_MODEL || 'llama3.2',
    private readonly host: string = process.env.OLLAMA_HOST || 'http://localhost:11434',
  ) {}

  async complete({ system, messages }: CompleteOptions): Promise<string> {
    const res = await fetch(`${this.host}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: this.model,
        stream: false,
        messages: [{ role: 'system', content: system }, ...messages],
      }),
    });
    if (!res.ok) throw new Error(`Ollama ${res.status}: ${await res.text()}`);
    const data = (await res.json()) as { message?: { content?: string } };
    return (data.message?.content ?? '').trim();
  }
}

/** Deterministic provider for tests and offline demos. */
export class MockProvider implements Provider {
  readonly name = 'mock';
  async complete({ system, messages }: CompleteOptions): Promise<string> {
    const role = /You are the (.+?)[.\n]/.exec(system)?.[1] ?? 'Advisor';
    const q = messages[messages.length - 1]?.content ?? '';
    const topic = q.replace(/\s+/g, ' ').slice(0, 60);
    return `[${role}] On "${topic}": take the focused, pragmatic path. Ship the smallest version that proves the bet, watch cost and risk, and revisit in two weeks.`;
  }
}

export type ProviderName = 'anthropic' | 'ollama' | 'mock';

/** Choose a provider from explicit name or environment. */
export function selectProvider(explicit?: ProviderName): Provider {
  const choice = explicit || (process.env.MARSHAL_COUNCIL_PROVIDER as ProviderName | undefined);
  if (choice === 'mock') return new MockProvider();
  if (choice === 'ollama') return new OllamaProvider();
  if (choice === 'anthropic') {
    if (!process.env.ANTHROPIC_API_KEY) throw new Error('ANTHROPIC_API_KEY is not set');
    return new AnthropicProvider(process.env.ANTHROPIC_API_KEY);
  }
  // Auto: prefer Anthropic if a key exists, else local Ollama.
  if (process.env.ANTHROPIC_API_KEY) return new AnthropicProvider(process.env.ANTHROPIC_API_KEY);
  return new OllamaProvider();
}
