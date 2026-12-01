"""Command-line entry point for the Spectral benchmark harness.

Sub-commands
------------
selfcheck   Verify the frozen benchmark kit against ngspice (req 1).
bench       Run recognition + simulation + grading + scoring (req 3, 4, 5, 6).

Usage (after package installation or with PYTHONPATH=tools):
    python -m benchmark.cli selfcheck
    python -m benchmark.cli bench --split dev --model gemini-3.6-flash

Exit codes: 0 success; 1 selfcheck failed or bench refused; 2 usage error;
3 bench gate passed but the benchmark run is not implemented yet (Task 3+).
"""

from __future__ import annotations

import argparse
import logging
import sys
from pathlib import Path

from benchmark.selfcheck import BenchmarkModifiedError, SelfcheckResult, check_bench_gate, run_selfcheck

REPO_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_BENCHMARK_DIR = REPO_ROOT / "benchmark"
DEFAULT_RUNS_DIR = REPO_ROOT / "runs"

EXIT_OK = 0
EXIT_FAIL = 1
EXIT_NOT_IMPLEMENTED = 3


def _print_failure(result: SelfcheckResult) -> None:
    err = sys.stderr
    print(f"SELFCHECK FAILED: {result.values_passed}/{result.expected_values} values verified "
          f"(validator exit code {result.exit_code})", file=err)
    for f in result.failures:
        print(f"  - {f}", file=err)
    if result.failed_values:
        print("Failing values (circuit, question, answer key vs ngspice):", file=err)
        for fv in result.failed_values:
            print(f"  {fv.describe()}", file=err)
    if result.run_dir is not None:
        print(f"Evidence: {result.run_dir}", file=err)


def cmd_selfcheck(args: argparse.Namespace) -> int:
    try:
        result = run_selfcheck(args.benchmark_dir, args.runs_dir, ngspice=args.ngspice,
                               timeout_s=args.timeout)
    except BenchmarkModifiedError as e:
        print(f"SELFCHECK FAILED: ORIGINAL benchmark/ WAS MODIFIED. {e}", file=sys.stderr)
        _print_failure(e.result)
        return EXIT_FAIL
    except ValueError as e:
        print(f"SELFCHECK FAILED: {e}", file=sys.stderr)
        return EXIT_FAIL
    if not result.passed:
        _print_failure(result)
        return EXIT_FAIL
    print(f"SELFCHECK PASSED: {result.values_passed}/{result.expected_values} values match "
          f"ngspice; benchmark/ unchanged.")
    print(f"answer_key.json SHA-256: {result.answer_key_sha256}")
    print(f"Evidence: {result.run_dir}")
    return EXIT_OK


def cmd_bench(args: argparse.Namespace) -> int:
    gate = check_bench_gate(args.benchmark_dir, args.runs_dir)
    if not gate.ok:
        print(f"bench refused: {gate.reason}", file=sys.stderr)
        return EXIT_FAIL
    print(gate.reason)
    print("bench: the benchmark run is not implemented yet (later tasks).", file=sys.stderr)
    return EXIT_NOT_IMPLEMENTED


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="benchmark", description="Spectral benchmark harness")
    common = argparse.ArgumentParser(add_help=False)
    common.add_argument("--benchmark-dir", type=Path, default=DEFAULT_BENCHMARK_DIR)
    common.add_argument("--runs-dir", type=Path, default=DEFAULT_RUNS_DIR)
    sub = p.add_subparsers(dest="command", required=True)

    sc = sub.add_parser("selfcheck", parents=[common], help="validate the kit with ngspice")
    sc.add_argument("--ngspice", default=None, help="ngspice executable (default: ngspice on PATH)")
    sc.add_argument("--timeout", type=float, default=None,
                    help="outer timeout in seconds (default: validator worst case + overhead)")
    sc.set_defaults(func=cmd_selfcheck)

    b = sub.add_parser("bench", parents=[common], help="run the benchmark (requires selfcheck)")
    b.add_argument("--split", choices=["dev", "test"], required=True)
    b.add_argument("--model", required=True)
    b.add_argument("--runs", type=int, default=3)
    b.add_argument("--dry-run", action="store_true")
    b.set_defaults(func=cmd_bench)
    return p


def main(argv: list[str] | None = None) -> int:
    logging.basicConfig(level=logging.WARNING, format="%(levelname)s %(name)s: %(message)s")
    args = build_parser().parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
