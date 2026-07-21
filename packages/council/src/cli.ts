#!/usr/bin/env node
// One-command Board of Directors:  npx marshal council "<question>"
//
// Provider-agnostic: runs on local Ollama (no key) or Anthropic (ANTHROPIC_API_KEY).
import { runCouncil } from './council';
import { selectProvider, type ProviderName } from './providers';

const BANNER = `
  ███╗   ███╗ █████╗ ██████╗ ███████╗██╗  ██╗ █████╗ ██╗
  ████╗ ████║██╔══██╗██╔══██╗██╔════╝██║  ██║██╔══██╗██║
  ██╔████╔██║███████║██████╔╝███████╗███████║███████║██║
  ██║╚██╔╝██║██╔══██║██╔══██╗╚════██║██╔══██║██╔══██║██║
  ██║ ╚═╝ ██║██║  ██║██║  ██║███████║██║  ██║██║  ██║███████╗
  ╚═╝     ╚═╝╚═╝  ╚═╝╚═╝  ╚═╝╚══════╝╚═╝  ╚═╝╚═╝  ╚═╝╚══════╝
            board of directors · strategic council`;

const C = {
  dim: (s: string) => `\x1b[2m${s}\x1b[0m`,
  bold: (s: string) => `\x1b[1m${s}\x1b[0m`,
  cyan: (s: string) => `\x1b[36m${s}\x1b[0m`,
  yellow: (s: string) => `\x1b[33m${s}\x1b[0m`,
  green: (s: string) => `\x1b[32m${s}\x1b[0m`,
};

function parseArgs(argv: string[]): { question: string; provider?: ProviderName } {
  const args = [...argv];
  let provider: ProviderName | undefined;
  const rest: string[] = [];
  while (args.length) {
    const a = args.shift()!;
    if (a === '--provider' || a === '-p') provider = args.shift() as ProviderName;
    else rest.push(a);
  }
  return { question: rest.join(' ').trim(), provider };
}

async function main() {
  const { question, provider: providerName } = parseArgs(process.argv.slice(2));
  console.log(C.cyan(BANNER) + '\n');

  if (!question) {
    console.log('Usage: marshal council "<question>" [--provider ollama|anthropic|mock]\n');
    console.log(C.dim('Examples:'));
    console.log(C.dim('  marshal council "Should I open-source my side project?"'));
    console.log(C.dim('  marshal council --provider ollama "Is now the time to quit my job?"\n'));
    process.exit(question ? 0 : 1);
  }

  let provider;
  try {
    provider = selectProvider(providerName);
  } catch (e) {
    console.error(C.yellow(`No provider available: ${(e as Error).message}`));
    console.error(C.dim('Set ANTHROPIC_API_KEY, run a local Ollama, or pass --provider mock.'));
    process.exit(1);
    return;
  }

  console.log(`${C.bold('Question:')} ${question}`);
  console.log(C.dim(`Provider: ${provider.name} · convening the board...\n`));

  const result = await runCouncil(question, {
    provider,
    onAdvisor: (r) => {
      console.log(C.bold(C.cyan(`── ${r.persona.role} ──`)));
      console.log(r.text + '\n');
    },
  });

  console.log(C.bold(C.green('══ Chairman’s synthesis ══')));
  console.log(result.chairman + '\n');
}

main().catch((e) => {
  console.error(`\nCouncil failed: ${(e as Error).message}`);
  process.exit(1);
});
