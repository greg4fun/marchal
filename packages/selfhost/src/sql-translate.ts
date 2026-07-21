// SQLite → Postgres SQL translation.
//
// The app and its 50 migrations are written in SQLite dialect. This converts the
// bounded set of SQLite-isms actually used (surveyed from the codebase) so the
// same queries/migrations run on Postgres:
//   - ? positional params → $1, $2, … (respecting quoted strings)
//   - datetime('now')            → now()
//   - datetime('now','+30 min')  → (now() + interval '30 minutes')
//   - date('now')                → CURRENT_DATE
//   - INSERT OR IGNORE           → INSERT … ON CONFLICT DO NOTHING
//   - INSERT OR REPLACE          → INSERT (call sites use explicit ON CONFLICT)
// Plus DDL-only rules for migrations (AUTOINCREMENT, backticks, BOOLEAN→INTEGER).
//
// Explicit `ON CONFLICT(cols) DO UPDATE SET x = excluded.x` clauses (18 in the
// codebase) are already valid Postgres and pass through unchanged.

/** Rewrite `?` placeholders to `$1,$2,…`, skipping `?` inside single-quoted strings. */
export function positionalParams(sql: string): string {
  let out = '';
  let inStr = false;
  let n = 0;
  for (let i = 0; i < sql.length; i++) {
    const c = sql[i];
    if (c === "'") {
      if (inStr && sql[i + 1] === "'") {
        out += "''";
        i++;
        continue;
      }
      inStr = !inStr;
      out += c;
      continue;
    }
    if (c === '?' && !inStr) {
      out += '$' + ++n;
      continue;
    }
    out += c;
  }
  return out;
}

/** SQLite random-id idioms used in column DEFAULTs and some queries:
 *   lower(hex(randomblob(8)))  / hex(randomblob(8))  →  substr(md5(random()::text),1,16)
 * (N bytes → 2N hex chars; md5 needs no extension, unlike gen_random_bytes). */
function translateRandomId(sql: string): string {
  return sql
    .replace(
      /lower\(\s*hex\(\s*randomblob\(\s*(\d+)\s*\)\s*\)\s*\)/gi,
      (_m, n) => `substr(md5(random()::text), 1, ${Number(n) * 2})`,
    )
    .replace(
      /hex\(\s*randomblob\(\s*(\d+)\s*\)\s*\)/gi,
      (_m, n) => `substr(md5(random()::text), 1, ${Number(n) * 2})`,
    );
}

/** Translate a runtime query (with `?` params) from SQLite to Postgres. */
export function translateQuery(sql: string): string {
  let s = translateRandomId(sql);
  // datetime('now','+N unit') → (now() + interval 'N unit')
  s = s.replace(
    /datetime\(\s*'now'\s*,\s*'([+-]?\d+)\s+(\w+)'\s*\)/gi,
    "(now() + interval '$1 $2')",
  );
  s = s.replace(/datetime\(\s*'now'\s*\)/gi, 'now()');
  s = s.replace(/date\(\s*'now'\s*\)/gi, 'CURRENT_DATE');

  if (/INSERT\s+OR\s+IGNORE/i.test(s)) {
    s = s.replace(/INSERT\s+OR\s+IGNORE\s+INTO/gi, 'INSERT INTO');
    if (!/ON\s+CONFLICT/i.test(s)) s = s.replace(/\s*;?\s*$/, ' ON CONFLICT DO NOTHING');
  }
  // OR REPLACE call sites supply their own ON CONFLICT target.
  s = s.replace(/INSERT\s+OR\s+REPLACE\s+INTO/gi, 'INSERT INTO');

  return positionalParams(s);
}

/** Translate migration DDL (no params) from SQLite to Postgres. */
export function translateDDL(sql: string): string {
  let s = translateRandomId(sql);
  s = s.replace(/`/g, '"'); // backtick identifiers → double quotes
  s = s.replace(/INTEGER\s+PRIMARY\s+KEY\s+AUTOINCREMENT/gi, 'SERIAL PRIMARY KEY');
  s = s.replace(/\bAUTOINCREMENT\b/gi, '');
  s = s.replace(/\bWITHOUT\s+ROWID\b/gi, '');
  // SQLite table-rebuild migrations DROP a table that has FK dependents; SQLite
  // doesn't enforce FKs so this works there. Postgres needs CASCADE to drop the
  // dependent FK constraints (data is preserved; SQLite wasn't enforcing them).
  s = s.replace(
    /\bDROP\s+TABLE\s+(IF\s+EXISTS\s+)?("?[A-Za-z_]\w*"?)(?!\s+CASCADE)/gi,
    'DROP TABLE $1$2 CASCADE',
  );
  // Store booleans as 0/1 integers (SQLite parity) to avoid bind-type mismatches.
  s = s.replace(/\bBOOLEAN\b/gi, 'INTEGER');
  // `DATETIME` as a column type (not the function) → TIMESTAMP.
  s = s.replace(/\bDATETIME\b(?!\s*\()/gi, 'TIMESTAMP');
  s = s.replace(
    /datetime\(\s*'now'\s*,\s*'([+-]?\d+)\s+(\w+)'\s*\)/gi,
    "(now() + interval '$1 $2')",
  );
  s = s.replace(/datetime\(\s*'now'\s*\)/gi, 'now()');
  s = s.replace(/date\(\s*'now'\s*\)/gi, 'CURRENT_DATE');
  s = s.replace(/INSERT\s+OR\s+IGNORE\s+INTO/gi, 'INSERT INTO');
  return s;
}
