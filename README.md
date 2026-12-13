# Makeup studio platform

The public website and the back office for a bridal and occasion makeup studio, in one Next.js app.

- **Public site:** home, services and packages, portfolio, about, contact, the makeup academy, booking & cancellation policy, privacy and terms, and a 9-step booking request with live availability. Every piece of text, price and image comes from the database and is edited in the admin.
- **Admin (`/admin`):**
  - Today page, calendar (month, week, day, agenda) with blocked time;
  - leads pipeline, bookings, multi-session projects (weddings), customers with consent and data export/erasure;
  - extra charges (overtime, early start, travel, extra people), cancellations and reschedules under the studio's own policies;
  - finance (payments, receipts, refunds, expenses, recurring costs, receivables, P&L) and reports with CSV export;
  - WhatsApp: client messages and reminders written for you, a Ready-to-send queue for one-tap sending (free), templates, and optional automatic sending and a two-way inbox through Meta's paid API;
  - academy: applications, courses and batches, students and fees;
  - team, inventory, website content, settings (booking rules, policies & charges, automations), users and audit log.

Stack: Next.js 16 (App Router, Server Actions), React 19, TypeScript, Tailwind CSS 4, PostgreSQL through `pg` (no ORM), zod, and Playwright for tests.

## Getting started

Requirements: Node 20+, PostgreSQL 14+ (a local Docker container is fine).

```bash
npm install
cp .env.example .env.local        # set DATABASE_URL and the SEED_OWNER_* lines
npm run db:setup                  # applies migrations/ and inserts baseline data and the first owner
npm run dev                       # http://localhost:3000, admin at /admin
```

For a local database:

```bash
docker run -d --name studio-db -p 127.0.0.1:5432:5432 \
  -e POSTGRES_USER=studio -e POSTGRES_PASSWORD=change-me -e POSTGRES_DB=makeupartist postgres:16
docker exec studio-db createdb -U studio makeupartist_test   # used by the test suite
```

`npm run db:seed` only inserts what is missing. That covers:
- studio settings;
- a starter service list;
- portfolio categories;
- FAQs;
- message templates;
- the first owner.

It never creates reviews, statistics or sample clients. After the first login, work through **Admin → Website → Overview**. It lists every placeholder still in use (contact numbers, images) that must be replaced before the site goes live.

Other scripts:

| Command | What it does |
| --- | --- |
| `npm run db:migrate` | Apply new files in `migrations/` (each once, in a transaction). |
| `npm run user:create -- --email a@b.com --name "Name" --role OWNER` | Create a login from the command line (prompts for the password). |
| `npm run user:reset -- --email a@b.com` | Set a new password for a login. |
| `npm run typecheck` / `npm run lint` | TypeScript and ESLint. |
| `npm test` | Every test layer (see below). |

## How it is organised

```
migrations/                 SQL migrations, applied in order and tracked in schema_migrations
scripts/                    migrate, seed and user management (plain Node, no build step)
src/proxy.ts                fast login redirect for /admin, Origin check for API writes
src/lib/                    code shared by server and browser: formatting, availability rules,
                            calendar layout, permission matrix, constants
src/lib/server/             server-only: database pool, auth (sessions, passwords), security
                            (rate limits, audit log), and domain/ — one module per area
src/app/(site)/             public website and the booking flow
src/app/admin/(app)/        admin pages; each area has page.tsx, client components and actions.ts
src/app/api/                public availability, private file downloads
src/app/media/[id]          public images uploaded through the media library
tests/                      unit, integration and end-to-end tests
```

Each admin area follows the same pattern:
- a server component page checks the signed-in user's permission;
- client components call Server Actions in `actions.ts`;
- every action validates its input with zod, checks the permission again on the server, calls the domain module and returns `{ ok, data | error }`.

## Rules the code enforces

- **A request is not a booking.** Website requests create *leads*. Only bookings with status Confirmed, In preparation, In progress, Completed or Rescheduled hold a date. "Awaiting advance" shows on the calendar as a tentative hold but does not block it.
- **No double booking.** Anything that would make a booking hold a date runs in a transaction that first takes a per-date advisory lock (`pg_advisory_xact_lock`). This covers creating a confirmed booking, confirming, rescheduling and blocking time. The transaction then re-checks the following before committing:
  - studio daily capacity;
  - the artist's daily limit;
  - overlapping times, including the travel buffer;
  - blocked time.

  Two people confirming at the same moment cannot both succeed; this is covered by a test.
- **Booked value and cash are separate numbers.** Prices live on bookings and projects; money received lives in `payments`. Refunds are negative entries and voided payments are excluded. Both are summed in SQL views (`v_payment_net`, `v_contracts`). Reports show "booked value" (confirmed work, by event date) and "cash received" (by payment date) side by side and never add them together. For a multi-day project, the project holds the contract value and its sessions are priced at zero.
- **Money** is `NUMERIC(12,2)` in the database and formatted in rupees with Indian digit grouping.
- **Dates** are studio-local calendar dates (`YYYY-MM-DD`). The database session runs in `NEXT_PUBLIC_STUDIO_TIMEZONE`.
- **Policies are the studio's, and fixed at confirmation.** Overtime, early-start, cancellation, reschedule and payment-timing rules are set in Settings → Policies & charges. Money values stay empty until the studio sets them, and the site then says "agreed in your quotation" rather than inventing a figure. When a booking or project is confirmed, the rules in force are copied onto it, so a later change never alters an agreed booking. Calculations are in `src/lib/policies.ts`.
- **WhatsApp is free by default, and only with consent.** Client messages are written to an outbox in the same transaction as the change that causes them. Without the Cloud API (free mode) every message waits in Ready to send, and one tap opens it in the team's own WhatsApp. Reminders are prepared whenever someone opens the admin (at most every 10 minutes), so no scheduler or paid service is needed. With the paid Cloud API connected, messages go out automatically only to clients who agreed, inside WhatsApp's 24-hour window or with a Meta-approved template; everything else still waits for a person. STOP and START replies change consent for that number everywhere.
- **Academy seats are never oversold.** Applying never takes a seat; enrolling does, under a row lock on the batch. Applicants under 18 need a parent or guardian's details and consent (also enforced by the database).
- **Nothing is hard-deleted** that has history. Customers, leads, bookings, projects and expenses are archived (`deleted_at`), and sensitive changes are written to the audit log.

## Roles

| Role | Can |
| --- | --- |
| Owner | Everything, including users, settings, voiding payments and the audit log. |
| Manager | Day-to-day running: leads, bookings, projects, finance, team, inventory, website content. |
| Makeup artist | Their own assignments, the calendar, client notes. No financial data. |
| Assistant | Leads, customers, scheduling, messages. Cannot confirm bookings or see finance. |
| Accountant | Payments, expenses and reports; read-only bookings and customers. |

The matrix is in `src/lib/permissions.ts`. Pages hide what a role can't use, but every server action and route checks the permission again on the server.

## Security notes

- **Passwords and sessions.**
  - Passwords are hashed with scrypt.
  - Session tokens are random, stored hashed, revocable, and sent as httpOnly, SameSite=Lax cookies.
  - Login is rate-limited per IP and per email.
  - Staff can be made to choose a new password on their next login.
- **Requests and input.**
  - Server Actions have Next's built-in Origin check; `src/proxy.ts` adds one for API routes that change data.
  - Every database query is parameterised, and all input is validated with zod on the server.
- **Files.**
  - Uploads are checked by their file signature (not by the extension) and stored in Postgres.
  - Receipts and client photos are served only to signed-in staff.
- **Headers.** The app sends nosniff, frame-options and referrer-policy headers, and marks admin pages `noindex` and `no-store`.

## Tests

`npm test` runs three Playwright projects:

| Layer | Command | Covers |
| --- | --- | --- |
| Unit | `npm run test:unit` | Availability and conflict rules, calendar layout, dates and rupees, the permission matrix. No database. |
| Integration | `npm run test:integration` | Domain code against the test database: enquiry → lead → follow-up → quotation → conversion, confirming, double-booking under concurrency, blocks, reschedule, cancel, advance, refunds, voids, balance, expenses, project profit, finance summary, soft delete, audit log, rate limits, policies and charges, consent and erasure, WhatsApp against a stand-in for Meta's API (webhook signatures, STOP/START, retries, templates, the scheduler), and the academy (seat races, minors, fees). |
| End-to-end | `npm run test:e2e` | A production build on port 3100 against the test database, driven in Chrome. It covers login and roles, every admin page, the booking-to-confirmation workflow, the public booking request, and phone layouts. |

Before each run, the suite rebuilds the test database from the migrations and the seed. It refuses to run unless that database is on localhost and its name ends in `_test`. The end-to-end build goes into `.next-test/`, so it does not interfere with a running `npm run dev`.

## Deploying

- **Server.** Any Node host that can reach PostgreSQL. On each deploy, run `npm run db:migrate`, then `npm run build`, then `npm start`. The build pre-renders the service and portfolio pages from the database, so `DATABASE_URL` must be reachable while building. Edits made in the admin refresh those pages automatically.
- **Seed.** Run `npm run db:seed` once on a new database, and again only when a release adds message templates. Don't run it on every deploy: it refills the portfolio, FAQ and service tables whenever one is empty, which would bring placeholder photos back after the studio removes them.
- **Proxy.** Put the app behind a reverse proxy or a platform that sets `X-Forwarded-For`. Set `TRUSTED_PROXY_HOPS` to the number of proxies in front of the app (default 1), so rate limits see the real visitor address and ignore forged headers. On Netlify, set `CLIENT_IP_HEADER=x-nf-client-connection-ip` instead.
- **Environment.** Set `DATABASE_URL` (with `?sslmode=require` for a hosted database), `NEXT_PUBLIC_SITE_URL` and `NEXT_PUBLIC_STUDIO_TIMEZONE`.
- **Uploads.** Each file is at most 4 MB, sent one per request, because serverless hosts such as Netlify cap a request at about 6 MB. Photos are resized in the browser to 2560 px on the longest side before upload, so camera photos fit easily.
- **Integrations.** WhatsApp Cloud API, SMS and email are optional. Until their variables are set, the integrations page shows them as not connected, and messages open WhatsApp with the text filled in for a person to send.
- **WhatsApp Cloud API (optional, paid per message).** The site works without it. See `.env.example` for each variable.
  1. In Meta's developer dashboard, create an app with the WhatsApp product and add the studio's business number.
  2. Create a System User with a permanent token, and set `WHATSAPP_CLOUD_TOKEN` and `WHATSAPP_PHONE_NUMBER_ID`.
  3. Set `WHATSAPP_APP_SECRET` and `WHATSAPP_VERIFY_TOKEN`. In Meta's webhook setup, use `https://<site>/api/whatsapp/webhook` with the same verify token, and subscribe to `messages`.
  4. Messages outside the 24-hour window need templates approved by Meta. In Admin → Messages → Templates, use "Copy for Meta" to submit a template, then enter its approved name and language there.
  5. Use Settings → Integrations → send a test message.
- **Scheduled messages (optional).** Reminders are prepared whenever the team opens the admin. To also run them when nobody is signed in, which is useful once the API sends automatically, call `/api/cron/messages` every 15 minutes with `Authorization: Bearer <CRON_SECRET>` from any scheduler (a server crontab or an external cron service).

### Netlify and Neon (free plans)

The live database is the Neon project in `.neon`: its `production` branch serves the site, and a `dev` branch (with no expiry) is what `.env.local` points at for local work. `neon connection-string production --pooled` prints the live connection string; never commit it.

1. **Netlify site.** In Netlify, choose Add new project → Import an existing project → GitHub, and pick this repository and the branch to publish. `netlify.toml` supplies the build settings and Node version, and runs the migrations on production deploys.
2. **Environment variables** (Site configuration → Environment variables, available to builds and functions):
   - `DATABASE_URL`: the Neon `production` pooled connection string.
   - `NEXT_PUBLIC_SITE_URL`: the public address, e.g. `https://kumkumpatel.evolw.in`.
   - `NEXT_PUBLIC_STUDIO_TIMEZONE`: `Asia/Kolkata`.
   - `CLIENT_IP_HEADER`: `x-nf-client-connection-ip`.
   - For the Deploy Previews and Branch deploys contexts, give `DATABASE_URL` the `dev` branch's connection string, so test deploys never write to the live database.
3. **Domain.** In Netlify, open Domain management and add the custom domain. At the DNS provider for the parent domain, add a `CNAME` record from the subdomain (for example `kumkumpatel` on `evolw.in`) to the site's `<name>.netlify.app` address. Netlify issues the HTTPS certificate once the record resolves.
4. **First sign-in.** The owner account comes from the seed. Sign in on the live site, change its password under Account straight away, then work through the list below.

### Vercel and Neon

Vercel's free Hobby plan is for non-commercial use only, so host a studio's site on a Pro team.

- **`vercel.json`** runs the site's server code in Singapore (`sin1`), next to the Neon database. Its build command applies migrations on production deploys only, then builds.
- **Project.** Import this repository into the team, and set Settings → Git → Production Branch to the branch you publish.
- **Environment variables.**
  - Production: `DATABASE_URL` (the `production` pooled connection string), `NEXT_PUBLIC_SITE_URL` and `NEXT_PUBLIC_STUDIO_TIMEZONE`.
  - Preview: `DATABASE_URL` from the `dev` branch, so preview deploys never touch the live database.
  - No `CLIENT_IP_HEADER` is needed: Vercel sets `X-Forwarded-For` itself, and the default `TRUSTED_PROXY_HOPS=1` reads it.
- **Domain.** Add the domain under Settings → Domains, then point the DNS record at the target Vercel shows.

## Before going live

- **Rotate the leaked database password.** The old Tiger Cloud credentials were committed to this repository's history, in the old `scripts/set-hero-video.js`. Removing the file does not remove them from git history.
- **Replace placeholders.** Contact numbers and images still need replacing; Admin → Website → Overview lists them all. Some images in `public/assets` came from other creators' accounts and must not be used as this studio's portfolio.
- **Set the studio's policies.** Settings → Policies & charges: legal name, grievance contact, overtime rate and blocks, early-start fee, cancellation tiers, reschedule rules and payment timing. Until a value is set, the site says it is agreed in the quotation.
- **Academy.** Rewrite the default introduction under Academy → Settings, or switch the academy off there until it is ready.
- **Legal review.** Have the privacy policy and terms read by a lawyer.
