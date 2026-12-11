# Contributing

Thank you for looking at OpenEvsys 2026. It holds testimony about human rights violations, so the bar for a change is: would you trust it with a witness's name?

Read [ARCHITECTURE.md](ARCHITECTURE.md) first. It takes about ten minutes and covers how a request flows and where every security rule lives.

## Set up

You need Node.js 20 or newer, and Python 3 with Playwright for the tests.

```sh
npm install
echo "SETUP_TOKEN=a-long-local-test-token" > .dev.vars
npm run dev                         # http://localhost:8787
```

The app creates its tables on the first request. Open it, enter the setup token, and create the first administrator.

## Before you open a pull request

```sh
npm run check      # TypeScript, no errors
npm run format     # Prettier
npm test           # starts a fresh local app and runs the three browser test files
```

`npm test` needs Playwright: `pip install playwright && playwright install chromium`.

The tests:

| File                     | What it checks                                                                                                                                               |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `tests/e2e.py`           | A fresh install end to end: setup, sign-in, every kind of record, documents, search and CSV export, CSRF, escaping, confidentiality, roles, two-step sign-in |
| `tests/findings_test.py` | Loads the Aceh TRC test data, checks every Findings chart, the links to cases, and the "<3" rule for a viewer                                                |
| `tests/demo_test.py`     | The shared demo account can read and can't change anything                                                                                                   |

Each file needs an empty database, so `tests/reset.sh` restarts the local app before each one.

## Rules for the code

These keep the app safe. A pull request that breaks one will be asked to change.

1. **Read records through `db.ts`.** Use `getRow` and `listRows`, which apply confidentiality. If you must write SQL in a route, add `visibleClause` for every table that has a `confidentiality` field.
2. **Never build SQL from input.** Values go in as `?` parameters. Table and column names go through `tbl()` and `col()`, or come from a fixed list in the code.
3. **Every form includes `<Csrf ctx={ctx(c)} />`.** Every change is a POST.
4. **No inline scripts or styles.** The Content Security Policy blocks them. Put CSS in `public/app.css` and behaviour in `public/app.js`.
5. **Check ownership in the address.** When a route takes a parent and a child (`/events/:id/acts/:aid`), check the child belongs to that parent.
6. **Audit what leaves the system.** Views of events and persons, changes, exports, downloads and prints all call `audit()`.
7. **Redirect with `back()`**, which keeps redirects on this site.
8. **Don't edit `*.gen.ts` or `migrations/`.** Change `scripts/gen.mjs` and run `npm run generate`.

## Style

- Prettier decides the layout (`.prettierrc.json`). Don't fight it.
- Each file starts with a comment saying what it is for. Each exported function and each route has a comment saying what it does and, where it matters, why.
- Comments explain decisions, especially security ones. Write them for a reviewer who knows web development but not this project or the Events methodology.
- Plain words in the interface: "Two-step sign-in", not "MFA"; "Not allowed", not "403 Forbidden".
- Every page works with a keyboard, a screen reader and a phone screen. Charts are tables underneath, so screen readers read the numbers.

## Security problems

Please don't open a public issue. See [SECURITY.md](SECURITY.md).

## Licence

By contributing you agree your work is published under the AGPL-3.0-or-later, like the rest of the project.
