# DocStore

Sell documents of any type. Buyers preview page 1, pay with Razorpay and download the original.
Product rules are in `CLAUDE.md`; design decisions are in `docs/DECISIONS.md`.

**Status:** Phase 1 (foundation). There are no catalog, upload or payment features yet.

## First-time setup

You need Node 26 or newer.

```powershell
npm install
Copy-Item .env.example .env
```

Then fill in `.env` using the two sections below. Never commit `.env`.

### 1. Neon database

1. Sign in at <https://console.neon.tech> and click **New Project**.
2. Name it `docstore`. Pick the **AWS Asia Pacific (Singapore)** region (`aws-ap-southeast-1`), and
   later create the Render service in Singapore too, so the API and database are close together.
3. Click **Create**. Neon makes a default branch called `production`.
4. Click **Connect** on the project page. You will copy two connection strings:
   - With connection pooling **on**, the host contains `-pooler`. Paste it as `DATABASE_URL`.
   - With connection pooling **off**, the host has no `-pooler`. Paste it as `DIRECT_URL`.
5. In `DATABASE_URL`, change `sslmode=require` to `sslmode=verify-full` (this also avoids a warning
   from the Postgres driver). Leave `DIRECT_URL` as `sslmode=require`.

You do not need a test branch yet. It is needed for Phase 3 (see `docs/DECISIONS.md`).

### 2. Cloudflare R2 bucket

1. Sign in at <https://dash.cloudflare.com> and open **Storage & databases > R2 > Overview**.
2. If R2 is not enabled yet, complete the subscription checkout. Standard storage includes a free
   tier (10 GB stored per month, free downloads), but the checkout may ask for a payment method.
3. Click **Create bucket**. Name it `docstore-private`, choose the **Asia-Pacific** location hint and
   **Standard** storage class, then click **Create bucket**.
4. Open the bucket, go to **Settings**, and check that it is private:
   - **Public Development URL** is disabled (the button offered is **Enable**). Do not enable it.
   - **Custom Domains** lists nothing.
5. Go back to the R2 Overview page. Under **Account Details**, click **Manage** next to
   **API Tokens**, then **Create Account API token**.
6. Name it `docstore-backend`. Under Permissions choose **Object Read & Write**, then
   **Apply to specific buckets only** and select `docstore-private`. Click **Create API Token**.
7. Copy these into `.env` now; the secret is shown only once:
   - **Access Key ID** to `R2_ACCESS_KEY_ID`
   - **Secret Access Key** to `R2_SECRET_ACCESS_KEY`
   - From the S3 endpoint `https://<ACCOUNT_ID>.r2.cloudflarestorage.com`, the `<ACCOUNT_ID>` part
     to `R2_ACCOUNT_ID`

### 3. Create the tables and check the setup

```powershell
npm run db:migrate
npm run check:services
```

Every line of the second command should say `PASS`.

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
