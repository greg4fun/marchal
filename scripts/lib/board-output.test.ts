/**
 * Tests for board response post-processing. Run: npx tsx scripts/lib/board-output.test.ts
 * Pure assertions, no test framework needed — exits non-zero on first failure.
 */
import assert from 'node:assert/strict';
import { stripAnsi, isErrorResponse, isTuiChrome, extractResponse } from './board-output';

let n = 0;
const ok = (name: string) => { n++; console.log(`  ✓ ${name}`); };

// ── (a) codex transcript: only the final message survives extraction ──
{
  const finalMessage =
    'Recommendation: raise the seed round in Q3 — pipeline strength and current burn support it, and terms are favourable.';
  const transcript = [
    'OpenAI Codex v0.133.0',
    '--------',
    'workdir: /tmp/lp-board-abc123',
    'model: gpt-5.3-codex',
    '--------',
    'user',
    '## Core Directive',
    'You are a member of the Board of Agents. (leaked persona + personal context)',
    '## Query from CEO',
    'Should we raise a seed round this quarter?',
    '## Instructions',
    finalMessage,
    '',
    '❯',
  ].join('\n');
  const out = extractResponse(transcript);
  assert.equal(out, finalMessage);
  assert.ok(!out.includes('Core Directive'));
  assert.ok(!out.includes('leaked persona'));
  assert.ok(!out.includes('OpenAI Codex'));
  ok('codex transcript: echoed prompt/persona dropped, only final message survives');

  assert.equal(isErrorResponse(finalMessage), false);
  ok('codex final message alone is not an error response');
}

// ── (b) quota / rate-limit / auth banners → isErrorResponse true ──
{
  const pad = (count: number, prefix: string) =>
    Array.from({ length: count }, (_, i) => `${prefix} analysis paragraph ${i + 1} with ordinary market commentary.`);

  const quotaAtHead = [
    'Individual quota reached for gemini-3-pro. Please upgrade your subscription.',
    'Resets in 120h',
    ...pad(30, 'Body'),
  ].join('\n');
  assert.equal(isErrorResponse(quotaAtHead), true);
  ok('quota banner in HEAD detected as error');

  const quotaAtTail = [
    ...pad(45, 'Body'),
    'Individual quota reached for gemini-3-pro.',
    'Resets in 120h',
  ].join('\n');
  assert.equal(isErrorResponse(quotaAtTail), true);
  ok('quota banner in TAIL detected as error (pane-scrape errors appear at the end)');

  const quotaInMiddle = [
    ...pad(22, 'Body'),
    'quota reached for something (quoted mid-analysis)',
    ...pad(22, 'More'),
  ].join('\n');
  assert.equal(isErrorResponse(quotaInMiddle), false);
  ok('quota phrase buried mid-body is NOT flagged (head/tail scan only)');

  assert.equal(isErrorResponse('You have hit a rate limit. Try again later.'), true);
  assert.equal(isErrorResponse('Status: RESOURCE_EXHAUSTED'), true);
  assert.equal(isErrorResponse('Error authenticating with the provider.'), true);
  ok('rate-limit / RESOURCE_EXHAUSTED / auth patterns detected');
}

// ── (c) TUI chrome stripped by extractResponse ──
{
  assert.equal(isTuiChrome('╭──────────────────────────╮'), true);
  assert.equal(isTuiChrome('│ >                        │'), true);
  assert.equal(isTuiChrome('>'), true);
  assert.equal(isTuiChrome('  ? for shortcuts        gemini-3-pro'), true);
  assert.equal(isTuiChrome(''), false); // blank lines are paragraph structure, not chrome
  assert.equal(isTuiChrome('Normal analysis sentence.'), false);
  ok('isTuiChrome: borders/prompt/footer are chrome; blanks and text are not');

  const realAnswer =
    'The board should consider expanding into the EU market next quarter given the new regulatory clarity.';
  const pane = [
    '## Instructions',
    realAnswer,
    '╭──────────────────────────╮',
    '│ >                        │',
    '╰──────────────────────────╯',
    '? for shortcuts                                   gemini-3-pro',
    '',
  ].join('\n');
  const out = extractResponse(pane);
  assert.equal(out, realAnswer);
  assert.ok(!out.includes('╭') && !out.includes('? for shortcuts'));
  ok('extractResponse strips TUI chrome around a real answer');

  // Chrome + a short error banner must never pad past the 50-char validity
  // check (2026-07-02 agy quota incident class).
  const chromeOnly = [
    '## Instructions',
    'Individual quota reached.',
    '╭──────────────────────────────────────────────────╮',
    '│ >                                                │',
    '╰──────────────────────────────────────────────────╯',
    '? for shortcuts                                   gemini-3-pro',
  ].join('\n');
  assert.ok(extractResponse(chromeOnly).startsWith('[Agent response could not be extracted'));
  ok('chrome cannot pad a short banner into a "valid" >50-char response');
}

// ── (d) normal healthy response → not an error, extracted intact ──
{
  const healthy = [
    '## Query from CEO',
    'How should we prioritise the roadmap?',
    '## Instructions',
    '# Roadmap Recommendation',
    '',
    'Focus the next two sprints on retention: instrument churn funnels, ship the onboarding revamp,',
    'and defer the enterprise SSO work until a design partner commits.',
    '',
    '- Retention first',
    '- SSO second',
    '',
    '❯',
  ].join('\n');
  const out = extractResponse(healthy);
  assert.ok(out.startsWith('# Roadmap Recommendation'));
  assert.ok(out.includes('Retention first'));
  assert.equal(isErrorResponse(out), false);
  ok('healthy multi-paragraph response extracted and not flagged as error');

  const ansi = '\x1B[1mBold heading\x1B[0m plain';
  assert.equal(stripAnsi(ansi), 'Bold heading plain');
  ok('stripAnsi removes ANSI escape codes');
}

console.log(`\n${n} board-output assertions passed.`);
