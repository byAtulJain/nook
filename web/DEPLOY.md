# Deploying the Nook Notch Web Stack

`web/` is a self-contained full-stack Node 22 + Express + React + PostgreSQL service that powers the Nook Notch landing page, community feature wishlist, release waitlist, and feedback inbox.

## Architecture

- **Frontend**: Static bundle built with `esbuild` into `dist/client/` (React 18, GSAP, Lenis, Lucide, bundled local media assets under `/media/`).
- **Backend**: Single lightweight `web` container (Express + Zod + Helmet + `pg`) bundled into `dist/server/index.js`, serving both `/api/*` and the static client.
- **Database**: Connects to your **existing external PostgreSQL server** via `DATABASE_URL`.
  - If `DATABASE_URL` omits a database name (for example `postgresql://postgres:YOUR_PASSWORD@host.docker.internal:5432` or `.../`), Nook Notch automatically targets the isolated **`nook_web`** database instead of the shared default `postgres` database.
  - On first boot, if the target database does not exist yet (`3D000`), the server connects once to `/postgres`, creates the database (`CREATE DATABASE "nook_web"`), and idempotently executes `schema.sql` and `seed.sql` (6 curated roadmap items).
- **Plain HTTP & HTTPS toggle (`USE_HTTPS`)**:
  - Default `USE_HTTPS=false` disables HSTS, `Cross-Origin-Opener-Policy`, `Origin-Agent-Cluster`, and CSP `upgrade-insecure-requests` so direct `http://YOUR_SERVER_IP:3000` access works cleanly without browser console warnings or forced HTTPS redirects.
  - Flip `USE_HTTPS=true` once you place the container behind an HTTPS reverse proxy (Nginx + Certbot or Caddy).

---

## 1. Local Development Preview (No Postgres Required)

```powershell
Set-Location web
npm.cmd install
npm.cmd run typecheck
npm.cmd run build
npm.cmd test
npm.cmd start
```

When `DATABASE_URL` is unset and `NODE_ENV !== 'production'`, the server automatically uses an in-memory repository pre-seeded with the same 6 roadmap features so you can preview locally on Windows without installing PostgreSQL.

Open `http://localhost:3000` and check `http://localhost:3000/api/health`.

> Optional isolated Docker Postgres for local testing: `docker compose --profile local-db up -d --build` (set `DATABASE_URL=postgresql://nook:CHANGE_ME_LOCAL_ONLY@db:5432/nook_web` in `.env`).

---

## 2. Manual Deployment on Any Linux VPS (External PostgreSQL + Plain HTTP)

### Prerequisites
- Ubuntu/Debian Linux VPS with Docker Engine & Docker Compose plugin (`docker compose version`)
- Existing PostgreSQL server reachable from the `web` container (via `host.docker.internal:5432` thanks to `extra_hosts: host-gateway`, or via your database host/IP)
- Firewall allows port `3000` while serving directly over plain HTTP:
  ```bash
  sudo ufw allow 3000/tcp
  sudo ufw status
  ```
  > If PostgreSQL runs directly on the VPS host and listens on Docker's bridge interface (`host.docker.internal`), ensure PostgreSQL's `listen_addresses` and `pg_hba.conf` allow connections from Docker's subnet (`172.16.0.0/12`) and UFW permits `5432/tcp` from the Docker bridge interface (`docker0` / `br-+`) without exposing `5432` publicly if not desired.

### Quick Start
```bash
mkdir -p /home/ubuntu/nook-notch-web
cd /home/ubuntu/nook-notch-web

# Copy the repository's web/ directory contents here, then create .env:
cp .env.example .env
chmod 600 .env
# Edit .env and set your real DATABASE_URL (never commit .env!):
#   DATABASE_URL='postgresql://postgres:YOUR_PASSWORD@host.docker.internal:5432/nook_web'
#   APP_PORT=3000
#   USE_HTTPS=false

# Default Compose starts ONLY the lean `web` container (external Postgres mode):
docker compose up -d --build --remove-orphans

# Verify container health and PostgreSQL connectivity:
curl -sf http://127.0.0.1:3000/api/health
```

Expected response:
```json
{"ok":true,"service":"nook-notch-web","storage":"postgres","timestamp":"..."}
```

Once healthy, open `http://YOUR_SERVER_IP:3000` in your browser.

---

## 3. Automated CI/CD with GitHub Actions

`.github/workflows/deploy-web.yml` runs on every push to `main` affecting `web/**`:

1. **`ci-web` (always runs)**: `npm ci`, `npm run typecheck`, `npm run build`, `npm test`, and `docker build -t nook-notch-web:ci ./web`.
2. **`deploy-web` (runs when enabled)**: Syncs `web/` to your VPS over SSH, writes `.env` safely via stdin (`umask 077`, never echoing `DATABASE_URL` to logs), rebuilds and restarts the `web` container with `docker compose up -d --build --remove-orphans`, and verifies `/api/health` returns `"storage":"postgres"`.

### Repository Variables (Settings → Secrets and variables → Actions → Variables)

| Name | Required | Default / Example | Purpose |
| --- | --- | --- | --- |
| `WEB_DEPLOY_ENABLED` | Yes (to deploy) | `true` | Gate that enables the `deploy-web` job on pushes to `main` |
| `USE_HTTPS` | No | `false` | Keep `false` on plain HTTP `IP:3000`; set `true` after enabling HTTPS |
| `DEPLOY_PATH` | No | `/home/ubuntu/nook-notch-web` | Target directory on VPS |
| `APP_PORT` | No | `3000` | Host port mapped to container port `3000` |
| `SERVER_PORT` | No | `22` | SSH port |

### Repository Secrets (Settings → Secrets and variables → Actions → Secrets)

| Name | Required | Example | Purpose |
| --- | --- | --- | --- |
| `SERVER_HOST` | Yes | `YOUR_SERVER_IP` or `nook.example.com` | VPS IP or hostname |
| `SERVER_USER` | Yes | `ubuntu` | SSH username with Docker permissions |
| `SERVER_SSH_KEY` | Yes | `-----BEGIN OPENSSH PRIVATE KEY-----...` | Dedicated Ed25519 private key for CI deploys |
| `DATABASE_URL` | Yes | `postgresql://postgres:YOUR_PASSWORD@host.docker.internal:5432/nook_web` | External PostgreSQL connection URI (written to `$DEPLOY_PATH/.env`) |

> Tip: Create a dedicated deploy key (`ssh-keygen -t ed25519 -C "nook-web-deploy" -f nook_deploy`), add `nook_deploy.pub` to `~/.ssh/authorized_keys` on the VPS, ensure the user is in the `docker` group (`sudo usermod -aG docker $USER`), and ensure `rsync` is installed on the VPS (`sudo apt-get install -y rsync`).

---

## 4. Future HTTPS Upgrade Path (Nginx + Certbot or Caddy)

When you attach a domain name later:

1. **Point DNS** (`A` record) for `nook.yourdomain.com` to `YOUR_SERVER_IP`.
2. **Configure Nginx + Certbot (or Caddy)** to reverse-proxy `127.0.0.1:3000`:

### Option A — Nginx + Certbot

`/etc/nginx/sites-available/nook-web`:
```nginx
server {
    listen 80;
    server_name nook.yourdomain.com;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Enable and issue TLS certificate:
```bash
sudo ln -sf /etc/nginx/sites-available/nook-web /etc/nginx/sites-enabled/nook-web
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d nook.yourdomain.com
```

### Option B — Caddy (Automatic Let's Encrypt TLS)

`/etc/caddy/Caddyfile`:
```caddyfile
nook.yourdomain.com {
    encode zstd gzip
    reverse_proxy 127.0.0.1:3000
}
```

Reload Caddy:
```bash
sudo systemctl reload caddy
```

3. **Enable strict HTTPS headers**:
   - Set GitHub Actions repository variable `USE_HTTPS=true` (and `USE_HTTPS=true` in `.env` for manual deploys).
   - This turns on HSTS, `Cross-Origin-Opener-Policy: same-origin`, `Origin-Agent-Cluster`, and CSP `upgrade-insecure-requests`.
4. **Bind port 3000 to localhost only**:
   - In `web/docker-compose.yml`, switch the port mapping from `"${APP_PORT:-3000}:3000"` to `"127.0.0.1:${APP_PORT:-3000}:3000"` and redeploy.
   - Close direct public access to port `3000` in UFW so all public traffic enters via Nginx/Caddy on ports `80`/`443`:
     ```bash
     sudo ufw allow 'Nginx Full'
     sudo ufw delete allow 3000/tcp
     ```

---

## 5. Operations & Database Backups

```bash
# Inspect web container logs
docker compose logs -f web

# Create a PostgreSQL backup of the isolated nook_web database
pg_dump "postgresql://postgres:YOUR_PASSWORD@127.0.0.1:5432/nook_web" > nook-web-backup-$(date +%F).sql

# Restore a backup
psql "postgresql://postgres:YOUR_PASSWORD@127.0.0.1:5432/nook_web" < nook-web-backup-YYYY-MM-DD.sql
```
