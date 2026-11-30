# Keeping the fork in step with upstream

This fork is openGym plus a nutrition extension. Upstream is the original project at
`github.com/DuarteSantos8/openGym`. This page is for the fork's owner: how the code is laid out,
which upstream files we touch, how the weekly sync works, and what to check before merging.

## How the fork is laid out

Most of the nutrition work sits in folders that upstream does not have. Upstream code is never
edited to add a feature; the fork only hooks into it in a few places.

Custom code, owned by the fork:

- `api/nutrition/`: the nutrition server code and its routes.
- `frontend/src/nutrition/`: the Food area (screens, components, styles, translations).
- `docs/nutrition/`: these notes and the design documents.
- `api/test/nutrition-*.test.js`: the api tests for the nutrition code.

Upstream code, shared with the fork:

- Everything else under `api/`, `frontend/`, `web/`, `mcp/`, `catalogue/` and `scripts/`.

Upstream files that the fork edits are listed in the next section. Most of those edits carry a
`nutrition:` comment, so a search for that word finds them.

## Upstream files this fork edits

The list was taken from a search for `nutrition:` in `api/`, `frontend/src/`, `web/` and
`.github/`. Some matches are a single wiring line rather than a comment, and the test files add
the new `nutrition` key to fixtures. The table lists each file once.

| File | What changed | Why |
| --- | --- | --- |
| `.github/workflows/test.yml` | The api path filter also watches `api/nutrition/core/**`. | Changes to the shared nutrition core must run the api tests. |
| `api/server.js` | Passes the nutrition module into the trainer routes. | Trainers can see a member's food summary when the member allows it. |
| `api/test/permissions.test.js` | Adds the `nutrition` scope to the permission fixture. | The permission tests must know the new scope. |
| `api/test/trainer-ops.test.js` | Adds the `nutrition` scope to a fixture and two nutrition tests. | Covers the openNutrition link and reading its summary. |
| `api/trainers/dashboard-routes.js` | Passes the nutrition summary into the trainer dashboard. | Shows food next to the other data. |
| `api/trainers/routes.js` | Reports whether a member's openNutrition link is set up. | The trainer's list shows the link status. |
| `api/trainers/scopes.js` | Adds the `nutrition` scope, off by default. | Food is shared only when a member turns it on. |
| `frontend/src/App.jsx` | Loads the Food area as its own lazy chunk. | Keeps the nutrition code out of the main bundle. |
| `frontend/src/components/Icon.jsx` | Adds the Food and shopping list icons. | Used by the Food tab and the shopping list. |
| `frontend/src/components/ReportSheet.jsx` | Adds food days to the report when the user picks them. | Reports can include food. |
| `frontend/src/components/SisterApps.jsx` | Adds a message for a server that answers but is not openNutrition. | A clear error when the link points at the wrong server. |
| `frontend/src/components/TabBar.jsx` | Adds the Food tab when the server serves nutrition. | The entry point to the Food area. |
| `frontend/src/lib/build-caps.js` | Adds the openNutrition capability flag. | The sister-app link appears only when the build has it. |
| `frontend/src/lib/integrations.js` | Adds the openNutrition link to the integration state and cards. | Shows the link on the Integrations screen. |
| `frontend/src/lib/integrations.test.js` | Tests the openNutrition card states. | Covers the new card. |
| `frontend/src/lib/report.js` | Adds a nutrition section to the report data. | Feeds the food part of the report. |
| `frontend/src/lib/sharing-api.js` | Adds the Nutrition label for the sharing scope. | Shows the scope name in the sharing screens. |
| `frontend/src/lib/sharing-scopes.js` | Adds the `nutrition` scope, off by default. | Same default as on the server. |
| `frontend/src/lib/sister-nutrition.test.js` | Tests reading, linking and showing openNutrition data. | Covers the sister-app link code. |
| `frontend/src/views/MyTrainer.jsx` | Adds the nutrition row and its icon. | The trainer view shows the new scope. |
| `frontend/src/views/MyTrainer.inbox.test.jsx` | Adds the `nutrition` key to the fixtures. | The fixtures need the new scope. |
| `frontend/src/views/MyTrainer.test.jsx` | Adds the `nutrition` key to the fixtures. | Same as above. |
| `frontend/src/views/Trainer.test.jsx` | Adds the `nutrition` key to the fixtures. | Same as above. |

When this list changes, update this table and `docs/nutrition/STATUS.md` in the same commit.

## Staying in sync

Upstream keeps moving. The fork's `main` was 1068 commits behind upstream when the nutrition work
began, and the feature branch was started from upstream's main. So merging the feature branch
also brings those upstream changes in.

Weekly sync (`.github/workflows/upstream-sync.yml`):

- It runs every Monday at 06:00 UTC, and it can be started by hand from the Actions tab.
- It merges upstream's main into a temporary branch named `upstream-sync/<date>`, made from `main`.
- It runs the main checks of the test workflow, plus the nutrition tests on their own.
- It is two jobs. The one that installs and runs upstream's code has a read-only token and no
  stored credentials. The one that pushes the branch and opens the pull request runs no code from
  the merged tree at all: it repeats the same merge with git and pushes it. The check results in
  the pull request come from the first job, so treat them as a guide and review the changes.
- Protect `main` with a branch rule (Settings → Rules) that requires a pull request, so no
  workflow token can push to it directly.
- GitHub runs scheduled workflows only from the default branch, so the weekly run starts once
  this workflow is on `main`. Until the nutrition branch is merged into `main`, a run tests
  upstream against the old `main`, without nutrition.
- One-time GitHub settings on the fork: enable Actions (forks start with them off), and under
  Settings → Actions → General → Workflow permissions tick "Allow GitHub Actions to create and
  approve pull requests", or the publish job cannot open its pull request. Upstream's own
  `mirror.yml` and release workflows need secrets this fork does not have; disable them in the
  Actions tab if their failures are noise.
- It opens one pull request into `main`, titled "Upstream sync <date>", or updates the open one.
  The body lists the upstream commits, the upstream files with fork edits that upstream changed in
  this range, and the result of each check.
- If the merge conflicts, nothing is pushed. The job fails, and its summary lists the conflicted
  files. Files with a `nutrition:` edit are marked.
- The workflow never merges the pull request and never deploys.

Running it by hand, on a laptop or the Raspberry Pi:

```bash
bash scripts/upstream-sync.sh          # merge, then run every check
bash scripts/upstream-sync.sh --quick  # only the api suite and the nutrition tests
```

The script refuses to run with uncommitted changes. It leaves you on the `upstream-sync/<date>`
branch. It never pushes and never merges into `main`. Read the diff, then merge it yourself.

Resolving a conflict in one of the listed files:

1. Keep upstream's version of the file. Take their changes as they are.
2. Re-apply the one-line `nutrition:` edit that the table describes for that file.
3. Run the checks again, and check that the `nutrition:` comment is still there.

If the conflict is in a file that is not in the table, the fork's code is probably not the cause.
Read both sides before choosing one.

## What to check after merging

Run these before merging a sync branch into `main`:

```bash
cd api && npm ci --omit=optional && npm test && node --test test/nutrition-*.test.js
cd frontend && npm ci && npx vitest run && npx vitest run src/nutrition
cd frontend && node scripts/check-locales.mjs && node scripts/check-source-strings.mjs --strict
cd frontend && npx vite build
```

Then build and run the stack, and try the Food area in a browser. The generated-file checks
(`node scripts/catalogue/build.mjs --check`, `node scripts/build-coach-assets.mjs --check`,
`node scripts/build-api-docs.mjs --check`) run from the repository root after `npm ci` there.

Upstream's `mirror.yml` pushes `main` to upstream's GitLab mirror. On this fork it will fail, since
the secrets it needs are not set. Disable it in the fork's Actions settings.

## Never

- Merge upstream changes into `main` without running the checks and reading the diff.
- Force-push `main`, or any branch you have worked on. The sync workflow overwrites its own
  `upstream-sync/` branch and nothing else.
- Deploy from a sync branch. Deploy only from `main`, after the merge.
