"""Typed dataclasses for the circuit representation (req 3.1, 5.1).

  Element   — a single circuit element (resistor, capacitor, voltage_source)
  Circuit   — a complete circuit graph
  Answer    — a recognised handwritten answer

Fields follow design.md "circuit/model.py" exactly.  No field has a default,
so no mutable default can be shared between instances; callers build every
list explicitly.

Conventions
-----------
* SI units throughout: ``value`` is in ohm, farad or volt.
* Node names are arbitrary strings; ``Circuit.ground_node`` names the
  reference node and is always a member of ``Circuit.nodes``.
* Sources: ``node_1`` is the **+** terminal and ``node_2`` the **-**
  terminal (schema v2 convention; truth ``node_plus``/``node_minus`` are
  mapped onto these by labels/truth.py).
* ``waveform`` is the waveform *kind* only ("dc", "step", "square",
  "unknown") or None when not stated (always None for resistors and
  capacitors).  For step/square sources ``value`` is the high level, as in
  schema v2.  Truth waveform parameters (timing, low level) stay in the
  frozen answer key / netlist and are not carried here.

Documented deviation from design.md (type only, field names unchanged):
``Element.value_as_written`` is ``str | None`` because schema v2 makes
``value_as_written`` optional and the frozen truth has no written form.
None means "not supplied"; a value is never fabricated.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import StrEnum
from typing import Literal

__all__ = ["Answer", "Circuit", "Element", "ElementType", "Unit", "Waveform"]


class ElementType(StrEnum):
    """Supported element kinds.

    Members compare equal to the design's ``Literal["resistor", "capacitor",
    "voltage_source"]`` strings, so plain strings work everywhere too.
    """

    resistor = "resistor"
    capacitor = "capacitor"
    voltage_source = "voltage_source"


Waveform = Literal["dc", "step", "square", "unknown"]
Unit = Literal["ohm", "farad", "volt"]


@dataclass
class Element:
    name: str
    type: ElementType
    value: float                  # SI units (ohm, farad, volt)
    value_as_written: str | None  # None = not supplied (see module docstring)
    unit: Unit
    node_1: str                   # sources: + terminal
    node_2: str                   # sources: - terminal
    waveform: Waveform | None
    confidence: float


@dataclass
class Circuit:
    elements: list[Element]
    nodes: list[str]
    ground_node: str
    uncertain: list[str]


@dataclass
class Answer:
    text_as_written: str
    quantity: str         # e.g. "V(B)", "I(R3)", "V(B)@5ms" — raw, not graded
    value: float          # number as written, in ``unit``
    unit: str
    box: tuple[float, float, float, float]  # [x0,y0,x1,y1] normalised
    confidence: float
    question_id: str | None
