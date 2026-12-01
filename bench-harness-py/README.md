# Benchmark harness (Python): built from the Kiro spec

This is the scorer for the frozen recognition benchmark, built against
[/.kiro/specs/benchmark-harness](../.kiro/specs/benchmark-harness). It was imported unchanged on 2026-11-29 from the
owner's local harness repo; see [docs/kiro-evidence/2026-11-16](../docs/kiro-evidence/2026-11-16/README.md).

| Part | Authored by |
|---|---|
| Package skeleton, stubs, `pytest.ini`, `tests/test_isolation.py` (Task 0) | **Kiro** |
| `selfcheck.py`, `cli.py` gating, `circuit/parser.py`, `circuit/model.py` and their tests (Tasks 1–3) | **Claude Code**, from Kiro's spec |

The tests expect the frozen kit extracted as `benchmark/` beside `tools/`, as in the original repo. The kit is
private and never published. The isolation tests run anywhere:
`cd bench-harness-py && python3 -m pytest tools/benchmark/tests/test_isolation.py -q` (6 passed, 2026-11-29).
The app's own TypeScript scorer, `recognition/bench/`, is the one wired into this repo's tooling.
