"""Tests for the selfcheck wrapper and the bench gate (Task 1, req 1.1-1.4, 8.4).

One real native ngspice run (module fixture) proves the 42/42 pass, the
byte-identical original tree and temp cleanup.  Failure paths use either the
real validator with a fake/missing ngspice (cheap, no simulations) or a
mocked validator runner.  Kit copies are made only with
``tempfile.TemporaryDirectory``; the real ``benchmark/`` is only ever read.
"""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import stat
import sys
import tempfile
import time
from pathlib import Path

import pytest

from benchmark import cli, selfcheck
from benchmark.selfcheck import (BenchmarkModifiedError, ValidatorRun, check_bench_gate,
                                 run_selfcheck)

REPO_ROOT = Path(__file__).resolve().parents[3]
REAL_KIT = REPO_ROOT / "benchmark"
PINNED_ANSWER_KEY_SHA = "df50ad10047e30e70a00132fbaa2790ee94305817f7fcffbbf6939dc64a20ff0"
HAVE_NGSPICE = shutil.which("ngspice") is not None


# ---------------------------------------------------------------------------
# Independent helpers (deliberately not reusing selfcheck.snapshot_tree)
# ---------------------------------------------------------------------------

def full_snapshot(root: Path) -> dict[str, tuple]:
    """Path -> (kind, sha256, mode, size, mtime_ns) for every entry, dirs included."""
    snap: dict[str, tuple] = {}
    for dirpath, dirnames, filenames in os.walk(root):
        for name in dirnames + filenames:
            p = Path(dirpath) / name
            st = p.lstat()
            rel = p.relative_to(root).as_posix()
            if stat.S_ISREG(st.st_mode):
                digest = hashlib.sha256(p.read_bytes()).hexdigest()
                snap[rel] = ("file", digest, st.st_mode, st.st_size, st.st_mtime_ns)
            else:
                snap[rel] = ("other", None, st.st_mode, None, st.st_mtime_ns)
    return snap


def answer_key(kit: Path = REAL_KIT) -> dict:
    return json.loads((kit / "ground_truth" / "answer_key.json").read_text(encoding="utf-8"))


def build_report(kit: Path = REAL_KIT, *, drop: int = 0, fail_first: bool = False,
                 wrong_value_first: bool = False, summary: str | None = None) -> str:
    """A report in validate_ngspice.py's exact format, built from the answer key."""
    rows = []
    for cid, circ in answer_key(kit)["circuits"].items():
        for q in circ["questions"]:
            rows.append((cid, q["id"], q["quantity"], q["check"]["closed_form_si"]))
    rows = rows[: len(rows) - drop] if drop else rows
    lines = ["# ngspice validation of the answer key", "", "Run: x  ", "ngspice: x  ",
             "Tolerance: 0.1% relative", "",
             "| Circuit | Q | Quantity | Answer key (SI) | ngspice (SI) | Rel. diff | Result |",
             "|---|---|---|---|---|---|---|"]
    n_fail = 0
    for i, (cid, qid, quantity, truth) in enumerate(rows):
        got, result = truth, "PASS"
        if i == 0 and wrong_value_first:
            got = truth * 1.5
        if i == 0 and fail_first:
            got, result = truth * 2, "FAIL "
            n_fail += 1
        lines.append(f"| {cid} | {qid} | {quantity} | {truth:.6g} | {got:.6g} | 0.0e+00 | {result} |")
    total = len(rows)
    lines += ["", summary or f"**{total - n_fail}/{total} values match. ALL PASS: photos may be collected.**"]
    return "\n".join(lines)


def fake_runner(report: str | None, exit_code: int = 0, calls: list | None = None,
                side_effect=None):
    def _run(cmd, cwd, timeout_s):
        cwd = Path(cwd)
        if calls is not None:
            calls.append({"cmd": cmd, "cwd": cwd,
                          "stale_report_present": (cwd / "runs" / "ngspice_validation.md").exists(),
                          "runs_writable": os.access(cwd / "runs", os.W_OK)})
        assert not str(cwd.resolve()).startswith(str(REAL_KIT.resolve()) + os.sep)
        if side_effect:
            side_effect(cwd)
        if report is not None:
            (cwd / "runs").mkdir(exist_ok=True)
            (cwd / "runs" / "ngspice_validation.md").write_text(report, encoding="utf-8")
        return ValidatorRun(exit_code, "fake validator output\n", "", None)
    return _run


def make_kit_copy(tmp: str) -> Path:
    """Copy the real kit into a TemporaryDirectory and make it writable there."""
    kit = Path(tmp) / "kit"
    shutil.copytree(REAL_KIT, kit, symlinks=True)
    for dirpath, _, filenames in os.walk(kit):
        os.chmod(dirpath, 0o755)
        for f in filenames:
            os.chmod(Path(dirpath) / f, 0o644)
    return kit


def write_fake_ngspice(directory: Path, mode: str) -> Path:
    """A stand-in ngspice: 'wrong' prints wrong values for every node; 'hang' sleeps."""
    script = directory / f"fake_ngspice_{mode}"
    script.write_text(f"""#!{sys.executable}
import re, sys, time
mode = {mode!r}
if mode == "hang":
    time.sleep(120)
if sys.argv[1:2] == ["-v"]:
    print("** fake-ngspice-0 : test double")
    sys.exit(0)
nodes, out = set(), []
for line in open(sys.argv[-1]):
    t = line.split()
    if t and t[0][0].upper() in "RCV" and len(t) >= 3:
        nodes.update(t[1:3])
        if t[0][0].upper() == "V":
            out.append(f"{{t[0].lower()}}#branch = 1.234")
for n in sorted(nodes - {{"0"}}):
    out.append(f"v({{n.lower()}}) = 1.234")
out += [f"q{{i}} = 1.234" for i in range(1, 6)]
print("\\n".join(out))
""", encoding="utf-8")
    os.chmod(script, 0o755)
    return script


# ---------------------------------------------------------------------------
# Guard: this module must leave the real kit exactly as it found it
# ---------------------------------------------------------------------------

@pytest.fixture(scope="module", autouse=True)
def real_kit_guard():
    before = full_snapshot(REAL_KIT)
    yield
    assert full_snapshot(REAL_KIT) == before, "test_selfcheck.py modified benchmark/"


def test_pinned_answer_key_sha():
    digest = hashlib.sha256((REAL_KIT / "ground_truth" / "answer_key.json").read_bytes()).hexdigest()
    assert digest == PINNED_ANSWER_KEY_SHA


# ---------------------------------------------------------------------------
# Real native ngspice end-to-end (run once)
# ---------------------------------------------------------------------------

@pytest.fixture(scope="module")
def real_run(tmp_path_factory):
    if not HAVE_NGSPICE:
        pytest.skip("ngspice not on PATH")
    runs = tmp_path_factory.mktemp("runs")
    created: list[Path] = []
    real_mkdtemp = tempfile.mkdtemp

    def spy(*a, **kw):
        path = real_mkdtemp(*a, **kw)
        created.append(Path(path))
        return path

    before = full_snapshot(REAL_KIT)
    with pytest.MonkeyPatch.context() as mp:
        mp.setattr(tempfile, "mkdtemp", spy)
        t0 = time.monotonic()
        result = run_selfcheck(REAL_KIT, runs)
        elapsed = time.monotonic() - t0
    after = full_snapshot(REAL_KIT)
    return {"result": result, "runs": runs, "before": before, "after": after,
            "temps": created, "elapsed": elapsed}


@pytest.mark.ngspice
def test_real_selfcheck_passes_42_of_42(real_run):
    r = real_run["result"]
    assert r.passed is True, r.failures
    assert r.failures == []
    assert r.exit_code == 0
    assert (r.values_passed, r.values_total, r.expected_values) == (42, 42, 42)
    assert r.answer_key_sha256 == PINNED_ANSWER_KEY_SHA
    report = r.report_path.read_text(encoding="utf-8")
    assert "**42/42 values match. ALL PASS" in report
    assert report.count("| PASS |") == 42
    assert "FAIL" not in report


@pytest.mark.ngspice
def test_real_selfcheck_evidence_saved_outside_kit(real_run):
    r, runs = real_run["result"], real_run["runs"]
    assert r.run_dir.parent == runs.resolve() / "selfcheck"
    assert {p.name for p in r.run_dir.iterdir()} == {"console.log", "ngspice_validation.md",
                                                     "manifest.json"}
    m = json.loads(r.manifest_path.read_text(encoding="utf-8"))
    assert m["passed"] is True
    assert m["answer_key_sha256"] == PINNED_ANSWER_KEY_SHA
    assert m["validator_exit_code"] == 0
    assert m["values_passed"] == m["values_total"] == m["expected_values"] == 42
    assert m["benchmark_unchanged"] is True and m["temp_dir_removed"] is True
    assert m["report_sha256"] == hashlib.sha256(r.report_path.read_bytes()).hexdigest()
    assert m["benchmark_files_hashed"] == sum(1 for v in real_run["before"].values() if v[0] == "file")
    # The validator ran on the temp copy and reported its temp path, not the original kit.
    console = (r.run_dir / "console.log").read_text(encoding="utf-8")
    assert "D01: ok" in console and "T10: ok" in console
    report_line = next(l for l in console.splitlines() if l.startswith("Report: "))
    assert str(r.temp_dir) in report_line
    assert str(REAL_KIT.resolve()) not in report_line
    assert m["command"][1:3] == ["-I", "-B"]
    assert m["command"][3] == str(r.temp_dir / "benchmark" / "tools" / "validate_ngspice.py")
    assert m["command"][4:6] == ["--kit", str(r.temp_dir / "benchmark")]


@pytest.mark.ngspice
def test_real_selfcheck_original_tree_identical(real_run):
    assert real_run["before"] == real_run["after"]
    assert real_run["result"].benchmark_unchanged is True


@pytest.mark.ngspice
def test_real_selfcheck_temp_removed(real_run):
    r = real_run["result"]
    assert real_run["temps"], "selfcheck did not create a temporary directory"
    assert r.temp_dir in real_run["temps"]
    for t in real_run["temps"]:
        assert not t.exists()
    assert r.temp_dir_removed is True
    assert not str(r.temp_dir.resolve()).startswith(str(REAL_KIT.resolve()))


@pytest.mark.ngspice
def test_real_bench_gate_accepts_passing_manifest(real_run, capsys):
    gate = check_bench_gate(REAL_KIT, real_run["runs"])
    assert gate.ok, gate.reason
    rc = cli.main(["bench", "--split", "dev", "--model", "fake",
                   "--runs-dir", str(real_run["runs"])])
    assert rc == cli.EXIT_NOT_IMPLEMENTED
    assert "not implemented" in capsys.readouterr().err


@pytest.mark.ngspice
def test_real_bench_gate_refuses_mismatched_answer_key(real_run):
    with tempfile.TemporaryDirectory() as tmp:
        kit = make_kit_copy(tmp)
        key = kit / "ground_truth" / "answer_key.json"
        key.write_bytes(key.read_bytes() + b"\n")
        gate = check_bench_gate(kit, real_run["runs"])
        assert not gate.ok
        assert "no selfcheck" in gate.reason
        assert hashlib.sha256(key.read_bytes()).hexdigest() in gate.reason


def test_cli_selfcheck_exit_zero_on_pass(monkeypatch, tmp_path, capsys):
    monkeypatch.setattr(selfcheck, "_run_validator", fake_runner(build_report()))
    rc = cli.main(["selfcheck", "--runs-dir", str(tmp_path)])
    out = capsys.readouterr().out
    assert rc == 0
    assert "SELFCHECK PASSED: 42/42" in out and PINNED_ANSWER_KEY_SHA in out


# ---------------------------------------------------------------------------
# Real validator, fake or missing executables (no simulations)
# ---------------------------------------------------------------------------

def test_missing_ngspice_fails(tmp_path, capsys):
    rc = cli.main(["selfcheck", "--runs-dir", str(tmp_path),
                   "--ngspice", str(tmp_path / "no-such-ngspice")])
    err = capsys.readouterr().err
    assert rc == 1
    assert "validator exited with code 1" in err
    assert "did not write a report" in err
    [mp] = list((tmp_path / "selfcheck").glob("*/manifest.json"))
    m = json.loads(mp.read_text())
    assert m["passed"] is False and m["validator_exit_code"] == 1 and m["report_file"] is None
    assert "ngspice not found" in (mp.parent / "console.log").read_text()


def test_wrong_ngspice_values_reported_with_both_values(tmp_path, capsys):
    fake = write_fake_ngspice(tmp_path, "wrong")
    runs = tmp_path / "runs"
    rc = cli.main(["selfcheck", "--runs-dir", str(runs), "--ngspice", str(fake)])
    err = capsys.readouterr().err
    assert rc == 1
    assert "validator exited with code 1" in err
    assert "D01 Q1 V(B): answer key 3.82609, ngspice 1.234" in err
    assert "T10 Q3 I(R5): answer key -0.000255773" in err
    [mp] = list((runs / "selfcheck").glob("*/manifest.json"))
    m = json.loads(mp.read_text())
    assert m["passed"] is False and len(m["failed_values"]) == 42 and m["values_passed"] == 0
    assert check_bench_gate(REAL_KIT, runs).ok is False


def test_timeout_kills_validator_and_fake_ngspice(tmp_path):
    fake = write_fake_ngspice(tmp_path, "hang")
    t0 = time.monotonic()
    r = run_selfcheck(REAL_KIT, tmp_path / "runs", ngspice=str(fake), timeout_s=3)
    assert time.monotonic() - t0 < 60
    assert r.passed is False
    assert any("timed out after 3 s" in f for f in r.failures)
    assert r.temp_dir_removed is True and not r.temp_dir.exists()
    assert r.benchmark_unchanged is True


def test_missing_python_executable_fails(tmp_path):
    r = run_selfcheck(REAL_KIT, tmp_path, python_executable=str(tmp_path / "no-python"))
    assert r.passed is False
    assert any("could not start validator" in f for f in r.failures)
    assert r.temp_dir_removed is True


# ---------------------------------------------------------------------------
# Mocked validator runner: no fabricated PASS
# ---------------------------------------------------------------------------

def test_stale_committed_report_is_never_used(monkeypatch, tmp_path):
    calls: list = []
    monkeypatch.setattr(selfcheck, "_run_validator", fake_runner(None, 0, calls))
    r = run_selfcheck(REAL_KIT, tmp_path)
    assert calls and calls[0]["stale_report_present"] is False
    assert (REAL_KIT / "runs" / "ngspice_validation.md").exists()  # original evidence untouched
    assert r.passed is False and r.report_path is None
    assert any("did not write a report" in f for f in r.failures)


@pytest.mark.parametrize("report_kwargs, expected_msg", [
    ({"drop": 1}, "missing 1 of 42"),
    ({"drop": 1, "summary": "**42/42 values match. ALL PASS: photos may be collected.**"},
     "missing 1 of 42"),
    ({"fail_first": True}, "value(s) failed"),
    ({"wrong_value_first": True}, "report says PASS"),
    ({"summary": "nothing"}, "no 'N/M values match' summary"),
    ({"summary": "**41/42 values match. 1 FAILED**"}, "41/42"),
])
def test_incomplete_or_inconsistent_report_fails(monkeypatch, tmp_path, report_kwargs, expected_msg):
    monkeypatch.setattr(selfcheck, "_run_validator", fake_runner(build_report(**report_kwargs)))
    r = run_selfcheck(REAL_KIT, tmp_path)
    assert r.passed is False
    assert any(expected_msg in f for f in r.failures), r.failures
    assert check_bench_gate(REAL_KIT, tmp_path).ok is False


def test_nonzero_exit_with_complete_report_fails(monkeypatch, tmp_path):
    monkeypatch.setattr(selfcheck, "_run_validator", fake_runner(build_report(), exit_code=1))
    r = run_selfcheck(REAL_KIT, tmp_path)
    assert r.passed is False and r.exit_code == 1
    assert "validator exited with code 1" in r.failures


def test_mocked_timeout_fails(monkeypatch, tmp_path):
    monkeypatch.setattr(selfcheck, "_run_validator",
                        lambda cmd, cwd, t: ValidatorRun(-9, "", "", f"validator timed out after {t:g} s"))
    r = run_selfcheck(REAL_KIT, tmp_path, timeout_s=5)
    assert r.passed is False and any("timed out" in f for f in r.failures)


def test_default_outer_timeout_exceeds_validator_worst_case(monkeypatch, tmp_path):
    seen = {}

    def runner(cmd, cwd, timeout_s):
        seen["t"] = timeout_s
        return fake_runner(build_report())(cmd, cwd, timeout_s)

    monkeypatch.setattr(selfcheck, "_run_validator", runner)
    assert run_selfcheck(REAL_KIT, tmp_path).passed
    assert seen["t"] > 30 + 15 * 600


def test_read_only_kit_copy_still_gets_report(monkeypatch, tmp_path):
    calls: list = []
    monkeypatch.setattr(selfcheck, "_run_validator", fake_runner(build_report(), 0, calls))
    with tempfile.TemporaryDirectory() as tmp:
        kit = make_kit_copy(tmp)
        for d in (kit / "runs", kit):
            os.chmod(d, 0o555)
        r = run_selfcheck(kit, tmp_path)
        assert stat.S_IMODE(kit.stat().st_mode) == 0o555  # original copy's modes untouched
        assert stat.S_IMODE((kit / "runs").stat().st_mode) == 0o555
    assert calls[0]["runs_writable"] is True
    assert r.passed is True, r.failures
    assert r.temp_dir_removed is True and not r.temp_dir.exists()


def test_modified_original_raises_and_records_failure(monkeypatch, tmp_path, capsys):
    with tempfile.TemporaryDirectory() as tmp:
        kit = make_kit_copy(tmp)

        count = [0]

        def tamper(_cwd):
            count[0] += 1
            (kit / "runs" / "ngspice_validation.md").write_text(f"tampered {count[0]}",
                                                                 encoding="utf-8")
            (kit / "photos" / f"new{count[0]}.jpg").write_bytes(b"x")

        monkeypatch.setattr(selfcheck, "_run_validator",
                            fake_runner(build_report(), side_effect=tamper))
        with pytest.raises(BenchmarkModifiedError) as ei:
            run_selfcheck(kit, tmp_path / "a")
        r = ei.value.result
        assert r.passed is False and r.benchmark_unchanged is False
        m = json.loads(r.manifest_path.read_text())
        assert m["passed"] is False
        assert m["benchmark_changes"]["changed"] == ["runs/ngspice_validation.md"]
        assert m["benchmark_changes"]["added"] == ["photos/new1.jpg"]
        assert r.temp_dir_removed is True

        rc = cli.main(["selfcheck", "--benchmark-dir", str(kit), "--runs-dir", str(tmp_path / "b")])
        assert rc == 1
        assert "WAS MODIFIED" in capsys.readouterr().err


@pytest.mark.parametrize("content", [b"{not json", b'{"circuits": {}}',
                                     b'{"circuits": {"D01": {"netlist_file": "x", "questions": []}}}'])
def test_invalid_answer_key_fails_without_running_validator(monkeypatch, tmp_path, capsys, content):
    calls: list = []
    monkeypatch.setattr(selfcheck, "_run_validator", fake_runner(build_report(), 0, calls))
    with tempfile.TemporaryDirectory() as tmp:
        kit = make_kit_copy(tmp)
        (kit / "ground_truth" / "answer_key.json").write_bytes(content)
        rc = cli.main(["selfcheck", "--benchmark-dir", str(kit), "--runs-dir", str(tmp_path)])
    assert rc == 1 and calls == []
    assert "invalid answer key" in capsys.readouterr().err


def test_missing_answer_key_fails(monkeypatch, tmp_path):
    monkeypatch.setattr(selfcheck, "_run_validator", fake_runner(build_report()))
    with tempfile.TemporaryDirectory() as tmp:
        kit = make_kit_copy(tmp)
        (kit / "ground_truth" / "answer_key.json").unlink()
        r = run_selfcheck(kit, tmp_path)
    assert r.passed is False and r.answer_key_sha256 is None
    assert any("answer key missing" in f for f in r.failures)


def test_runs_dir_inside_kit_is_refused(tmp_path):
    with tempfile.TemporaryDirectory() as tmp:
        kit = make_kit_copy(tmp)
        before = full_snapshot(kit)
        with pytest.raises(ValueError, match="inside the frozen kit"):
            run_selfcheck(kit, kit / "runs")
        assert full_snapshot(kit) == before


def test_run_ids_are_unique(monkeypatch, tmp_path):
    monkeypatch.setattr(selfcheck, "_run_validator", fake_runner(build_report()))
    dirs = {run_selfcheck(REAL_KIT, tmp_path).run_dir for _ in range(3)}
    assert len(dirs) == 3 and all(d.parent == tmp_path.resolve() / "selfcheck" for d in dirs)


def test_internal_error_still_cleans_temp(monkeypatch, tmp_path):
    def boom(cmd, cwd, t):
        raise RuntimeError("boom")

    monkeypatch.setattr(selfcheck, "_run_validator", boom)
    r = run_selfcheck(REAL_KIT, tmp_path)
    assert r.passed is False and any("RuntimeError: boom" in f for f in r.failures)
    assert r.temp_dir_removed is True and not r.temp_dir.exists()
    assert json.loads(r.manifest_path.read_text())["passed"] is False


# ---------------------------------------------------------------------------
# bench gate
# ---------------------------------------------------------------------------

def _passing_run(monkeypatch, runs: Path, kit: Path = REAL_KIT):
    monkeypatch.setattr(selfcheck, "_run_validator", fake_runner(build_report(kit)))
    r = run_selfcheck(kit, runs)
    assert r.passed
    return r


def test_bench_refuses_without_any_selfcheck(tmp_path, capsys):
    rc = cli.main(["bench", "--split", "dev", "--model", "x", "--runs-dir", str(tmp_path)])
    assert rc == 1
    assert "no selfcheck has been run" in capsys.readouterr().err


def test_bench_refuses_mismatched_hash(monkeypatch, tmp_path, capsys):
    _passing_run(monkeypatch, tmp_path)
    assert check_bench_gate(REAL_KIT, tmp_path).ok
    with tempfile.TemporaryDirectory() as tmp:
        kit = make_kit_copy(tmp)
        key = kit / "ground_truth" / "answer_key.json"
        key.write_bytes(key.read_bytes().replace(b"3.82", b"3.83", 1))
        rc = cli.main(["bench", "--split", "dev", "--model", "x", "--benchmark-dir", str(kit),
                       "--runs-dir", str(tmp_path)])
    assert rc == 1
    assert "no selfcheck has been run for the current answer key" in capsys.readouterr().err


def test_bench_refuses_when_latest_selfcheck_failed(monkeypatch, tmp_path):
    _passing_run(monkeypatch, tmp_path)
    monkeypatch.setattr(selfcheck, "_run_validator", fake_runner(None, 1))
    assert run_selfcheck(REAL_KIT, tmp_path).passed is False
    gate = check_bench_gate(REAL_KIT, tmp_path)
    assert not gate.ok and "selfcheck did not pass" in gate.reason


def test_bench_refuses_tampered_or_hand_written_manifest(monkeypatch, tmp_path):
    r = _passing_run(monkeypatch, tmp_path)
    r.report_path.write_text("edited", encoding="utf-8")
    gate = check_bench_gate(REAL_KIT, tmp_path)
    assert not gate.ok and "SHA-256" in gate.reason

    fake_dir = tmp_path / "selfcheck" / "99999999T999999.999999Z-ffffffff"
    fake_dir.mkdir()
    (fake_dir / "manifest.json").write_text(json.dumps(
        {"passed": True, "answer_key_sha256": PINNED_ANSWER_KEY_SHA, "created_utc": "9999"}))
    assert not check_bench_gate(REAL_KIT, tmp_path).ok


def test_bench_ignores_unreadable_manifest(monkeypatch, tmp_path):
    _passing_run(monkeypatch, tmp_path)
    junk = tmp_path / "selfcheck" / "zzz"
    junk.mkdir()
    (junk / "manifest.json").write_text("{broken")
    assert check_bench_gate(REAL_KIT, tmp_path).ok


def test_bench_refuses_if_validator_changed(monkeypatch, tmp_path):
    with tempfile.TemporaryDirectory() as tmp:
        kit = make_kit_copy(tmp)
        _passing_run(monkeypatch, tmp_path, kit)
        assert check_bench_gate(kit, tmp_path).ok
        v = kit / "tools" / "validate_ngspice.py"
        v.write_text(v.read_text() + "\n# changed\n")
        gate = check_bench_gate(kit, tmp_path)
    assert not gate.ok and "validator changed" in gate.reason
