# Video Speed Reader (ai-video-reader)

Upload your video, get a clean transcript in three minutes.

A **Next.js 16 (App Router)** app with **Supabase** email/password auth (cookie sessions via
`@supabase/ssr`), deployed on Vercel.

## Routes

| Path      | Page                                  |
| --------- | ------------------------------------- |
| `/`       | Landing page                          |
| `/auth`   | Sign in                               |
| `/signup` | Sign up                               |
| `/app`    | Dashboard (signed-in users only)      |
| `/upload` | Submit a video + list/download transcripts (signed-in) |

Routes live in `app/`; shared page bodies live in `src/views/`.

## Development

```sh
npm install
npm run dev      # http://localhost:3000
```

## Build

```sh
npm run build
npm start
```

## Deploying to Vercel

Import the repo in Vercel. `vercel.json` pins the Next.js framework preset.

Backend: your own Supabase project (`ktnycqogkstujhmvutpa`). Required environment variables
(in `.env` locally; **add them manually in Vercel → Project → Settings → Environment Variables**):

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`

Add your Vercel domain to Supabase → Authentication → URL Configuration (Site URL / redirect
URLs) so sign-up confirmation links point back to the deployed app.
