// Demo workspace builder — sets up the "deliver multiple projects" demo.
//
// Creates three tiny real git repos under DEMO_ROOT, registers each as a
// marshal project pointing at its checkout, and stages one small, fast build
// prompt per project. With a fleet agent + terminal server running on this
// machine, the demo is then: approve the three prompts (or pass --run) and
// watch three agents build three projects side by side in /terminals, then
// snapshot + Git Tree the results.
//
// Usage:
//   MARSHAL_URL=http://localhost:8787 MARSHAL_TOKEN=<Settings → API Tokens> \
//     npx tsx scripts/demo-workspace.ts [--run]
//
//   --run  also enqueue each prompt for immediate execution (requires an
//          online fleet agent; otherwise you'll get a clear 409).
import { execSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { env } from './lib/env';

const MARSHAL_URL = env('URL') || 'http://localhost:8787';
const MARSHAL_TOKEN = env('TOKEN');
const DEMO_ROOT = process.env.DEMO_ROOT || path.join(os.homedir(), 'marshal-demo');
const RUN = process.argv.includes('--run');

if (!MARSHAL_TOKEN) {
  console.error('MARSHAL_TOKEN is required (mint one in Settings → API Tokens).');
  process.exit(1);
}

interface DemoProject {
  name: string;
  slug: string;
  tagline: string;
  icon: string;
  color: string;
  files: Record<string, string>;
  promptTitle: string;
  prompt: string;
}

const PROJECTS: DemoProject[] = [
  {
    name: 'Sundial',
    slug: 'demo-sundial',
    tagline: 'Single-page world clock (demo)',
    icon: '🕰️',
    color: '#f59e0b',
    files: {
      'README.md': '# Sundial\n\nA single-page world clock. Static HTML/CSS/JS only.\n',
      'index.html': '<!doctype html>\n<html><head><meta charset="utf-8"><title>Sundial</title></head>\n<body><h1>Sundial</h1><p>TODO: clocks go here.</p></body></html>\n',
    },
    promptTitle: 'Build the world clock UI',
    prompt: [
      'In index.html, implement a world clock showing the current time in London,',
      'New York, Tokyo, and Sydney, updating every second. Inline CSS (dark theme,',
      'large readable digits, one card per city) and inline vanilla JS only — no',
      'external dependencies, no build step. Keep everything in this one file.',
      'When done, commit with message "Add world clock UI".',
    ].join(' '),
  },
  {
    name: 'Portmanteau',
    slug: 'demo-portmanteau',
    tagline: 'CLI that invents startup names (demo)',
    icon: '🎲',
    color: '#8b5cf6',
    files: {
      'README.md': '# Portmanteau\n\nA tiny Node CLI that mashes two word lists into startup names.\n',
      'index.mjs': '#!/usr/bin/env node\n// TODO: generate names\nconsole.log("portmanteau: not implemented yet");\n',
      'package.json': '{\n  "name": "portmanteau-demo",\n  "version": "0.0.1",\n  "type": "module",\n  "bin": { "portmanteau": "index.mjs" }\n}\n',
    },
    promptTitle: 'Implement the name generator',
    prompt: [
      'Implement index.mjs: maintain two built-in word lists (tech-ish prefixes and',
      'suffixes), and print 10 random mashup names on each run. Support a --count N',
      'flag and a --seed N flag for reproducible output. No dependencies. Add a',
      'usage section to README.md. Verify by running `node index.mjs --count 3',
      '--seed 7` and include the output in the README as an example. Commit with',
      'message "Implement name generator".',
    ].join(' '),
  },
  {
    name: 'Ledgerline',
    slug: 'demo-ledgerline',
    tagline: 'CSV expense summarizer (demo)',
    icon: '📊',
    color: '#10b981',
    files: {
      'README.md': '# Ledgerline\n\nSummarize an expenses CSV by category. Python, stdlib only.\n',
      'expenses.csv': 'date,category,amount\n2026-06-01,food,12.50\n2026-06-02,travel,44.00\n2026-06-03,food,8.20\n2026-06-04,tools,99.00\n2026-06-05,travel,15.75\n',
      'ledgerline.py': '#!/usr/bin/env python3\n# TODO: summarize expenses.csv by category\nprint("ledgerline: not implemented yet")\n',
    },
    promptTitle: 'Implement the CSV summarizer',
    prompt: [
      'Implement ledgerline.py using only the Python standard library: read',
      'expenses.csv, print per-category totals sorted descending, a grand total,',
      'and the top category, formatted as an aligned table. Add a --csv PATH flag',
      '(default expenses.csv). Run it against the bundled CSV and paste the output',
      'into README.md as an example. Commit with message "Implement CSV summarizer".',
    ].join(' '),
  },
];

async function api(pathname: string, init?: RequestInit): Promise<any> {
  const res = await fetch(`${MARSHAL_URL}/api${pathname}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${MARSHAL_TOKEN}`,
      ...(init?.headers || {}),
    },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${init?.method || 'GET'} ${pathname} → ${res.status}: ${JSON.stringify(body)}`);
  return body;
}

function makeRepo(p: DemoProject): string {
  const dir = path.join(DEMO_ROOT, p.slug);
  fs.mkdirSync(dir, { recursive: true });
  for (const [file, content] of Object.entries(p.files)) {
    fs.writeFileSync(path.join(dir, file), content);
  }
  if (!fs.existsSync(path.join(dir, '.git'))) {
    execSync('git init -q', { cwd: dir });
    execSync('git add -A && git commit -q -m "Scaffold (marshal demo)"', { cwd: dir, shell: '/bin/bash' });
  }
  return dir;
}

async function main() {
const existing = (await api('/projects')) as any[];
for (const p of PROJECTS) {
  const dir = makeRepo(p);

  let project = existing.find?.((e: any) => e.slug === p.slug);
  if (!project) {
    project = await api('/projects', {
      method: 'POST',
      body: JSON.stringify({ name: p.name, slug: p.slug, tagline: p.tagline, status: 'building', icon: p.icon, color: p.color }),
    });
    console.log(`✓ project ${p.name} (${project.id})`);
  } else {
    console.log(`· project ${p.name} already exists (${project.id})`);
  }

  await api(`/projects/${project.id}`, {
    method: 'PUT',
    body: JSON.stringify({ local_directory: dir }),
  });

  const prompts = (await api(`/projects/${project.id}/command-prompts`)) as any[];
  let prompt = prompts.find?.((x: any) => x.title === p.promptTitle);
  if (!prompt) {
    prompt = await api(`/projects/${project.id}/command-prompts`, {
      method: 'POST',
      body: JSON.stringify({ title: p.promptTitle, prompt_md: p.prompt, agent_provider: 'claude' }),
    });
    console.log(`  ✓ prompt staged: ${p.promptTitle}`);
  } else {
    console.log(`  · prompt already staged`);
  }

  if (RUN) {
    try {
      await api('/execution-queue', {
        method: 'POST',
        body: JSON.stringify({ project_id: project.id, prompt_id: prompt.id }),
      });
      console.log(`  ▶ enqueued for execution`);
    } catch (e: any) {
      console.log(`  ⚠ enqueue failed: ${e.message}`);
    }
  }
}

console.log(`\nDemo workspace ready at ${DEMO_ROOT}`);
console.log(RUN
  ? 'Prompts enqueued — watch them build in /terminals and per-project Terminal tabs.'
  : 'Next: open each project → Command Centre → approve & execute (or re-run with --run), with a fleet agent online.');
}

main().catch((e) => { console.error(e.message || e); process.exit(1); });
