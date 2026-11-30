# Deploying the nutrition branch on the Raspberry Pi

Run these over SSH on the Pi, one block at a time. They assume your openGym folder is
`~/openGym`; change `OG` if it lives elsewhere. Nothing here changes Tailscale, your `.env`
settings (`ORIGIN`, `RP_ID`, ports), your passkeys or your data: `.env`, `data/` and
`coach-auth/` are not tracked by git, so switching branches leaves them alone.

If `git rev-parse HEAD` in step 1 says this is not a git repository, your Pi runs from a copied
folder rather than a checkout. Do steps 1 and the backup as written (skip the two `git` lines),
then clone instead of step 2 and 3: `git clone -b feature/nutrition-platform
https://github.com/tylerchanner/openGym.git ~/openGym-nutrition`, stop the old stack, move
`.env`, `data/` and `coach-auth/` into the new folder, and continue with step 4 there. To go
back, stop the new stack and start the old folder again.

Read this first: the branch is built on the current upstream openGym, which is newer than what
your fork's `main` had. Switching is therefore also an upstream update, and upstream's newer
code may update `data/state-<id>.json` the first time it starts. That is why step 1 backs up
everything, and why the rollback below has two levels.

## 1. Back up, and record what is running now

```sh
OG=~/openGym
cd "$OG"
STAMP=$(date +%Y%m%d-%H%M)
mkdir -p ~/opengym-backups

# What is running now: the commit, and the exact images (whatever their names are).
git rev-parse HEAD > ~/opengym-backups/rollback-commit
git branch --show-current > ~/opengym-backups/rollback-branch
docker tag "$(docker inspect --format '{{.Image}}' "$(docker compose ps -q api)")" opengym-api:pre-nutrition
docker tag "$(docker inspect --format '{{.Image}}' "$(docker compose ps -q web)")" opengym-web:pre-nutrition
cp .env ~/opengym-backups/env-$STAMP

# A consistent copy of all data: stop, archive, start again (about a minute of downtime).
docker compose stop
sudo tar czf ~/opengym-backups/data-$STAMP.tgz data coach-auth .env
docker compose start
ls -lh ~/opengym-backups/
```

Check that the `data-….tgz` file is there and is not tiny before you go on. If you want a copy
off the Pi as well, copy it to your laptop now (for example with `scp`).

## 2. Fetch the branch from your GitHub fork

```sh
cd ~/openGym
git remote -v
```

If `origin` is `github.com/tylerchanner/openGym`:

```sh
git fetch origin feature/nutrition-platform
```

If `origin` is upstream (`DuarteSantos8/openGym`), add your fork once and fetch from it:

```sh
git remote add fork https://github.com/tylerchanner/openGym.git
git fetch fork feature/nutrition-platform
```

## 3. Switch to the nutrition branch

```sh
git status --short    # anything listed with M has local changes: stop and sort those out first
git switch feature/nutrition-platform
git log --oneline -1
```

If `git switch` says the branch does not exist locally, use
`git switch --track origin/feature/nutrition-platform` (or `fork/...`).

## 4. Build and restart with the nutrition override

The override (`docker-compose.nutrition.yml`) makes compose build this fork's own images instead
of pulling upstream's, and turns the Food area on (`NUTRITION=on`).

```sh
cd ~/openGym
grep -q '^COMPOSE_FILE=' .env || echo 'COMPOSE_FILE=docker-compose.yml:docker-compose.nutrition.yml' >> .env
docker compose config --services     # should list api and web
docker compose build                  # several minutes on a Pi: it builds the frontend
docker compose up -d
```

With `COMPOSE_FILE` in `.env`, every later `docker compose` command in this folder uses the
override too, so a stray `docker compose pull` cannot swap upstream's images back in.

If the Pi has 2 GB of RAM or less and the build runs out of memory, build on a laptop instead
(docs/nutrition/DEPLOY.md, "Building on a Pi").

## 5. Check the right version is running

```sh
cd ~/openGym
docker compose ps                                    # api and web: running (healthy)
docker compose images                                # opengym-nutrition-api:local and opengym-nutrition-web:local
docker compose exec api printenv NUTRITION           # on
docker compose exec api ls nutrition/backup-cli.mjs  # the nutrition code is in the image
curl -fsS "http://localhost:$(grep -E '^WEB_PORT=' .env | cut -d= -f2 | grep . || echo 8080)/api/health"; echo
docker compose logs --tail=50 api                    # no errors; a line "gym-api on :3000"
git log --oneline -1                                 # the branch commit you fetched
```

Then open openGym over Tailscale as usual and sign in. The tab bar now has **Food** next to
Home. Open it once: `data/nutrition/<your id>.sqlite` appears. Your workouts, plans and
history should look exactly as before.

To use the AI parts, set up a provider under Admin → AI Coach (docs/nutrition/DEPLOY.md,
"Setting up the AI").

## 6. If anything goes wrong: go back

**Level 1, keep your data** (use this if the app starts but something is off). Nutrition only
adds `data/nutrition/`, so the old version simply ignores it.

```sh
cd ~/openGym
docker compose down
sed -i '/^COMPOSE_FILE=/d' .env
B=$(cat ~/opengym-backups/rollback-branch)
if [ -n "$B" ]; then git switch "$B"; else git checkout "$(cat ~/opengym-backups/rollback-commit)"; fi
git log --oneline -1                         # the commit you were on before
docker tag opengym-api:pre-nutrition ghcr.io/duartesantos8/opengym-api:latest
docker tag opengym-web:pre-nutrition ghcr.io/duartesantos8/opengym-web:latest
docker compose up -d --no-build --pull never
docker compose ps
```

**Level 2, restore the backup too** (use this if the old version complains about its data, or
anything looks wrong with your workouts). This puts `data/`, `coach-auth/` and `.env` back
exactly as they were in step 1, so anything logged since then is lost.

```sh
cd ~/openGym
docker compose down
ls ~/opengym-backups/                        # pick the data-….tgz from step 1
BACKUP=~/opengym-backups/data-YYYYMMDD-HHMM.tgz
sudo mv data data.failed-$(date +%Y%m%d-%H%M)
sudo mv coach-auth coach-auth.failed-$(date +%Y%m%d-%H%M)
sudo tar xzf "$BACKUP"
docker compose up -d --no-build --pull never
docker compose ps
```

Run Level 1's `git switch` and `docker tag` lines first if you have not already. The moved
`data.failed-…` folder is kept in case you need anything from it; delete it once you are happy.
