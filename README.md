# BriefReady

[Open BriefReady in production](https://project-wlp4e.vercel.app/).

The production frontend's `VITE_API_URL` points to the [BriefReady API on Render](https://briefready-backend-79s2.onrender.com).

## Brand identity

BriefReady uses the supplied document-and-checklist mark as its visual identity across the browser tab, authentication screens, workspace navigation, and client-facing clarification view.

![BriefReady logo](frontend/public/briefready-logo.jpg)

## Start here

BriefReady turns a client's original message into a structured project workspace. It keeps the source request attached to the project, stores confirmed and unresolved requirements, and lets the team save an editable brief and checklist.

For a quick walkthrough:

1. Open the [production app](https://project-wlp4e.vercel.app/) and sign in.
2. Choose **Create New Brief**, then try either **Try a Vague Example** or **Try a Detailed Example**.
3. Review the populated fields and click **Analyse Request**.
4. Open **My Briefs** to reopen saved work and verify it persists after a refresh.

## Product walkthrough

The screenshots below show the complete BriefReady journey from a raw client message to an organized, reviewable project brief. They are included so reviewers can understand the product without first learning the codebase.

### 1. Workspace dashboard

![BriefReady dashboard](docs/screenshots/01-dashboard.png)

The dashboard is the starting point for an authenticated workspace. It keeps the primary action—creating a new brief—visible while the left navigation provides quick access to the dashboard, the project library, settings, and help. Recent briefs are listed in the same workspace so a user can continue where they left off.

### 2. Create a new brief

![Create a new brief](docs/screenshots/02-create-new-brief.png)

The brief intake screen captures the project name, an optional client name, and the original client request. The original message is intentionally preserved instead of being replaced by a summary; this gives the analysis and later review stages a trustworthy source of truth.

### 3. My Briefs project library

![My Briefs project library](docs/screenshots/03-my-briefs.png)

My Briefs is the searchable project library. Each card shows the project name, client context, a short source-message preview, the current status, and the last update. A saved project can be reopened to continue editing, review its analysis, or return to the generated documents.

### 4. Review requirements

![Review requirements](docs/screenshots/04-review-requirements.png)

The analysis view separates requirements into **Confirmed**, **Unclear**, and **Missing**. Every finding keeps an evidence quote from the original client message, so a freelancer or judge can see why the requirement was identified and decide what needs clarification before work begins.

### 5. Initial project draft

![Initial project draft](docs/screenshots/05-initial-project-draft.png)

The initial draft turns the source message and requirement analysis into an editable, print-ready document. It includes project information, the original client message, the project overview, and the confirmed requirements. Edits are saved locally as the user works, and the document can be exported as an A4 PDF.

### 6. Clarification questions

![Clarification questions](docs/screenshots/06-clarification-questions.png)

Clarification questions are the collaboration stage between analysis and approval. Users can add questions, record the real client responses, track pending items, and then generate the final project brief only after the open decisions have been resolved. Responses are never invented automatically.

### What judges can verify

- The original client wording stays attached to every project and is shown as evidence during analysis.
- Confirmed, unclear, and missing requirements remain visibly distinct instead of being hidden in a generic summary.
- Projects, editable drafts, checklists, and clarification responses can be saved and reopened from **My Briefs**.
- Supabase Auth protects accounts, while row-level security keeps saved projects scoped to the signed-in user.
- The React frontend is deployed on Vercel, the FastAPI API is deployed on Render, and Supabase provides authentication and project persistence.

The production deployment uses Vercel for the React frontend, Render for the FastAPI API, and Supabase for authentication and project data. The current production analysis service is not configured, so analysis results may remain pending while the original request stays available.

### Briefly workspace helper

The workspace includes a small authenticated **Briefly** helper in the lower-right corner. It can
answer questions about the open page, summarize the current brief context, and suggest what to
clarify next. It is intentionally separate from the project-analysis workflow: it does not write to
the database, change a brief, or replace the existing Qwen/LoRA analysis routes. The backend sends
only the short conversation and page context to Gemini, and the API key stays server-side in the
Render environment (`GEMINI_API_KEY`).

If the key is not configured yet, the helper remains safely disabled and the rest of BriefReady
continues to work normally. See [`backend/README.md`](backend/README.md#briefly-workspace-helper) for
the environment variables and endpoint details.

### Repository map

- `frontend/` contains the React application and production build configuration.
- `backend/` contains the FastAPI API, Supabase access layer, and AI integration interfaces.
- `supabase/migrations/` contains the database schema baseline and row-level security setup.
- `examples/ai/` contains the dummy test cases used to exercise the project and requirements flow.

## Run the FastAPI backend locally

From the repository root in PowerShell:

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
Copy-Item backend\.env.example backend\.env
```

Create the environment file only once. In `backend/.env`, set `SUPABASE_PUBLISHABLE_KEY` to the publishable key for the Supabase project in `SUPABASE_URL`. Set `FRONTEND_ORIGINS` to the React app's origin if it differs from `http://localhost:5173`. Keep the environment file local.

```powershell
Set-Location backend
..\.venv\Scripts\python.exe -m uvicorn main:app --env-file .env --host 127.0.0.1 --port 8765
```

Open [Swagger UI](http://127.0.0.1:8765/docs). The frontend can use `http://127.0.0.1:8765` as its API base URL when both apps run on the same machine. Project endpoints require a signed-in user's Supabase access token.

## Database migrations

The [initial migration](supabase/migrations/20261210000000_create_briefready_schema.sql) sets up projects, requirements, saved briefs, row-level security, and the requirements replacement function.

Apply this baseline to a fresh Supabase development database. The shared development project already has BriefReady tables. Before adopting migration tracking there, verify that its schema matches this baseline and reconcile the migration history. The baseline creates objects and should only be applied once per database.

The [brief stages migration](supabase/migrations/20261214120000_add_brief_stages.sql)
adds separate `initial_body`/`initial_checklist` and `final_body`/`final_checklist`
columns. Apply it after the baseline in the shared Supabase project before using
the staged Initial Brief → Clarification → Final Brief persistence flow.

The [account deletion migration](supabase/migrations/20261214150000_add_account_deletion.sql)
adds a security-definer function that lets an authenticated user delete only their own
Supabase Auth account. Because the projects table references `auth.users` with `on delete
cascade`, the user's saved briefs and related requirements are removed with the account.

## API checks 

- Created `Test Website` as a signed-in user. `POST /projects` returned 201.
- Listed saved projects. `GET /projects` returned 200 and included `Test Website`.
- Submitted a source quote absent from the original request. The requirements endpoint returned 422.
- Verified project isolation with two Supabase test accounts in PowerShell. The second account could not list, open, or update the owner's project. The owner's requirements and brief stayed intact.
-  Reopened `Test Website` and verified that its saved requirement, brief text, and checklist persisted.

## Signup email (Brevo SMTP)

Supabase Auth sends production signup confirmation emails through Brevo. To configure it for a Supabase project:

1. Verify a sender in Brevo and generate an SMTP key under **Settings → SMTP & API → SMTP**.
2. In Supabase, open **Authentication → Emails → SMTP Settings** and enable Custom SMTP. Use `smtp-relay.brevo.com` on port `587`. Set the sender name to `BriefReady` and the sender email to the address verified in Brevo. Use the Brevo SMTP Login as the username and paste the SMTP key into the password field. Store the key in Supabase and keep it out of Git.
3. Keep email confirmation enabled and set the Supabase Auth **Site URL** to `https://project-wlp4e.vercel.app` for production.
4. To enable cross-device verification, edit the Supabase **Confirm signup** email template to include `{{ .Token }}` as the verification code. Supabase may send a six- or eight-digit token; the signup screen accepts either length on the device where the account was created, while the existing confirmation link remains available as a fallback.

Production signup was tested with a fresh account. The Brevo confirmation email arrived, and its link confirmed the account and opened the live BriefReady site.

## Frontend workspace

- Browse and search saved projects in the **My Briefs** card view.
- Use workspace and profile menus to reach account settings, the Help Center, or sign out.
- Sign in to sync briefs across devices. The frontend uses Supabase Auth, the Render API, and Supabase RLS; saved briefs are only loaded for the authenticated user.
- Open recent projects from the notification panel and mark activity as read.
- Set your display name, workspace name, activity visibility, compact spacing, and reduced motion. These preferences are saved per account in the current browser.

## Production refresh test

- Signed in, refreshed the production site, and reopened `TaskForge Demo` from **My Briefs**.
- Verified all four saved findings: human approval and timestamped activity logging (confirmed), who receives the result (unclear), and who can approve requests (missing).
- Verified the saved brief text matched the preview and **Require human approval before action** stayed checked in the checklist.
- Reopened `Preview Test - Workshop Registration` from **My Briefs** after the same production refresh. The brief text matched exactly what was saved on the preview deployment.
- Created `Production Test - New Render Backend` on the live site and saved a manually written brief. After refreshing, reopened it from **My Briefs** and verified that both the original request and saved brief matched exactly.
