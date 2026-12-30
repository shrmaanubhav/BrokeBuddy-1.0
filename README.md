# BrokeBuddy

Full-stack personal finance assistant that combines a React dashboard, an Express API, a Prisma-backed database, and a FastAPI + LangGraph service for expense analytics and conversational insights.


## Video Demo
https://drive.google.com/file/d/1o93DdkPTtgBXnVGRwTtNTuHS7Dn4QlqZ/view?usp=sharing

## Overview
- Track online and manual UPI transactions with search, caching, and nickname support for frequent payees.
- Google OAuth login with JWT session cookies, profile management, and account deletion.
- Sync historical Gmail transaction alerts, enrich them with nicknames, and push formatted data back for downstream analysis.
- ChatBot using underlying agents to help users talk to their expenses and budgets.
- FastAPI layer wraps Groq-hosted LLMs to power the chatbot, natural-language querying, merchant/date extraction, and budget checks grounded on real transactions.


## Architecture
```
BrokeBuddy-1.0/
├── server/                  # Express API, Prisma Client, auth/profile/transaction routes
├── web-app/                 # React SPA
├── python/                  # FastAPI + Gmail parser + LangGraph chatbot service
└── test.py                  # Local Gmail API parser smoke test
```

```
[React SPA] ⇄ (CORS, cookies) ⇄ [Express API] ⇄ [Prisma database]
                                     │
                                     ├─ sync → /expense (FastAPI, Gmail API)
                                     └─ push nicknames → /updateFormattedData (FastAPI)
```

## Features
- **Expense dashboard** – recent transactions, nickname editor, cached search, modal-driven manual entry, and CSV-style layout.
- **Profile management** – update display name, delete account, and trigger a two-month historical sync.
- **Intent classification** – a Groq-hosted LLM decides whether a message is about spending, budgets or something else. (An earlier fine-tuned DistilBERT classifier is no longer used.)
- **Chatbot assistant** – LLM answers spending questions about the user's own transactions and extracts payees and date ranges. It recognises requests to add an expense but doesn't save them yet.
- **Budget agent** – compares budgets against actual expenses and surfaces the top related transactions. Legacy pipeline only; Express sends it no budgets. The agent uses the stored budgets (see below).
- **Nickname-to-UPI mapping** – database-backed nickname store updates both dashboard and LLM context automatically.
- **Gmail alert parsing** – transaction sync reads Gmail API messages from `TRANSACTION_SENDER_EMAIL` only, defaulting to `kblalerts@kbl.bank.in`. It stores the amount, UPI reference, UPI ID and the payee name the bank includes (which the bank shortens if it's long). Each sync also fills in names on earlier email transactions that have none.

## Prerequisites
- Node.js ≥ 18 and npm
- Python 3.11 with `pip`
- Database URL compatible with the current Prisma schema
- Google OAuth credentials with Gmail readonly scope
- Groq API key (for LangChain `ChatGroq`)
- Optional: Hugging Face token if the hosted intent classifier requires authentication

## Environment Variables
Create `server/.env`:

| Variable | Description |
|----------|-------------|
| `PORT` | Express port, usually `4000` |
| `JWT_SECRET` | Secret for signing auth cookies |
| `DATABASE_URL` | Prisma runtime database URL |
| `DIRECT_URL` | Prisma migration/direct database URL |
| `GOOGLE_CLIENT_ID` | Google OAuth client id |
| `GOOGLE_CLIENT_SECRET` | Google OAuth client secret |
| `GOOGLE_CALLBACK_URL` | Google callback URL, for example `http://localhost:4000/api/auth/google/callback` |
| `FRONTEND_URL` | Frontend URL, for example `http://127.0.0.1:3000/BrokeBuddy` |
| `TOKEN_ENCRYPTION_KEY` | 64-character hex key for encrypting Gmail refresh tokens |
| `PYTHON_API_URL` | URL of the Python FastAPI service, for example `http://localhost:5000` |
| `INTERNAL_API_TOKEN` | Shared secret sent to the Python service; must match `python/.env`. Generate with `openssl rand -hex 32` |

Create `python/.env`:

| Variable | Description |
|----------|-------------|
| `GROQ_API_KEY` | Groq API key used by ChatGroq. The older name `API_KEY` still works but logs a deprecation warning |
| `GROQ_MODEL`, `GROQ_FAST_MODEL` | Optional Groq model IDs. Defaults: `openai/gpt-oss-120b` (answers and extraction) and `openai/gpt-oss-20b` (classification). Change these when Groq retires a model |
| `GROQ_REASONING_EFFORT` | Optional: `low` (default), `medium` or `high`. Reasoning tokens count against Groq's per-minute token limit |
| `DATABASE_URL` | Database URL used by the Python Gmail token lookup |
| `GOOGLE_CLIENT_ID` | Google OAuth client id |
| `GOOGLE_CLIENT_SECRET` | Google OAuth client secret |
| `TOKEN_ENCRYPTION_KEY` | Same 64-character hex key used by the server |
| `GMAIL_EMAIL` | Gmail account email address used to fetch transaction emails |
| `GMAIL_APP_PASSWORD` | Gmail app password used by the parser |
| `TRANSACTION_SENDER_EMAIL` | Gmail sender filter for transaction alerts. Defaults to `kblalerts@kbl.bank.in` |
| `INTERNAL_API_TOKEN` | Shared secret required on every request except `/health`; must match `server/.env` |

Never commit these files to version control.

## Setup
1. **Install backend dependencies**
   ```bash
   cd server
   npm install
   npx prisma generate
   ```

2. **Install frontend dependencies**
   ```bash
   cd web-app
   npm install
   ```

3. **Install Python dependencies for the FastAPI service**
   ```bash
   cd python
   python3.11 -m venv .venv311
   source .venv311/bin/activate
   pip install -r requirements.txt
   ```

4. Ensure the database in `DATABASE_URL` is reachable and has the Prisma schema applied.

## Running the stack
Use separate terminals (or a process manager) for each service:

1. **Express API (Port 4000)**
   ```bash
   cd server
   npm run dev
   ```

2. **FastAPI service (Port 5000)**
   ```bash
   cd python
   source .venv311/bin/activate
   uvicorn app:app --host 127.0.0.1 --port 5000
   ```

3. **React frontend (Port 3000)**
   ```bash
   cd web-app
   HOST=127.0.0.1 PORT=3000 npm start
   ```

Visit `http://127.0.0.1:3000/BrokeBuddy` once all services are up. The frontend talks to the Express API at `http://localhost:4000`, and the Express API calls FastAPI at `http://localhost:5000`.

## Run locally (dev mode)

One command, from the BrokeBuddy folder, runs the whole app on your machine with made-up data:

```bash
./brokebuddy-dev
```

It starts a local PostgreSQL in Docker (`127.0.0.1:55432`), applies the migrations, adds made-up data (`server/prisma/seed.js`), and starts the Python service (:5000), the API (:4000), the web app (http://localhost:5173), and the Android emulator with Metro and the debug app. Ctrl+C stops everything; the database keeps its data.

- **Mobile:** log in with +91 99999 00001 and code 123456 (a Firebase test number; no SMS is sent). That account already has data.
- **Web:** log in with Google, then run `./brokebuddy-dev seed` (in another terminal) to give your new account data too.
- Other commands: `./brokebuddy-dev stop`, `seed`, `reset` (wipe the local database and start fresh), `status`, `logs`. Options: `--no-web`, `--no-mobile`, `--rebuild-app`.
- Needs Docker, Node 22+, Python 3, and the Android SDK with one emulator (only for mobile).
- To run it as `brokebuddy-dev` from any folder, put a launcher on your PATH:
  `printf '#!/usr/bin/env bash\nexec "%s/brokebuddy-dev" "$@"\n' "$PWD" > ~/.local/bin/brokebuddy-dev && chmod +x ~/.local/bin/brokebuddy-dev`

Dev mode never uses your `.env` database settings: every setting is set by the script, and the database is local. It reads only the Google login keys from `server/.env` and the Groq key from `python/.env`. The seed refuses to run against any database that isn't on this machine.

## Running tests
Unit tests need no database, Gmail account or Groq key: environment values are fixed by the test setup and every LLM call is stubbed.

**Express**
```bash
cd server
npm test
```

`npm run test:db` runs the database tests in `server/test/db/` (analytics sums, date ranges, users kept apart) against a throwaway PostgreSQL container with the real migrations. It needs Docker, removes the container afterwards, and never touches the database in `.env`.

**Python**
```bash
cd python
pip install -r requirements-dev.txt
pytest
```

**BUD evaluation** (`python/evals/`)
```bash
scripts/run-evals.sh --truth          # check the answer key against the real tools; no Groq calls
scripts/run-evals.sh                  # ask the agent all 52 questions (uses the Groq key in python/.env)
scripts/run-evals.sh --only payees    # one group, or comma-separated case ids
scripts/run-evals.sh --out results.json
```
52 questions about made-up data (`python/evals/fixture.json`), with "today" fixed at 2026-12-19 (budget periods too). The groups are:

- totals, payees, categories, rankings, trends and listing;
- changes: proposing instead of claiming, asking which transaction when several match, email-imported rows, "confirm it yourself";
- budgets;
- behaviour: greetings, off-topic questions (refused), prompt injection, another user's data.

The evaluation tools may propose changes, but nothing confirms them, so the data never changes.
- **Grading:** each answer must contain the right figures (worked out independently in `oracle.py`) and use a sensible tool. It must never show another user's figures or claim a change.
- **What it needs:** Docker (for a throwaway PostgreSQL), Node and Python. Set `PYTHON` to choose the interpreter.
- **Run time:** a full run paces itself to Groq's free plan and takes about 50 minutes.
- **Not run automatically:** pytest and CI never run it. Unit tests cover the grading and answer key (`tests/unit/test_evals.py`).

Python unit tests live in `python/tests/unit/`. Other scripts directly in `python/tests/` call the live Gmail API with real credentials, stay out of git, and are not collected by `pytest`. Test files are excluded from both Docker images.

## Branches and production deploys

- `dev` is development (run it locally); `main` is production. Changes go into `dev` through pull requests; a release is a pull request `dev → main` ("Release vX.Y.Z"), merged with a merge commit and tagged.
- CI (`.github/workflows/ci.yml`) runs the server, database, Python, web and mobile tests, plus both Docker builds, on every pull request into `dev` and `main`.
- Merging into `main` deploys automatically with `.github/workflows/deploy.yml`, with no manual approval. It first runs the full CI suite on that exact commit; only if every job passes does it build the images and run `scripts/deploy/remote-deploy.sh` on the EC2 box over SSM. That script:
  1. installs the repo's `docker-compose.yml` and `docker-compose.prod.yml` (the previous ones are kept in `/root/bb-deploys/`)
  2. applies migrations with the new image **before** swapping, and stops with nothing changed if they fail
  3. swaps the containers and health-checks them, rolling back to the previous images if that fails

  The workflow then smoke-tests `https://api.brokebuddy.app`. Any failure stops the deploy, and production stays on (or goes back to) the previous version.
- `.github/workflows/uptime.yml` checks the live API and web app every 10 minutes.
- **Alerts by email:** every failure above is a failed workflow run, and GitHub emails it. This covers tests, build, migrations, health check or rollback, the smoke test, CI on a PR, and production going down. Keep GitHub → Settings → Notifications → Actions set to email for failed workflows.
- `main` and `dev` are protected: changes only through pull requests with all CI checks passing, and no force pushes or deletion.
- **Migrations must keep the running code working** (add tables or columns; rename or drop only in a later release), because a rollback restores code, not the database.
- **After a failed migration,** Prisma blocks further migrations until it is resolved. Fix the database by hand if part of it applied, then mark it rolled back with `npx prisma migrate resolve --rolled-back <migration_name>` (same connection as the deploy: `DATABASE_URL`, Supabase's session pooler), and deploy again.
- Production secrets stay on the box (`server/.env.docker`, `python/.env`), never in the repo.

## Gmail Parser Smoke Test
`test.py` fetches Gmail API messages using the same sender filter as the production parser.

```bash
cd /Users/adithnr/Documents/GitHub/Agentiiv/BrokeBuddy-1.0
source python/.venv311/bin/activate
PYTHONPATH=python python test.py
```

By default the Gmail query is:

```text
from:kblalerts@kbl.bank.in
```

Override it in `python/.env`:

```env
TRANSACTION_SENDER_EMAIL="alerts@example.com"
```

## Key API Endpoints

### Auth (`/api/auth`)
| Method | Path         | Description                  |
|--------|--------------|------------------------------|
| GET    | `/google`    | Start Google OAuth with Gmail readonly scope |
| GET    | `/google/callback` | Complete Google OAuth and issue JWT cookie |
| GET    | `/checkAuth` | Validate session cookie      |

### Expenses (`/api/expense`)
| Method | Path            | Description                                  |
|--------|-----------------|----------------------------------------------|
| POST   | `/getExp`       | Fetch last 7 days (merged online + manual)   |
| POST   | `/search`       | Filtered search by date range or nickname    |
| POST   | `/add`          | Add manual transaction (nicknames supported) |
| DELETE | `/delete/:id`   | Remove manual transaction                    |

### Nicknames & Profile
| Method | Path                       | Description                          |
|--------|----------------------------|--------------------------------------|
| POST   | `/api/nicknames/get`       | Retrieve nickname map                |
| POST   | `/api/nicknames/save`      | Upsert nickname for a UPI ID         |
| GET    | `/api/profile/me`          | Fetch authenticated profile          |
| POST   | `/api/profile/name`        | Update display name                  |
| DELETE | `/api/profile/account`     | Delete account and related data      |
| POST   | `/api/profile/sync-transactions` | Trigger 60-day sync from FastAPI |

### BUD engines (`BUD_ENGINE`)

`BUD_ENGINE` in `server/.env` chooses how BUD answers:

- **`agent`** (default): the tool-calling agent. Express sends Python's `/agent/chat` only the question, the conversation so far and a 60-second tool context for the logged-in user. The agent (`python/assistant/agent/`) reads data by calling the tools below.
  - Limits: at most 6 tool calls, run one at a time, and 25 seconds per answer.
  - The prompt gives ready-made date ranges in India time ("last week" = Monday to Sunday), because the model gets date arithmetic wrong.
  - Every figure must come from a tool result. If several payees match, BUD asks which one.
  - It can propose adding, changing and deleting transactions and budgets; nothing changes until the user confirms (see below).
  - Python finds the tool API at `EXPRESS_INTERNAL_URL` (default `http://server:4001`; use `http://localhost:4001` without Docker).
  - Groq's free plan allows about 8,000 tokens a minute, and an agent answer takes about 2,500 tokens per model call (5,000–7,500 per answer). So on the free plan expect about one agent answer a minute across all users; past that, Groq makes BUD wait. The tokens each answer uses are logged.
- **`legacy`**: the previous pipeline. Express sends the user's transactions to Python's `/chat`. It's kept as a fallback (for example while on Groq's free plan) and will be removed once the agent has run on the paid plan and the full evaluation passes.

**Releasing the agent to production** (checklist):
1. Set the same `INTERNAL_API_TOKEN` (`openssl rand -hex 32`) in both `server/.env` and `python/.env` on the server.
2. Use a `docker-compose.yml` that `expose`s port `4001` on the server service (as in this repo). Don't publish it under `ports`.
3. Run `npx prisma migrate deploy` (this adds the conversation tables).
4. Leave `BUD_ENGINE` unset for the agent, or set `BUD_ENGINE=legacy` to stay on the previous pipeline.
5. Check that Groq's plan has the token capacity for your traffic (see above).

### Conversations

BUD remembers the current chat, so follow-ups work ("How much on dining this month?", then "and in November?").

- **Storage:** Express stores each question and answer in the `Conversation` and `Message` tables, including the tools BUD used and their arguments.
- **Request and response:** `POST /api/chat` takes an optional `conversationId`. Each answer returns `{ response, conversationId, pendingAction }`. The web app sends the latest one with the next question, and clearing the chat starts a new conversation.
- **What BUD sees:** the last 6 messages, each trimmed to 1,500 characters. Both engines get them.
- **History:** `GET /api/chat/conversations` lists the user's last 30 conversations, most recent first. `GET /api/chat/conversations/:id` returns one with its last 200 messages, plus `pendingAction` if a change is still waiting for Confirm. `DELETE /api/chat/conversations/:id` deletes one, with its messages and pending changes.
- **Web app:** the full-page BUD's sidebar lists conversations by day (Today, Yesterday, Earlier), and you can switch or delete them. The current conversation's id is kept in `localStorage` (`bud_conversation_id`, cleared on logout), so a reload, or opening the floating BUD, resumes it, with its Confirm card if one is still waiting.
- **Access:** a conversation can only be read or continued by its owner. Any other id gets `404 CONVERSATION_NOT_FOUND`.
- **When it's saved:** a conversation is created only once BUD has answered. If saving fails, the answer is still returned.
- **Deployment:** this adds a database migration (`20261221081829_add_conversations`). Run `npx prisma migrate deploy` before starting the new server.

### Insights

`GET /api/insights?month=YYYY-MM` (default: this month in India) returns one month of the logged-in user's money:

- totals and the average spent per day;
- spending against the previous month. The current month runs to today and is compared with the same days of last month (1–21 Dec vs 1–21 Nov); past months are compared whole;
- spending by category, the top 5 payees, and the 5 largest spends;
- spent and received for the last 6 months.

Every figure comes from the same analytics service BUD uses, so the page and BUD always agree. The web Insights page (`/insights`) shows it with a month picker, a 6-month chart (hover for figures, or "Show as table"), category bars and ranked lists.

### Changes from chat (propose, then confirm)

BUD can prepare changes, but only the user can carry them out. For transactions, it can propose:

- `propose_create_transaction`: add one.
- `propose_update_transaction`: change one.
- `propose_delete_transaction`: delete one manual transaction.
- `propose_categorise_transactions`: set the category of up to 100 at once, chosen by payee and/or current category, optionally within a period.

Email-imported transactions can't be deleted, and only their category and notes can change. The web app's `PATCH /api/transactions/:id` follows the same rule.

For an edit or delete, the preview records each row's `updatedAt`. If any row is changed or deleted before Confirm, nothing is changed: `409 ACTION_STALE`. A bulk change is all or nothing.

**Budgets:** BUD reads them with `get_budget_status` and proposes changes with `propose_set_budget` and `propose_delete_budget`.

- **Shape:** weekly (Monday to Sunday) or monthly (calendar month) limits, on Indian dates.
- **Scope:** all spending, or one category. There is at most one budget per period and scope.
- **Spending:** computed by the database from spent transactions in the current week or month.
- **REST, for the logged-in user:**
  - `GET /api/budgets`: each budget with `spent`, `remaining`, `percentUsed`, `over`, `startDate`, `endDate` and `daysLeft`.
  - `PUT /api/budgets {period, category|null, amount}`: create or replace.
  - `DELETE /api/budgets/:id`.
- **Web app:** a Budgets page (`/budgets`, in the navbar) shows each budget with a progress bar: green, amber from 80%, red when over. It also shows what's left and the days left, with edit, delete and a form to set one. The Dashboard has a Budgets row. Both refresh after BUD makes a confirmed change.
- **Migration:** `20261221094211_add_budgets` (a new table, plus two values for the pending-action kind enum).

1. **Propose:** the agent calls a `propose_*` tool, such as `propose_create_transaction`. Express validates it with the web app's rules and stores a `PendingAction` with a preview, and nothing is saved. Agent requests may read and propose, but no tool can carry a change out, and the model never sees the action's id.
2. **Show the card:** the chat answer includes `pendingAction: { id, kind, summary, expiresAt }`, and the web app shows **Confirm / Cancel**.
3. **Confirm or cancel:** `POST /api/chat/actions/:id/confirm` or `/cancel`, as the logged-in user.
   - Confirm works only on the user's own action, only once (two clicks at once make one change) and only within 10 minutes. A newer proposal in the same chat replaces the old one.
   - Express then makes the change through the same transaction service as the web app.
4. **Record the result:** Express writes the result into the chat ("Added ₹250.00 spent at Dominos on 21 Dec 2026 (Dining)." or "Cancelled. Nothing was changed.") from the database result, marked as an app message. BUD can rely on these notes, and never claims a change itself.
   - Errors: `404 ACTION_NOT_FOUND` (including another user's action), `410 ACTION_EXPIRED`, `409 ACTION_ALREADY_CONFIRMED` or `ACTION_CANCELLED`, `422 ACTION_FAILED` (nothing was changed).
5. **Migration:** `20261221085925_add_pending_actions` (a new table, plus a `fromApp` column on `Message` with a default).

### BUD tool API (internal)

BUD's Python agent reads data through tools that Express runs, so it uses the same services, validation and ownership checks as the web app. Python never queries the database itself.

- **Where:** a second Express listener on `INTERNAL_PORT` (default `4001`). In Docker it is only `expose`d to the other containers. Never publish it under `ports`.
- **Who:** every request needs `X-Internal-Token: $INTERNAL_API_TOKEN`. Running a tool also needs `X-Tool-Context`, a 60-second token Express signs for one chat request. It names the logged-in user, and Python can't create or change it, so the user never comes from the model.
- **Endpoints:** `GET /internal/tools` lists tool definitions (JSON schema). `POST /internal/tools/<name>` with `{ "args": {...} }` returns `{ "result": ... }`.
- **Errors:** `401` (bad token or context), `403` (tool not allowed), `404` (unknown tool), `422` with `fields` (invalid arguments; unknown arguments are refused) or `500` (no details).
- **Tools (all read-only):**
  - `search_transactions` and `get_transaction` list or fetch transactions.
  - `find_payees` finds a payee by name, including nicknames and close spellings, and returns the exact name for other tools.
  - `get_spending_summary` gives totals for a period, a category or a payee; `get_category_breakdown` and `get_payee_breakdown` split them up.
  - `get_top_transactions`, `compare_periods` and `get_spending_trend` (per day, week or month) cover the rest.
  All sums come from the database (`server/src/services/analytics.service.js`); dates are inclusive calendar dates, `YYYY-MM-DD`.
- **Optional arguments** accept `null`: gpt-oss sends it for arguments it isn't using, and Groq refuses a call that doesn't match the schema.
- **Logs:** one line per call with the request id, tool, status and time. Arguments and results are never logged.

### Chat (`/api/chat`)
| Method | Path        | Description                                                  |
|--------|-------------|--------------------------------------------------------------|
| POST   | `/api/chat` | Ask BUD. Body: `{ query, context?: { page } }`; login required |

- `query`: 1 to 1000 characters after trimming, otherwise 400 `INVALID_CHAT_REQUEST`. Only `context.page` is passed on.
- Per user: 20 messages a minute and 300 a day, otherwise 429 `RATE_LIMITED` with a `Retry-After` header. Counts are in memory: they reset when the server restarts and assume a single server instance.

### FastAPI service (`http://localhost:5000`)
| Method | Path                    | Description                                       |
|--------|-------------------------|---------------------------------------------------|
| POST   | `/expense`              | Return parsed transactions for an email/date      |
| POST   | `/chat`                 | LLM chatbot response for expense questions        |

## Data & LLM Flow
- `/api/profile/sync-transactions` fetches about 60 days of Gmail transaction alerts from the Python `/expense` route and stores them as email transactions (duplicates are skipped).
- Manual transactions are created, edited and deleted through `/api/transactions`, with input validated in Express before it reaches the database.
- For each chat message, Express loads the user's transactions and nicknames, gives every transaction a `displayName` (nickname, then merchant, then UPI ID) and sends only the fields the assistant needs to the Python `/chat` route. Nothing is cached between requests.
- The Python LangGraph pipeline (`python/assistant/`):
  1. Classifies the intent with a Groq-hosted LLM.
  2. Extracts a payee and dates with Groq, and matches the payee against the user's own payee names.
  3. Aggregates spending from the transactions in the request (expense agent).
  4. Runs budget checks (budget agent). Express currently sends an empty budget list, so budget answers have no data yet.
  5. Detects requests to add an expense. Nothing is saved from chat yet: BUD says so, points to the Expenses page, and repeats the amount, payee and date it understood.

## Needs to be done
- Budgets: a database model and API, sent to the chatbot in place of the current empty list.
- Adding expenses from chat: save through Express with the user's confirmation, and only report success once it is saved.
- Conversation history: Python accepts a `history` list, but Express doesn't send one yet, so BUD has no memory between messages.

## Architecture Diagram of the Agent(Without the budget - needs to be updated)
<img width="1024" height="1536" alt="ChatGPT Image Nov 6, 2025 at 02_04_20 PM" src="https://github.com/user-attachments/assets/178afeb3-05cb-49d8-ab53-c4de653044b6" />
