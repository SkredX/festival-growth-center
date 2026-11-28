# FESTIVAL OS — Growth Command Centre

A growth-management web app for a festival marketing team (RISA Labs Growth APM assignment, **Challenge A — Attendee Growth**; example strategy: IIT Delhi / Delhi-NCR students).
North-star metric: **unique verified external attendees**.

> **Status honesty.** Built and verified locally: type-check, ESLint, production build, automated analytics & AI failover tests, parser/validator smoke test on a throwaway synthetic workbook, and unconfigured-server behaviour. **Not verified here** (no credentials/network in the build environment): live Supabase (migrations, RLS, auth, RPCs), live Gemini/OpenRouter calls, and the real `Attendee Dataset.xlsx` (it was not in the workspace). See [Known limitations](#known-limitations).

## 1. Problem and objectives
Answer five questions: how are campaigns performing; where are we losing potential attendees; which campaigns deserve more money; what should we do next; can an insight become a task or decision.

## 2. Stack
Next.js 15 (App Router) · React 19 · TypeScript · Tailwind · Recharts · Lucide · Supabase (Postgres, Auth, SSR) · Zod · Vercel AI SDK 5 (OpenRouter primary, Gemini fallback) · Vitest.

## 3. Architecture
```
Browser ──> Next.js (RSC pages, server actions, route handlers) ──> Supabase (user-scoped, RLS)
                         │
                         ├─ src/lib/analytics/engine.ts   <- the ONLY place metrics are computed
                         ├─ dashboard, campaigns, audience pages call it
                         └─ AI tools call the same functions; LLM never computes or queries SQL
```
* Historical workbook rows live in `source_*` tables (verbatim JSONB, read-only for app users). Application data (campaigns, tasks, targets, settings, activity log, chat) lives in separate tables.
* The web app never uses the service-role key. Only `scripts/import-data.ts` does, from your machine.
* Mutations that touch several rows (campaign/task update + activity log) run as Postgres functions → one transaction.

## 4. Folder structure
```
data/source/        Attendee Dataset.xlsx (local only; git-ignored)
data/processed/     CSVs produced by npm run data:parse (commit if you wish; see §9)
docs/               data_dictionary.md, data_quality_report.md (generated)
scripts/            parse-workbook.ts, validate-data.ts, import-data.ts
supabase/           migrations/0001..0003, seed.sql, config.toml
src/app/            (auth)/login, (dashboard)/{overview,campaigns,audience,execution,analyst,settings}, api/{chat,actions/confirm}
src/lib/analytics/  engine.ts (metrics), normalize.ts (column mapping logic)
src/lib/ai/         provider.ts, tools.ts, prompt.ts, ratelimit.ts
src/config/columns.ts   workbook column aliases  <-- review this first
tests/              engine tests + synthetic fixture
```

## 5. Features
Overview (10 KPIs, funnel, 6 charts, filters, alerts) · Campaigns (list, detail, create/edit, owner/budget/target changes, pause/resume/archive, compare, activity history) · Audience (people mix, status, sources, segments, engagement, searchable records without email/phone) · Execution (Kanban + list, filters, comments, activity, archive/delete) · AI Growth Analyst · Settings (event, reporting window, thresholds, effective-dated targets, AI provider, team, import status) · Supabase email/password auth.

## 6. Data and provenance
Source labels: `historical_actual`, `planning_assumption`, `user_created`, `simulated_scenario`. Campaign tables, badges and AI answers show them. Only `historical_actual` campaigns can show performance; others display "no actuals". **No data is invented**: with no workbook imported, historical metrics are zero and a banner says so.

### Workbook processing
1. Put the file at `data/source/Attendee Dataset.xlsx` (never modified).
2. `npm run data:parse` → `data/processed/*.csv` (+ `read_me.csv`, `field_guide.csv`, `docs/data_dictionary.md`). Headers become snake_case; the header row is the first row with ≥2 filled cells.
3. `npm run data:validate` → `docs/data_quality_report.md` (missing/duplicate ids, invalid dates, orphaned campaign/person/registration references, inconsistent histories, invalid check-ins, negatives, missing attribution).
4. `npm run data:import` → idempotent upsert on `(row_number)`; re-running never duplicates. Also seeds app campaigns from `source_campaigns` and target versions from `source_targets` where columns are recognisable.

> **Column mapping is an assumption.** The workbook was not available, so `src/config/columns.ts` lists likely header aliases (e.g. `person_id`, `person_type`, `registration_id`, `effective_at`, `result`, `verification`). Compare it with the workbook's **Field guide** and edit aliases before importing. Likewise the ledger rule for *draft quotes* and *duplicate import copies* is a text/flag heuristic in `normalize.ts → toMarketing`; adjust it to the workbook's actual convention. Nothing else needs to change.

## 7. Metric definitions (all in `engine.ts`)
| Metric | Definition |
|---|---|
| Identified external people | distinct `person_id` with `person_type = external` (restricted to registrants/engaged people when a campaign filter is active) |
| Current registration status | latest `effective_at` event per `registration_id` ≤ reporting timestamp (ties → later source row). Events are **never summed** |
| Registrations | unique external `registration_id` created within the window |
| Completed registrations | registrations that reached confirmed / waitlisted / cancelled by the reporting date |
| Confirmed | latest status = confirmed |
| Verified attendee | distinct external `person_id` with `result = admitted` **and** `verification = verified`; exact repeated records dropped by event id; multiple entries ≠ multiple attendees |
| Attendance conversion | verified people who hold a confirmed registration ÷ distinct confirmed registrants |
| Registration conversion | completed ÷ registration records |
| Spend | Σ net ledger amounts (credits/negatives netted), excluding draft quotes and duplicate import copies; rows with no/unknown campaign are kept as *unattributed* (in total spend and overall cost per attendee, excluded from campaign CAC) |
| CAC (campaign) | campaign net spend ÷ campaign verified attendees (blank when none). Attendees are attributed first-touch (earliest registration's campaign) |
| Cost per verified attendee | total net spend ÷ verified attendees |
| Budget utilisation / remaining | spend ÷ budget; (festival limit or Σ non-archived campaign budgets) − spend |
| Target achievement | verified ÷ the festival-wide `verified_attendees` target **effective at the reporting date** |

**Funnel.** Impressions → Clicks → Landing sessions are anonymous *events*; Identified people are *people*; Registration starts are *events*; Completed/Confirmed are *registrations*; Verified are *people*. Ratios between different units are labelled "indicative", and the "largest drop-off" only considers comparable transitions. Daily reported reach is **not** summed; unique reach is reported as not establishable.

**Forecasting.** Registration run-rate projection (last-7-day average × days ahead), refused below 14 days of data, labelled an estimate with assumptions. Budget what-ifs are `simulated_scenario` and assume constant marginal CAC (and need ≥10 verified attendees).

**Alerts** fire only from real data/thresholds: budget ≥ threshold, CAC above ceiling or above N× overall cost per attendee, attendance conversion below minimum (if set), very low registrations vs median (≥3 campaigns), registration pace down ≥30% week-on-week (≥14 days), overdue tasks.

## 8. AI Growth Analyst
* Server-side only; `/api/chat` requires auth and is rate limited (`AI_RATE_LIMIT_PER_MIN`, in-memory per instance).
* Primary provider: **OpenRouter** (`https://openrouter.ai/api/v1/chat/completions`, default `OPENROUTER_MODEL=anthropic/claude-sonnet-4.6`, key `OPENROUTER_API_KEY`).
* Automatic fallback provider: **Google Gemini** (`@google/genai` Interactions API, default `GEMINI_MODEL=gemini-4-hydrogen`, key `GEMINI_API_KEY`). If OpenRouter fails due to timeout, rate limit, server error, outage, or provider-side auth/config failure, `/api/chat` automatically retries the same request on Gemini while preserving conversation history and tool access.
* The UI displays the active provider indicator (`OpenRouter — Primary (anthropic/claude-sonnet-4.6)`, `Gemini — Fallback (gemini-4-hydrogen)`, or `AI service unavailable`).
* Tools (Zod-validated, aggregate-only, no PII, no SQL): `get_overview_metrics`, `get_campaign_performance`, `compare_campaigns`, `get_funnel_metrics`, `get_budget_status` (with optional what-if), `get_attendance_trend`, `get_registration_status`, `get_task_status`, `get_campaign_details`, `create_task`, `update_campaign`.
* **Confirmation workflow.** `create_task` and `update_campaign` have no write path: they return a *proposal* (task card, or before/after table). The UI shows **Confirm / Dismiss**; only Confirm calls `POST /api/actions/confirm`, which re-validates with Zod, runs the transactional RPC under the user's RLS session and logs the actor. The task then appears in Execution.
* The system prompt requires: numbers only from tools, period + provenance stated, Observed → Calculated → Interpretation → Assumptions → Proposed action, uncertainty and sample-size flags, and honesty about unsupported questions (e.g. unique reach).
* Conversation context is kept by the client history, so "its budget" resolves against earlier turns. Message text (not tool payloads) is stored in `chat_sessions/chat_messages`, private per user via RLS.

## 9. Security
Secrets only in env vars; `SUPABASE_SERVICE_ROLE_KEY` never reaches browser or the web app; RLS on every table; source tables read-only for users; inputs validated with Zod on the server; API routes authenticated; no PII to the LLM; email/phone never selected by the audience view; middleware protects all routes; no hidden admin backdoor (accounts are created in Supabase; open sign-up is off unless `NEXT_PUBLIC_ALLOW_SIGNUP=true`).
Git: `.env*` and `data/source/*.xlsx` are ignored. Processed CSVs are **not** ignored — commit them only if they contain just the assignment's supplied synthetic data; otherwise add `data/processed/` to `.gitignore`.

## 10. Local setup
```bash
npm install
cp .env.example .env.local            # fill values
# Option A: hosted Supabase project (below)    Option B: local stack -> npx supabase start  (needs Docker)
npm run data:parse && npm run data:validate && npm run data:import
npm run dev                            # http://localhost:3000
```
Create a user: Supabase Dashboard → Authentication → Users → Add user (tick auto-confirm), then sign in.

## 11. Supabase
1. Create a project. Copy **Project URL**, **anon/publishable key**, **service_role key** (Settings → API).
2. Run migrations in order from `supabase/migrations/` (SQL Editor, or `npx supabase link --project-ref <ref> && npx supabase db push`). Optionally run `supabase/seed.sql`.
3. Authentication → Providers: enable Email. Disable "Allow new users to sign up" for production.
4. Import data with `npm run data:import` (uses `.env.local`).

## 12. Environment variables
| Variable | Where | Notes |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | local + Vercel | safe for browser |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | local + Vercel | anon/publishable key |
| `SUPABASE_SERVICE_ROLE_KEY` | **local only** (import script) | never add to Vercel unless you run imports there |
| `OPENROUTER_API_KEY` | local + Vercel (server) | OpenRouter primary — https://openrouter.ai/keys |
| `OPENROUTER_MODEL` | local + Vercel | default `anthropic/claude-sonnet-4.6` |
| `OPENROUTER_MAX_TOKENS` | local + Vercel | default `4096` (prevents 65536-token credit reservation / HTTP 402) |
| `OPENROUTER_SITE_URL` | local + Vercel (optional) | attribution `HTTP-Referer` header (production site URL) |
| `OPENROUTER_SITE_NAME` | local + Vercel (optional) | attribution `X-OpenRouter-Title` header (default `Festival OS`) |
| `GEMINI_API_KEY` | local + Vercel (server) | Gemini fallback — https://aistudio.google.com/apikey |
| `GEMINI_MODEL` | local + Vercel | default `gemini-4-hydrogen` |
| `AI_PROVIDER` | local + Vercel | `openrouter` (default, with Gemini fallback) or `gemini` |
| `NEXT_PUBLIC_ALLOW_SIGNUP` | local + Vercel | `false` recommended |
| `AI_RATE_LIMIT_PER_MIN` | optional | default 12 |

## 13. Deploy (Vercel)
Push to GitHub → Vercel → Import → Framework **Next.js**, root directory = repo root (the folder with `package.json`), default build (`next build`) → add the env vars above → Deploy. No local files are needed at runtime; all state is in Supabase.

## 14. Testing
`npm test` (Vitest, 18 tests): latest-status-as-of, tie-breaking, duplicate/repeat check-ins, admitted+verified rule, internal exclusion, effective-dated targets, credits netting, draft-quote exclusion, unattributed spend, planning assumptions have no actuals, campaign filter, alert thresholds, what-if labelling, forecast refusal, normalisers. Also: `npm run typecheck`, `npm run lint`, `npm run build`.
Manual acceptance checklist for the AI (needs keys + data): highest CAC; most verified attendees; largest drop-off; remaining budget; budget-reduction what-if; compare two campaigns; create-task confirmation; "its budget" follow-up; unique reach (must refuse); unsupported question (must say it cannot answer).

## Known limitations
* Real workbook not available at build time → column aliases and ledger-exclusion heuristic are unverified against it.
* Live Supabase, auth, RLS, RPCs and AI providers were not exercised (no credentials); SQL has been written but not executed.
* Engine loads source rows into memory per request (fine for assignment-scale data; move to SQL views/RPC for large data).
* Rate limiter is per server instance. RLS grants any authenticated user shared read/write on growth data (no roles yet). `xlsx` 0.18.5 is used only for the trusted local workbook.
* Kanban uses move buttons, not drag-and-drop. Notifications are the alert count linking to Overview alerts.
* Funnel cross-unit ratios are indicative, by design.

## Future improvements
Role-based RLS, SQL views for heavy aggregation, Supabase Storage uploads, drag-and-drop board, stored chat history UI, per-campaign effective-dated budgets, multi-touch attribution.
