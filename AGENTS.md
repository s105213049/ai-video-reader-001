> [!IMPORTANT]
> Avoid rewriting published git history (force pushing, or rebasing/amending/squashing
> commits that are already pushed). Keep `main` in a working state.

## Project rules

- The app is a Next.js 16 App Router app deployed on Vercel (`vercel.json` pins the `nextjs` preset and the `.next` output directory, overriding the old Vite dashboard settings). Routes live in `app/` (`/`, `/auth`, `/signup`, `/app`, `/upload`); shared page bodies live in `src/views/`, components in `src/components/`. Keep `/auth` and `/signup` as the sign-in/sign-up paths — Supabase redirect URLs point at them.
- Backend is the project's own Supabase project (`ktnycqogkstujhmvutpa`), reached through `@supabase/ssr` so the session lives in cookies: `src/lib/supabase/client.ts` (Client Components) and `src/lib/supabase/server.ts` (Server Components / route handlers — `await cookies()`). `middleware.ts` refreshes the session on every request. Read `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` from `process.env` — never hardcode URLs or keys.
- `src/lib/supabase/admin.ts` (`SUPABASE_SECRET_KEY`, bypasses RLS) is for route handlers only, after `getUser()` succeeds — always re-apply `.eq("user_id", user.id)` on reads. Job video URLs must be http(s) (validated in `POST /api/jobs` and again in the worker).
- Auth is Supabase email/password only; signed-in pages check `supabase.auth.getUser()` on the server and `redirect("/auth")` when there is no user.
- Only browser-safe keys (the `sb_publishable_*` key) may appear in client code, `NEXT_PUBLIC_*` vars or `.env`. Server-only secrets (e.g. `SUPABASE_SECRET_KEY`) go in Vercel env vars without the `NEXT_PUBLIC_` prefix; the EC2 worker reads its secrets from AWS Secrets Manager under the `ai-video-reader/` prefix. Never commit a secret/service-role key.
- `worker/` is the Python Whisper worker that runs on the `m1-worker` EC2 (us-east-1), not on Vercel: `distributor.py` (systemd `m1-distributor.service`) polls Supabase every 10 s, atomically claims `pending` jobs and spawns `worker.py` per job. Secrets come from AWS Secrets Manager `ai-video-reader/*` via the instance role — never put keys in files on the EC2. Deploy = push, then `git pull` + `pip install` + `systemctl restart` on the EC2 via SSM (no SSH). Logs: `/var/log/m1-distributor.log`.
- Database schema changes go in as migrations under `supabase/migrations/` (commit the .sql even when applied via MCP).
- All colors, gradients and shadows are tokens/utilities in `app/globals.css`; components use semantic classes and Button variants (`hero`, `glass`) — keeps the theme consistent.
- `next.config.mjs` skips type-checking during `next build` on purpose (Next.js 16 does not lint during build); fix type errors in the editor, they don't block deploys.
