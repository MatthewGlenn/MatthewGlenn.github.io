#!/usr/bin/env python3
"""Stamp the published Field Guide site tree with a manifest the gate can verify.

Run this in the site repo immediately AFTER copying a fresh build of
`game-recipes-data/site/` into `field-guide-site/`, and BEFORE committing.
The gate workflow (`.github/workflows/field-guide-site-gate.yml`) refuses a push whose
tree does not match this manifest, so a half-copied, hand-edited or stale export
cannot reach Pages.

Usage (from the site repo root):
    python3 scripts/field-guide/stamp_publish.py \
        --commit <game-recipes-data HEAD sha> [--dirty] [--tree field-guide-site]

Writes `_publish/field-guide-site/manifest.json` (outside the published directory, so
the published tree stays byte-identical to what `tools/build_site.py` wrote).
"""
import argparse
import datetime
import hashlib
import json
import os
import re
import subprocess
import sys

GAMES = ("pokopia", "fe-fortunes-weave", "mw4-dmz")
MANIFEST = os.path.join("_publish", "field-guide-site", "manifest.json")
ALLOWLIST = os.path.join("_publish", "field-guide-site", "allowlist.json")


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def walk_tree(root):
    files = []
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames.sort()
        for name in sorted(filenames):
            full = os.path.join(dirpath, name)
            rel = os.path.relpath(full, root).replace(os.sep, "/")
            files.append((rel, os.path.getsize(full), sha256_file(full)))
    return files


def feed_facts(tree):
    facts = {}
    for game in GAMES:
        rel = f"live/v1/{game}/events.json"
        path = os.path.join(tree, rel)
        with open(path, "rb") as fh:
            raw = fh.read()
        doc = json.loads(raw.decode("utf-8"))
        facts[game] = {
            "path": rel,
            "sha256": hashlib.sha256(raw).hexdigest(),
            "bytes": len(raw),
            "schemaVersion": doc.get("schemaVersion"),
            "dataVersion": doc.get("dataVersion"),
            "generatedAt": doc.get("generatedAt"),
            "events": len(doc.get("events") or []),
        }
    return facts


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--tree", default="field-guide-site", help="published site directory (repo root)")
    ap.add_argument("--commit", required=True, help="HEAD sha of the data repo the build came from")
    ap.add_argument("--dirty", action="store_true", help="the build came from a working tree with uncommitted changes")
    ap.add_argument("--build-command", default="python3 tools/build_site.py --all --out site")
    args = ap.parse_args(argv)

    if not os.path.isdir(args.tree):
        sys.exit(f"stamp_publish: {args.tree}/ does not exist — copy the build in first")
    if not re.fullmatch(r"[0-9a-f]{7,40}", args.commit):
        sys.exit(f"stamp_publish: --commit must be a git sha, got {args.commit!r}")

    files = walk_tree(args.tree)
    feeds = feed_facts(args.tree)

    manifest = {
        "schema": "field-guide-site/publish-manifest@1",
        "published_at": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source": {
            "repo": "game-recipes-data (private, source of truth)",
            "commit": args.commit,
            "worktree_clean": not args.dirty,
            "build_command": args.build_command,
        },
        "tree": {
            "root": args.tree,
            "files": len(files),
            "bytes": sum(size for _, size, _ in files),
            "sha256": {rel: digest for rel, _, digest in files},
        },
        "feeds": feeds,
    }

    os.makedirs(os.path.dirname(MANIFEST), exist_ok=True)
    with open(MANIFEST, "w", encoding="utf-8") as fh:
        json.dump(manifest, fh, indent=1, sort_keys=True)
        fh.write("\n")

    if not os.path.exists(ALLOWLIST):
        os.makedirs(os.path.dirname(ALLOWLIST), exist_ok=True)
        with open(ALLOWLIST, "w", encoding="utf-8") as fh:
            json.dump({"allow": []}, fh, indent=1)
            fh.write("\n")

    print(f"stamp_publish: wrote {MANIFEST}")
    print(f"  files={len(files)} bytes={manifest['tree']['bytes']} commit={args.commit} clean={not args.dirty}")
    for game, fact in feeds.items():
        print(f"  {game}: {fact['events']} events, dataVersion {fact['dataVersion']}, {fact['bytes']} B, {fact['sha256']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
