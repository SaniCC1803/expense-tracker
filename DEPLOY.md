# Deploying

The app runs on the same server as the wedding site, the same way: one Docker container (Node, with a SQLite database in `./data`) on the shared `web` Docker network, behind the server's existing nginx proxy. nginx handles the domain and HTTPS and forwards requests to the container as `expense-web:3000`.

**HTTPS is required**: phones only allow the camera (receipt scanning) on HTTPS sites, and the login cookie only works over HTTPS. The container has no public port, so the app is only reachable through nginx.

## 1. Point a domain at the server

Create a DNS **A record** (and AAAA for IPv6 if you like) for a domain or subdomain, e.g. `troshoci.example.com`, pointing at the server's IP. Wait until `ping troshoci.example.com` answers from that IP.

## 2. Get the app and configure it

```bash
ssh root@<server-ip>
git clone <your-repo-url> /opt/expense-tracker
cd /opt/expense-tracker
cp .env.example .env
nano .env                                   # adjust if needed
mkdir -p data && chown 1000:1000 data       # the app runs as user 1000 inside the container
docker network inspect web >/dev/null || docker network create web   # normally already exists
```

(If the repo isn't on GitHub/GitLab, copy the folder with `scp -r` or `rsync` instead, without `node_modules` and `data`.)

## 3. Start the app

```bash
docker compose up -d --build
docker compose logs -f          # Ctrl+C to stop watching
```

## 4. Route the domain in nginx

1. Get a certificate for the domain the same way the wedding site's certificate was made (e.g. `certbot certonly --webroot ...` if the proxy uses certbot).
2. Add the server blocks from [deploy/nginx-expense-tracker.conf](deploy/nginx-expense-tracker.conf) to the proxy's config, with the real domain and certificate paths.
3. Test and reload nginx (inside its container if it runs in Docker):

```bash
nginx -t && nginx -s reload
```

Open `https://troshoci.example.com`, create your mom's account, then install it on her phone:

- **Android (Chrome):** menu ⋮ → *Add to Home screen* / *Install app*.
- **iPhone (Safari):** Share → *Add to Home Screen*.

Once everyone who needs an account has one, you can turn sign-up off: set `SIGNUP_ENABLED=false` in `.env` and run `docker compose up -d`.

## 5. Daily database backup

```bash
crontab -e
```

Add:

```
30 3 * * * cd /opt/expense-tracker && docker compose exec -T app node server/scripts/backup.ts >> data/backup.log 2>&1
```

Copies land in `/opt/expense-tracker/data/backups/` (the last 30 are kept). To keep a copy off the server as well, download one now and then:

```bash
scp root@<server-ip>:/opt/expense-tracker/data/backups/app-*.db .
```

Your mom can also download all her expenses as Excel from **Settings → Download everything as Excel**.

### Restoring a backup

```bash
docker compose stop app
cp data/backups/app-2026-12-01.db data/app.db
rm -f data/app.db-wal data/app.db-shm
docker compose start app
```

## Updating to a new version

```bash
cd /opt/expense-tracker
git pull
docker compose up -d --build
```

Database changes are applied automatically on start. The app updates itself on the phone the next time it's opened.

## Forgotten password

There's no email service, so passwords are reset on the server:

```bash
docker compose exec app node server/scripts/reset-password.ts mom@example.com
```

It prints a new password and logs that account out everywhere. She can change it in **Settings**.
