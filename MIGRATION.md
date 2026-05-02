# Migrating CourseAI off Replit

This document is the **migration playbook** for moving CourseAI from
Replit to a production hosting stack. It is intentionally written so a
non-original-author can follow it on migration day without needing to
ask the original team.

> **Status:** *Not yet executed.* This is preparation only. The actual
> migration is deferred until closer to public launch.

---

## 1. Recommended target stack

| Concern        | Today (Replit)                          | Recommended target                    | Notes / alternatives                                  |
|----------------|------------------------------------------|---------------------------------------|-------------------------------------------------------|
| Web frontend   | `course-builder` artifact                | **Vercel**                            | Netlify or Cloudflare Pages also fine.                |
| API server     | `api-server` artifact                    | **Railway**                           | Render or Fly.io are good substitutes.                |
| SCORM converter| `scorm-converter` artifact               | **Railway** (same project as API)     | Needs LibreOffice in the runtime image — see §6.      |
| Postgres       | Replit Postgres                          | **Neon**                              | Supabase Postgres or RDS work too.                    |
| Object storage | Replit Object Storage (GCS sidecar)      | **Cloudflare R2**                     | Supabase Storage / S3 also fine.                      |
| Auth           | Clerk via Replit setup                   | **Standard Clerk**                    | No vendor change — just drop the Replit setup hook.   |
| Billing        | Stripe via Replit Connector              | **Standard Stripe**                   | No vendor change — just read the secret directly.     |
| Email          | Resend                                   | **Resend** (unchanged)                | Postmark or SES also fine.                            |
| AI providers   | Anthropic + OpenAI via Replit Integrations | **Anthropic + OpenAI direct**       | Same vendors, raw API keys.                           |
| DNS / TLS      | `*.replit.app`                            | **Cloudflare DNS** + provider TLS     | Or Route 53.                                          |

The full per-variable breakdown is in `.env.example`.

---

## 2. Pre-flight checklist

Do all of the following **before** touching production:

- [ ] **GitHub sync.** Connect the Replit project to a GitHub repo via
      Replit Tools → Git. Push all branches.
- [ ] **Branch layout.** Create `main` (production), `staging` (pre-prod),
      and `dev` (default working branch) branches in GitHub.
- [ ] **Secret inventory.** Walk `.env.example` top to bottom and confirm
      you have a real value (or a plan to generate one) for every entry
      not flagged "Replit-only".
- [ ] **Backup.** Take a `pg_dump` of the Replit Postgres database and
      store the dump securely.
- [ ] **Inventory uploads.** List every object in the Replit object
      storage buckets — you'll need this for §4.
- [ ] **Stripe staging.** Create a separate Stripe restricted key in
      test-mode for staging, and a live-mode key for prod.
- [ ] **Domain ready.** Have the production domain (e.g. `app.courseai.com`)
      and a staging subdomain (`staging.courseai.com`) registered and
      pointed at Cloudflare DNS so you can flip records during cutover.

---

## 3. Push to GitHub  *(~30 min)*

1. In Replit: Tools → Git → Connect to GitHub → push.
2. Locally: `git clone` the repo and run `pnpm install` to confirm the
   monorepo builds outside Replit.
3. **Smoke test:** `pnpm -r typecheck` passes locally.
4. **Rollback:** none needed — read-only step.

---

## 4. Provision Postgres on Neon and migrate the schema  *(~45 min)*

1. Create a Neon project; copy the pooled connection string.
2. Set `DATABASE_URL` to the Neon string in your local `.env`.
3. Apply the schema: `pnpm --filter db push`
4. Apply ad-hoc data migrations: `pnpm --filter db migrate`
   (this runs `lib/db/migrations/run.mjs` against Neon).
5. Restore data from the `pg_dump` taken in §2 with `pg_restore`.
6. **Smoke test:** `psql $DATABASE_URL -c "SELECT COUNT(*) FROM users"`
   matches the Replit row count.
7. **Rollback:** keep the Replit DB untouched until cutover (§9). If
   Neon misbehaves, point `DATABASE_URL` back at Replit.

---

## 5. Move object storage to R2 (or Supabase Storage)  *(~1 h)*

1. Create an R2 bucket (`courseai-prod`) and an API token with read+write.
2. Mirror the Replit object store into R2 using `rclone` or the AWS CLI
   (R2 is S3-compatible).
3. **Replace the storage client.** Today `artifacts/api-server/src/lib/objectStorage.ts`
   talks to the GCS sidecar via the Replit-only sidecar URL
   (`http://127.0.0.1:1106`). Swap that out for the AWS S3 SDK pointed at
   the R2 endpoint. **This is the biggest code change in the migration —
   block out a half day for it.** See §10 for the file list.
4. Set `PUBLIC_OBJECT_SEARCH_PATHS` and `PRIVATE_OBJECT_DIR` to the new
   bucket prefixes (e.g. `/courseai-prod/public`, `/courseai-prod/.private`).
5. **Smoke test:** upload a course image, confirm it appears in R2 and
   serves correctly via `GET /api/images/:id`.
6. **Rollback:** revert `objectStorage.ts` and the env vars to point at
   the Replit sidecar — the data is still there.

---

## 6. Standard Clerk  *(~20 min)*

1. The Clerk **instance is already standard Clerk** under the hood — the
   only Replit-specific glue is whatever provisioning hook ran during
   setup. There is nothing to migrate on the Clerk side.
2. Set `CLERK_SECRET_KEY` and `VITE_CLERK_PUBLISHABLE_KEY` in the new
   hosts (Railway for api-server, Vercel for course-builder).
3. In the Clerk Dashboard, add the new production domain
   (`app.courseai.com`) to the allowed origins and update redirect URLs
   to drop the `*.replit.app` entries.
4. **Smoke test:** sign in with the OWNER_EMAIL account on the staging
   deploy; confirm `is_admin` survives.
5. **Rollback:** flip the Vercel/Railway env vars back to point at the
   old Replit URL — the Clerk instance is unchanged.

---

## 7. Standard Stripe  *(~30 min)*

1. Generate a fresh Stripe secret key in the Stripe Dashboard → Developers
   → API keys. Store as `STRIPE_SECRET_KEY` in Railway.
2. **Replace the credential lookup.** Today both
   `artifacts/api-server/src/lib/stripeClient.ts` and
   `scripts/src/stripeClient.ts` fetch the key from the Replit connector
   API. Replace those with `process.env.STRIPE_SECRET_KEY`. See §10.
3. Create a new webhook endpoint in Stripe pointed at
   `https://api.courseai.com/api/webhooks/stripe`; copy the signing
   secret into `STRIPE_WEBHOOK_SECRET`.
4. **Smoke test:** start a Pro checkout in staging; verify the user's
   `plan` flips to `pro` after the `customer.subscription.created`
   webhook fires.
5. **Rollback:** revert `stripeClient.ts` and disable the new webhook —
   the connector path still works on Replit.

---

## 8. Deploy api-server to Railway  *(~45 min)*

1. New Railway service from the GitHub repo. Build command:
   `pnpm install --frozen-lockfile && pnpm --filter @workspace/api-server run build`
   Start command: `pnpm --filter @workspace/api-server start`.
2. Set every server-side env var from `.env.example` (everything not
   prefixed `VITE_` and not flagged "Replit-only").
3. Wire `pnpm --filter db push && pnpm --filter db migrate` as a Railway
   pre-deploy step (mirrors `scripts/post-merge.sh`).
4. **Smoke test:** `curl https://api.courseai.com/health` returns 200.
5. **Rollback:** the Replit api-server keeps running until DNS cutover.

---

## 9. Deploy course-builder to Vercel  *(~30 min)*

1. New Vercel project rooted at `artifacts/course-builder` with build
   command `pnpm --filter @workspace/course-builder build` and output
   `artifacts/course-builder/dist/public`.
2. Set `VITE_CLERK_PUBLISHABLE_KEY` (and `VITE_CLERK_PROXY_URL` if used).
3. Add an Edge or Serverless rewrite that proxies `/api/*` to the
   Railway api-server URL. Without this, the SPA's relative API calls
   will 404.
4. **Smoke test:** load `https://staging.courseai.com`, sign in, generate
   a course end-to-end.
5. **Rollback:** Vercel → previous deployment → Promote.

---

## 10. DNS cutover  *(~15 min + DNS TTL)*

1. Lower the existing DNS TTLs to 60 s **a day before** cutover.
2. In Cloudflare, point `app.courseai.com` (or apex) at Vercel and
   `api.courseai.com` at Railway.
3. **Smoke test:** end-to-end signup → course generation → SCORM export.
4. **Rollback:** flip the DNS records back to the Replit hostnames; both
   stacks were left running in parallel up to this step.

---

## 11. TODO before migration day — **deferred provider abstraction**

The cleanest version of this migration would hide each provider behind
an interface (`BillingProvider`, `StorageProvider`, `AuthProvider`,
`AiProvider`) so swapping vendors is a one-file change. **That refactor
is intentionally NOT done yet** — we'd rather wait until we know the
actual targets, so we don't over-design the abstraction.

When migration day approaches, build those interfaces first. The files
that will need to change:

- `artifacts/api-server/src/lib/billing.ts` — consumes Stripe schema +
  the local `users.plan` column. Should become `BillingProvider`-driven.
- `artifacts/api-server/src/lib/stripeClient.ts` — Replit-connector
  credential lookup lives here. Replace with direct env-var reads or
  inject a `StripeCredentialSource`.
- `artifacts/api-server/src/lib/objectStorage.ts` — GCS sidecar client.
  Replace with a `StorageProvider` interface implemented by an R2/S3 or
  Supabase client.
- `artifacts/api-server/src/lib/auth.ts` — Clerk-specific session
  resolution. Hide behind `AuthProvider` if multi-tenant or self-host
  matters; otherwise leave Clerk-direct.
- `artifacts/api-server/src/lib/webhookHandlers.ts` — Stripe webhook
  parsing + plan flip logic.
- `artifacts/api-server/src/routes/billing/index.ts` — checkout / portal
  endpoints; tied directly to the Stripe SDK.
- `artifacts/api-server/src/routes/uploads.ts` *(or wherever signed-URL
  issuance lives)* — currently calls `objectStorageClient` directly.
- `artifacts/api-server/src/routes/images.ts` — uses
  `AI_INTEGRATIONS_OPENAI_BASE_URL` / `AI_INTEGRATIONS_OPENAI_API_KEY`
  to talk to OpenAI through the Replit proxy. Swap to direct
  `OPENAI_API_KEY` and the public OpenAI endpoint.
- `scripts/src/stripeClient.ts` — same connector lookup as above; lives
  in the scripts package so seed scripts can talk to Stripe.

When that refactor lands, this document should shrink: §5/§7 collapse to
"set the new provider env vars and redeploy".

---

## Appendix — useful commands during migration

```bash
# Backup the Replit DB
pg_dump "$REPLIT_DATABASE_URL" > backup.sql

# Restore into Neon
psql "$NEON_DATABASE_URL" < backup.sql

# Apply schema + ad-hoc migrations against any target
DATABASE_URL=$TARGET pnpm --filter db push
DATABASE_URL=$TARGET pnpm --filter db migrate

# Mirror a Replit object bucket into R2 with rclone
rclone sync replit:replit-objstore-xxxx r2:courseai-prod --progress
```
