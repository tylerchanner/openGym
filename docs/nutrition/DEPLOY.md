# Running the nutrition fork: development, Raspberry Pi, backups, AI

## Development on a laptop

```sh
git checkout feature/nutrition-platform
cp .env.example .env            # once; RP_ID=localhost, ORIGIN=http://localhost:8080
cd api && npm ci --omit=optional && cd ..
cd frontend && npm ci && cd ..

# terminal 1: the API on :3000, data in ./data-dev (never your real ./data)
cd api && DATA_DIR=../data-dev RP_ID=localhost ORIGIN=http://localhost:8080 PASSWORD_LOGIN=1 node server.js

# terminal 2: the app with hot reload on :5173, /api proxied to :3000
cd frontend && npm run dev
```

On Windows PowerShell, set the variables first, for example
`$env:DATA_DIR='../data-dev'; $env:PASSWORD_LOGIN='1'; node server.js`.

Tests:

```sh
cd api && node --test test/nutrition-*.test.js   # nutrition server and arithmetic
cd api && npm test                               # everything server-side
cd frontend && npx vitest run src/nutrition      # nutrition screens
cd frontend && npx vitest run                    # everything
```

On a Windows checkout with `core.autocrlf=true`, about 20 upstream tests fail before any change,
because of line endings and POSIX-only file behaviour. Linux (CI, the Pi) does not have this
problem. STATUS.md lists the baseline.

## Deploying to the Raspberry Pi

Requirements: a 64-bit OS (arm64), Docker with the compose plugin, and the Pi reachable over
Tailscale as before. Nothing else is new. SQLite is part of Node, so there is no database
container and no new port.

**1. Back up first.** On the Pi, in the openGym folder:

```sh
docker compose stop
tar czf ~/opengym-data-$(date +%F).tgz data/
docker compose start
```

**2. Get the code.** If the Pi runs from a git checkout of this fork:

```sh
git fetch origin
git checkout feature/nutrition-platform      # or main, once you have merged it
```

The feature branch is based on the current upstream openGym. Your fork's `main` was 1,068
commits behind upstream when this work began, so this is also an upstream update. Upstream's
migrations of `state-<uid>.json` run on first start, as they would with any upstream release.

**3. Build this fork's images.** `docker-compose.yml` names upstream's published images, which
do not contain nutrition. The override file makes compose build and use local images instead:

```sh
echo 'COMPOSE_FILE=docker-compose.yml:docker-compose.nutrition.yml' >> .env
docker compose up -d --build
```

Building on a Pi 4 or 5 takes several minutes (the web image builds the frontend). On a Pi with
2 GB of RAM or less, build on the laptop instead and copy the images across:

```sh
# on the laptop (Docker Desktop with buildx)
docker buildx build --platform linux/arm64 -t opengym-nutrition-api:local --load ./api
docker buildx build --platform linux/arm64 -t opengym-nutrition-web:local -f web/Dockerfile --load .
docker save opengym-nutrition-api:local opengym-nutrition-web:local | gzip > opengym-nutrition.tgz
# copy to the Pi, then there:
gunzip -c opengym-nutrition.tgz | docker load
docker compose up -d --no-build
```

**4. Check it.** Open the app over Tailscale and sign in. The **Food** tab appears next to
Home. `docker compose logs api` shows no errors, and `./data/nutrition/` gains one file per
profile the first time that profile opens Food.

**Rolling back:** `git checkout` the previous commit, `docker compose up -d --build`. Nutrition
data stays in `./data/nutrition/` and is simply not read by an image without nutrition. Your
workout data is not touched by any nutrition migration.

### Resource use on a Pi

- No extra container, background job or open port. The API process gains a small SQLite cache
  (a few MB per open profile, at most 8 open at once).
- Disk: a year of daily logging is roughly 5 to 10 MB per profile. Photos you choose to keep are
  stored downscaled (about 100 to 300 KB each).
- AI work happens at your provider; the Pi only sends a request and waits.
- Restarts: the containers use `restart: unless-stopped`, and SQLite in WAL mode recovers on
  its own after a power cut. Leave `synchronous=NORMAL` as is: at worst the last second of
  writes is lost, never the file.

## Backups and restoring

`./data` is still the whole backup: nutrition lives in `./data/nutrition/`.

- **The safest copy of a live server:** `docker compose exec api node nutrition/backup-cli.mjs /data /data/backups/nutrition`
  (or from the host with Node 22.13 or later: `node api/nutrition/backup-cli.mjs ./data ./backups/nutrition`).
  Each profile's file is copied
  with SQLite's `VACUUM INTO`, which is consistent even while the app is in use. Put this in cron
  nightly, next to your usual `tar` of `./data`.
- **A plain `tar` of `./data`** is also fine when the containers are stopped.
- **From the app:** Food → Settings → Data: download a SQLite backup, or export JSON and CSV
  (diary, foods, recipes, pantry).

Restoring:

- One profile from a SQLite backup: stop the stack, copy the file over
  `./data/nutrition/<profile id>.sqlite`, delete any `-wal` and `-shm` files next to it, and
  start the stack.
- From a JSON export: Food → Settings → Data → Import. "Merge" adds and updates by id.
  "Replace" swaps all nutrition data for the file's, in one transaction, after checking it all.
- The whole server: restore `./data` from your `tar` as before.

Backups contain your food diary. Keep them where you keep `./data` backups, not in a shared
folder.

## Setting up the AI

The AI is optional. Food logging, recipes, pantry, planning and shopping work without it.

1. Sign in as the admin. Go to **Admin → AI Coach**, enable it and choose an HTTPS provider:
   Anthropic API, OpenAI API, Google Gemini, or an OpenAI-compatible endpoint (OpenRouter, a
   gateway, LM Studio, Ollama). Paste the key and pick a model. This is the same setup the
   Coach uses, and nutrition reuses it.
2. For photo features (labels, meal deals, meal photos), choose a model that accepts images.
   If it does not, the app says so and offers manual entry or a barcode lookup instead.
3. The Claude Agent SDK and Codex runtimes cannot be used for nutrition, because they cannot
   take images. Choose an HTTPS provider.
4. `NUTRITION_AI_DAILY` (default 150) caps AI calls per profile per day.

What is sent is listed in [PRIVACY.md](PRIVACY.md).

## Environment variables

| Variable | Default | Meaning |
|---|---|---|
| `NUTRITION` | off in code, on in `docker-compose.nutrition.yml` | `on` shows the Food area; anything else hides it and the routes answer 404 |
| `NUTRITION_AI_DAILY` | 150 | AI calls per profile per day |
| `NUTRITION_OFF` | on | `off` stops barcode lookups at Open Food Facts |

Everything in docs/SELF_HOSTING.md still applies unchanged.

## Keeping the instance private

Nothing here changes how the server is exposed. Keep it on Tailscale. Do not add a public port
or a Funnel for it. Nutrition routes need a signed-in session like every other route.
