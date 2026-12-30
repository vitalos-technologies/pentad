#!/usr/bin/env python3
"""The weekly care report: what a script can find without a model (.github/workflows/weekly-care.yml, docs/adr/017-care-kit.md).

    python3 scripts/weekly_care.py tests [--days 7]     tests that are red and green on one commit, and how long CI takes
    python3 scripts/weekly_care.py unused-code          files, packages and exports nothing uses; needs `make setup` and
                                                        `npm ci --ignore-scripts --no-audit --no-fund --prefix scripts/care`
    python3 scripts/weekly_care.py report [BEFORE.md]   the text of the issue, beside last week's figures

The first two leave a file each in $CARE_OUT (a folder in the temp directory when unset), which `report` puts together.
Everything it writes is public (ADR-013): it reads only runs of this repository's own branches, never a fork's, and it does
not look for security problems. Needs git, node and `gh api`."""

from __future__ import annotations

import argparse
import json
import math
import os
import re
import subprocess
import sys
import tempfile
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from pathlib import Path
from urllib.parse import quote

ROOT = Path(__file__).resolve().parents[1]
OUT = Path(os.environ.get("CARE_OUT") or Path(tempfile.gettempdir()) / "pentad-care")
WORKFLOW = "ci.yml"
BUDGET_MIN = 5  # OPS-042: a CI run, from its first job's start to its last job's end
SUMMARY_JOB = "gate-result"  # red for a draft, for a slow run and for whatever another job failed at: never a test of its own
TOPICS = [("tests", "Flaky tests"), ("ci-times", "Test times"), ("unused-code", "Unused code")]
MARK, DATA = "<!-- weekly-care-report -->", "weekly-care-data:"


def run(*cmd: str, ok: tuple[int, ...] = (0,)) -> str:
    p = subprocess.run(cmd, cwd=ROOT, check=False, capture_output=True, text=True, errors="replace")
    if p.returncode not in ok:
        raise SystemExit(f"{' '.join(cmd[:3])} exited {p.returncode}: {(p.stderr or p.stdout).strip()[-400:]}")
    return p.stdout


def write(topic: str, headline: str, look: bool, lines: list[str]) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / f"{topic}.json").write_text(json.dumps({"headline": headline, "look": look, "lines": lines}))
    print(f"{topic}: {headline}", *lines, "", sep="\n")


# --- flaky tests and test times -------------------------------------------------------------------------------------

FAILED = [re.compile(p) for p in (r"\s*not ok \d+ - (.+)", r"\s*✖ (.+) \([\d.]+ms\)", r"\s*FAIL\s+(\S+\.test\..+)")]  # Node's two reports; Vitest


def failing_tests(log: str) -> list[str]:
    """The tests a job's log names as failed, once each."""
    lines = (re.sub(r"\x1b\[[0-9;]*m", "", re.sub(r"^\S+Z ", "", x)).rstrip() for x in log.splitlines())
    found = [m[1].replace("`", "'").strip()[:160] for x in lines for rx in FAILED if (m := rx.fullmatch(x))]
    return list(dict.fromkeys(found))


def flaky(jobs: list[dict]) -> list[dict]:
    """The red jobs whose commit also passed the same job: in another attempt, or in another run of the commit."""
    seen: dict[tuple[str, str], list[dict]] = defaultdict(list)
    for j in jobs:
        if j["conclusion"] in ("success", "failure") and j["name"] != SUMMARY_JOB:
            seen[j["head_sha"], j["name"]].append(j)
    return sorted((j for js in seen.values() if len({x["conclusion"] for x in js}) == 2 for j in js if j["conclusion"] == "failure"),
                  key=lambda j: j["started_at"])


def minutes(jobs: list[dict]) -> float:
    """From the first job's start to the last job's end."""
    at = datetime.fromisoformat
    return (max(at(j["completed_at"]) for j in jobs) - min(at(j["started_at"]) for j in jobs)).total_seconds() / 60


def half_and_most(values: list[float]) -> str:
    """The middle value and the one nine in ten stay under."""
    v = sorted(values)
    return f"{v[math.ceil(len(v) * 0.5) - 1]:.1f} min | {v[math.ceil(len(v) * 0.9) - 1]:.1f} min"


def tests(days: int) -> None:
    repo = os.environ.get("GITHUB_REPOSITORY") or "/".join(re.split(r"[/:]", run("git", "remote", "get-url", "origin").strip().removesuffix(".git"))[-2:])

    def api(path: str, each: str) -> list[dict]:
        return [json.loads(x) for x in run("gh", "api", "--paginate", f"repos/{repo}/{path}", "--jq", each).splitlines()]

    since = quote(f">={datetime.now(UTC) - timedelta(days=days):%Y-%m-%dT%H:%M:%SZ}")
    runs = [r for r in api(f"actions/workflows/{WORKFLOW}/runs?created={since}&per_page=100",
                           ".workflow_runs[] | {id, run_attempt, conclusion, from: .head_repository.full_name}") if r["from"] == repo]
    with ThreadPoolExecutor(max_workers=4) as pool:
        by_run = list(pool.map(lambda r: api(f"actions/runs/{r['id']}/jobs?filter=all&per_page=100",
                                             ".jobs[] | {id, name, head_sha, run_attempt, conclusion, started_at, completed_at, html_url}"), runs))
    # running again only what failed copies the other jobs into the new attempt: each is counted once
    jobs = list({(n, j["name"], j["started_at"]): j for n, js in enumerate(by_run) for j in js if j["conclusion"] not in (None, "skipped")}.values())

    lines, names = [], set()
    for j in flaky(jobs):
        try:
            found = failing_tests(run("gh", "api", f"repos/{repo}/actions/jobs/{j['id']}/logs"))
            said = "; ".join(f"`{t}`" for t in found[:6]) or "no test named, read the log"
        except SystemExit:
            found, said = [], "its log could not be read"
        names.update(found)
        lines.append(f"- {j['started_at'][:16].replace('T', ' ')} [{j['name']}]({j['html_url']}): {said}")
    red = sum(j["conclusion"] == "failure" for j in jobs)
    write("tests", f"{len(names)} tests in {len(lines)} red jobs that also passed on the same commit (of {red} red jobs, in {len(runs)} runs)",
          bool(lines), lines or ["No job was both red and green on the same commit."])

    whole = [minutes([j for j in js if j["conclusion"] != "skipped"]) for r, js in zip(runs, by_run, strict=True)
             if r["run_attempt"] == 1 and r["conclusion"] == "success"]
    slow = sum(x > BUDGET_MIN for x in whole)
    each: dict[str, list[float]] = defaultdict(list)
    for j in jobs:
        if j["conclusion"] == "success":
            each[j["name"]].append(minutes([j]))
    table = ["| | runs | half finish in | nine in ten |", "|---|---|---|---|"]
    table += [f"| {name} | {len(v)} | {half_and_most(v)} |" for name, v in
              [("**a green run, first start to last end**", whole), *sorted(each.items(), key=lambda x: -max(x[1]))] if v]
    write("ci-times", f"{slow} of {len(whole)} green runs took longer than the {BUDGET_MIN} minutes allowed" + (f"; nine in ten took under {half_and_most(whole).split('| ')[1]}" if whole else ""),
          slow > 0, table)


# --- unused code ----------------------------------------------------------------------------------------------------


def unused_code(_days: int) -> None:
    """What knip says; knip.jsonc holds the exceptions, each with its reason."""
    p = subprocess.run(["node", "scripts/care/node_modules/knip/bin/knip.js", "--no-progress", "--no-config-hints", "--include", "files,dependencies,exports,types"],
                       cwd=ROOT, check=False, capture_output=True, text=True, errors="replace")
    said, code = p.stdout, p.returncode
    counts = re.findall(r"^Unused (.+) \((\d+)\)$", said, re.MULTILINE)
    # knip ends with 1 when it found something, and with more when it broke, whatever it had said by then. Node ends with 1 when knip is not there.
    if code not in (0, 1) or (code and not counts):
        raise SystemExit("knip did not run to its end. First: npm ci --ignore-scripts --prefix scripts/care")
    write("unused-code", ", ".join(f"{n} {what}" for what, n in counts) or "nothing unused", bool(counts),
          ["```", *(x.rstrip().replace("`", "'")[:200] for x in said.splitlines()[:120] if x.strip()), "```"] if counts else ["Nothing."])


# --- the issue ------------------------------------------------------------------------------------------------------


def central_banks(now: datetime) -> str:
    """Whether the Calendar has the central banks' dates: there is one to come, and in December next year's as well."""
    fixed = json.loads((ROOT / "config/economic-events.json").read_text())["fixed"]
    until = f"{now.year + 1}-01-01" if now.month == 12 else f"{now:%Y-%m-%d}"
    short = [e["title"] for e in fixed if not any(d >= until for d in e["dates"])]
    return f"No dates to come in `config/economic-events.json` for: {', '.join(short)}." if short else "The central banks' dates are there."


def report(before: str, now: datetime, url: str) -> str:
    """This week beside last week, then each topic folded; the headlines are kept in a marker for next week."""
    m = re.search(rf"^<!-- {DATA} (.*) -->\r?$", before, re.MULTILINE)
    last = json.loads(m[1]) if m else {}
    got = {t: json.loads(f.read_text()) for t, _ in TOPICS if (f := OUT / f"{t}.json").is_file()}
    out = [MARK, f"**{now:%A} {now.day} {now:%B %Y}**, by a script{f' ([run]({url}))' if url else ''}. What to do with it: `.claude/skills/weekly-care/SKILL.md`.", "",
           "| | | This week | Last week |", "|---|---|---|---|"]
    for t, title in TOPICS:
        g = got.get(t)
        out.append(f"| **{title}** | {'failed' if not g else 'look' if g['look'] else 'quiet'} | {g['headline'] if g else 'the check itself failed: read the run'} | {last.get(t, '')} |")
    for t, title in TOPICS:
        if t in got:
            out += ["", f"<details><summary>{title}</summary>", "", *got[t]["lines"][:150], "", "</details>"]
    if now.day <= 7:
        out += ["", "**First Monday of the month:** the monthly chores too, `docs/80-runbook.md`. " + central_banks(now)]
    # an issue holds 65,536 characters
    return "\n".join(out)[:50_000] + f"\n\n<!-- {DATA} {json.dumps({t: g['headline'] for t, g in got.items()})} -->\n"


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("topic", choices=["tests", "unused-code", "report"])
    ap.add_argument("before", nargs="?", help="report: a file with the issue's text so far")
    ap.add_argument("--days", type=int, default=7)
    ap.add_argument("--url", default="", help="report: the run to link to")
    a = ap.parse_args(argv)
    if a.topic == "report":
        print(report(Path(a.before).read_text() if a.before else "", datetime.now(UTC), a.url))
    else:
        {"tests": tests, "unused-code": unused_code}[a.topic](a.days)
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
