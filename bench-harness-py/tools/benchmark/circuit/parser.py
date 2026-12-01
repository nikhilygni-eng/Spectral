"""Recognition schema v2 JSON → Circuit; SI prefix conversion (req 3.4, 5.3).

Task 2 (this file, implemented):
  parse_value(text, element_type) -> float
  format_value(value, unit) -> str
  AmbiguousPrefixError

Task 3 (this file, implemented):
  validate_schema(raw) -> None
  parse_recognition(raw) -> tuple[Circuit, list[Answer]]
  SCHEMA_PATH

``ElementType`` now lives in circuit/model.py and is re-exported here.

Prefix semantics
----------------
Supported prefixes (exact spellings; anything else raises ValueError):

  Meg / meg / MEG → 1e6      k / K → 1e3
  m / M           → 1e-3     u / µ (U+00B5) / μ (U+03BC) → 1e-6
  n               → 1e-9

This follows ngspice: ``M`` is *milli*, never mega; mega is spelled ``Meg``.

Intentional resistor exception (resolves a contradiction in tasks.md 2.3,
which says both "M on any element type parses as milli" and
"parse_value('1M', resistor) raises AmbiguousPrefixError"):

  * An uppercase bare ``M`` on a **resistor** raises AmbiguousPrefixError.
    A student writing "1M" beside a resistor almost certainly meant 1 MΩ,
    while ngspice would read 1 mΩ.  We neither guess mega nor silently use
    milli; the caller must flag the answer Needs confirmation with
    ``AMBIGUOUS_M_HINT``.
  * A lowercase ``m`` on a resistor is unambiguous milli (1e-3).
  * On every other element type a bare ``M`` is milli (1e-3), as in ngspice.

Prefixes not listed above (T, G, p, f, U, N, R, ...) are rejected with
ValueError rather than guessed.

Accepted text grammar (surrounding whitespace is stripped)::

  value  := sign? number ws? suffix?
          | sign? digits prefix digits unit?      # infix form, e.g. 4k7
  number := (digits ('.' digits?)? | '.' digits) (('e'|'E') sign? digits)?
  suffix := prefix unit? | unit
  unit   := resistor: Ω (U+03A9) | Ω (U+2126) | ohm | ohms  (case-insensitive)
            capacitor: F
            voltage_source: V

Infix ("4k7" = 4.7e3, "1n5" = 1.5e-9) is the IEC 60062 style of writing a
prefix in place of the decimal point.  It is supported only for the prefixes
above with digits on both sides; it follows the same M-on-resistor rule
("2M2" on a resistor raises AmbiguousPrefixError).  The ``R``-as-decimal
form ("4R7") is not supported and raises ValueError.

Arithmetic is done in ``decimal.Decimal`` and converted once to float, so the
result is the correctly rounded float of the written value (no compounded
binary error from multiplying by 1e-3 etc.).  Non-finite results, overflow
and underflow of a non-zero value to 0.0 raise ValueError.
"""

from __future__ import annotations

import functools
import json
import math
import re
from decimal import Decimal, DecimalException
from pathlib import Path
from typing import Any

import jsonschema

from .model import Answer, Circuit, Element, ElementType

__all__ = [
    "AMBIGUOUS_M_HINT",
    "AmbiguousPrefixError",
    "ElementType",
    "PREFIX_EXPONENTS",
    "SCHEMA_PATH",
    "UNIT_FOR_ELEMENT",
    "format_value",
    "parse_recognition",
    "parse_value",
    "validate_schema",
]


AMBIGUOUS_M_HINT = "Written 'M' interpreted as milli by ngspice — did you mean Meg?"


class AmbiguousPrefixError(ValueError):
    """A written prefix whose human intent differs from ngspice's reading.

    Raised for an uppercase bare 'M' on a resistor value.  ``hint`` carries
    the user-facing Needs-confirmation text; ``text`` is the original input.
    """

    def __init__(self, text: str, hint: str = AMBIGUOUS_M_HINT) -> None:
        self.text = text
        self.hint = hint
        super().__init__(f"ambiguous prefix in {text!r}: {hint}")


# Prefix spelling → power of ten.  'M' is milli (ngspice); see module docstring.
PREFIX_EXPONENTS: dict[str, int] = {
    "Meg": 6, "meg": 6, "MEG": 6,
    "k": 3, "K": 3,
    "m": -3, "M": -3,
    "u": -6, "µ": -6, "μ": -6,
    "n": -9,
}

# Model unit (Element.unit) ↔ element type.
UNIT_FOR_ELEMENT: dict[ElementType, str] = {
    ElementType.resistor: "ohm",
    ElementType.capacitor: "farad",
    ElementType.voltage_source: "volt",
}
_ELEMENT_FOR_UNIT = {u: t for t, u in UNIT_FOR_ELEMENT.items()}

# Accepted written unit symbols per element type (matched after the prefix).
_RESISTOR_UNITS = ("Ω", "Ω")  # Greek capital omega, ohm sign
_RESISTOR_WORD_UNITS = ("ohms", "ohm")  # case-insensitive
_UNIT_SYMBOLS: dict[ElementType, tuple[str, ...]] = {
    ElementType.capacitor: ("F",),
    ElementType.voltage_source: ("V",),
}

_NUMBER_RE = re.compile(
    r"""
    (?P<sign>[+-]?)
    (?P<num>(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)
    (?:\s*(?P<suffix>\S.*))?
    """,
    re.VERBOSE | re.ASCII | re.DOTALL,
)
_INFIX_RE = re.compile(
    r"(?P<sign>[+-]?)(?P<int>\d+)(?P<prefix>Meg|meg|MEG|[kKmMuµμn])"
    r"(?P<frac>\d+)(?P<unit>.*)",
    re.ASCII | re.DOTALL,
)


def _coerce_element_type(element_type: ElementType | str) -> ElementType:
    try:
        return ElementType(element_type)
    except ValueError:
        raise ValueError(f"unsupported element type: {element_type!r}") from None


def _strip_unit(suffix: str, et: ElementType) -> str:
    """Remove a trailing unit symbol valid for ``et``; return the prefix part."""
    if et is ElementType.resistor:
        for sym in _RESISTOR_UNITS:
            if suffix.endswith(sym):
                return suffix[: -len(sym)]
        low = suffix.lower()
        for word in _RESISTOR_WORD_UNITS:
            if low.endswith(word):
                return suffix[: -len(word)]
        return suffix
    for sym in _UNIT_SYMBOLS[et]:
        if suffix.endswith(sym):
            return suffix[: -len(sym)]
    return suffix


def _prefix_exponent(prefix: str, et: ElementType, text: str) -> int:
    if prefix == "":
        return 0
    if prefix not in PREFIX_EXPONENTS:
        raise ValueError(f"unrecognised prefix or unit {prefix!r} in {text!r}")
    if prefix == "M" and et is ElementType.resistor:
        raise AmbiguousPrefixError(text)
    return PREFIX_EXPONENTS[prefix]


def _to_float(sign: str, magnitude: str, exponent: int, text: str) -> float:
    """Exact decimal ``sign magnitude × 10**exponent`` → correctly rounded float."""
    try:
        # Exact shift of the decimal exponent (no context rounding), then a
        # single correctly-rounded conversion to float.
        _, digits, exp = Decimal(magnitude).as_tuple()
        d = Decimal((1 if sign == "-" else 0, digits, exp + exponent))
        result = float(d)  # ±inf on overflow, ±0.0 on underflow
    except (DecimalException, OverflowError, ValueError):
        raise ValueError(f"malformed or out-of-range value: {text!r}") from None
    if not math.isfinite(result):
        raise ValueError(f"value out of float range: {text!r}")
    if result == 0.0 and not d.is_zero():
        raise ValueError(f"value underflows to zero: {text!r}")
    return result


def parse_value(text: str, element_type: ElementType | str) -> float:
    """Convert a written value with optional SI prefix and unit to an SI float.

    Raises:
        TypeError: ``text`` is not a str.
        AmbiguousPrefixError: uppercase bare 'M' on a resistor.
        ValueError: unsupported element type, malformed number, unrecognised
            prefix/unit, unit for a different element type, or a value that
            is not representable as a finite non-underflowing float.
    """
    if not isinstance(text, str):
        raise TypeError(f"text must be str, not {type(text).__name__}")
    et = _coerce_element_type(element_type)
    s = text.strip()
    if not s:
        raise ValueError("empty value")

    m = _INFIX_RE.fullmatch(s)
    if m is not None:
        unit_part = m["unit"]
        if unit_part and _strip_unit(unit_part, et) != "":
            raise ValueError(f"unrecognised unit {unit_part!r} in {text!r}")
        exp = _prefix_exponent(m["prefix"], et, text)
        magnitude = f"{m['int']}.{m['frac']}"
        return _to_float(m["sign"], magnitude, exp, text)

    m = _NUMBER_RE.fullmatch(s)
    if m is None:
        raise ValueError(f"malformed numeric value: {text!r}")
    suffix = m["suffix"] or ""
    if suffix and (suffix != suffix.strip() or any(c.isspace() for c in suffix)):
        raise ValueError(f"unexpected whitespace in suffix of {text!r}")
    prefix = _strip_unit(suffix, et)
    exp = _prefix_exponent(prefix, et, text)
    return _to_float(m["sign"], m["num"], exp, text)


# format_value ---------------------------------------------------------------

# Engineering exponent → canonical output prefix.  Never bare 'M'.
_FORMAT_PREFIX = {6: "Meg", 3: "k", 0: "", -3: "m", -6: "u", -9: "n"}


def _plain(d: Decimal) -> str:
    """Fixed-point string for ``d`` without trailing fractional zeros."""
    s = format(d, "f")
    if "." in s:
        s = s.rstrip("0").rstrip(".")
    return s


def format_value(value: float, unit: str) -> str:
    """Serialise an SI float to an ASCII prefix string parse_value reads back.

    ``unit`` is the model unit: "ohm", "farad" or "volt".  It selects the
    element type for validation; no unit symbol is appended, so the output is
    also valid as an ngspice value token (e.g. "4.7k", "10u", "1Meg").

    * Engineering prefixes n, u, m, (none), k, Meg are chosen so the mantissa
      lies in [1, 1000).  Mega is always "Meg"; bare "M" is never emitted.
    * Magnitudes below 1e-9 or at/above 1e9 use exponent notation
      (e.g. "1.5e-12", "2e+9").
    * Zero (either sign) is "0".
    * The mantissa is taken from Python's shortest round-trip repr and shifted
      in decimal, so ``parse_value(format_value(v, u), t) == v`` exactly for
      every finite float.
    """
    if unit not in _ELEMENT_FOR_UNIT:
        raise ValueError(f"unsupported unit {unit!r}; expected one of "
                         f"{sorted(_ELEMENT_FOR_UNIT)}")
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise TypeError(f"value must be int or float, not {type(value).__name__}")
    value = float(value)
    if not math.isfinite(value):
        raise ValueError(f"cannot format non-finite value {value!r}")
    if value == 0.0:
        return "0"

    d = Decimal(repr(value))  # shortest decimal that round-trips to value
    adjusted = d.adjusted()  # exponent of the leading significant digit
    if adjusted < -9 or adjusted >= 9:
        return format(d.normalize(), "e")  # e.g. "1.5e-12", "2e+9"
    eng = max(-9, min(6, (adjusted // 3) * 3))
    return _plain(d.scaleb(-eng)) + _FORMAT_PREFIX[eng]


# Schema v2 validation and parse_recognition (Task 3) -------------------------

# Stable location of the frozen schema: <repo>/benchmark/kiro/recognition_schema.json
# (this file is <repo>/tools/benchmark/circuit/parser.py).
SCHEMA_PATH: Path = (
    Path(__file__).resolve().parents[3] / "benchmark" / "kiro" / "recognition_schema.json"
)

# Relative tolerance between ``value`` and parse_value(value_as_written).
# Both are supposed to denote the same number; anything beyond float noise
# is a disagreement that must not be silently resolved.
WRITTEN_VALUE_REL_TOL = 1e-9

# SPICE leading letter required for an element name of each type.
_NAME_LETTER = {
    ElementType.resistor: "R",
    ElementType.capacitor: "C",
    ElementType.voltage_source: "V",
}


@functools.lru_cache(maxsize=1)
def _validator() -> jsonschema.protocols.Validator:
    with SCHEMA_PATH.open(encoding="utf-8") as f:
        schema = json.load(f)
    cls = jsonschema.validators.validator_for(schema)
    cls.check_schema(schema)
    return cls(schema)


def validate_schema(raw: dict) -> None:
    """Validate ``raw`` against recognition_schema.json (v2).

    Raises jsonschema.ValidationError on the first (best-match) violation.
    Structural rules the schema cannot express are checked by
    parse_recognition, which raises ValueError.
    """
    error = jsonschema.exceptions.best_match(_validator().iter_errors(raw))
    if error is not None:
        raise error


def _finite(x: Any, where: str) -> float:
    if not math.isfinite(x):
        raise ValueError(f"{where}: non-finite number {x!r}")
    return float(x)


def _box(raw_box: list, where: str) -> tuple[float, float, float, float]:
    x0, y0, x1, y1 = (_finite(v, where) for v in raw_box)
    if x0 > x1 or y0 > y1:
        raise ValueError(f"{where}: box must satisfy x0<=x1 and y0<=y1, got {raw_box!r}")
    return (x0, y0, x1, y1)


def _parse_element(e: dict, i: int, node_set: set[str]) -> Element:
    name = e["name"]
    where = f"elements[{i}] ({name!r})"
    et = ElementType(e["type"])

    if not name.strip() or name != name.strip():
        raise ValueError(f"{where}: element name must be non-empty without surrounding whitespace")
    if name[0].upper() != _NAME_LETTER[et]:
        raise ValueError(
            f"{where}: name conflicts with type {et.value!r} "
            f"(expected leading {_NAME_LETTER[et]!r})"
        )
    if e["unit"] != UNIT_FOR_ELEMENT[et]:
        raise ValueError(
            f"{where}: unit {e['unit']!r} invalid for {et.value}; "
            f"expected {UNIT_FOR_ELEMENT[et]!r}"
        )
    for key in ("node_1", "node_2"):
        if e[key] not in node_set:
            raise ValueError(f"{where}: {key} {e[key]!r} is not a declared node")

    waveform = e.get("waveform")
    if waveform is not None and et is not ElementType.voltage_source:
        raise ValueError(f"{where}: waveform {waveform!r} given for a {et.value}")

    _box(e["box"], f"{where}.box")
    confidence = _finite(e["confidence"], f"{where}.confidence")

    value = _finite(e["value"], f"{where}.value")
    written = e.get("value_as_written")
    if written is not None:
        # parse_value errors (incl. AmbiguousPrefixError) propagate unchanged
        # so the caller can mark the photo Needs confirmation.
        parsed = parse_value(written, et)
        if not math.isclose(parsed, value, rel_tol=WRITTEN_VALUE_REL_TOL, abs_tol=0.0):
            raise ValueError(
                f"{where}: value_as_written {written!r} parses to {parsed!r} "
                f"but value is {value!r}; refusing to choose one"
            )
        value = parsed
    if et is not ElementType.voltage_source and value <= 0.0:
        raise ValueError(f"{where}: {et.value} value must be > 0, got {value!r}")

    return Element(
        name=name,
        type=et,
        value=value,
        value_as_written=written,
        unit=e["unit"],
        node_1=e["node_1"],  # sources: + terminal
        node_2=e["node_2"],  # sources: - terminal
        waveform=waveform,
        confidence=confidence,
    )


def _parse_answer(a: dict, i: int) -> Answer:
    where = f"answers[{i}]"
    return Answer(
        text_as_written=a["text_as_written"],
        quantity=a["quantity"],
        value=_finite(a["value"], f"{where}.value"),
        unit=a["unit"],
        box=_box(a["box"], f"{where}.box"),
        confidence=_finite(a["confidence"], f"{where}.confidence"),
        question_id=a.get("question_id"),
    )


def parse_recognition(raw: dict) -> tuple[Circuit, list[Answer]]:
    """Validate schema v2 JSON and convert it to a Circuit plus Answer list.

    Raises:
        jsonschema.ValidationError: ``raw`` violates recognition_schema.json.
        AmbiguousPrefixError: a value_as_written uses bare 'M' on a resistor.
        ValueError: anything the schema cannot express — duplicate node ids,
            ground/element nodes not declared, duplicate (case-insensitive)
            or type-conflicting element names, unit not matching the element
            type, waveform on a non-source, non-positive R/C value,
            value_as_written disagreeing with value, unparsable written
            value, non-finite numbers, or a box with x0>x1 or y0>y1.

    ``raw`` is not modified.  Answers are not graded and no truth is loaded.
    """
    validate_schema(raw)

    nodes: list[str] = []
    for i, n in enumerate(raw["nodes"]):
        nid = n["id"]
        if not nid:
            raise ValueError(f"nodes[{i}]: empty node id")
        if nid in nodes:
            raise ValueError(f"nodes[{i}]: duplicate node id {nid!r}")
        if n.get("label_box") is not None:
            _box(n["label_box"], f"nodes[{i}].label_box")
        nodes.append(nid)
    node_set = set(nodes)

    ground = raw["ground_node"]
    if ground not in node_set:
        raise ValueError(f"ground_node {ground!r} is not a declared node")

    elements: list[Element] = []
    seen: dict[str, str] = {}
    for i, e in enumerate(raw["elements"]):
        key = e["name"].casefold()  # SPICE names are case-insensitive
        if key in seen:
            raise ValueError(
                f"elements[{i}]: name {e['name']!r} duplicates {seen[key]!r}"
            )
        seen[key] = e["name"]
        elements.append(_parse_element(e, i, node_set))

    answers = [_parse_answer(a, i) for i, a in enumerate(raw["answers"])]
    circuit = Circuit(
        elements=elements,
        nodes=nodes,
        ground_node=ground,
        uncertain=list(raw["uncertain"]),
    )
    return circuit, answers
