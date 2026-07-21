# Contributing to marshal

Thanks for considering a contribution. marshal is the open-source command centre
for a portfolio of vibe-coded projects.

## Ground rules

- **Security first.** marshal runs AI coding agents autonomously. Changes to the
  fleet agent (`scripts/`), the security policy (`scripts/lib/security.ts`), or
  execution paths get extra scrutiny. Never weaken the safe-by-default posture
  (no auto-approve/`--dangerously-skip-permissions` outside a sandbox) — see
  [docs/SECURITY.md](docs/SECURITY.md).
- **Stay self-hostable.** Don't add hard Cloudflare (or any single-vendor)
  dependencies to the open core. New backends go behind the existing adapter
  interfaces (`packages/selfhost/`).
- **Keep the open-core boundary.** Don't add proprietary/cloud-only concerns to
  open packages — see [docs/arch/open-core-split.md](docs/arch/open-core-split.md).

## Development

```sh
npm install
npm run dev:selfhost     # API control plane on Node + SQLite (no Cloudflare)
npm run dev:web          # the React UI (proxies /api)
npx tsx packages/council/src/cli.ts --provider mock "test question"
```

Run the focused tests before opening a PR:

```sh
npx tsx scripts/lib/security.test.ts
npx tsx packages/council/src/council.test.ts
```

## Pull requests

1. Branch from `main`.
2. Keep PRs focused; describe the change and how you verified it.
3. Match the surrounding code style (no repo-wide reformatting).
4. By submitting a PR you agree your contribution is licensed under Apache-2.0
   (DCO: sign off commits with `git commit -s`).

## Reporting security issues

Do **not** open a public issue for vulnerabilities. See
[docs/SECURITY.md](docs/SECURITY.md) for responsible disclosure.
