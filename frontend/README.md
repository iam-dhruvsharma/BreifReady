# BriefReady frontend

React and Vite workspace for creating and reopening project briefs.

## Local setup

From this directory, run `npm ci`, copy `.env.example` to `.env.local`, and set the Supabase publishable key for the project used by FastAPI. Start FastAPI separately and run `npm run dev`. Sign in with a BriefReady test user.

- `VITE_API_URL` is the FastAPI origin. Set it to the local FastAPI origin for local development; if omitted, the frontend falls back to the compatibility URL in `src/projectApi.js`.
- `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` configure authentication.

## Persistence

After sign-in, FastAPI saves project details, evidence-backed findings, and briefs/checklists in Supabase. Clarification questions and client answers use the existing Supabase table and RLS policy. Reopen saved records from My Briefs after refreshing or signing in on another device. The original request is fixed on an existing record; submitting revised wording creates a new project.

The frontend uses Supabase Auth for the session and sends that access token to FastAPI. No password or signed-in project data is stored in localStorage.

## AI workflows

Analysis, clarification generation and resolution, and brief generation use the authenticated FastAPI project workflow. Provider metadata is displayed so mock engine or fallback responses are not presented as real AI inference. Guest mode remains local-only and clearly identifies its heuristic analysis as non-AI. Generated brief content and checklist items remain editable before the existing save action persists them.
