# Deploying Bridger to Hugging Face Spaces

Bridger runs as **one Docker container**: the web app at `/`, the Bridger API at `/api` and the simulated agencies
at `/sim`, all in one FastAPI process on port 7860. Hugging Face Spaces runs it for free on CPU.

You (the participant) do the deployment. Claude Code prepared the files but never pushes or deploys.

## What gets deployed

- `Dockerfile`: builds the React frontend with Node 22, then runs Python 3.12 as the non-root user `bridger`
  (uid 1000).
- Image defaults:
  - `PORT=7860`
  - `BRIDGER_DATA_DIR=/tmp/bridger-data` (temporary: data resets when the Space restarts)
  - `BRIDGER_PUBLIC_DEMO=true` (one-click demo access on, so judges need no password; fault injection is locked)
  - `DEMO_MAX_LLM_INVESTIGATIONS=25`
- `SANDBOX_URL` is derived automatically as `http://127.0.0.1:7860/sim`.
- On every start the app:
  - seeds the sandbox agencies;
  - arms the outage profiles for DRV-DEMO-007 and DRV-DEMO-008;
  - creates the four demo accounts;
  - generates a random service token if you did not set one.
- `scripts/deploy_hf.ps1` publishes your **committed** HEAD. It refuses if a `.env` or `*.db` file would be
  included, leaves out screenshots and tests, stores images with Git LFS, and replaces the README with
  `deploy/huggingface/README.md`, which carries the Spaces settings.

## Steps

### 1. Create the Space (once)

1. Sign in at https://huggingface.co, then choose **New** → **Space**.
2. Name: `bridger`. SDK: **Docker** (Blank template). Hardware: **CPU basic (free)**. Visibility: **Public**.
3. Create it. Leave it empty; the script pushes the code.

### 2. Add the secrets

In the Space, go to **Settings** → **Variables and secrets** → **New secret**:

| Secret | Value | Why |
|---|---|---|
| `OPENROUTER_API_KEY` | the organiser-provided key | AI investigations. Without it, Bridger runs the labelled deterministic fallback. |
| `SANDBOX_SERVICE_TOKEN` | any long random string (for example from `python -c "import secrets; print(secrets.token_urlsafe(32))"`) | Guards the two sandbox writes. If unset, a random token is generated on each start, which is also fine. |

Do not add the key as a public *variable*: it must be a **secret**.

Optional variables: `OPENROUTER_MODEL` (default `anthropic/claude-haiku-5.5`), `OPENROUTER_FALLBACK_MODEL`
(default `qwen/qwen3-coder`), `DEMO_MAX_LLM_INVESTIGATIONS` (default 25 in the image).

### 3. Create a Hugging Face write token (once)

**Settings** → **Access Tokens** → **Create new token** → type **Write**. Keep it private. You paste it once in
step 4, when git asks for a password.

### 4. Push (PowerShell, repo root)

```powershell
git status                                              # commit everything you want published first
.\scripts\deploy_hf.ps1 -Space "<your-hf-username>/bridger" -DryRun   # optional: see what would be published
.\scripts\deploy_hf.ps1 -Space "<your-hf-username>/bridger"
```

When git asks: **Username** = your Hugging Face username, **Password** = the write token from step 3.
The script turns off the credential helper for this push, so it does not save the token.

### 5. Watch the build

Open `https://huggingface.co/spaces/<your-hf-username>/bridger` → **Logs**. The first build takes several
minutes (npm and pip installs). The status turns **Running** when `/api/health` answers.

### 6. Verify in a private window

Use the **direct app URL**: `https://<your-hf-username>-bridger.hf.space`. The Space page on huggingface.co
shows the app inside a frame. Sign-in cookies do not work inside that frame, and the app shows an "Open Bridger in a
full window" link there.

1. `https://<your-hf-username>-bridger.hf.space/api/health` returns `{"status":"ok",...}`.
2. `/` shows the landing page; **Live results** shows numbers (zero after a fresh start).
3. `/login`: click **Enter as Ops (demo)**. No password is needed (one-click demo access is on because the image
   sets `BRIDGER_PUBLIC_DEMO=true`).
4. **Investigate** → DRV-DEMO-001 → **AI agent** → Start. Expected badge: `AI · anthropic/claude-haiku-5.5`,
   then a RESOLVED verdict.
5. Sign out, click **Enter as VIO officer (demo)**. Run DRV-DEMO-003 first as Ops, then record the endorsement in the VIO
   portal. The case resolves.
6. `/track/DRV-DEMO-001` works without signing in.

Use the `*.hf.space` URL as the **public demo link** in the submission (deadline 13:20 WAT Sat 19 Dec).

## Important limits

- **The OpenRouter key expires 17:00 WAT Sat 19 Dec** and has a fixed spend limit. Afterwards, every investigation
  automatically runs the clearly labelled **DETERMINISTIC FALLBACK — not AI inference**. The app keeps working and
  never shows an error page.
- **Demo cap:** after 25 AI investigations (`DEMO_MAX_LLM_INVESTIGATIONS`), new runs use the labelled fallback.
  The counter is stored in `/tmp/bridger-data/llm_usage.db`, so a Space restart resets it.
- **Data is temporary:** cases, audit and accounts live in `/tmp` and reset when the Space restarts or sleeps
  (free Spaces sleep after a period of inactivity). Use **Reset demo** (Ops overview) to start a clean demo.
- **Sign-up on the public demo:** anyone with the link can create a KW-IRS, VIO or FRSC portal account. Bridger
  Operations accounts are invite-only when `BRIDGER_PUBLIC_DEMO=true` (the image default): sign-up for that
  workspace is refused with 403 and the sign-up page does not offer it. **Enter as Ops (demo)** still works.
- **Demo access:** the four "Enter as … (demo)" buttons call `POST /api/auth/demo-login` (public demo only, 30 per
  client IP per minute). The session is a normal one with that workspace's permissions; audit rows name the
  workspace. No demo password is needed or shown: `DEMO_ACCOUNT_PASSWORD` is not a Space secret (if unset, a random
  one is generated at each start).
- **Fault injection** (`/sim/admin/faults`) is locked on the public demo; the built-in DRV-DEMO-007/008 outages
  still work.

## Local Docker check (optional)

```powershell
docker build -t bridger:local .
docker run --rm -p 7860:7860 bridger:local                         # no key: labelled deterministic fallback
docker run --rm -p 7860:7860 --env-file .env -e PORT=7860 -e SANDBOX_URL= bridger:local   # with your key
# open http://localhost:7860/
```

`--env-file .env` passes your local settings. Clearing `SANDBOX_URL` makes the app derive it from `PORT`
inside the container.
