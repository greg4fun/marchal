# @marshal/council — Board of Directors

A one-command, provider-agnostic strategic council. Ask a hard question; a board
of advisor personas weighs in from their own seats (CEO, CFO, CTO, Growth, Risk),
then a Chairman synthesizes one decisive recommendation.

Runs fully local on Ollama (no cloud key) or on Claude.

## Run it

```sh
# Local, no key (needs Ollama running):
npx tsx src/cli.ts --provider ollama "Should I open-source my side project?"

# Claude (set ANTHROPIC_API_KEY):
ANTHROPIC_API_KEY=sk-ant-... npx tsx src/cli.ts "Is now the time to quit my job?"

# Offline / deterministic demo:
npx tsx src/cli.ts --provider mock "Should I rewrite or refactor?"
```

Provider auto-selects: Claude if `ANTHROPIC_API_KEY` is set, otherwise local Ollama.

## Configuration

| Env var | Default | Effect |
|---|---|---|
| `MARSHAL_COUNCIL_PROVIDER` | auto | `anthropic` \| `ollama` \| `mock` |
| `MARSHAL_COUNCIL_MODEL` | `claude-opus-4-8` | Anthropic model ID |
| `OLLAMA_MODEL` | `llama3.2` | local model |
| `OLLAMA_HOST` | `http://localhost:11434` | Ollama endpoint |

## Library use

```ts
import { runCouncil, selectProvider } from '@marshal/council';

const result = await runCouncil('Should we raise prices?', {
  provider: selectProvider(),
  onAdvisor: (r) => console.log(r.persona.role, r.text),
});
console.log(result.chairman);
```

Bring your own board with the `board` option (an array of `{ role, brief }`).
