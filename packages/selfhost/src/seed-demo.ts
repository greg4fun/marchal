// Optional demo data (self-host only) — two sample projects, tasks, notes, a
// completed board query with advisor transcripts, so every page renders
// populated on a fresh install. Triggered explicitly from the welcome
// checklist ("Load demo data") or MARSHAL_DEMO=1 at boot; never seeded
// silently, and refuses to run once real projects exist.

interface D1Like {
  prepare(sql: string): {
    bind(...args: unknown[]): { run(): Promise<unknown>; first(): Promise<unknown> };
    first(): Promise<unknown>;
    run(): Promise<unknown>;
  };
}

export async function seedDemoData(DB: D1Like): Promise<{ seeded: boolean; reason?: string }> {
  // The system "Inbox" project (migration 0040) always exists — ignore it.
  const existing = (await DB.prepare("SELECT COUNT(*) AS n FROM projects WHERE slug != 'inbox'").first()) as { n: number } | null;
  if (existing && existing.n > 0) {
    return { seeded: false, reason: 'projects already exist' };
  }

  const p1 = 'prj_demo_saas';
  const p2 = 'prj_demo_cli';

  await DB.prepare(
    `INSERT INTO projects (id, name, slug, status, tagline, spec_md, icon, color)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(
    p1, 'Nimbus Notes', 'nimbus-notes', 'building',
    'AI-assisted note-taking SaaS (demo project)',
    '# Nimbus Notes\n\nA demo project so you can explore marshal fully populated. Delete it any time.\n\n## Goal\nShip an editor MVP people love, then bolt auth on.\n',
    '📝', '#6366f1'
  ).run();

  await DB.prepare(
    `INSERT INTO projects (id, name, slug, status, tagline, spec_md, icon, color)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(
    p2, 'ShipCheck CLI', 'shipcheck-cli', 'idea',
    'Pre-release checklist runner for indie devs (demo project)',
    '# ShipCheck\n\nSecond demo project — shows how marshal tracks a portfolio, not just one repo.\n',
    '🚢', '#10b981'
  ).run();

  const tasks: Array<[string, string, string, string]> = [
    [p1, 'Wire up auth flow', 'todo', 'high'],
    [p1, 'Ship the editor MVP', 'in_progress', 'critical'],
    [p1, 'Add export to Markdown', 'todo', 'medium'],
    [p2, 'Sketch the check manifest format', 'done', 'medium'],
    [p2, 'Prototype the runner', 'todo', 'high'],
  ];
  for (let i = 0; i < tasks.length; i++) {
    const [pid, title, status, priority] = tasks[i];
    await DB.prepare(
      `INSERT INTO tasks (id, project_id, title, status, priority${status === 'done' ? ", completed_at" : ''})
       VALUES (?, ?, ?, ?, ?${status === 'done' ? ", datetime('now')" : ''})`
    ).bind(`tsk_demo_${i}`, pid, title, status, priority).run();
  }

  await DB.prepare(
    `INSERT INTO notes (id, project_id, content, note_type) VALUES (?, ?, ?, 'text')`
  ).bind('note_demo_1', p1, 'Demo note: the Board suggested focusing on the editor before auth — see the Board page for the full transcript.').run();

  // A small board + one completed query so the Board page renders a real
  // transcript. Providers are set but nothing runs unless you ask it to.
  const agents: Array<[string, string, string, string]> = [
    ['bag_demo_cto', 'Ada', 'CTO', 'Pragmatic staff-engineer energy. Cares about risk concentration and shipping.'],
    ['bag_demo_cfo', 'Marcus', 'CFO', 'Counts the cost of everything, especially rework and migration debt.'],
    ['bag_demo_growth', 'Sol', 'Growth', 'Thinks in demo GIFs, funnels, and what people actually share.'],
  ];
  for (const [id, name, role, personality] of agents) {
    await DB.prepare(
      `INSERT INTO board_agents (id, name, provider, role, personality, enabled)
       VALUES (?, ?, 'claude', ?, ?, 1)`
    ).bind(id, name, role, personality).run();
  }

  await DB.prepare(
    `INSERT INTO board_queries (id, query_text, initiated_by, status, consolidated_analysis)
     VALUES (?, ?, 'ceo', 'completed', ?)`
  ).bind(
    'bq_demo_1',
    'Should Nimbus Notes ship the editor MVP before auth?',
    'Chairman synthesis (demo): unanimous — ship the editor first. It concentrates the product risk and produces the shareable demo asset. Add a stub login before storing real user data to avoid anonymous-data migration debt.'
  ).run();

  const responses: Array<[string, string, string]> = [
    ['bag_demo_cto', 'br_demo_0', 'Ship the editor first: it is the risk concentrate. Auth is a solved problem you can bolt on; an editor people love is not.'],
    ['bag_demo_cfo', 'br_demo_1', 'Agreed, with a caveat — gate anything that stores user data behind at least a stub login so you do not accumulate anonymous-data migration debt.'],
    ['bag_demo_growth', 'br_demo_2', 'Editor first. Demo GIFs of the editor are your acquisition asset; nobody shares a login screen.'],
  ];
  for (const [agentId, id, content] of responses) {
    await DB.prepare(
      `INSERT INTO board_responses (id, query_id, agent_id, content, status, started_at, ended_at, duration_seconds)
       VALUES (?, 'bq_demo_1', ?, ?, 'completed', datetime('now'), datetime('now'), 42)`
    ).bind(id, agentId, content).run();
  }

  return { seeded: true };
}
