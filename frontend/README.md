# BriefReady frontend

React and Vite workspace for creating and reopening project briefs.

## Local setup

From this directory, run `npm ci`, copy `.env.example` to `.env.local`, and set the Supabase publishable key for the project used by FastAPI. Start FastAPI separately and run `npm run dev`. Sign in with a BriefReady test user.

- `VITE_API_URL` is the FastAPI origin. Defaults to `http://127.0.0.1:8765`.
- `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` configure authentication.
- `VITE_ANALYSIS_API_URL` is optional. Leave it blank until the model team supplies the analysis endpoint.

## Persistence

After sign-in, FastAPI saves the project title and original request, evidence-backed findings, editable brief HTML, checklist, clarification questions, and client answers in Supabase. Reopen saved records from My Briefs after refreshing or signing in on another device. The original request is fixed on an existing record; submitting revised wording creates a new project.

The frontend uses Supabase Auth for the session and sends that access token to the Render API. No password or project data is stored in localStorage for signed-in workspaces.

## Optional analysis endpoint

The analysis endpoint receives `{ projectName, clientName, message }` by POST. It returns `findings` containing `title`, `explanation`, `status` (Confirmed, Unclear, or Missing), and an exact `evidence` quote for confirmed and unclear findings. Optional fields are `projectDescription`, `timeline`, `budget` (strings) and `objectives`, `scopeOfWork`, `deliverables`, `resources`, and `constraints` (arrays of strings). FastAPI validates and persists findings before the app displays them as complete.
