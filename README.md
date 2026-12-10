# One of Us Is an AI

A phone-first party game for Supabase Builder Day. Host a room, share its QR code or link, and invite 1–19 friends. Everyone answers the same silly prompt. One OpenAI-generated answer joins the pile. Debate out loud and lock in a private vote. When everyone has voted, the host reveals the tally. The humans win if the AI answer has the most votes outright. Ties go to the AI.

[Play the game](https://one-of-us-is-an-ai.vercel.app)

## How it works

Supabase anonymous Auth identifies each browser session. Postgres stores room membership, aliases, answers and votes. Only a room revision counter is published over Supabase Realtime. Each revision triggers a membership-checked snapshot. Before reveal, the snapshot omits vote totals, authors and AI identity. Random answer UUIDs determine a stable shuffled order for everyone.

A Vercel server function authenticates the host, claims a time-limited database lease, calls the OpenAI Responses API and commits the answer. A unique constraint permits exactly one stored AI answer per room, including after retries. If the provider responds and the server crashes before saving, a retry can incur another generation.

## Run your own copy

1. Create a dedicated Supabase project, enable anonymous sign-ins, and run the SQL in `supabase/migrations/001_round.sql` once.
2. Install dependencies with `npm ci`. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` to the project URL and publishable key. Set `SUPABASE_SERVICE_ROLE_KEY` and `OPENAI_API_KEY` only in the server environment. Local values belong in the git-ignored `.env.local`.
3. Use Vercel's Vite preset to deploy the web app and the included `api/generate.js` function. For local development with server functions, use `vercel dev`.
4. Run `npm test` for the database integration test and `npm run build` for the web build.

## Prompt packs (Stripe sandbox)

Open **Shop** on the home screen or **Prompt packs** in a lobby. Singapore, Coder and Office Edition each contain 25 prompts. A one-time S$2.99 sandbox purchase unlocks a pack for future rooms. The host selects a pack for the entire room. Classic includes 40 free prompts, bringing the playable catalog to 115. Apply migrations in order through `004_catalog.sql`. A private restore code under the pack list carries the buyer’s library to another browser. Save it before clearing site data.

Run `supabase/migrations/002_packs.sql` after the base migration. Configure a dedicated sandbox `STRIPE_GAME_TEST_KEY` in the server environment. The server verifies the Stripe Checkout Session’s payment status, currency, amount, pack and buyer reference before granting access. Opening the shop reconciles pending purchases even if the buyer closed Checkout before redirect. The route rejects live keys.

## Optional player accounts

The Account button creates a username/password login on Supabase Auth. A guest can register inside a room and keep the same player ID. Accounts use internal username identifiers and do not collect email. Store the password in a password manager. Email reset is unavailable.

Purchases made while signed in follow the account across devices. Registration and sign-in also check this browser for guest purchases. A saved guest restore code can be imported from My account. Run `supabase/migrations/003_accounts.sql` after the pack migration.
