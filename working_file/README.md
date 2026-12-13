# Inbox Helper

An AI tool for recruiters. Upload a CSV of candidate emails. For each email, the app picks a category and drafts a reply with Claude. The recruiter reviews or edits each reply and decides what to send.

- **Backend:** Python (FastAPI) and the Anthropic SDK. The default model is `claude-sonnet-5-5`.
- **Frontend:** React (Vite).
- **Monorepo:** one command starts both.

## Requirements

- Python 3.10 or later
- Node.js 18 or later
- An Anthropic API key with credit

## Quick start

```bash
cd working_file
npm run setup   # one time: creates backend/.venv and installs all packages
npm run dev     # starts the API (port 8000) and the web app (port 5173)
```

Open http://localhost:5173, click **Upload Message CSV**, and choose `own_file/candidate_messages.csv`.

## API key

The backend reads `ANTHROPIC_API_KEY` from your shell, or from a `.env` file in the project root or in `working_file/`:

```
ANTHROPIC_API_KEY=sk-ant-...
```

If no key is found, the page shows a warning. If the account has no credit, each message shows the error from the API.

## Sample data

The sample data is in the `own_file` folder, in the project root.

| File                     | Description                                                                                                                                                        |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `candidate_messages.csv` | 50 test emails from candidates. The AI sorts each one and drafts a reply. The `expected_category` column holds the correct category, so the app can show accuracy. |
| `company_config.md`      | Company-wide settings: timezone, busy times for interviews, interview logistics, benefits, contract type and required documents.                                   |
| `salary_range.csv`       | Mock list of job positions, with each role's salary range and whether it is open or closed.                                                                        |
| `candidate_status.csv`   | Mock list of candidates, with each one's role, application status and stage. The app finds a candidate by their email address.                                     |

The AI's rules come from the **AI Tool Explanation** section of `Final directive.md`, in the project root.

## How it works

1. **Upload** `candidate_messages.csv`.
2. **Look up** each sender's status and role.
3. **Ask the AI** to read the email, using the company rules and data.
4. **Get** a category, a draft reply and a note for HR. Warnings and non-candidate emails get no reply.
5. **Review** and edit each reply. **Send** is a demo button only; it doesn't send real email.

```
Upload → look up → AI → category + reply + HR note → review
```
