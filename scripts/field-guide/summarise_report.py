#!/usr/bin/env python3
"""Render the gate's JSON report as a GitHub step summary (markdown on stdout)."""
import json
import os
import sys


def main(argv):
    path = argv[1] if len(argv) > 1 else os.path.join(os.environ.get("RUNNER_TEMP", "."), "gate-report.json")
    print("### Field Guide site gate")
    print()
    if not os.path.exists(path):
        print("no report was written — the gate did not reach its summary.")
        return 0
    try:
        report = json.load(open(path, encoding="utf-8"))
    except ValueError as exc:
        print(f"the report could not be parsed: {exc}")
        return 0

    print(f"- tree: `{report['tree']}` — {report['files']} files, {report['bytes']} bytes")
    source = report.get("source") or {}
    print(f"- source: data repo commit `{source.get('commit')}` "
          f"(worktree clean: {source.get('worktree_clean')}), built with `{source.get('build_command')}`")
    for game, fact in (report.get("feeds") or {}).items():
        print(f"- `{game}`: {fact.get('events')} events, dataVersion {fact.get('dataVersion')}, "
              f"{fact.get('bytes')} B, sha256 `{str(fact.get('sha256'))[:12]}`")
    if report.get("ok"):
        print("- result: **OK** — the tree matches its manifest and publishes no LAN address or unreviewed home path")
    else:
        failures = report.get("failures") or []
        print(f"- result: **REFUSED** — {len(failures)} problem(s)")
        for failure in failures[:40]:
            print(f"  - {failure}")
        if len(failures) > 40:
            print(f"  - … and {len(failures) - 40} more")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
