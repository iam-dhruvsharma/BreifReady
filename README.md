# BriefReady

[Open BriefReady in production](https://project-wlp4e.vercel.app/).

The production frontend's `VITE_API_URL` points to the [BriefReady API on Render](https://briefready-backend-79s2.onrender.com).

## Start here

BriefReady turns a client's original message into a structured project workspace. It keeps the source request attached to the project, stores confirmed and unresolved requirements, and lets the team save an editable brief and checklist.

For a quick walkthrough:

1. Open the [production app](https://project-wlp4e.vercel.app/) and sign in.
2. Choose **Create New Brief**, then try either **Try a Vague Example** or **Try a Detailed Example**.
3. Review the populated fields and click **Analyse Request**.
4. Open **My Briefs** to reopen saved work and verify it persists after a refresh.

The production deployment uses Vercel for the React frontend, Render for the FastAPI API, and Supabase for authentication and project data. The current production analysis service is not configured, so analysis results may remain pending while the original request stays available.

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
- Try the workspace without an account; analysis and brief editing work in guest mode, while saving briefs, checklists, questions, and responses requires sign-in. Saved briefs are only loaded for authenticated users.
- Open recent projects from the notification panel and mark activity as read.
- Set your display name, workspace name, activity visibility, compact spacing, and reduced motion. These preferences are saved per account in the current browser.

## Production refresh test

- Signed in, refreshed the production site, and reopened `TaskForge Demo` from **My Briefs**.
- Verified all four saved findings: human approval and timestamped activity logging (confirmed), who receives the result (unclear), and who can approve requests (missing).
- Verified the saved brief text matched the preview and **Require human approval before action** stayed checked in the checklist.
- Reopened `Preview Test - Workshop Registration` from **My Briefs** after the same production refresh. The brief text matched exactly what was saved on the preview deployment.
- Created `Production Test - New Render Backend` on the live site and saved a manually written brief. After refreshing, reopened it from **My Briefs** and verified that both the original request and saved brief matched exactly.
