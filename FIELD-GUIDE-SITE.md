# Field Guide site — static GitHub Pages plan (FGP-44)

`fieldguide.char.gay` is the Field Guide family's public data site (Pokopia, Fortune's Weave, MW4 DMZ)
and the origin of the live event feeds the apps fetch. This file records **how it is built, where it is
served from, what must stay private, and what the cutover still needs.** It replaces the LAN rsync lane.

## Status, as measured (2026-12-26)

| piece | state |
|---|---|
| build | `tools/build_site.py --all` in the private data repo → 2 015 files / 55 421 249 B |
| static verifier | `tools/verify_site.py --no-browser` → `STATIC CHECKS: 21 run, 0 failed` (browser half skipped: no Playwright on this Mac) |
| published copy | `field-guide-site/` in this repo, stamped in `_publish/field-guide-site/manifest.json` |
| gate | `scripts/field-guide/check_publish.py` → OK on the real tree; **refuses** all four planted defects (see below) |
| CI | workflow **field-guide-site gate** green on the publish branch — run [51897751793](https://github.com/MatthewGlenn/MatthewGlenn.github.io/actions/runs/51897751793) (12 s, 2026-12-26T04:37:40Z) printed `check_publish: OK — 2015 files, 55421249 bytes, 3 feeds verified` |
| Pages | **not live yet** — the two commits are on branch `fgp44-field-guide-site`; publishing is a fast-forward of `main`, which is an owner-gated push |
| `fieldguide.char.gay` | still answered by the LAN origin (nginx container `field-guide-data` on mediaserver1 `192.168.7.51:8096` behind Caddy `fieldguide.char.gay`) |

## 0. What the owner has to do (two steps, both one-liners)

1. **Publish** — fast-forward `main` to this branch (Pages then builds and serves
   `https://matthewglenn.github.io/field-guide-site/`):

   ```
   git -C ~/path/to/MatthewGlenn.github.io pull --ff-only \
     && git merge --ff-only fgp44-field-guide-site && git push origin main
   ```

   or merge the PR GitHub offered when the branch landed:
   `https://github.com/MatthewGlenn/MatthewGlenn.github.io/pull/new/fgp44-field-guide-site`

2. **Cut over `fieldguide.char.gay`** — only after step 1 answers; the Caddy half needs your approval.
   Recommend option (a) in §5: repoint the existing vhost at the Pages origin, keep DNS, rollback = one edit.

Nothing is taken down before step 1 answers.

## 1. Repo (the Pages surface)

**`MatthewGlenn/MatthewGlenn.github.io`** (public), directory **`field-guide-site/`** on `main`, served at
`https://matthewglenn.github.io/field-guide-site/`.

Why this repo and not a dedicated one: the credentials on this Mac cannot create a repository
(`403 createRepository` from both the account's fine-grained PAT and `COPILOT_GITHUB_TOKEN`) and cannot
touch the Pages settings API at all (`403` on `POST` and `PUT /repos/:owner/:repo/pages`), so a new repo +
`build_type=workflow` is not something an agent can set up unattended. The account already publishes a
sub-path site from this same repo (`postframe/`), so the pattern is the owner's own.

**Preferred end state (needs one owner action):** a dedicated public repo `MatthewGlenn/field-guide-site`
with Pages `build_type=workflow` (artifact deploy) and the custom domain `fieldguide.char.gay`. Migration is
a re-push of the same tree with a new remote; nothing in this lane changes.

## 2. Source of truth

| what | where |
|---|---|
| data repo | private `~/workspace/game-recipes-data` @ `main` (**56b9328** for this publish) |
| inputs | `config/games/*.json`, `data/<game>/*.json`, `assets/` (sprites), `assets/design.css` |
| generator | `tools/build_site.py` (stylesheet constant `SITE_CSS`, page shell, live-feed writer `write_live()`) |
| emitted tree | `site/index.html` (game chooser), `<game>/` (browse + one page per record kind + `map.html`), `assets/`, `robots.txt`, `.nojekyll`, `live/index.html`, `live/<game>.html`, and the feeds `live/v1/<game>/events.json` |
| feeds | `pokopia` 81 events (dataVersion 2026-12-25) · `fe-fortunes-weave` 293 (2026-12-23) · `mw4-dmz` 35 (2026-12-23) |

`site/` is gitignored in the data repo, so **the built tree is never committed there** — this repo holds
the only committed copy of what is served.

## 3. Build step and the CI gate

The one command that regenerates the site, from the data repo root:

```
~/.hermes/hermes-agent/venv/bin/python3 tools/build_site.py --all --out site \
  && ~/.hermes/hermes-agent/venv/bin/python3 tools/verify_site.py --no-browser
```

Publishing that build into this repo (the whole publish lane, no LAN anywhere):

```
rsync -a --delete <data-repo>/site/  <this-repo>/field-guide-site/
python3 scripts/field-guide/stamp_publish.py --commit <data-repo HEAD sha> [--dirty]
python3 scripts/field-guide/check_publish.py          # must print OK
git -C <this-repo> add field-guide-site _publish && git commit -m "..." && git push
```

The CI step is **`.github/workflows/field-guide-site-gate.yml`**, which runs on every push and pull request
that touches `field-guide-site/`, `_publish/field-guide-site/` or `scripts/field-guide/`. It is fail-closed:

* the tree must match `_publish/field-guide-site/manifest.json` **file for file** (same set, same lengths,
  same sha256) — that is what catches a stale export, a half-finished copy, a dropped file or a hand-edit;
* every `live/v1/<game>/events.json` must parse as UTF-8 JSON, be `schemaVersion: 1`, name its own game,
  carry a non-empty unique-id event list, and match the manifest's count/digest/dataVersion;
* the landing page, `robots.txt`, each `<game>/index.html` and each `live/<game>.html` must exist;
* **no `192.168.x` / `10.x` address, no `glenn-admin@`, no `hermes_agent_key`, no `~/.ssh/`, no `socat`**
  anywhere in the published bytes;
* no absolute home path (`/Users/<name>/`) unless that exact path is listed with a reason in
  `_publish/field-guide-site/allowlist.json`.

Proven to be able to fail, not just to pass (2026-12-26, real runs against a copy of this tree):

| planted defect | result |
|---|---|
| truncated `live/v1/pokopia/events.json` | REFUSED — digest mismatch + `is not valid UTF-8 JSON` |
| `192.168.7.51` + `glenn-admin@` in `index.html` (manifest re-stamped) | REFUSED — `publishes private LAN address` + `publishes deploy identity` |
| `/Users/someoneelse/` in `live/index.html` (manifest re-stamped) | REFUSED — `publishes an absolute home path` |
| `events: []` in `live/v1/mw4-dmz/events.json` (manifest re-stamped) | REFUSED — `carries no events list` |
| a feed file dropped | REFUSED — `in the manifest but not on disk` |
| an extra file added | REFUSED — `on disk but not in the manifest` |
| untouched tree | **OK** — 2 015 files, 55 421 249 B, 3 feeds verified |

The workflow gates the publish but does not perform it: Pages here runs its **own branch build**
(`build_type: legacy`, source `main` `/`), because flipping the repo to an artifact deploy needs Pages admin
the account's token does not have. `.nojekyll` is committed so Pages serves these bytes verbatim — the pages
contain `{{` and `{%` sequences a Jekyll build would swallow.

## 4. What stays private

* the home box and its address — `192.168.7.51`, the `field-guide-data` nginx container, mediaserver1, and
  every ssh/rsync identity used to reach it (`glenn-admin`, `hermes_agent_key`);
* the data repo itself: `data/`, `config/`, `sources/`, `reviews/`, `EVIDENCE.md`, `CONTRACT-family.md`,
  pass archives and research notes — **none of it is published**; only the generated `site/` output is;
* backups, admin surfaces (Dockhand, Termux/Termix, Mission Control) and anything behind the fleet's SSO;
* one known exception, published **before** this lane existed and byte-identical to what the live site
  already serves: `fe-fortunes-weave/assets/sources.json` carries a `localPath` into the private data repo
  (`/Users/matthewglenn/workspace/fe-fortunes-weave-stream/data/roster.json`, sha256 `a6d45d57…`). It is
  allowlisted here so the gate keeps refusing *new* leaks; removing it is a data-repo change (follow-up card).

## 5. Cutover — not done, owner-approved step

The Pages copy must answer before anything is repointed, and repointing `fieldguide.char.gay` is a Caddy
(and possibly DNS) change, which is owner-gated.

1. **Verify the Pages copy** at
   `https://matthewglenn.github.io/field-guide-site/live/v1/<game>/events.json` and byte-compare it against
   the data-repo export (the three feed digests in the table below are the reference).
2. **Point the app at it in a DEBUG build** (`EventsFeed.feedURL`) and confirm the Live stamp with real data.
3. **Repoint the host**, one of:
   * **(a) recommended first step** — keep DNS as it is and change the Caddy vhost `fieldguide.char.gay` to
     proxy the Pages origin (`reverse_proxy https://matthewglenn.github.io` + path rewrite
     `/field-guide-site{uri}`, `header_up Host matthewglenn.github.io`). The fleet keeps the hostname; the LAN
     box leaves the path; rollback is one Caddy edit.
   * **(b) end state** — dedicated repo + Pages custom domain `fieldguide.char.gay` + DNS CNAME to
     `matthewglenn.github.io`. Needs the owner to create the repo and add the domain in Pages settings.
4. Only after the Pages origin answers does the old nginx container and its rsync lane get retired.

**Nothing is taken down before step 1 answers.**

## The retired LAN lane

Before this lane the site was published with

```
rsync -az --delete -e "ssh ... -i ~/.ssh/hermes_agent_key ..." site/ glenn-admin@192.168.7.51:/home/glenn-admin/field-guide-data/
```

That line is **legacy**. It depends on a private LAN address and a home box being reachable, it fails in this
profile when the sandbox denies `~/.ssh/id_ed25519`, and it is why test tooling once needed a `socat` tunnel
(`127.0.0.1:8791` → `192.168.7.51`) to verify the site. Do not use it; use the build + stamp + gate + push
lane above. The mediaserver1 `field-guide-data` container keeps serving until the cutover in §5 is approved.

## Reference digests (this publish)

```
pokopia           81 events  dataVersion 2026-12-25  95232 B  ead18c8a8beec6395b4d30b3cb005b22fc7d330f42d3f44d82a5a97859c4a085
fe-fortunes-weave 293 events dataVersion 2026-12-23 402863 B  bcfb251c8c8eb9148f7a80a9ebcc9cf16600a4c764d85254f05f47d8ee8ad86d
mw4-dmz            35 events dataVersion 2026-12-23  93543 B  098f1d2f082bc03947a345e1d57d31dd032eca14aea57d829e9a73147cb2c63e
```

The live LAN origin served, on the same day, `pokopia` 90 626 B / `76f79f79…` (dataVersion 2026-12-23),
`fe-fortunes-weave` 402 863 B / `57034220…`, `mw4-dmz` 93 543 B / `09035f6b…` — i.e. every byte of the feeds
is stamped per-build (`generatedAt`), and Pokopia was a data version behind the repo. A publish is therefore
also the refresh.
