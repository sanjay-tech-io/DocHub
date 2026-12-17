# DocStore

Sell documents of any type. Buyers preview page 1, pay with Razorpay and download the original.
Product rules are in `CLAUDE.md`; design decisions are in `docs/DECISIONS.md`.

**Status:** Phase 1 (foundation, on Supabase). There are no catalog, upload or payment features yet.

## First-time setup

You need Node 26 or newer.

```powershell
npm install
Copy-Item .env.example .env
```

Then fill in `.env` using the two sections below. Never commit `.env`.

### 1. Supabase project and database

1. Sign in at <https://supabase.com/dashboard> and create a project named `docstore`. Pick a region
   close to the Render service (Singapore or Mumbai) and save the database password.
2. Click **Connect** at the top of the project. Choose **Session pooler** (port 5432). Copy the
   string into both `DATABASE_URL` and `DIRECT_URL`, replacing `[YOUR-PASSWORD]`. URL-encode special
   characters in the password.
3. Open **Project Settings > Data API** and switch the Data API off. The backend is the only client,
   and this closes the public REST door to the tables. (The migration also enables row level
   security on every table, so the tables stay closed even if the Data API is switched on later.)
4. Certificate checking is always on. If the app or `check:services` reports a certificate error,
   download the CA certificate under **Database Settings > SSL Configuration**, save it as
   `backend/certs/supabase-ca.crt`, and set `DATABASE_CA_PATH=backend/certs/supabase-ca.crt`.

### 2. Supabase Storage bucket

1. Open **Storage** and click **New bucket**. Name it `docstore-private`. Leave **Public bucket**
   off. Turn on **Restrict file size** and set it to 50 MB. Create it. Do not add any policies:
   the backend reaches the bucket through the S3 keys, which need none.
2. Open **Storage > S3 Configuration**. Copy the **Endpoint** to `SUPABASE_S3_ENDPOINT` and the
   **Region** to `SUPABASE_S3_REGION`.
3. Click **New access key**, name it `docstore-backend`, and copy the two values into
   `SUPABASE_S3_ACCESS_KEY_ID` and `SUPABASE_S3_SECRET_ACCESS_KEY`. The secret is shown once. These
   keys bypass RLS, so they must never reach the frontend.
4. Your plan's global upload limit also applies. The free plan allows 50 MB per file.

### 3. Create the tables and check the setup

```powershell
npm run db:migrate
npm run check:services
```

Every line of the second command should say `PASS`.

### 4. Seller login and environment (Phase 2)

Add these to `.env` (see `.env.example`):

1. `APP_ENVIRONMENT=development`. Use a **different bucket** for production with
   `APP_ENVIRONMENT=production`. The server writes a marker into the bucket and refuses to start
   against a bucket marked for the other environment.
2. Run `npm run admin:hash-password`, type your seller password (12+ characters) and paste the line
   it prints into `.env` as `ADMIN_PASSWORD_HASH`. Keep the single quotes.
3. `SESSION_SECRET`: any random string of 32+ characters.
4. Run `npm run db:migrate` again (it adds the Phase 2 tables), then `npm run check:services`. The
   "Signed upload" lines check browser uploads and CORS against your real bucket.

The seller area is at `http://localhost:5173/#/admin`. In development Vite forwards `/api/*` to the
backend. On Vercel, edit `frontend/vercel.json` and replace `REPLACE-WITH-YOUR-RENDER-SERVICE` with
your Render address so the same forwarding happens there (this keeps the login cookie first-party).

## Run it

In two terminals:

```powershell
npm run dev:backend    # http://localhost:3000/health and /ready
npm run dev:frontend   # http://localhost:5173
```

The page should say **API is up**.

## Checks

```powershell
npm run lint
npm run typecheck
npm test
```

## Docker and LibreOffice memory

Install [Docker Desktop](https://www.docker.com/products/docker-desktop/), then from this folder:

```powershell
docker build -f backend/Dockerfile -t docstore-backend .
docker run --rm --env-file .env -e NODE_ENV=production -p 3000:3000 docstore-backend
docker run --rm --memory=2g docstore-backend node backend/scripts/measure-lo-memory.mjs
```

The third command reports the peak memory needed to convert large Word, Excel and PowerPoint files.
Your own largest real files give a better answer than the synthetic ones:

```powershell
docker run --rm --memory=2g -v "${PWD}/samples:/samples:ro" docstore-backend node backend/scripts/measure-lo-memory.mjs /samples/big.docx /samples/big.xlsx /samples/big.pptx
```
