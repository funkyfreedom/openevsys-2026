# Security notes

OpenEvsys 2026 is built for sensitive information, so here is plainly what it does, and what it does not do yet.

## What it does

- **Sign-in**: passwords hashed with PBKDF2-SHA256 (100,000 rounds, the most Cloudflare Workers allows) and a random salt. At least 12 characters. After 8 failed attempts in 15 minutes, a username or address is paused for 15 minutes. The error message does not say whether a username exists.
- **Two-step sign-in**: standard 6-digit codes (TOTP). Until the code is entered, the session cannot open any record.
- **Sessions**: a random token in a `Secure`, `HttpOnly`, `SameSite=Strict` cookie. Only a hash of the token is stored. Sessions end after 12 hours, at sign-out, and when a password, role or account status changes.
- **Forged requests (CSRF)**: every change must come from the same site and carry the session's secret token.
- **Database**: every value is passed as a bound parameter. Table and column names come only from the code's own lists.
- **Pages**: all output is escaped. The Content Security Policy allows scripts and styles only from the app itself, and the app cannot be framed by another site.
- **Confidential records**: events, persons, acts, involvements, sources, interventions, biographic details and documents can be marked confidential. Then only administrators, the person who created it, and users given access can see it, in lists, counts, searches, exports and downloads.
- **Documents**: stored in a private R2 bucket under random names, at most 25 MB each. They are always downloaded as attachments, never shown inside the app, and only to signed-in users who may see them.
- **Audit log**: sign-ins, failed sign-ins, every view of an event or person, every change, download, print and export, with user, time and address.
- **Roles**: administrator, editor (records and changes data), viewer (reads only).

## Known limits

- **No independent review yet.** Get one before storing real testimony.
- **Hosting**: data sits with Cloudflare (D1 database, R2 files). Cloudflare encrypts it at rest, but it is not encrypted with a key only you hold. For the most sensitive work, consider where your data lives and who could compel access to it.
- **Two-step secrets** are stored in the database as they are. Someone who can read your database could generate codes.
- **Lock-out**: the sign-in pause also means someone could keep an account locked by typing wrong passwords on purpose.
- **Backups**: Cloudflare D1 keeps 30 days of point-in-time recovery. Keep your own exports too, and store them as carefully as the live data.

## Reporting a problem

If you find a security problem, please tell the project owner privately before publishing it.
