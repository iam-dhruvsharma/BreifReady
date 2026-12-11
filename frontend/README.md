# BriefReady frontend starter

A responsive React + Vite frontend prototype using the Cyber Serif design direction:
- `#050505` background and `#10B981` emerald accent
- Newsreader display headings, Inter body text, Space Grotesk metadata
- Glass-style surfaces, subtle shimmer and cursor spotlight
- Responsive freelancer workspace and client interview preview

## Requirements
- Node.js LTS
- VS Code (recommended)

## Run locally
1. Extract this ZIP.
2. Open the `briefready-frontend` folder in VS Code.
3. Open Terminal → New Terminal.
4. Run:

   ```bash
   npm install
   npm run dev
   ```

5. Open the local URL printed by Vite (usually `http://localhost:5173`).

## Included screens
- Overview dashboard
- Project list and search
- Create project form
- Original client request input
- Requirement review (Confirmed / Unclear / Missing)
- Editable clarification questions
- Client interview preview
- Draft final brief with browser print-to-PDF

## Important integration notes
This is a frontend prototype with local React state and sample data. It does **not** yet connect to:
- FastAPI backend
- Supabase authentication or database
- Qwen/Ollama requirement analysis
- Secure client-link generation or persisted client answers

## Analysis API integration
The frontend does not include an analysis backend. Until one is configured, the Analysis Results page shows an **Analysis Pending** state and does not display fabricated findings.

To connect an API, set `VITE_ANALYSIS_API_URL` in the Vite environment. The frontend sends a `POST` request with:

```json
{
  "projectName": "Project name",
  "clientName": "Client name",
  "message": "The original client message"
}
```

The response must be JSON with a `findings` array. Each finding must include a non-empty `title`, a non-empty `explanation`, and a `status` of `Confirmed`, `Unclear`, or `Missing`. An optional `evidence` string should contain the exact phrase from the original message; for a missing requirement, it may be omitted. An empty `findings` array is treated as a successful analysis with no extracted requirements. Invalid responses and request failures are shown as errors, not as findings.

Optional brief fields may also be returned at the response root: `projectDescription` (string), `objectives`, `scopeOfWork`, `deliverables`, `timeline`, `budget` (strings), and `resources`, `constraints` (arrays of strings). The final brief uses only returned data, confirmed findings, and client answers; absent budget or timeline values remain “To be confirmed.” Deliverables may be tracked manually when the API does not return any.

Successful findings are saved with the local project so they remain available when navigating between the request, results, clarification-question, and final-brief screens. Clarification questions are created only from actual `Unclear` and `Missing` findings. Custom questions, categories, send-status tracking, manually recorded answers, and deliverable checkboxes are also saved with the project.

## Build for production
```bash
npm run build
npm run preview
```
