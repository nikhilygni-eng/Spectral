"""Load the frozen answer key and truth circuits (req 2.1, 3.2, 5.1).

  load_answer_key(path) -> dict
  load_netlist(path) -> str
  get_circuit(circuit_id, answer_key) -> Circuit

Must never be imported from benchmark.models.* or benchmark.grader.*
(req 2.2).  Called only in the Score phase.

Mapping of answer_key.json ``circuits[<id>].graph`` onto circuit.model:

  graph.ground            → Circuit.ground_node (must be in graph.nodes)
  graph.nodes             → Circuit.nodes (order kept; duplicates rejected)
  resistor/capacitor      → Element.node_1 / node_2 from node_1 / node_2
  voltage_source          → Element.node_1 = node_plus (+),
                            Element.node_2 = node_minus (-)
  waveform null           → None
  waveform {"type": k,..} → k  (step/square; ``value`` must equal the
                            high level ``to`` / ``high``, as in schema v2)
  value_as_written        → None (truth has no written form)
  confidence              → 1.0
  uncertain               → []

The frozen file is read only.  Nothing is normalised or repaired: any
missing, extra-terminal, mistyped or inconsistent entry raises ValueError
(or KeyError for an unknown circuit id).
"""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any

from ..circuit.model import Circuit, Element, ElementType

__all__ = ["get_circuit", "load_answer_key", "load_netlist"]

_UNIT_FOR_TYPE = {
    ElementType.resistor: "ohm",
    ElementType.capacitor: "farad",
    ElementType.voltage_source: "volt",
}
# Waveform kind → key holding the high level that ``value`` must equal.
_WAVEFORM_HIGH_KEY = {"step": "to", "square": "high"}


def _reject_constant(name: str) -> Any:
    raise ValueError(f"non-standard JSON constant {name!r} in answer key")


def load_answer_key(path: Path) -> dict:
    """Read answer_key.json; require a top-level ``circuits`` object."""
    with Path(path).open(encoding="utf-8") as f:
        key = json.load(f, parse_constant=_reject_constant)
    if not isinstance(key, dict) or not isinstance(key.get("circuits"), dict):
        raise ValueError(f"{path}: answer key must be an object with a 'circuits' object")
    return key


def load_netlist(path: Path) -> str:
    """Return the text of a frozen ``.cir`` netlist, unmodified."""
    return Path(path).read_text(encoding="utf-8")


def _str(x: Any, where: str) -> str:
    if not isinstance(x, str) or not x:
        raise ValueError(f"{where}: expected non-empty string, got {x!r}")
    return x


def _number(x: Any, where: str) -> float:
    if isinstance(x, bool) or not isinstance(x, (int, float)) or not math.isfinite(x):
        raise ValueError(f"{where}: expected finite number, got {x!r}")
    return float(x)


def _element(e: Any, i: int, node_set: set[str], cid: str) -> Element:
    where = f"{cid}.graph.elements[{i}]"
    if not isinstance(e, dict):
        raise ValueError(f"{where}: expected object")
    name = _str(e.get("name"), f"{where}.name")
    where = f"{where} ({name})"
    try:
        et = ElementType(e.get("type"))
    except ValueError:
        raise ValueError(f"{where}: unsupported element type {e.get('type')!r}") from None

    if et is ElementType.voltage_source:
        keys, forbidden = ("node_plus", "node_minus"), ("node_1", "node_2")
    else:
        keys, forbidden = ("node_1", "node_2"), ("node_plus", "node_minus")
    present = [k for k in forbidden if k in e]
    if present:
        raise ValueError(f"{where}: unexpected terminal keys {present} for {et.value}")
    n1, n2 = (_str(e.get(k), f"{where}.{k}") for k in keys)
    for k, n in zip(keys, (n1, n2)):
        if n not in node_set:
            raise ValueError(f"{where}: {k} {n!r} is not in graph.nodes")

    unit = e.get("unit")
    if unit != _UNIT_FOR_TYPE[et]:
        raise ValueError(f"{where}: unit {unit!r} invalid for {et.value}")
    value = _number(e.get("value"), f"{where}.value")
    if et is not ElementType.voltage_source and value <= 0.0:
        raise ValueError(f"{where}: value must be > 0, got {value!r}")

    if "waveform" not in e:
        raise ValueError(f"{where}: missing 'waveform'")
    wf = e["waveform"]
    waveform = None
    if wf is not None:
        if et is not ElementType.voltage_source:
            raise ValueError(f"{where}: waveform on a {et.value}")
        kind = wf.get("type") if isinstance(wf, dict) else None
        if kind not in _WAVEFORM_HIGH_KEY:
            raise ValueError(f"{where}: unsupported waveform {wf!r}")
        high = _number(wf.get(_WAVEFORM_HIGH_KEY[kind]), f"{where}.waveform")
        if high != value:
            raise ValueError(f"{where}: value {value!r} != waveform high level {high!r}")
        waveform = kind

    return Element(
        name=name,
        type=et,
        value=value,
        value_as_written=None,
        unit=unit,
        node_1=n1,
        node_2=n2,
        waveform=waveform,
        confidence=1.0,
    )


def get_circuit(circuit_id: str, answer_key: dict) -> Circuit:
    """Build a Circuit from ``answer_key['circuits'][circuit_id]['graph']``.

    Raises KeyError for an unknown id and ValueError for a malformed entry.
    ``answer_key`` is not modified.
    """
    circuits = answer_key.get("circuits") if isinstance(answer_key, dict) else None
    if not isinstance(circuits, dict):
        raise ValueError("answer_key must contain a 'circuits' object")
    if circuit_id not in circuits:
        raise KeyError(f"unknown circuit id {circuit_id!r}")
    graph = circuits[circuit_id].get("graph") if isinstance(circuits[circuit_id], dict) else None
    if not isinstance(graph, dict):
        raise ValueError(f"{circuit_id}: missing 'graph' object")

    raw_nodes = graph.get("nodes")
    if not isinstance(raw_nodes, list):
        raise ValueError(f"{circuit_id}.graph.nodes: expected list")
    nodes = [_str(n, f"{circuit_id}.graph.nodes[{i}]") for i, n in enumerate(raw_nodes)]
    if len(set(nodes)) != len(nodes):
        raise ValueError(f"{circuit_id}.graph.nodes: duplicate node ids {nodes!r}")
    node_set = set(nodes)

    ground = _str(graph.get("ground"), f"{circuit_id}.graph.ground")
    if ground not in node_set:
        raise ValueError(f"{circuit_id}.graph.ground {ground!r} is not in graph.nodes")

    raw_elements = graph.get("elements")
    if not isinstance(raw_elements, list):
        raise ValueError(f"{circuit_id}.graph.elements: expected list")
    elements = [_element(e, i, node_set, circuit_id) for i, e in enumerate(raw_elements)]
    names = [el.name.casefold() for el in elements]
    if len(set(names)) != len(names):
        raise ValueError(f"{circuit_id}: duplicate element names")

    return Circuit(elements=elements, nodes=nodes, ground_node=ground, uncertain=[])
