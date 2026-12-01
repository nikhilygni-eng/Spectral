"""Selfcheck: verifies the frozen benchmark kit is internally consistent.

Copies benchmark/ to a temporary directory, runs validate_ngspice.py there
(so the original kit is never touched), and asserts that all 42 reference
answer-key values match ngspice within 0.1 %.

The original benchmark/ tree is snapshot-hashed (SHA-256 per file) before the
copy and re-hashed after the subprocess returns.  Any difference in the
original tree is a hard error (req 1.1, 1.2, 1.3, 1.4).

bench refuses to start until a passing selfcheck exists for the current
answer-key SHA-256 (req 1.4).

Safety rules implemented here
-----------------------------
* Nothing is written or executed inside the original ``benchmark_dir``.  The
  validator that runs is the byte-identical *copy* inside the temporary kit
  (its SHA-256 is checked against the original before it runs).
* The committed ``runs/ngspice_validation.md`` evidence is excluded from the
  temporary copy, so a stale 42/42 report can never be mistaken for a fresh
  one: the validator must write a new report or the selfcheck fails.
* A PASS needs all of: validator exit code 0, a fresh report, one PASS row for
  every (circuit, question) in the answer key and nothing else, values that
  agree with the answer key, a ``N/N values match`` summary, an unchanged
  original tree and a cleaned-up temporary directory.  Anything else fails.
"""

from __future__ import annotations

import hashlib
import json
import logging
import math
import os
import re
import secrets
import shutil
import signal
import stat
import subprocess
import sys
import tempfile
import time
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

log = logging.getLogger(__name__)

MANIFEST_SCHEMA_VERSION = 1

ANSWER_KEY_REL = "ground_truth/answer_key.json"
VALIDATOR_REL = "tools/validate_ngspice.py"
REPORT_REL = "runs/ngspice_validation.md"

# Timeouts inside validate_ngspice.py (v1.1.1): 30 s for `ngspice -v`, then
# 600 s for each circuit, run sequentially.  The outer timeout must exceed the
# validator's own worst case so the validator gets to report its own timeouts.
VALIDATOR_VERSION_TIMEOUT_S = 30
VALIDATOR_PER_CIRCUIT_TIMEOUT_S = 600
OUTER_TIMEOUT_OVERHEAD_S = 120

# Must match validate_ngspice.py; used only to cross-check the report values.
REL_TOL = 1e-3
ABS_TOL = 1e-9
# The report prints values with 6 significant figures (rounding error <= 5e-6 rel).
REPORT_ROUNDING_SLACK = 1e-5

_SUMMARY_RE = re.compile(r"^\*\*(\d+)/(\d+) values match\.")


# ---------------------------------------------------------------------------
# Data types
# ---------------------------------------------------------------------------

@dataclass(frozen=True)
class FailedValue:
    """One failing row of the validator report."""

    circuit: str
    question: str
    quantity: str
    answer_key: str
    ngspice: str
    rel_diff: str
    note: str

    def describe(self) -> str:
        got = self.ngspice or "(no value)"
        rel = f", rel. diff {self.rel_diff}" if self.rel_diff else ""
        note = f" [{self.note}]" if self.note else ""
        return (f"{self.circuit} {self.question} {self.quantity}: "
                f"answer key {self.answer_key}, ngspice {got}{rel}{note}")


@dataclass
class SelfcheckResult:
    passed: bool
    answer_key_sha256: str | None
    report_path: Path | None
    console_output: str
    run_dir: Path | None = None
    manifest_path: Path | None = None
    exit_code: int | None = None
    values_passed: int = 0
    values_total: int = 0
    expected_values: int = 0
    failures: list[str] = field(default_factory=list)
    failed_values: list[FailedValue] = field(default_factory=list)
    benchmark_unchanged: bool | None = None
    temp_dir: Path | None = None
    temp_dir_removed: bool | None = None


class BenchmarkModifiedError(AssertionError):
    """The original benchmark/ tree changed during selfcheck."""

    def __init__(self, message: str, result: SelfcheckResult):
        super().__init__(message)
        self.result = result


@dataclass
class ValidatorRun:
    exit_code: int | None
    stdout: str
    stderr: str
    problem: str | None  # None when the process ran to completion


# ---------------------------------------------------------------------------
# Hashing and snapshots
# ---------------------------------------------------------------------------

def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def snapshot_tree(directory: Path) -> dict[str, str]:
    """Return ``{relative_path: fingerprint}`` for every entry under directory.

    Files map to their SHA-256 hex digest, directories (key ends in ``/``) to
    ``"dir"`` and symlinks to ``"symlink:<target>"`` (never followed), so
    added or removed empty directories are detected too.
    """
    directory = Path(directory)
    if not directory.is_dir():
        raise FileNotFoundError(f"not a directory: {directory}")
    snap: dict[str, str] = {}
    for root, dirs, files in os.walk(directory, followlinks=False):
        root_p = Path(root)
        for name in dirs:
            p = root_p / name
            rel = p.relative_to(directory).as_posix()
            if p.is_symlink():
                snap[rel] = f"symlink:{os.readlink(p)}"
            else:
                snap[rel + "/"] = "dir"
        for name in files:
            p = root_p / name
            rel = p.relative_to(directory).as_posix()
            if p.is_symlink():
                snap[rel] = f"symlink:{os.readlink(p)}"
            elif p.is_file():
                snap[rel] = sha256_file(p)
            else:
                raise ValueError(f"unsupported file type in kit: {p}")
    return snap


def diff_snapshots(before: dict[str, str], after: dict[str, str]) -> dict[str, list[str]]:
    return {
        "added": sorted(set(after) - set(before)),
        "removed": sorted(set(before) - set(after)),
        "changed": sorted(k for k in set(before) & set(after) if before[k] != after[k]),
    }


# ---------------------------------------------------------------------------
# Answer key
# ---------------------------------------------------------------------------

def load_expected_questions(answer_key_path: Path) -> dict[tuple[str, str], float]:
    """Return ``{(circuit_id, question_id): closed_form_si}``; ValueError if invalid."""
    try:
        key = json.loads(Path(answer_key_path).read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as e:
        raise ValueError(f"cannot read answer key: {e}") from e
    circuits = key.get("circuits") if isinstance(key, dict) else None
    if not isinstance(circuits, dict) or not circuits:
        raise ValueError("answer key has no 'circuits' object")
    expected: dict[tuple[str, str], float] = {}
    for cid, circ in circuits.items():
        if not isinstance(circ, dict) or not isinstance(circ.get("netlist_file"), str):
            raise ValueError(f"circuit {cid}: missing netlist_file")
        questions = circ.get("questions")
        if not isinstance(questions, list) or not questions:
            raise ValueError(f"circuit {cid}: no questions")
        for q in questions:
            try:
                qid = q["id"]
                value = q["check"]["closed_form_si"]
                q["quantity"]
            except (KeyError, TypeError) as e:
                raise ValueError(f"circuit {cid}: malformed question ({e!r})") from e
            if (isinstance(value, bool) or not isinstance(value, (int, float))
                    or not math.isfinite(value)):
                raise ValueError(f"circuit {cid} {qid}: closed_form_si is not a finite number")
            if (cid, qid) in expected:
                raise ValueError(f"circuit {cid}: duplicate question id {qid}")
            expected[(cid, qid)] = float(value)
    return expected


# ---------------------------------------------------------------------------
# Report parsing
# ---------------------------------------------------------------------------

@dataclass
class ReportCheck:
    values_passed: int
    values_total: int
    failed_values: list[FailedValue]
    problems: list[str]


def _parse_float(text: str) -> float | None:
    try:
        return float(text)
    except ValueError:
        return None


def check_report(report_text: str, expected: dict[tuple[str, str], float]) -> ReportCheck:
    """Check a validator report against the answer key.  Never trusts the summary alone."""
    problems: list[str] = []
    failed: list[FailedValue] = []
    seen: dict[tuple[str, str], str] = {}
    verified_pass = 0
    summary: tuple[int, int] | None = None
    for line in report_text.splitlines():
        s = line.strip()
        m = _SUMMARY_RE.match(s)
        if m:
            if summary is not None:
                problems.append("report has more than one summary line")
            summary = (int(m.group(1)), int(m.group(2)))
            continue
        if not s.startswith("|"):
            continue
        cells = [c.strip() for c in s.strip("|").split("|")]
        if len(cells) != 7 or cells[0] == "Circuit" or set(cells[0]) <= {"-"}:
            continue
        cid, qid, quantity, truth_s, got_s, rel_s, result = cells
        if (cid, qid) in seen:
            problems.append(f"report row {cid} {qid} appears more than once")
            continue
        seen[(cid, qid)] = result
        if (cid, qid) not in expected:
            problems.append(f"report row {cid} {qid} is not in the answer key")
            continue
        if result != "PASS":
            note = result[4:].strip() if result.startswith("FAIL") else result
            failed.append(FailedValue(cid, qid, quantity, truth_s, got_s, rel_s, note))
            continue
        truth = expected[(cid, qid)]
        got = _parse_float(got_s)
        if got is None:
            problems.append(f"{cid} {qid}: PASS row has no numeric ngspice value")
            failed.append(FailedValue(cid, qid, quantity, truth_s, got_s, rel_s,
                                      "PASS row without numeric value"))
            continue
        allowed = max((REL_TOL + REPORT_ROUNDING_SLACK) * abs(truth), ABS_TOL)
        if abs(got - truth) > allowed:
            problems.append(f"{cid} {qid}: report says PASS but ngspice {got_s} "
                            f"differs from answer key {truth!r} by more than 0.1%")
            failed.append(FailedValue(cid, qid, quantity, truth_s, got_s, rel_s,
                                      "value outside tolerance despite PASS"))
            continue
        verified_pass += 1
    missing = sorted(set(expected) - set(seen))
    if missing:
        shown = ", ".join(f"{c} {q}" for c, q in missing[:10])
        problems.append(f"report is missing {len(missing)} of {len(expected)} values: {shown}"
                        + (" ..." if len(missing) > 10 else ""))
    passed_rows = verified_pass
    if summary is None:
        problems.append("report has no 'N/M values match' summary line")
    else:
        n, m = summary
        if m != len(expected):
            problems.append(f"report summary counts {m} values, answer key has {len(expected)}")
        if n != m:
            problems.append(f"report summary says {n}/{m} values match")
        if n != passed_rows:
            problems.append(f"report summary says {n} passed but {passed_rows} PASS rows verified")
    return ReportCheck(values_passed=passed_rows, values_total=len(seen),
                       failed_values=failed, problems=problems)


# ---------------------------------------------------------------------------
# Subprocess
# ---------------------------------------------------------------------------

def _decode(data: bytes | str | None) -> str:
    if data is None:
        return ""
    if isinstance(data, bytes):
        return data.decode("utf-8", errors="replace")
    return data


def _run_validator(cmd: list[str], cwd: Path, timeout_s: float) -> ValidatorRun:
    """Run the validator in its own process group; kill the whole group on timeout."""
    env = dict(os.environ)
    env["PYTHONDONTWRITEBYTECODE"] = "1"
    try:
        proc = subprocess.Popen(cmd, cwd=cwd, env=env, stdout=subprocess.PIPE,
                                stderr=subprocess.PIPE, start_new_session=True)
    except FileNotFoundError as e:
        return ValidatorRun(None, "", "", f"could not start validator: executable not found ({e})")
    except OSError as e:
        return ValidatorRun(None, "", "", f"could not start validator: {e}")
    try:
        out, err = proc.communicate(timeout=timeout_s)
    except subprocess.TimeoutExpired:
        try:
            os.killpg(proc.pid, signal.SIGKILL)
        except (ProcessLookupError, PermissionError):
            proc.kill()
        try:
            out, err = proc.communicate(timeout=10)
        except subprocess.TimeoutExpired:
            out, err = b"", b""
        return ValidatorRun(proc.returncode, _decode(out), _decode(err),
                            f"validator timed out after {timeout_s:g} s and was killed")
    return ValidatorRun(proc.returncode, _decode(out), _decode(err), None)


def _ngspice_version(ngspice: str | None) -> str | None:
    exe = shutil.which(ngspice or "ngspice") or (ngspice or "ngspice")
    try:
        p = subprocess.run([exe, "-v"], capture_output=True, text=True, timeout=30)
    except (OSError, subprocess.TimeoutExpired):
        return None
    for line in p.stdout.splitlines():
        if "ngspice-" in line.lower():
            return line.strip("* ").strip()
    return None


# ---------------------------------------------------------------------------
# Output helpers
# ---------------------------------------------------------------------------

def _is_within(path: Path, parent: Path) -> bool:
    try:
        path.resolve().relative_to(parent.resolve())
        return True
    except ValueError:
        return False


def _new_run_dir(runs_dir: Path) -> Path:
    base = runs_dir / "selfcheck"
    base.mkdir(parents=True, exist_ok=True)
    for _ in range(20):
        ts = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S.%fZ")
        candidate = base / f"{ts}-{secrets.token_hex(4)}"
        try:
            candidate.mkdir()
            return candidate
        except FileExistsError:
            continue
    raise RuntimeError(f"could not create a unique selfcheck directory under {base}")


def _write_atomic(path: Path, text: str) -> None:
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(text, encoding="utf-8")
    os.replace(tmp, path)


def default_outer_timeout(n_circuits: int) -> float:
    return float(VALIDATOR_VERSION_TIMEOUT_S + n_circuits * VALIDATOR_PER_CIRCUIT_TIMEOUT_S
                 + OUTER_TIMEOUT_OVERHEAD_S)


# ---------------------------------------------------------------------------
# Main entry point
# ---------------------------------------------------------------------------

def run_selfcheck(benchmark_dir: Path, runs_dir: Path, *, ngspice: str | None = None,
                  python_executable: str | None = None,
                  timeout_s: float | None = None) -> SelfcheckResult:
    """Validate a temporary copy of ``benchmark_dir``; save evidence under ``runs_dir/selfcheck/``.

    Raises ``BenchmarkModifiedError`` (after writing the manifest) if the
    original tree changed.  Every other problem gives ``passed=False``.
    """
    benchmark_dir = Path(benchmark_dir).resolve()
    runs_dir = Path(runs_dir).resolve()
    if _is_within(runs_dir, benchmark_dir):
        raise ValueError(f"runs_dir {runs_dir} is inside the frozen kit {benchmark_dir}")
    if _is_within(Path(tempfile.gettempdir()), benchmark_dir):
        raise ValueError("the system temporary directory is inside the frozen kit")

    started = time.monotonic()
    failures: list[str] = []
    run_dir = _new_run_dir(runs_dir)
    created = datetime.now(timezone.utc).isoformat()
    python_exe = python_executable or sys.executable

    pre_snapshot: dict[str, str] | None = None
    answer_key_sha: str | None = None
    validator_sha: str | None = None
    expected: dict[tuple[str, str], float] = {}
    run: ValidatorRun | None = None
    report_text: str | None = None
    report_path: Path | None = None
    report_sha: str | None = None
    temp_dir: Path | None = None
    temp_removed: bool | None = None
    effective_timeout: float | None = timeout_s
    check: ReportCheck | None = None
    cmd: list[str] = []

    try:
        pre_snapshot = snapshot_tree(benchmark_dir)
    except (OSError, ValueError) as e:
        failures.append(f"cannot snapshot benchmark directory: {e}")

    if pre_snapshot is not None:
        if ANSWER_KEY_REL in pre_snapshot:
            answer_key_sha = pre_snapshot[ANSWER_KEY_REL]
            try:
                expected = load_expected_questions(benchmark_dir / ANSWER_KEY_REL)
            except ValueError as e:
                failures.append(f"invalid answer key: {e}")
        else:
            failures.append(f"answer key missing: {benchmark_dir / ANSWER_KEY_REL}")
        validator_sha = pre_snapshot.get(VALIDATOR_REL)
        if validator_sha is None:
            failures.append(f"validator missing: {benchmark_dir / VALIDATOR_REL}")

    if not failures:
        n_circuits = len({c for c, _ in expected})
        if effective_timeout is None:
            effective_timeout = default_outer_timeout(n_circuits)
        try:
            with tempfile.TemporaryDirectory(prefix="spectral-selfcheck-") as tmp:
                temp_dir = Path(tmp)
                kit = temp_dir / "benchmark"

                def _ignore(src: str, names: list[str]) -> list[str]:
                    # Never copy the committed report: a stale 42/42 must not count.
                    if Path(src).resolve() == (benchmark_dir / "runs").resolve():
                        return [n for n in names if n == Path(REPORT_REL).name]
                    return []

                shutil.copytree(benchmark_dir, kit, symlinks=True, ignore=_ignore)
                copy_snap = snapshot_tree(kit)
                expected_copy = {k: v for k, v in pre_snapshot.items() if k != REPORT_REL}
                if copy_snap != expected_copy:
                    raise RuntimeError(f"temporary copy differs from original: "
                                       f"{diff_snapshots(expected_copy, copy_snap)}")
                # Read-only modes are copied too; the validator needs to create
                # runs/ and write its report inside the temporary kit only.
                for d in (kit, kit / "runs"):
                    if d.is_dir() and not d.is_symlink():
                        d.chmod(d.stat().st_mode | stat.S_IRWXU)
                cmd = [python_exe, "-I", "-B", str(kit / VALIDATOR_REL), "--kit", str(kit)]
                if ngspice is not None:
                    cmd += ["--ngspice", ngspice]
                log.info("running validator: %s (cwd=%s, timeout=%ss)", cmd, kit, effective_timeout)
                run = _run_validator(cmd, kit, effective_timeout)
                tmp_report = kit / REPORT_REL
                if tmp_report.is_file() and not tmp_report.is_symlink():
                    report_text = tmp_report.read_text(encoding="utf-8", errors="replace")
                    report_path = run_dir / "ngspice_validation.md"
                    report_path.write_text(report_text, encoding="utf-8")
                    report_sha = sha256_file(report_path)
            temp_removed = not temp_dir.exists()
        except Exception as e:  # noqa: BLE001 - every error must become a FAIL
            log.exception("selfcheck internal error")
            failures.append(f"selfcheck error: {type(e).__name__}: {e}")
            temp_removed = temp_dir is None or not temp_dir.exists()
        if temp_removed is False:
            failures.append(f"temporary directory was not removed: {temp_dir}")

    if run is not None:
        if run.problem:
            failures.append(run.problem)
        if run.exit_code is not None and run.exit_code != 0:
            failures.append(f"validator exited with code {run.exit_code}")
        if run.problem is None and run.exit_code is None:
            failures.append("validator exit code unknown")
        if report_text is None:
            failures.append("validator did not write a report (runs/ngspice_validation.md)")
        else:
            check = check_report(report_text, expected)
            failures.extend(check.problems)
            if check.failed_values:
                failures.append(f"{len(check.failed_values)} value(s) failed in the report")

    benchmark_unchanged: bool | None = None
    change: dict[str, list[str]] | None = None
    if pre_snapshot is not None:
        try:
            post_snapshot = snapshot_tree(benchmark_dir)
            change = diff_snapshots(pre_snapshot, post_snapshot)
            benchmark_unchanged = not any(change.values())
        except (OSError, ValueError) as e:
            benchmark_unchanged = False
            change = {"error": [str(e)]}
        if not benchmark_unchanged:
            failures.append(f"ORIGINAL benchmark directory was modified: {change}")

    stdout = run.stdout if run else ""
    stderr = run.stderr if run else ""
    console = stdout
    if stderr:
        console += ("" if console.endswith("\n") or not console else "\n") + "--- stderr ---\n" + stderr
    if run is None:
        console = "(validator was not run)\n"
    elif run.problem:
        console += f"\n--- selfcheck: {run.problem} ---\n"
    console_path = run_dir / "console.log"
    console_path.write_text(console, encoding="utf-8")

    values_passed = check.values_passed if check else 0
    values_total = check.values_total if check else 0
    passed = (not failures and run is not None and run.exit_code == 0 and run.problem is None
              and report_text is not None and check is not None and not check.problems
              and not check.failed_values and len(expected) > 0
              and values_passed == values_total == len(expected)
              and benchmark_unchanged is True and temp_removed is True)
    if not passed and not failures:
        failures.append("selfcheck did not reach a verified PASS")

    manifest: dict[str, Any] = {
        "schema_version": MANIFEST_SCHEMA_VERSION,
        "selfcheck_id": run_dir.name,
        "created_utc": created,
        "duration_s": round(time.monotonic() - started, 3),
        "passed": passed,
        "answer_key_sha256": answer_key_sha,
        "validator_sha256": validator_sha,
        "validator_exit_code": run.exit_code if run else None,
        "validator_problem": run.problem if run else None,
        "values_passed": values_passed,
        "values_total": values_total,
        "expected_values": len(expected),
        "failed_values": [vars(f) for f in (check.failed_values if check else [])],
        "failures": failures,
        "benchmark_dir": str(benchmark_dir),
        "benchmark_unchanged": benchmark_unchanged,
        "benchmark_changes": change if not benchmark_unchanged else None,
        "benchmark_files_hashed": sum(1 for k in (pre_snapshot or {}) if not k.endswith("/")),
        "temp_dir_removed": temp_removed,
        "command": cmd,
        "timeout_s": effective_timeout,
        "python": python_exe,
        "ngspice": shutil.which(ngspice or "ngspice") or (ngspice or "ngspice"),
        "ngspice_version": _ngspice_version(ngspice) if run is not None else None,
        "report_file": report_path.name if report_path else None,
        "report_sha256": report_sha,
        "console_file": console_path.name,
    }
    manifest_path = run_dir / "manifest.json"
    _write_atomic(manifest_path, json.dumps(manifest, indent=2, sort_keys=True) + "\n")

    for f in failures:
        log.error("selfcheck failure: %s", f)

    result = SelfcheckResult(
        passed=passed, answer_key_sha256=answer_key_sha, report_path=report_path,
        console_output=console, run_dir=run_dir, manifest_path=manifest_path,
        exit_code=run.exit_code if run else None, values_passed=values_passed,
        values_total=values_total, expected_values=len(expected), failures=failures,
        failed_values=list(check.failed_values) if check else [],
        benchmark_unchanged=benchmark_unchanged, temp_dir=temp_dir, temp_dir_removed=temp_removed)
    if benchmark_unchanged is False:
        raise BenchmarkModifiedError(f"benchmark/ was modified during selfcheck: {change}", result)
    return result


# ---------------------------------------------------------------------------
# bench gate (req 1.4)
# ---------------------------------------------------------------------------

@dataclass
class GateResult:
    ok: bool
    reason: str
    manifest_path: Path | None = None


def _manifest_is_verified_pass(m: dict[str, Any], manifest_path: Path) -> str | None:
    """Return None if the manifest records a genuine pass, else the reason it does not."""
    if m.get("passed") is not True:
        return "selfcheck did not pass"
    if m.get("validator_exit_code") != 0 or m.get("validator_problem"):
        return "validator exit code was not 0"
    n_exp = m.get("expected_values")
    if not isinstance(n_exp, int) or n_exp <= 0 or m.get("values_passed") != n_exp \
            or m.get("values_total") != n_exp:
        return "manifest does not record all values passing"
    if m.get("failures") or m.get("failed_values"):
        return "manifest lists failures"
    if m.get("benchmark_unchanged") is not True:
        return "benchmark/ was not verified unchanged"
    report_name = m.get("report_file")
    if not isinstance(report_name, str) or "/" in report_name:
        return "manifest names no report"
    report = manifest_path.parent / report_name
    if not report.is_file() or sha256_file(report) != m.get("report_sha256"):
        return "saved report is missing or does not match its recorded SHA-256"
    return None


def check_bench_gate(benchmark_dir: Path, runs_dir: Path) -> GateResult:
    """Allow bench only if the latest selfcheck for the current answer key passed."""
    benchmark_dir = Path(benchmark_dir)
    key_path = benchmark_dir / ANSWER_KEY_REL
    if not key_path.is_file():
        return GateResult(False, f"answer key not found: {key_path}")
    current = sha256_file(key_path)
    validator_path = benchmark_dir / VALIDATOR_REL
    current_validator = sha256_file(validator_path) if validator_path.is_file() else None

    candidates: list[tuple[str, str, Path, dict[str, Any]]] = []
    base = Path(runs_dir) / "selfcheck"
    if base.is_dir():
        for mp in base.glob("*/manifest.json"):
            try:
                m = json.loads(mp.read_text(encoding="utf-8"))
            except (OSError, UnicodeDecodeError, json.JSONDecodeError):
                log.warning("ignoring unreadable selfcheck manifest %s", mp)
                continue
            if not isinstance(m, dict) or m.get("answer_key_sha256") != current:
                continue
            candidates.append((str(m.get("created_utc", "")), mp.parent.name, mp, m))
    if not candidates:
        return GateResult(False, f"no selfcheck has been run for the current answer key "
                                 f"(SHA-256 {current}); run `selfcheck` first")
    candidates.sort(key=lambda c: (c[0], c[1]))
    _, _, mp, m = candidates[-1]
    reason = _manifest_is_verified_pass(m, mp)
    if reason is None and m.get("validator_sha256") != current_validator:
        reason = "validator changed since that selfcheck"
    if reason is not None:
        return GateResult(False, f"latest selfcheck for answer key {current} "
                                 f"({mp.parent.name}) is not a valid pass: {reason}", mp)
    return GateResult(True, f"selfcheck {mp.parent.name} passed for answer key {current}", mp)
