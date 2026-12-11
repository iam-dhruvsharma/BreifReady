# BriefReady frontend

React and Vite workspace for creating and reopening project briefs.

## Local setup

From this directory, run `npm ci`, copy `.env.example` to `.env.local`, and set the Supabase publishable key for the project used by FastAPI. Start FastAPI separately and run `npm run dev`. Sign in with a BriefReady test user.

- `VITE_API_URL` is the FastAPI origin. Defaults to `http://127.0.0.1:8765`.
- `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` configure authentication.
- `VITE_ANALYSIS_API_URL` is optional. Leave it blank until the model team supplies the analysis endpoint.

## Persistence

FastAPI saves the project name, original request, evidence-backed findings, brief text, and checklist. Reopen saved records from My Briefs. The original request is fixed on an existing record. Submitting revised wording creates a new project.

Client names, generated brief metadata, clarification questions, and client answers are session-only because the current database contract has no fields for them. The client interview is a preview.

## Optional analysis endpoint

The analysis endpoint receives `{ projectName, clientName, message }` by POST. It returns `findings` containing `title`, `explanation`, `status` (Confirmed, Unclear, or Missing), and an exact `evidence` quote for confirmed and unclear findings. Optional fields are `projectDescription`, `timeline`, `budget` (strings) and `objectives`, `scopeOfWork`, `deliverables`, `resources`, and `constraints` (arrays of strings). FastAPI validates and persists findings before the app displays them as complete.
