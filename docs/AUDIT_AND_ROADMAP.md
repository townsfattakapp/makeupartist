# Platform audit & implementation roadmap

Audit date: 2026-12-13 · Branch: `platform-rebuild` (forked from `main` @ 9627457)

## 1. What exists today

| Area | State | Notes |
| --- | --- | --- |
| Stack | Working | Next.js 16.4 App Router, React 19.3, Tailwind v4, TypeScript, `pg`. |
| Public pages | Working (visual) | Home, services (+detail), portfolio (+detail, lightbox, before/after slider), about, contact, enquire, privacy, terms. |
| Enquiry form | Partial | 5-step form posts to `/api/enquiries`. No availability check, no double-booking protection, client-only validation for most fields, reference number is `AL-YYYY-<random 4 digits>` (collisions possible, stale "Aurelia Luxe" prefix). |
| Persistence | **Broken** | Everything except site settings lives in an in-memory array (`InMemoryStore`) even when `DATABASE_URL` is set. Data is lost on restart and is not shared between serverless instances. The SQL migration seeds "Aurelia Luxe" data that the UI never reads. |
| Auth | **Insecure** | Credentials hardcoded in `src/lib/auth.ts`; passwords "hashed" with HMAC-SHA256 keyed by the app secret (not a password KDF); non-constant-time signature comparison; stateless 7-day token with no revocation; no rate limiting; default fallback secret in source. |
| Authorisation | Partial | API routes check "logged in"; only settings checks role. Two roles (OWNER/EDITOR). |
| Admin CMS | Partial | Dashboard (counts only), enquiry list with status + notes, portfolio manager, services editor, Instagram curation, settings. All writes go to memory only. Media library has **no upload** (non-functional UI). |
| Booking / calendar / CRM / customers / projects / finance / team / inventory / messaging / reports | Missing | — |
| SEO | Partial | Metadata present; no sitemap, robots, or structured data. |
| Tests | Missing | `scripts/test-routes.js` only checks HTTP status codes. |

## 2. Risks found

1. **Leaked production secret.** `scripts/set-hero-video.js` contains a Tiger Cloud connection string with the `tsdbadmin` password, committed to a public repository. Rotate the password; the script is rewritten to read `DATABASE_URL`.
2. **Fabricated content presented as real.** Testimonials, "12+ years", awards-style claims, named product brands in the vanity kit, and sample enquiries are invented. The brief forbids fake reviews, awards and statistics.
3. **Third-party media.** Several files in `public/assets` are named after other creators' Instagram accounts (`DulhanTrendz_…`, `lyrasalon_…`, `satyamjewellers_…`, `thecoloristmakeupacademy_…`, `whatknotin_…`). A makeup artist's portfolio must be their own work; these must be replaced before launch.
4. Data loss on every deploy/restart (see Persistence).

## 3. Architecture decisions

- **PostgreSQL is the single source of truth.** The in-memory fallback is removed for all business data. Local development uses a Docker Postgres; production uses the existing Tiger Cloud (PostgreSQL-compatible). SSL is driven by `sslmode` in the URL instead of being forced.
- **Versioned migrations** (`migrations/NNN_*.sql`) tracked in `schema_migrations`. `001_init.sql` is kept as-is so existing databases upgrade in place; later migrations extend it. The legacy `enquiries` rows are copied into `leads`.
- **Money** is `NUMERIC(12,2)` and aggregated in SQL. Contract value (quotes) and cash (payments) are separate tables and never summed together.
- **Single model for scheduled work.** A *booking* is one dated appointment for a customer. A *project* groups several bookings (e.g. Mehendi → Haldi → Bridal → Reception). For bookings inside a project the project's agreed amount is the contract value, so nothing is double-counted.
- **Leads vs bookings.** Website submissions create a *lead* (status `NEW`). A lead converts into a customer + booking/project without re-typing. Only `CONFIRMED`, `IN_PREPARATION`, `IN_PROGRESS` (and `COMPLETED`) bookings consume capacity. `AWAITING_ADVANCE` shows as a tentative hold.
- **Double-booking protection.** Confirmation runs in a transaction holding a per-date advisory lock, re-checks studio daily capacity, artist overlaps (with travel buffer) and blocked dates, then commits.
- **Auth.** Users in the database; scrypt password hashes; random session tokens stored hashed in `sessions` (revocable); httpOnly SameSite=Lax cookies; Origin check on mutating routes (Server Actions have this built in); DB-backed rate limits on login and public forms; audit log of sensitive actions.
- **Roles.** OWNER, MANAGER, ARTIST, ASSISTANT, ACCOUNTANT with an explicit permission matrix checked in every server action and route.
- **Files.** Uploaded images and receipts are stored in Postgres (`files` table, size/type-checked by magic bytes). Private files (receipts, client reference photos) are only served to signed-in staff.
- **Messaging.** WhatsApp click-to-chat links with editable templates work today. Provider APIs (WhatsApp Cloud API, SMS, email) are configured via environment variables and shown as "not connected" until configured.
- **Testing.** Playwright Test for unit (pure business logic), API and browser end-to-end flows against a separate test database.

## 4. Roadmap

1. Foundations: DB layer, migrations, seed, auth/RBAC, audit log, design tokens, admin shell + component kit.
2. Public website redesign + booking flow with live availability.
3. Bookings, calendar & availability.
4. CRM (leads, follow-ups, duplicate detection, conversion) and customers.
5. Projects & multi-session weddings.
6. Finance: payments, refunds, receipts, expenses, P&L.
7. Team & staff, inventory.
8. Messaging templates & integration settings; in-app notifications.
9. Reports & dashboard analytics with CSV export.
10. Security hardening, SEO (sitemap/robots/JSON-LD), automated tests, production checklist.
