# Deploy LAUNDROMAT on Namecheap cPanel

Target account from the screenshots:

| Item | Value |
|---|---|
| cPanel user | `spinvedl` |
| Home directory | `/home/spinvedl` |
| Primary domain | `spineaselaundry.com` |
| API hostname | `api.spineaselaundry.com` |
| Frontend app root | `/home/spinvedl/laundromat-web` |
| Backend app root | `/home/spinvedl/laundromat-api` |

Change the cPanel password shown in the screenshot before doing anything else.
Do not put that password in a ZIP, source file, chat message, or support ticket.

## What is in the deployment package

| File | Purpose |
|---|---|
| `laundromat-cpanel-frontend.zip` | Pre-built Next.js website for cPanel Setup Node.js App |
| `laundromat-cpanel-backend.zip` | FastAPI API for cPanel Setup Python App |
| `laundromat-cpanel-deployment.zip` | Both apps and this guide in one archive |
| `laundromat-deployment-source.zip` | Full source tree for a VPS or another host |

The cPanel frontend archive contains the locally generated `.next` production
build. It contains no `.env` file, database file, secret, or `node_modules`.
The full source archive intentionally does not contain `.next`.

## Read this before choosing the all-cPanel path

Namecheap shared hosting runs Python applications through Passenger, which is
WSGI. This API is FastAPI, which is ASGI. The backend archive includes a tested
`a2wsgi` bridge so normal HTTP requests work on cPanel.

The bridge has three limits:

1. WebSockets are not available. The TV board and order pages poll instead.
   This is already supported in the frontend. Leave `NEXT_PUBLIC_WS_URL` empty.
2. The in-process grace-period scheduler does not start. A cPanel Cron Job runs
   the same check every minute.
3. The cPanel package uses SQLite. That is suitable for one store with modest
   traffic. For multiple stores, high traffic, WebSockets, or multiple API
   workers, use the hybrid option at the end of this guide.

If you need true real-time updates or a multi-store deployment, use the hybrid
option. For a single laundromat, the all-cPanel setup below is enough.

---

## 1. Create the API subdomain

In cPanel:

1. Open **Domains** and create a subdomain named `api` for
   `spineaselaundry.com`.
2. Let cPanel create the document root. The usual value is
   `/home/spinvedl/public_html/api`.
3. Do not upload the backend into that document root. The Python application
   will live in `/home/spinvedl/laundromat-api`.

If cPanel asks for a document root, `public_html/api` is fine. It only acts as
the web entry point for the subdomain.

## 2. Create the Python application

In cPanel:

1. Open **Setup Python App** and click **Create Application**.
2. Set:
   - Python version: `3.12` or the newest 3.12 build offered.
   - Application root: `laundromat-api`
   - Application URL: `api.spineaselaundry.com`
   - Application startup file: `passenger_wsgi.py`
   - Entry point, if the form shows one: `application`
3. Click **Create**.
4. Copy the activation command cPanel shows. It will look like:

```bash
source /home/spinvedl/virtualenv/laundromat-api/3.12/bin/activate && cd /home/spinvedl/laundromat-api
```

Use the exact command from your screen, because the version folder can differ.

## 3. Upload the backend

1. Open **File Manager** and go to `/home/spinvedl`.
2. Create the folder `laundromat-api` if cPanel did not already create it.
3. Upload `laundromat-cpanel-backend.zip` into that folder.
4. Extract it there. The folder must look like this:

```text
/home/spinvedl/laundromat-api/
  app/
  passenger_wsgi.py
  cpanel_cron.py
  cpanel_backup.py
  requirements-cpanel.txt
  .env.cpanel.example
```

Do not create a nested `laundromat-api/laundromat-api` folder.

## 4. Install the Python dependencies

Open **Terminal** in cPanel and run the activation command from step 2.
Then:

```bash
python -m pip install --upgrade pip
pip install -r requirements-cpanel.txt
```

If `a2wsgi` or `bcrypt` fails to build, confirm the selected Python version is
3.12 and ask Namecheap support to enable the normal pip wheel support for that
version. Do not switch the app to a different Python major version halfway
through.

## 5. Create the backend environment file

In the backend folder, copy the example:

```bash
cp .env.cpanel.example .env
chmod 600 .env
```

Open `.env` and fill these values:

1. Generate a JWT secret:

```bash
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

2. Put the result in `JWT_SECRET`.
3. Leave `PAYSTACK_SECRET_KEY=unconfigured` for now. This lets the API start
   while card payments stay hidden. Replace it with `sk_test_...` or
   `sk_live_...` only when you are ready to test Paystack.
4. Confirm these values:

```dotenv
APP_ENV=production
DATABASE_URL=sqlite:////home/spinvedl/laundromat-api/laundromat.db
FRONTEND_URL=https://spineaselaundry.com
PUBLIC_API_URL=https://api.spineaselaundry.com/api/v1
CORS_ORIGINS=https://spineaselaundry.com,https://www.spineaselaundry.com
PAYSTACK_CALLBACK_URL=https://spineaselaundry.com/checkout/callback
SEED_DEMO=false
SMS_ENABLED=false
```

The four slashes in `sqlite:////home/...` are correct. They mean an absolute
path.

## 6. Create the database and the first owner

Still in the activated Python environment, run:

```bash
set -a
source .env
set +a

python -m app.scripts.seed
```

Then create the first owner. Replace the example password and PIN with real
values. Keep them private.

```bash
OWNER_EMAIL=owner@spineaselaundry.com \
OWNER_PASSWORD='ChooseAStrongPassword1' \
OWNER_PIN=1234 \
OWNER_NAME='Owner' \
python -m app.scripts.create_owner
```

The first account is created as `owner`. Catalogue deletion is restricted to a
super admin, so promote this account once:

```bash
SUPER_ADMIN_EMAIL=owner@spineaselaundry.com \
python -m app.scripts.promote_super_admin
```

The promotion is audited. Reload the admin page after signing in so the new
role appears in the interface.

Now restart the Python application from **Setup Python App**. Open:

```text
https://api.spineaselaundry.com/healthz
```

Expected response:

```json
{"ok":true,"env":"production","brand":"LAUNDROMAT"}
```

If it does not respond, check the Python App error log in cPanel and the
`stderr.log` file in the application root.

## 7. Create the Node.js application

In cPanel:

1. Open **Setup Node.js App** and click **Create Application**.
2. Set:
   - Node.js version: `20` or the newest 20.x offered.
   - Application mode: `Production`
   - Application root: `laundromat-web`
   - Application URL: `spineaselaundry.com`
   - Application startup file: `server.js`
3. Click **Create**.
4. Copy the activation command cPanel shows. It will look like:

```bash
source /home/spinvedl/nodevenv/laundromat-web/20/bin/activate && cd /home/spinvedl/laundromat-web
```

5. Upload `laundromat-cpanel-frontend.zip` into `/home/spinvedl` and extract it
   into `laundromat-web`. The folder must look like this:

```text
/home/spinvedl/laundromat-web/
  app/
  components/
  lib/
  public/
  .next/
  package.json
  package-lock.json
  server.js
  next.config.js
```

Do not upload it into `public_html`. Do not extract a nested folder.

## 8. Upload the locally built frontend

The cPanel frontend ZIP was built locally with:

```dotenv
NEXT_PUBLIC_API_URL=https://api.spineaselaundry.com/api/v1
NEXT_PUBLIC_WS_URL=
NEXT_PUBLIC_DEFAULT_COUNTRY=NG
```

Upload `laundromat-cpanel-frontend.zip` into `/home/spinvedl` and extract it
into `/home/spinvedl/laundromat-web`. The resulting folder must contain
`package.json`, `package-lock.json`, `server.js`, `public/`, and `.next/`
directly. Do not extract a nested folder.

The `.next` folder was built on the development computer to avoid CloudLinux
process-limit errors such as `EAGAIN` and `EPERM`. Do not run `npm run build`
on the cPanel server.

Activate the Node.js application's virtual environment, then install only the
runtime dependencies:

```bash
npm ci --omit=dev
```

This installs runtime packages but does not compile Next.js. Do not upload
Windows `node_modules`; native packages must match the cPanel server's Linux
environment.

Restart the Node.js application from **Setup Node.js App**.

## 9. SSL and DNS

1. Open **SSL/TLS Status** in cPanel.
2. Run AutoSSL for `spineaselaundry.com`, `www.spineaselaundry.com`, and
   `api.spineaselaundry.com`.
3. Wait until all three show a valid certificate.
4. Open `https://spineaselaundry.com/` and confirm the site loads over HTTPS.

If the root domain still shows a placeholder page, remove the old
`public_html/index.html` or default placeholder file. The Node.js application
should handle the root domain after a restart.

## 10. Add the cron jobs

cPanel Cron Jobs should run as the `spinvedl` user. Replace the virtualenv path
with the exact path from the Python activation command.

Grace-period check, every minute:

```cron
* * * * * /home/spinvedl/virtualenv/laundromat-api/3.12/bin/python /home/spinvedl/laundromat-api/cpanel_cron.py >> /home/spinvedl/laundromat-api/cron.log 2>&1
```

Daily SQLite backup at 02:15:

```cron
15 2 * * * /home/spinvedl/virtualenv/laundromat-api/3.12/bin/python /home/spinvedl/laundromat-api/cpanel_backup.py >> /home/spinvedl/laundromat-api/backup.log 2>&1
```

Backups land in `/home/spinvedl/laundromat-api/backups`. Download them off the
host regularly. A backup that only lives on the same server is not a backup.

If cPanel refuses a one-minute cron, use five minutes. Grace-period transitions
will be less precise, but the application will still work.

## 11. Test the deployment

Run these checks in order:

1. `https://api.spineaselaundry.com/healthz` returns the JSON health response.
2. `https://spineaselaundry.com/` loads the public site.
3. `https://spineaselaundry.com/store` shows products and no footer.
4. Register a customer and make a booking.
5. Sign in at `/staff/login` with the owner account.
6. Open `/admin`, then **Catalogue**. The super admin sees Delete. An owner or
   staff account does not.
7. Open the staff store preview. It stays in the same tab and has no customer
   checkout.
8. Open `/tv?token=...` after provisioning a TV device token. It updates by
   polling, not WebSockets.
9. Check the browser console for CORS or mixed-content errors. There should be
   none.

## 12. Paystack and Google sign in later

When a real Paystack key is ready, edit `.env`:

```dotenv
PAYSTACK_SECRET_KEY=sk_test_...
```

Restart the Python app. In the Paystack dashboard set the webhook to:

```text
https://api.spineaselaundry.com/api/v1/webhooks/paystack
```

For Google sign in, create a Web application OAuth client and add:

```text
Authorized redirect URI:
https://api.spineaselaundry.com/api/v1/auth/google/callback

Authorized JavaScript origin:
https://spineaselaundry.com
```

Put the client ID and secret in `.env`, restart the Python app, and test in a
private window.

## 13. Troubleshooting

| Symptom | Check |
|---|---|
| API returns 503 | Python app started, `passenger_wsgi.py` at app root, dependencies installed, `.env` present, app restarted |
| API returns 500 | `JWT_SECRET` set to at least 32 characters, `PAYSTACK_SECRET_KEY` non-empty (`unconfigured` is allowed), database path writable |
| Browser says CORS blocked | `CORS_ORIGINS` contains the exact scheme and host, including `www` if used. Restart the Python app. |
| Frontend calls `localhost` | The `.next` archive was built with the wrong API variables. Rebuild locally with the values in step 8 and upload a new archive. |
| Node app returns 503 | `server.js` is the startup file, `.next` was extracted at the app root, `npm ci --omit=dev` completed, and the app was restarted |
| Login works but pages empty | API base URL wrong, or the API database was not seeded. Run `python -m app.scripts.seed` again. |
| `database is locked` | cPanel is running multiple API workers against SQLite. Reduce workers or move to PostgreSQL. |
| WebSocket errors in console | Expected on cPanel. Leave `NEXT_PUBLIC_WS_URL` empty and rely on polling. |
| TV or orders do not refresh instantly | Expected. They poll every 5 to 15 seconds. |
| Admin has no Delete button | Sign in as the super admin and reload the page. Owners and staff cannot delete. |

## 14. Hybrid option, recommended for real-time or growth

Use the cPanel frontend and put the FastAPI backend on a host that supports
ASGI, WebSockets, and PostgreSQL. A small VPS or a managed Python service is
enough. The existing `deploy/` Docker files can run the backend and database.

On the API host set:

```dotenv
APP_ENV=production
DATABASE_URL=postgresql+psycopg2://...
JWT_SECRET=...
PAYSTACK_SECRET_KEY=unconfigured
FRONTEND_URL=https://spineaselaundry.com
PUBLIC_API_URL=https://api.spineaselaundry.com/api/v1
CORS_ORIGINS=https://spineaselaundry.com,https://www.spineaselaundry.com
PAYSTACK_CALLBACK_URL=https://spineaselaundry.com/checkout/callback
```

Point the `api` DNS record at that host, enable TLS, and use
`requirements.txt` instead of `requirements-cpanel.txt`.

On cPanel, rebuild the frontend with:

```dotenv
NEXT_PUBLIC_API_URL=https://api.spineaselaundry.com/api/v1
NEXT_PUBLIC_WS_URL=wss://api.spineaselaundry.com/ws
NEXT_PUBLIC_DEFAULT_COUNTRY=NG
```

This restores instant TV and order updates. It also removes the SQLite and
single-process limits.

## 15. Security checklist

1. Change the cPanel password from the screenshot now.
2. Keep `.env` at permission `600` and outside `public_html`.
3. Never upload `laundromat.db` or a backup into `public_html`.
4. Use HTTPS on both the site and the API.
5. Replace the Paystack `unconfigured` value only with a real key.
6. Keep the owner password and PIN private.
7. Download database backups off the host regularly.
8. If you later move to PostgreSQL, stop the API before copying the SQLite
   database for the final migration.
