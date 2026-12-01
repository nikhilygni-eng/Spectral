"""Diagnosis only (authored by Claude). NOT a replacement for the frozen validator, and its result is not the
frozen result.

Imports the kit's own tools/validate_ngspice.py unchanged and reuses its parse(), measured(), REL_TOL,
ABS_TOL and TIMEOUT_S. For each frozen netlist it records the executable's exit status, any "no simulations
run" note, and whether the printed numbers match the answer key under the validator's own tolerance, with the
exit status IGNORED. That separates "the numbers are wrong" from "the binary exits non-zero".

    python3 -I -B kit-exit-status-diagnosis.py <kit dir> <ngspice exe>

Prints case IDs, exit codes and relative differences only (no reference values), then one summary line.
"""
import importlib.util
import json
import subprocess
import sys
from collections import Counter
from pathlib import Path

kit, exe = Path(sys.argv[1]), sys.argv[2]
spec = importlib.util.spec_from_file_location("frozen_validator", kit / "tools" / "validate_ngspice.py")
val = importlib.util.module_from_spec(spec)
spec.loader.exec_module(val)
key = json.loads((kit / "ground_truth" / "answer_key.json").read_text(encoding="utf-8"))

numeric_ok, total, codes, notes, bad = 0, 0, Counter(), Counter(), []
for cid, circ in key["circuits"].items():
    p = subprocess.run([exe, "-b", str(kit / "ground_truth" / circ["netlist_file"])], capture_output=True, text=True, timeout=val.TIMEOUT_S)
    codes[p.returncode] += 1
    note = next((l.strip() for l in p.stderr.splitlines() if "no simulations run" in l), "")
    if note:
        notes[note] += 1
    vals = val.parse(p.stdout + "\n" + p.stderr)
    row = []
    for q in circ["questions"]:
        total += 1
        truth = q["check"]["closed_form_si"]
        try:
            got = val.measured(circ, q, vals)
            ok = abs(got - truth) <= max(val.REL_TOL * abs(truth), val.ABS_TOL)
            row.append(f"{q['id']} {'ok' if ok else 'MISMATCH'} rel={abs(got - truth) / max(abs(truth), 1e-30):.1e}")
        except KeyError as e:
            ok = False
            row.append(f"{q['id']} MISSING {e}")
        numeric_ok += ok
        if not ok:
            bad.append(f"{cid}/{q['id']}")
    print(f"{cid}: exit={p.returncode}{' (no-simulations note)' if note else ''}; " + "; ".join(row))

print(f"exit codes: {dict(codes)}; notes: {dict(notes) or 'none'}")
print(f"DIAGNOSIS numeric match with the frozen validator's parse+tolerance, exit status ignored: {numeric_ok}/{total}"
      + (f"; mismatched: {', '.join(bad)}" if bad else ""))
