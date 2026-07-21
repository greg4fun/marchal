// Unit tests for the terminal server's origin/secret auth helpers.
// Run: npx tsx scripts/lib/terminal-auth.test.ts
import assert from 'node:assert/strict';
import { normalizeOrigin, buildAllowedOrigins, isOriginAllowed, secretMatches } from './terminal-auth';

let n = 0;
const ok = (s: string) => { n++; console.log(`  ✓ ${s}`); };

// normalizeOrigin
assert.equal(normalizeOrigin('http://localhost:8787/'), 'http://localhost:8787');
assert.equal(normalizeOrigin(' https://app.example.com '), 'https://app.example.com');
assert.equal(normalizeOrigin('http://localhost:8787/some/path'), 'http://localhost:8787');
assert.equal(normalizeOrigin(''), '');
ok('normalizeOrigin strips paths, whitespace, trailing slashes');

// buildAllowedOrigins drops empties and normalizes
const allowed = buildAllowedOrigins(['', 'http://localhost:8787/', 'https://marshal.example.com', '  ']);
assert.equal(allowed.size, 2);
ok('buildAllowedOrigins normalizes and drops empty entries');

// isOriginAllowed
assert.equal(isOriginAllowed('http://localhost:8787', allowed), true);
assert.equal(isOriginAllowed('http://localhost:8787/', allowed), true);
assert.equal(isOriginAllowed('https://evil.example', allowed), false);
assert.equal(isOriginAllowed(undefined, allowed), false);
assert.equal(isOriginAllowed(null, allowed), false);
assert.equal(isOriginAllowed('', allowed), false);
ok('isOriginAllowed: allowlisted origins pass, unknown/missing origins fail');

// The classic attack: any web page reaching loopback. Its Origin is the
// attacker page's origin — never allowlisted.
assert.equal(isOriginAllowed('https://attacker-blog.example', allowed), false);
ok('cross-site page origin is rejected');

// secretMatches
assert.equal(secretMatches('s3cret', 's3cret'), true);
assert.equal(secretMatches('s3cret', 'other'), false);
assert.equal(secretMatches('', 's3cret'), false);
assert.equal(secretMatches('s3cret', ''), false); // no secret configured → never trusted
assert.equal(secretMatches('s3cre', 's3cret'), false); // length mismatch
ok('secretMatches: constant-time equality, fails on empty/mismatch');

console.log(`\n${n} terminal-auth assertions passed.`);
