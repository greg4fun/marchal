#!/usr/bin/env node
/**
 * Studio-local semantic recall for the board Chairman.
 *
 *   node scripts/rag-query.ts "how did we decide to price CorpoClaw"
 *   node scripts/rag-query.ts --k 5 "gemini quota problems"
 *
 * Embeds the query with the local Ollama model and brute-force cosine-ranks the
 * JSONL vector store built by the pastebin_sync enrichment pass in agent.ts.
 * Prints a JSON array of the top matches ({memory_id, kind, title, summary,
 * source_url, score}) to stdout. On any failure (Ollama down, empty store) it
 * exits non-zero with a short JSON error so the Chairman falls back to the
 * keyword endpoint (GET /fleet/ai-memories?search=).
 */
import { embedText, search } from './lib/rag-store.ts';

async function main() {
  const argv = process.argv.slice(2);
  let k = 8;
  const kIdx = argv.indexOf('--k');
  if (kIdx !== -1) { k = parseInt(argv[kIdx + 1], 10) || 8; argv.splice(kIdx, 2); }
  const query = argv.join(' ').trim();
  if (!query) {
    console.error(JSON.stringify({ error: 'usage: rag-query.ts [--k N] "<query text>"' }));
    process.exit(2);
  }
  const vec = await embedText(query);
  const hits = search(vec, k).filter(h => h.score > 0);
  console.log(JSON.stringify(hits, null, 2));
}

main().catch((err) => {
  console.error(JSON.stringify({ error: String(err?.message || err) }));
  process.exit(1);
});
