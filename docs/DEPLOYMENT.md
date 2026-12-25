# Staging deployment: Render (backend) and Vercel (frontend)

This is a **staging** site for testing. It cannot take money. See "Not ready for real money".

The Render image has been built by Render. A full run of the deployed site has not been verified, and
the image has never been built on the development machine (Docker is not installed).

## Before you start

- A **separate Supabase project for staging**, with its own private bucket `docstore-private`
  (README, steps 1 and 2). Do not point staging at your development database. A bucket is marked
  with the `APP_ENVIRONMENT` that first used it, and the server refuses to start on a mismatch.
- A Daily account: API key and subdomain. The deployed server refuses the fake video provider.
- New values for this site only, never copied from development:
  - `SESSION_SECRET` and `ORDER_TOKEN_SECRET`: run this twice and use one value for each:
    `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`
  - `ADMIN_PASSWORD_HASH`: run `npm run admin:hash-password`. It prints
    `ADMIN_PASSWORD_HASH='scrypt$...'`. In the Render dashboard paste **only the part inside the
    quotes**.
- The code pushed to GitHub, on the branch you will deploy.

## Order of steps

1. Create the tables in the staging database (see "Migrations").
2. **Render first.** New > Blueprint, pick this repository, check the branch. Render reads
   [render.yaml](../render.yaml) and asks for the values marked "typed by you" below.
   - You do not know the Vercel address yet. Choose the Vercel project name now and set
     `FRONTEND_ORIGIN` to `https://<that-name>.vercel.app`. You will check it in step 5.
3. Wait for the build and open `https://<service>.onrender.com/health`. It must answer
   `{"status":"ok"}`. Then open `/ready`, which also checks the database.
4. In [frontend/vercel.json](../frontend/vercel.json) the `/api` rewrite must point at your service:
   `https://<service>.onrender.com/:path*` (see "Staging addresses"). Change it, commit and push if
   yours differs.
5. **Then Vercel.** Add New > Project, import the repository, and use the settings below. After the
   first deploy compare the address Vercel gave you with `FRONTEND_ORIGIN` on Render. If they
   differ, correct it on Render (no path, no trailing slash) and let Render redeploy.
6. Run the smoke tests.

### Vercel project settings

| Setting                                            | Value                                                                |
| -------------------------------------------------- | -------------------------------------------------------------------- |
| Root Directory                                     | `frontend`                                                           |
| Include source files outside of the Root Directory | must stay **enabled**                                                |
| Framework (Application) Preset                     | Vite                                                                 |
| Install Command                                    | leave at the default, no override (`vercel.json` sets it, see below) |
| Build Command                                      | leave at the default, no override                                    |
| Output Directory                                   | leave at the default (`dist`)                                        |
| Node.js Version                                    | 26.x (the repository asks for Node 26 or newer)                      |
| `NODE_ENV`                                         | **must not be set** (the build tools would not be installed)         |
| Other environment variables                        | none. In particular no `VITE_API_URL` (the site uses its own `/api`) |

**Why the install skips scripts.** With Root Directory `frontend`, npm installs only the frontend
workspace, but it still runs the root `postinstall`. That runs `prisma generate` (backend only),
whose tool is not installed there, so the install failed with `prisma: command not found`.
`frontend/vercel.json` therefore sets `npm install --ignore-scripts`. The frontend needs neither
Prisma nor a built `shared` package (it imports only types from it). If it ever imports a value from
`@docstore/shared`, the Vercel build will fail until shared is built there too. Local installs and
the backend Docker build are unchanged.

The app uses a hash router (`#/sessions`), so the server is only ever asked for `/` and static
files. No "send every path to index.html" rule is needed, and there is none.

Vercel **preview** deployments have other addresses than `FRONTEND_ORIGIN`, so admin sign-in and
booking fail on them. Test on the production address.

## Environment variables

"Typed by you" means `sync: false` in `render.yaml`. Render asks for these only when the Blueprint
is first created; later, change them under the service's **Environment** tab.

### Render (backend)

| Name                            | Needed   | Secret | Where it comes from | What it does; example                                                            |
| ------------------------------- | -------- | ------ | ------------------- | -------------------------------------------------------------------------------- |
| `NODE_ENV`                      | required | no     | render.yaml         | `production`: secure admin cookie, refuses the test stub and fake video          |
| `APP_ENVIRONMENT`               | required | no     | typed by you        | `development` or `production` only; use `production` with a new staging project  |
| `DATABASE_URL`                  | required | yes    | typed by you        | Supabase session pooler; `postgresql://postgres.REF:PASSWORD@HOST:5432/postgres` |
| `DIRECT_URL`                    | see note | yes    | typed by you        | Migrations only; same format. The server does not read it                        |
| `SUPABASE_S3_ENDPOINT`          | required | no     | typed by you        | `https://REF.storage.supabase.co/storage/v1/s3`                                  |
| `SUPABASE_S3_REGION`            | required | no     | typed by you        | `ap-south-1`                                                                     |
| `SUPABASE_S3_ACCESS_KEY_ID`     | required | yes    | typed by you        | Storage key id                                                                   |
| `SUPABASE_S3_SECRET_ACCESS_KEY` | required | yes    | typed by you        | Storage key secret                                                               |
| `STORAGE_BUCKET`                | required | no     | render.yaml         | `docstore-private`                                                               |
| `ADMIN_PASSWORD_HASH`           | required | yes    | typed by you        | `scrypt$...`, no quotes                                                          |
| `SESSION_SECRET`                | required | yes    | typed by you        | 32+ random characters                                                            |
| `ORDER_TOKEN_SECRET`            | required | yes    | typed by you        | 32+ random characters; changing it breaks every booking link                     |
| `FRONTEND_ORIGIN`               | required | no     | typed by you        | `https://your-project.vercel.app`                                                |
| `VIDEO_PROVIDER`                | optional | no     | render.yaml         | default `fake`; here `daily`                                                     |
| `DAILY_API_KEY`                 | required | yes    | typed by you        | Needed with `daily`                                                              |
| `DAILY_DOMAIN`                  | required | no     | typed by you        | Subdomain only: `mycompany`                                                      |
| `DEV_PAYMENT_STUB`              | optional | no     | render.yaml         | `false`. The server will not start if `true` here                                |
| `TRUST_PROXY`                   | optional | no     | render.yaml         | `loopback,linklocal,uniquelocal`; empty ignores the hop counts                   |
| `PUBLIC_IP_HOPS`                | optional | no     | render.yaml         | default 1; here `2`                                                              |
| `ADMIN_IP_HOPS`                 | optional | no     | render.yaml         | default 2                                                                        |
| `LOG_LEVEL`                     | optional | no     | render.yaml         | default `info`                                                                   |
| `HOST`, `PORT`                  | optional | no     | not set             | defaults `0.0.0.0` and `3000`; Render supplies `PORT`                            |
| `DATABASE_CA_PATH`              | optional | no     | the Docker image    | `backend/certs/supabase-ca.crt`; TLS is always verified                          |
| `MAX_UPLOAD_BYTES`              | optional | no     | not set             | default and maximum `52428800` (50 MB)                                           |
| `SOFFICE_PATH`                  | optional | no     | not set             | default `soffice`                                                                |
| `SESSION_HOLD_MINUTES`          | optional | no     | not set             | default 10                                                                       |
| `SESSION_MIN_LEAD_MINUTES`      | optional | no     | not set             | default 30                                                                       |
| `SESSION_JOIN_EARLY_MINUTES`    | optional | no     | not set             | default 10                                                                       |

`DIRECT_URL` is not used on the free plan. It is there for the paid plan's pre-deploy step.

### Staging addresses (examples)

- Frontend (Vercel): `https://doc-hub-bay.vercel.app`
- Backend (Render): `https://dochub-wrs7.onrender.com`, the `/api` rewrite in `frontend/vercel.json`

`FRONTEND_ORIGIN` is scheme and host (and port, if any) only: `https://doc-hub-bay.vercel.app`. No path
and no trailing slash, or the server will not start.

### Vercel (frontend)

None. `VITE_API_URL` is the only one the frontend reads (optional, public) and it stays unset.

### Never on a server

`TEST_DATABASE_URL`: the tests empty that database.

### What `APP_ENVIRONMENT` and `NODE_ENV` change

There is no `staging` value. `APP_ENVIRONMENT` does two things: it must match the marker in the
bucket, and `production` (in it **or** in `NODE_ENV`) refuses `DEV_PAYMENT_STUB=true` and
`VIDEO_PROVIDER=fake`. The Docker image runs with `NODE_ENV=production`, so both are refused on
Render whatever `APP_ENVIRONMENT` says. Do not set `NODE_ENV=development` on a public server to get
round this: anyone could then mark an order paid, and the admin cookie would not be `Secure`.

## Migrations

Migrations run `prisma migrate deploy`. Never run `migrate dev` or `migrate reset` against this
database, and never run migrations when the server starts.

**Free plan (now):** Render does not offer the pre-deploy step on free services, so run it from your
computer. Do this before the first deploy, and before pushing any commit that adds a migration.
In PowerShell, from the repository root:

```powershell
$env:DIRECT_URL = Read-Host 'Staging DIRECT_URL'
$env:DATABASE_CA_PATH = 'backend/certs/supabase-ca.crt'
npm run db:migrate
Remove-Item Env:DIRECT_URL, Env:DATABASE_CA_PATH
```

The variable you set here wins over the one in your `.env`. Read the host name Prisma prints and
check it is the **staging** project.

**Paid plan (later):** uncomment `preDeployCommand: npm run db:migrate` in `render.yaml`. Render
then migrates before each new version starts, and a failed migration stops the deploy.

## PUBLIC_IP_HOPS=2 and checking it

Every browser request passes Vercel and then Render, so the client's address is the second from the
right in `X-Forwarded-For`. `render.yaml` sets `PUBLIC_IP_HOPS=2`, `ADMIN_IP_HOPS=2` and
`TRUST_PROXY`. Render's behaviour is not well documented, so check it once:

1. Set `LOG_LEVEL=debug` on Render and sign in to the admin page on the Vercel site.
2. In the logs find `admin login attempt`. `client` must be your own public IP (search "what is my
   IP"). `peer` should be a Vercel address.
3. If `client` is a Vercel or private address, tell the developer: do not guess a number.
4. Set `LOG_LEVEL` back to `info`. These debug lines contain IP addresses.

A direct call to the `onrender.com` address can forge the header and dodge the rate limits
(docs/DECISIONS.md). That is still open.

## Smoke tests

Use the Vercel address.

1. **Home page** loads, with no errors in the browser console.
2. **API through Vercel:** `/api/health` answers `{"status":"ok"}`.
3. **Admin sign-in** at `#/admin`. In the browser's developer tools the cookie
   `__Host-docstore_session` is `Secure`, `HttpOnly`, `SameSite=Lax`. Reload: still signed in. Sign
   out works.
4. **Upload** a PDF, then a Word file, an Excel file, a PowerPoint file and an image. Each preview
   should turn ready. Publish, open `#/browse` in a private window and check only page 1 is shown.
   - If the upload itself fails with a CORS error, the Supabase bucket needs a CORS rule allowing
     `PUT` from your Vercel address.
   - Watch Render's **Metrics** and **Logs** during office files: a restart usually means it ran
     out of memory.
5. **Booking page:** at `#/admin/sessions` create a slot at least 30 minutes ahead. In a private
   window open `#/sessions` and hold it with any email. It shows as held, and the hold ends after 10
   minutes.
6. **Session room: cannot be tested on this site yet.** A room is made only for a paid booking, and
   there is no way to pay here (no Razorpay, and the test stub is refused). Until Razorpay test mode
   is built, test Daily on your own computer: `VIDEO_PROVIDER=daily`, `DEV_PAYMENT_STUB=true`,
   book, mark as paid, join. That does not test the deployed security headers.
7. **Wake-up:** leave the site alone for 20 minutes, then open `#/browse`. You should see "The
   server is waking up", then the page by itself within about a minute.

## Troubleshooting

- **Logs are JSON in production**, one object per line (`level` 30 is info, 40 warn, 50 error,
  60 fatal). Pretty printing happens only on a development computer.
- **`NODE_ENV` must be `production` on Render.** A value in the dashboard overrides the Docker
  image's. `development` leaves the admin cookie without `Secure` and, unless `APP_ENVIRONMENT` is
  `production`, allows the test stub and fake video. Check the service's **Environment** tab.
- **`FRONTEND_ORIGIN must be an origin only`:** remove the path or trailing slash.
- **`storage bucket check failed`:** check the storage endpoint, region and keys, and that the
  bucket was not first used with another `APP_ENVIRONMENT`.

## Not ready for real money

- The Razorpay phase is not built. Nobody can pay or download.
- A free Render service sleeps after 15 minutes without traffic and takes about a minute to wake.
  While asleep, its background jobs (previews, video rooms, clean-up) do not run. Payments need an
  always-on paid plan.
- Vercel's Hobby plan is for non-commercial use only. Selling needs Pro.
- Terms, Privacy, Refunds and Contact are placeholders that go to the home page.
- LibreOffice's memory use is unmeasured. The free plan has 512 MB, and the preview renderer alone
  may use up to 768 MB of JavaScript heap on a hostile or huge file.
- Daily has not been checked with a real call, and neither have the camera and microphone headers.
- The Docker image, real LibreOffice conversion and the client-IP hop counts are unverified until
  you run them here.

## Rollback

- **Render:** service > **Events** > pick the last good deploy > **Rollback**. This turns off
  auto-deploy; turn it on again after fixing. Or `git revert` the bad commit and push.
- **Vercel:** project > **Deployments** > the last good one > **Promote** (or **Instant Rollback**).
- **Database:** migrations are not undone by a rollback. The old code must work with the new
  tables; if it cannot, fix forward with a new migration. The free Supabase plan has no
  point-in-time recovery, so export anything you care about before a migration.
