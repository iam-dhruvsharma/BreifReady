# BriefReady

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
