/**
 * Studio-local RAG store for the board Chairman's semantic recall over imported
 * memories (AI chats + pastebin notes + saved pages). Deliberately dependency-free:
 * vectors live in a JSONL file (one record per line) and search is brute-force
 * cosine in JS — instant at personal scale (hundreds–low-thousands of items) and
 * nothing to install beyond Ollama for the embeddings themselves.
 *
 * Shared by scripts/agent.ts (writes vectors during the pastebin_sync enrichment
 * pass) and scripts/rag-query.ts (the helper the Chairman runs on studio).
 */
import * as fs from 'fs';
import * as path from 'path';

export interface RagRecord {
  memory_id: string;
  kind: string;          // 'ai_memory' | 'saved_page'
  title: string;
  summary: string;
  source_url: string;
  vector: number[];
}

const DEFAULT_STORE = path.join(process.env.HOME || '.', '.launchpad', 'rag.jsonl');
const DEFAULT_OLLAMA = (process.env.OLLAMA_URL || 'http://127.0.0.1:11434').replace(/\/$/, '');
const DEFAULT_MODEL = process.env.OLLAMA_EMBED_MODEL || 'nomic-embed-text';

/** Embed text via the local Ollama server. Throws if Ollama/model is unavailable. */
export async function embedText(
  text: string,
  ollamaUrl: string = DEFAULT_OLLAMA,
  model: string = DEFAULT_MODEL,
): Promise<number[]> {
  const res = await fetch(`${ollamaUrl}/api/embeddings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, prompt: text.slice(0, 8000) }),
  });
  if (!res.ok) throw new Error(`ollama embeddings ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = await res.json() as { embedding?: number[] };
  if (!Array.isArray(data.embedding) || data.embedding.length === 0) throw new Error('ollama returned no embedding');
  return data.embedding;
}

/** Load all records from the JSONL store (missing file → empty). */
export function loadStore(storePath: string = DEFAULT_STORE): RagRecord[] {
  if (!fs.existsSync(storePath)) return [];
  const out: RagRecord[] = [];
  for (const line of fs.readFileSync(storePath, 'utf-8').split('\n')) {
    const t = line.trim();
    if (!t) continue;
    try { out.push(JSON.parse(t)); } catch { /* skip malformed line */ }
  }
  return out;
}

/** Upsert records by memory_id and rewrite the store atomically. */
export function upsertRecords(records: RagRecord[], storePath: string = DEFAULT_STORE): void {
  const byId = new Map<string, RagRecord>();
  for (const r of loadStore(storePath)) byId.set(r.memory_id, r);
  for (const r of records) byId.set(r.memory_id, r);
  fs.mkdirSync(path.dirname(storePath), { recursive: true });
  const tmp = `${storePath}.tmp`;
  fs.writeFileSync(tmp, Array.from(byId.values()).map(r => JSON.stringify(r)).join('\n') + '\n');
  fs.renameSync(tmp, storePath);
}

function cosine(a: number[], b: number[]): number {
  let dot = 0, na = 0, nb = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

export interface RagHit { memory_id: string; kind: string; title: string; summary: string; source_url: string; score: number; }

/** Rank stored records against a query vector, returning the top-k (score desc). */
export function search(queryVec: number[], k = 8, storePath: string = DEFAULT_STORE): RagHit[] {
  return loadStore(storePath)
    .map(r => ({ memory_id: r.memory_id, kind: r.kind, title: r.title, summary: r.summary, source_url: r.source_url, score: cosine(queryVec, r.vector) }))
    .sort((x, y) => y.score - x.score)
    .slice(0, k);
}
