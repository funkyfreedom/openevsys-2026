# OpenEvsys 2026

A modern, safer rebuild of **OpenEvsys**, the open-source database for documenting human rights violations that HURIDOCS released in 2009 and retired in 2020.

It keeps what made OpenEvsys useful:

- the **Events methodology**: who did what to whom, with events, acts, victims, perpetrators (through involvements), sources and interventions
- the **HURIDOCS micro-thesauri**: 4,524 terms in 53 lists, in English, French and Spanish
- the original **data dictionary**, so every field from OpenEvsys 2.2 is here, with the same names
- additional details for acts (arrest, killing, torture, destruction), chains of events, biographic details, addresses and documents

It replaces all of the old code. Nothing from the old PHP application runs here.

> **Status: a personal rebuild, version 0.1.** It has not had an independent security review. Do not store real testimony in it until someone you trust has reviewed the code and your installation. If you need a mature, maintained tool today, use [Uwazi](https://uwazi.io) by HURIDOCS.

## What changed from the old OpenEvsys

| Old OpenEvsys (2.2) | OpenEvsys 2026 |
| --- | --- |
| PHP 5, which stopped getting security fixes in 2018 | TypeScript on Cloudflare Workers, kept up to date with npm |
| SQL built by gluing strings together; SQL injection in several places | Every value goes into the database as a bound parameter |
| An editor plugin in the public web folder let anyone upload and read files without signing in | No public scripts. Files live in private storage and are only served to signed-in users who may see the record |
| Page output not escaped; stored cross-site scripting through the help text | Every value is escaped by the page templates; a strict Content Security Policy blocks inline scripts |
| No protection against forged requests | Every form carries a per-session secret, and requests from other sites are refused |
| Passwords stored as SHA-1 or MD5 | PBKDF2-SHA256 with a random salt; sign-in attempts are rate-limited |
| Permission checks per module only | Per-record confidentiality: confidential records are visible to admins, their creator, and people given access |
| Two-step sign-in that could be skipped | Two-step sign-in (any authenticator app) is enforced before any record can be opened |
| 30 separate tables for multi-value fields | One table, generated from the old data dictionary |

## Install on Cloudflare

You need a Cloudflare account (the free plan is enough to try it) and Node.js 20 or newer.

```sh
npm install
npx wrangler login
npx wrangler d1 create openevsys --jurisdiction eu      # copy the database_id into wrangler.jsonc
npx wrangler r2 bucket create openevsys-documents --jurisdiction eu
npx wrangler secret put SETUP_TOKEN        # any long random text, 16+ characters
npm run deploy                             # publishes the app; it creates its tables on first start
```

Open the address Wrangler prints. The first visit asks for the setup token and creates the first administrator. Then invite everyone else from **Admin**. New users get a temporary password and must choose their own at first sign-in.

If you publish from GitHub with Cloudflare Workers Builds, the default deploy command (`npx wrangler deploy`) is enough: the app creates its tables and loads the thesauri the first time it starts.

Turn on two-step sign-in for every account under **Your account**.

## Run it on your own computer

```sh
npm install
echo "SETUP_TOKEN=a-long-local-test-token" > .dev.vars
npm run migrate:local
npm run dev        # http://localhost:8787
```

## Bring data across from an old OpenEvsys

1. On the old server, make a backup: `mysqldump --skip-extended-insert openevsys > backup.sql`
2. Copy the old `media` folder too, if you want the document files.
3. Run the importer. It only reads the backup and writes three files next to it:

   ```sh
   npm run import -- backup.sql --media /path/to/old/media
   ```

   - `import-report.local.txt`: what was found, custom fields that could not be carried over, and the old usernames to re-invite
   - `import-data.local.sql`: load it with `npx wrangler d1 execute openevsys --remote --file import-data.local.sql`
   - `import-files.local.sh`: uploads the document files to your private R2 bucket

Old passwords are not imported, because the old hashes are unsafe; invite people again. Imported documents start as confidential (admins only) until you review them.

Keep the `.local` files off shared drives: they contain your data.

## How the code is organised

- `scripts/gen.mjs` turns the old data dictionary and thesauri (`scripts/legacy-seed.json`) into the database schema (`migrations/`) and the field model (`src/model.gen.ts`). Forms and record pages are drawn from that model.
- `src/index.tsx`: security headers, sessions, CSRF protection, sign-in, two-step sign-in, setup
- `src/db.ts`: the only place that reads and writes records; applies confidentiality to every query
- `src/routes/`: events (with acts, involvements, sources, interventions, chain of events), persons, documents, analysis, admin, account
- `scripts/import-legacy.mjs`: the importer for old OpenEvsys backups

## Licence and credits

OpenEvsys was created by HURIDOCS (with Respere, Sri Lanka) and released under the GNU Affero General Public License. OpenEvsys 2026 is written from scratch, but it carries over the OpenEvsys data dictionary and the HURIDOCS micro-thesauri, so it keeps the same licence: **AGPL-3.0-or-later** (see `LICENSE`).

OpenEvsys 2026 is an independent project. It is not maintained or endorsed by HURIDOCS.
