#!/usr/bin/env python3
"""Fail-closed gate for the published Field Guide site.

Runs in CI on every push that touches the published tree, and locally before a commit.
Exit 0 = the tree is a complete, unaltered export that is safe to serve; exit 1 = it is not,
with one line per failure. Nothing here talks to the network or needs a credential.

What it refuses:
  * a tree that does not match `_publish/field-guide-site/manifest.json` file-for-file
    (a hand-edit, a half-copied rsync, a stale export, a dropped or added file);
  * a live feed that is not UTF-8 JSON, is not schemaVersion 1, names another game,
    carries no events, or whose count/digest differs from the manifest;
  * a missing page the site is expected to serve (landing page, per-game index, live pages);
  * any private-network address or deploy-credential name in the published bytes
    (the whole point of moving this site off the LAN);
  * an absolute path into somebody's home directory, unless that exact path is listed
    with a reason in `_publish/field-guide-site/allowlist.json`.

Usage:
    python3 scripts/field-guide/check_publish.py [--tree field-guide-site]
"""
import argparse
import hashlib
import json
import os
import re
import sys

GAMES = ("pokopia", "fe-fortunes-weave", "mw4-dmz")
MANIFEST = os.path.join("_publish", "field-guide-site", "manifest.json")
ALLOWLIST = os.path.join("_publish", "field-guide-site", "allowlist.json")

# Anything that names the LAN, a deploy identity or a private host inside published bytes.
FORBIDDEN = (
    (re.compile(r"192\.168\.\d{1,3}\.\d{1,3}"), "private LAN address (192.168.x.x)"),
    (re.compile(r"10\.\d{1,3}\.\d{1,3}\.\d{1,3}"), "private LAN address (10.x.x.x)"),
    (re.compile(r"glenn-admin@"), "deploy identity (glenn-admin@)"),
    (re.compile(r"hermes_agent_key"), "deploy credential name (hermes_agent_key)"),
    (re.compile(r"~/\.ssh/"), "SSH path in published bytes"),
    (re.compile(r"\bsocat\b"), "LAN tunnel tooling (socat)"),
)
HOME_PATH = re.compile(r"/Users/[A-Za-z0-9._-]+/")
TEXT_SUFFIXES = {".html", ".htm", ".json", ".js", ".css", ".txt", ".md", ".xml", ".svg", ".map"}


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def load_json(path, failures, what):
    try:
        with open(path, "rb") as fh:
            return json.loads(fh.read().decode("utf-8"))
    except FileNotFoundError:
        failures.append(f"{what}: {path} is missing")
    except (ValueError, UnicodeDecodeError) as exc:
        failures.append(f"{what}: {path} is not valid UTF-8 JSON ({exc})")
    return None


def tree_files(root):
    out = {}
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames.sort()
        for name in sorted(filenames):
            full = os.path.join(dirpath, name)
            out[os.path.relpath(full, root).replace(os.sep, "/")] = full
    return out


def check_manifest(manifest, root, files, failures):
    tree = manifest.get("tree") or {}
    recorded = tree.get("sha256") or {}
    if int(tree.get("files", -1)) != len(recorded):
        failures.append(f"manifest: tree.files={tree.get('files')} but sha256 map holds {len(recorded)} entries")

    missing = sorted(set(recorded) - set(files))
    extra = sorted(set(files) - set(recorded))
    for rel in missing[:20]:
        failures.append(f"tree: {rel} is in the manifest but not on disk (incomplete copy)")
    for rel in extra[:20]:
        failures.append(f"tree: {rel} is on disk but not in the manifest (hand-edit or stale manifest)")

    bad = 0
    for rel, digest in recorded.items():
        full = files.get(rel)
        if full is None:
            continue
        if sha256_file(full) != digest:
            bad += 1
            if bad <= 10:
                failures.append(f"tree: {rel} does not match the manifest digest")
    if bad > 10:
        failures.append(f"tree: ... and {bad - 10} more digest mismatches")

    total = sum(os.path.getsize(p) for p in files.values())
    if int(tree.get("bytes", -1)) != total:
        failures.append(f"manifest: tree.bytes={tree.get('bytes')} but the tree is {total} bytes")


def check_feeds(manifest, root, failures):
    recorded = manifest.get("feeds") or {}
    for game in GAMES:
        rel = f"live/v1/{game}/events.json"
        path = os.path.join(root, rel)
        if not os.path.isfile(path):
            failures.append(f"feed: {rel} is missing")
            continue
        raw = open(path, "rb").read()
        try:
            doc = json.loads(raw.decode("utf-8"))
        except (ValueError, UnicodeDecodeError) as exc:
            failures.append(f"feed: {rel} is not valid UTF-8 JSON ({exc})")
            continue
        if doc.get("schemaVersion") != 1:
            failures.append(f"feed: {rel} schemaVersion={doc.get('schemaVersion')!r}, expected 1")
        if doc.get("game") != game:
            failures.append(f"feed: {rel} names game {doc.get('game')!r}, the path says {game!r}")
        events = doc.get("events")
        if not isinstance(events, list) or not events:
            failures.append(f"feed: {rel} carries no events list")
            events = []
        ids = [e.get("id") for e in events if isinstance(e, dict)]
        if len(ids) != len(events):
            failures.append(f"feed: {rel} has {len(events) - len(ids)} event row(s) that are not objects")
        if len(set(ids)) != len(ids):
            failures.append(f"feed: {rel} has duplicate event ids")

        fact = recorded.get(game)
        if not fact:
            failures.append(f"feed: {rel} is not stamped in the manifest")
            continue
        if fact.get("events") != len(events):
            failures.append(f"feed: {rel} has {len(events)} events, the manifest stamps {fact.get('events')}")
        digest = hashlib.sha256(raw).hexdigest()
        if fact.get("sha256") != digest:
            failures.append(f"feed: {rel} is not the file the manifest stamped ({digest[:12]} vs {str(fact.get('sha256'))[:12]})")
        if fact.get("dataVersion") != doc.get("dataVersion"):
            failures.append(f"feed: {rel} dataVersion {doc.get('dataVersion')!r} != manifest {fact.get('dataVersion')!r}")


def check_pages(root, failures):
    required = ["index.html", "robots.txt", "live/index.html",
                *[f"{game}/index.html" for game in GAMES],
                *[f"live/{game}.html" for game in GAMES]]
    for rel in required:
        if not os.path.isfile(os.path.join(root, rel)):
            failures.append(f"page: {rel} is missing from the published tree")


def load_allow(allow_path, failures):
    if not os.path.isfile(allow_path):
        return []
    doc = load_json(allow_path, failures, "allowlist")
    if not isinstance(doc, dict):
        failures.append(f"allowlist: {allow_path} is not a JSON object")
        return []
    allow = doc.get("allow") or []
    if not isinstance(allow, list):
        failures.append(f"allowlist: 'allow' is not a list")
        return []
    return [a for a in allow if isinstance(a, dict) and a.get("path")]


def check_bytes(root, files, allow, failures):
    allowed = {a["path"]: a.get("reason", "") for a in allow}
    for rel, full in sorted(files.items()):
        if os.path.splitext(rel)[1].lower() not in TEXT_SUFFIXES:
            continue
        try:
            text = open(full, "rb").read().decode("utf-8", "replace")
        except OSError as exc:
            failures.append(f"scan: {rel} could not be read ({exc})")
            continue
        for lineno, line in enumerate(text.splitlines(), 1):
            for pattern, why in FORBIDDEN:
                if pattern.search(line):
                    failures.append(f"scan: {rel}:{lineno} publishes {why}: {line.strip()[:120]}")
            for match in HOME_PATH.finditer(line):
                path = match.group(0)
                if path not in allowed:
                    failures.append(f"scan: {rel}:{lineno} publishes an absolute home path {path} "
                                    f"(add it to the allowlist with a reason, or fix the data)")


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--tree", default="field-guide-site", help="published site directory (repo root)")
    ap.add_argument("--manifest", default=MANIFEST)
    ap.add_argument("--allowlist", default=ALLOWLIST)
    ap.add_argument("--report", default=None, help="also write the JSON result here")
    args = ap.parse_args(argv)

    failures = []
    root = args.tree
    if not os.path.isdir(root):
        sys.exit(f"check_publish: {root}/ does not exist")

    manifest = load_json(args.manifest, failures, "manifest")
    files = tree_files(root)
    feeds_summary = {}

    if isinstance(manifest, dict):
        if manifest.get("schema") != "field-guide-site/publish-manifest@1":
            failures.append(f"manifest: unexpected schema {manifest.get('schema')!r}")
        check_manifest(manifest, root, files, failures)
        check_feeds(manifest, root, failures)
        for game in GAMES:
            fact = (manifest.get("feeds") or {}).get(game) or {}
            feeds_summary[game] = {k: fact.get(k) for k in ("events", "dataVersion", "generatedAt", "bytes", "sha256")}

    check_pages(root, failures)
    allow = load_allow(args.allowlist, failures)
    check_bytes(root, files, allow, failures)

    report = {
        "ok": not failures,
        "tree": root,
        "files": len(files),
        "bytes": sum(os.path.getsize(p) for p in files.values()),
        "feeds": feeds_summary,
        "source": (manifest or {}).get("source"),
        "failures": failures,
    }
    print(json.dumps(report, indent=1))
    if args.report:
        with open(args.report, "w", encoding="utf-8") as fh:
            json.dump(report, fh, indent=1)
            fh.write("\n")

    if failures:
        print(f"\ncheck_publish: REFUSED — {len(failures)} problem(s)", file=sys.stderr)
        return 1
    print(f"\ncheck_publish: OK — {len(files)} files, {report['bytes']} bytes, "
          f"{sum(1 for g in GAMES if feeds_summary[g]['events'])} feeds verified")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
