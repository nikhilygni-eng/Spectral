"""Tests for SI prefix parsing and formatting (Task 2; req 3.4, 5.3, 7.1).

Covers circuit/parser.py: parse_value, format_value, AmbiguousPrefixError.

Spec resolution tested here (tasks.md 2.3 states both "M on any element type
parses as milli" and "parse_value('1M', resistor) raises"):
  * uppercase bare 'M' on a resistor → AmbiguousPrefixError (ValueError
    subclass) carrying the Needs-confirmation hint;
  * lowercase 'm' on a resistor → milli;
  * bare 'M' on capacitor / voltage_source → milli, as in ngspice.
"""

from __future__ import annotations

import math
from decimal import Decimal

import pytest
from hypothesis import assume, example, given, settings
from hypothesis import strategies as st

from benchmark.circuit.parser import (
    AMBIGUOUS_M_HINT,
    PREFIX_EXPONENTS,
    UNIT_FOR_ELEMENT,
    AmbiguousPrefixError,
    ElementType,
    format_value,
    parse_value,
)

R, C, V = ElementType.resistor, ElementType.capacitor, ElementType.voltage_source
ALL_TYPES = [R, C, V]
UNITS = ["ohm", "farad", "volt"]
TYPE_FOR_UNIT = {u: t for t, u in UNIT_FOR_ELEMENT.items()}
UNIT_SYMBOLS = {R: ["", "Ω", "\u2126", "ohm", "ohms", "Ohm", "OHMS"], C: ["", "F"], V: ["", "V"]}

PPB = 1e-9


def _close(a: float, b: float, rel: float = PPB) -> bool:
    return math.isclose(a, b, rel_tol=rel, abs_tol=0.0)


# ---------------------------------------------------------------------------
# Spec example tests (tasks.md 2.3 / design.md)
# ---------------------------------------------------------------------------


def test_spec_bare_M_on_resistor_raises_ambiguous():
    with pytest.raises(AmbiguousPrefixError):
        parse_value("1M", ElementType.resistor)


def test_spec_Meg_on_resistor_is_mega():
    assert parse_value("1Meg", ElementType.resistor) == 1e6


def test_spec_m_on_capacitor_is_milli():
    assert parse_value("1m", ElementType.capacitor) == 1e-3


# ---------------------------------------------------------------------------
# Prefix table
# ---------------------------------------------------------------------------

EXPECTED_PREFIXES = {
    "Meg": 1e6, "meg": 1e6, "MEG": 1e6,
    "k": 1e3, "K": 1e3,
    "m": 1e-3, "M": 1e-3,
    "u": 1e-6, "\u00b5": 1e-6, "\u03bc": 1e-6,
    "n": 1e-9,
}


def test_prefix_table_is_exactly_the_supported_set():
    assert {p: 10.0 ** e for p, e in PREFIX_EXPONENTS.items()} == EXPECTED_PREFIXES


@pytest.mark.parametrize("et", ALL_TYPES)
@pytest.mark.parametrize("prefix,mult", sorted(EXPECTED_PREFIXES.items()))
def test_each_prefix_on_each_type(prefix, mult, et):
    if prefix == "M" and et is R:
        with pytest.raises(AmbiguousPrefixError):
            parse_value("1" + prefix, et)
        return
    assert parse_value("1" + prefix, et) == mult
    assert parse_value("2.5" + prefix, et) == float(Decimal("2.5") * Decimal(repr(mult)))


# ---------------------------------------------------------------------------
# The M exception
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "text", ["1M", "1MΩ", "1M\u2126", "1Mohm", "1MOhms", "-1M", "+1M", "1.5M", ".5M", "1e3M",
             "2M2", "2M2Ω", " 1M ", "10 M"],
)
def test_uppercase_M_on_resistor_is_ambiguous(text):
    with pytest.raises(AmbiguousPrefixError) as exc_info:
        parse_value(text, R)
    err = exc_info.value
    assert isinstance(err, ValueError)
    assert err.hint == AMBIGUOUS_M_HINT
    assert err.hint == "Written 'M' interpreted as milli by ngspice — did you mean Meg?"
    assert err.text == text
    assert AMBIGUOUS_M_HINT in str(err)


@pytest.mark.parametrize("text,expected", [("1m", 1e-3), ("1mΩ", 1e-3), ("1mohm", 1e-3),
                                           ("470m", 0.47), ("2m2", 2.2e-3)])
def test_lowercase_m_on_resistor_is_milli(text, expected):
    assert parse_value(text, R) == expected


@pytest.mark.parametrize("et,text", [(C, "1M"), (C, "1MF"), (V, "1M"), (V, "1MV"), (C, "2M2")])
def test_uppercase_M_on_other_types_is_milli(et, text):
    expected = 2.2e-3 if text.startswith("2M2") else 1e-3
    assert parse_value(text, et) == expected


def test_ambiguous_error_is_caught_by_generic_valueerror_handler():
    try:
        parse_value("1M", R)
    except ValueError as e:  # callers that only catch ValueError still see it
        assert type(e) is AmbiguousPrefixError
    else:  # pragma: no cover
        pytest.fail("expected AmbiguousPrefixError")


# ---------------------------------------------------------------------------
# Units
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "et,text,expected",
    [
        (R, "4.7kΩ", 4700.0), (R, "4.7k\u2126", 4700.0), (R, "4.7kohm", 4700.0),
        (R, "4.7kOhms", 4700.0), (R, "100Ω", 100.0), (R, "100 ohm", 100.0),
        (R, "1Megohm", 1e6), (R, "1MEGΩ", 1e6), (R, "10µΩ", 1e-5),
        (C, "10uF", 1e-5), (C, "100nF", 1e-7), (C, "1F", 1.0), (C, "4.7μF", 4.7e-6),
        (V, "5V", 5.0), (V, "3.3V", 3.3), (V, "500mV", 0.5), (V, "1kV", 1e3),
    ],
)
def test_valid_units(et, text, expected):
    assert parse_value(text, et) == expected


@pytest.mark.parametrize(
    "et,text",
    [
        (R, "1F"), (R, "1V"), (R, "1kV"), (R, "1uF"),
        (C, "1V"), (C, "1Ω"), (C, "1ohm"), (C, "1f"), (C, "1uf"),
        (V, "1F"), (V, "1Ω"), (V, "1v"), (V, "5mA"), (V, "1A"),
        (R, "1k Ω"), (R, "1kΩΩ"), (C, "1uFF"), (R, "1Ωk"), (C, "1Fu"),
    ],
)
def test_wrong_or_malformed_units_rejected(et, text):
    with pytest.raises(ValueError) as exc_info:
        parse_value(text, et)
    assert type(exc_info.value) is ValueError


# ---------------------------------------------------------------------------
# Infix engineering notation (4k7)
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "et,text,expected",
    [
        (R, "4k7", 4700.0), (R, "4K7", 4700.0), (R, "2k2Ω", 2200.0), (R, "1k05", 1050.0),
        (R, "-4k7", -4700.0), (R, "+4k7", 4700.0), (R, "1Meg5", 1.5e6), (R, "0k1", 100.0),
        (C, "1n5", 1.5e-9), (C, "4u7", 4.7e-6), (C, "4µ7F", 4.7e-6), (C, "2m2", 2.2e-3),
        (V, "3k3V", 3300.0),
    ],
)
def test_infix_notation(et, text, expected):
    assert parse_value(text, et) == expected


@pytest.mark.parametrize(
    "et,text",
    [(R, "4R7"), (R, "4k7.5"), (R, "4.7k7"), (R, "k7"), (R, "4k7 Ω"), (R, "4k7k"),
     (C, "4p7"), (C, "4k7Ω"), (R, "4 k7"), (R, "4k 7")],
)
def test_infix_rejections(et, text):
    with pytest.raises(ValueError):
        parse_value(text, et)


# ---------------------------------------------------------------------------
# Numbers, signs, exponents, whitespace
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "text,expected",
    [
        ("0", 0.0), ("0.0", 0.0), ("-0", 0.0), ("+5", 5.0), ("-5", -5.0), ("1.", 1.0),
        (".5", 0.5), ("0.1", 0.1), ("1e3", 1e3), ("1E3", 1e3), ("1e+3", 1e3), ("1e-3", 1e-3),
        ("1e3k", 1e6), ("1.5E-3m", 1.5e-6), ("-2.5e-1u", -2.5e-7), (" 4.7k ", 4700.0),
        ("4.7 k", 4700.0), ("4.7\tk", 4700.0), ("007", 7.0),
        ("1.7976931348623157e308", 1.7976931348623157e308), ("5e-324", 5e-324),
        ("0.0000000000000000000000000001Meg", 1e-22),
    ],
)
def test_numeric_forms(text, expected):
    assert parse_value(text, C) == expected


def test_negative_zero_keeps_sign():
    assert math.copysign(1.0, parse_value("-0", V)) == -1.0


def test_decimal_exactness_not_binary_multiplication():
    # 16.1 * 1e3 in binary floats is 16100.000000000002; the written value is
    # exactly 16100 and must round once to the nearest float.
    assert 16.1 * 1e3 != 16100.0
    assert parse_value("16.1k", R) == 16100.0
    assert parse_value("32.3k", R) == 32300.0
    assert parse_value("3.3n", C) == 3.3e-9
    assert parse_value("0.3", V) == 0.3
    assert parse_value("4.7k", R) == 4700.0


@pytest.mark.parametrize(
    "text",
    ["", " ", "\t", "k", "Meg", "Ω", ".", "-", "+", "e3", "1e", "1e+", "1..2", "1.2.3", "--1",
     "+-1", "1,000", "1,5k", "1_000", "nan", "NaN", "inf", "-inf", "Infinity", "0x10",
     "1/2", "\u0661", "\uff11", "1kk", "1Megk", "1kMeg", "1mm", "1 2", "1p", "1f", "1G", "1T",
     "1U", "1N", "1R", "1mEg", "1Mega", "1 k k", "4.7\u00a0k\u00a0Ω", "1k\n2"],
)
@pytest.mark.parametrize("et", ALL_TYPES)
def test_malformed_values_rejected(text, et):
    with pytest.raises(ValueError):
        parse_value(text, et)


@pytest.mark.parametrize("text", ["1e400", "1e309", "-1e309", "1e305Meg", "1e999999999999999999999"])
def test_overflow_rejected(text):
    with pytest.raises(ValueError):
        parse_value(text, R)


@pytest.mark.parametrize("text", ["1e-400", "1e-320n", "1e-999999999999999999999"])
def test_underflow_of_nonzero_rejected(text):
    with pytest.raises(ValueError):
        parse_value(text, R)


def test_zero_with_huge_exponent_is_zero():
    assert parse_value("0e-400", R) == 0.0


@pytest.mark.parametrize("bad", [None, 1, 1.0, b"1k", ["1k"]])
def test_non_str_text_raises_typeerror(bad):
    with pytest.raises(TypeError):
        parse_value(bad, R)  # type: ignore[arg-type]


@pytest.mark.parametrize("bad", ["inductor", "Resistor", "", None, 1])
def test_unknown_element_type_rejected(bad):
    with pytest.raises(ValueError):
        parse_value("1k", bad)  # type: ignore[arg-type]


@pytest.mark.parametrize("et", ["resistor", "capacitor", "voltage_source"])
def test_plain_string_element_types_accepted(et):
    assert parse_value("1k", et) == 1e3


# ---------------------------------------------------------------------------
# format_value — explicit cases
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "value,expected",
    [
        (0.0, "0"), (-0.0, "0"), (0, "0"), (1.0, "1"), (47, "47"), (-1.0, "-1"),
        (999.999, "999.999"), (1000.0, "1k"), (4700.0, "4.7k"), (-4700.0, "-4.7k"),
        (999999.0, "999.999k"), (1e6, "1Meg"), (2.2e6, "2.2Meg"), (-2.2e6, "-2.2Meg"),
        (100e6, "100Meg"), (999999999.0, "999.999999Meg"), (1e9, "1e+9"),
        (1.5e12, "1.5e+12"), (0.5, "500m"), (1e-3, "1m"), (1e-6, "1u"), (4.7e-6, "4.7u"),
        (1e-9, "1n"), (3.3e-9, "3.3n"), (9.99e-10, "9.99e-10"), (-1.5e-12, "-1.5e-12"),
        (5e-324, "5e-324"), (1.7976931348623157e308, "1.7976931348623157e+308"),
        (0.1 + 0.2, "300.00000000000004m"),
    ],
)
def test_format_value_examples(value, expected):
    assert format_value(value, "ohm") == expected


@pytest.mark.parametrize("unit", UNITS)
def test_format_value_never_bare_M(unit):
    for v in (1e6, 1.5e6, 999e6, -3.3e6):
        out = format_value(v, unit)
        assert out.endswith("Meg")
        assert "M" not in out.replace("Meg", "")


@pytest.mark.parametrize("bad", [math.inf, -math.inf, math.nan])
def test_format_value_rejects_non_finite(bad):
    with pytest.raises(ValueError):
        format_value(bad, "ohm")


@pytest.mark.parametrize("bad", [True, False, "1k", None, Decimal("1")])
def test_format_value_rejects_non_numbers(bad):
    with pytest.raises(TypeError):
        format_value(bad, "ohm")  # type: ignore[arg-type]


@pytest.mark.parametrize("bad", ["Ω", "ohms", "F", "V", "amp", "", "Ohm"])
def test_format_value_rejects_unknown_unit(bad):
    with pytest.raises(ValueError):
        format_value(1.0, bad)


_BOUNDARIES = [1e-9, 1e-6, 1e-3, 1.0, 1e3, 1e6, 1e9]


@pytest.mark.parametrize("unit", UNITS)
@pytest.mark.parametrize("b", _BOUNDARIES)
@pytest.mark.parametrize("sign", [1.0, -1.0])
def test_round_trip_at_prefix_boundaries(b, unit, sign):
    et = TYPE_FOR_UNIT[unit]
    for v in (math.nextafter(b, 0.0), b, math.nextafter(b, math.inf)):
        v *= sign
        assert parse_value(format_value(v, unit), et) == v


# ---------------------------------------------------------------------------
# Hypothesis properties
# ---------------------------------------------------------------------------

finite_floats = st.floats(allow_nan=False, allow_infinity=False)
units = st.sampled_from(UNITS)
element_types = st.sampled_from(ALL_TYPES)


@settings(max_examples=2000, deadline=None)
@given(v=finite_floats, unit=units)
@example(v=1e6, unit="ohm")
@example(v=-0.0, unit="volt")
@example(v=2.2250738585072014e-308, unit="farad")  # smallest normal
def test_property_round_trip_exact(v, unit):
    """parse_value(format_value(v)) == v exactly (stronger than the 1 ppb spec)."""
    out = format_value(v, unit)
    back = parse_value(out, TYPE_FOR_UNIT[unit])
    assert back == v
    assert _close(back, v) or v == 0.0
    assert out.isascii()
    assert "M" not in out.replace("Meg", "")


@settings(max_examples=500, deadline=None)
@given(
    v=st.floats(min_value=1e-9, max_value=1e9, exclude_max=True, allow_nan=False),
    sign=st.sampled_from([1.0, -1.0]),
    unit=units,
)
def test_property_in_range_mantissa_is_engineering(v, sign, unit):
    out = format_value(sign * v, unit)
    body = out.lstrip("-")
    for p in ("Meg", "k", "m", "u", "n"):
        if body.endswith(p):
            body = body[: -len(p)]
            break
    assert "e" not in body
    assert 1 <= Decimal(body) < 1000


# Strategy for well-formed written values.
_supported_prefix = st.sampled_from(sorted(PREFIX_EXPONENTS))


@st.composite
def written_values(draw, element_type):
    sign = draw(st.sampled_from(["", "+", "-"]))
    int_part = draw(st.from_regex(r"[0-9]{1,6}", fullmatch=True))
    frac = draw(st.one_of(st.just(""), st.from_regex(r"[0-9]{1,6}", fullmatch=True)))
    exp = draw(st.one_of(st.just(""), st.integers(-12, 12).map(lambda e: f"e{e}")))
    prefixes = [p for p in PREFIX_EXPONENTS if not (p == "M" and element_type is R)] + [""]
    prefix = draw(st.sampled_from(sorted(prefixes)))
    unit = draw(st.sampled_from(UNIT_SYMBOLS[element_type]))
    number = int_part + ("." + frac if frac else "") + exp
    expected = Decimal(sign + number) * (Decimal(10) ** PREFIX_EXPONENTS.get(prefix, 0))
    return sign + number + prefix + unit, expected


@settings(max_examples=1000, deadline=None)
@given(data=st.data(), et=element_types)
def test_property_written_values_parse_to_correct_power_of_ten(data, et):
    text, expected = data.draw(written_values(et))
    got = parse_value(text, et)
    assert got == float(expected)  # correctly rounded
    assert math.isfinite(got)
    if expected != 0:
        assert _close(got, float(expected))


@settings(max_examples=300, deadline=None)
@given(
    num=st.decimals(min_value=Decimal("1e-6"), max_value=Decimal("1e6"),
                    allow_nan=False, allow_infinity=False, places=4),
    et=st.sampled_from([C, V]),
    unit=st.booleans(),
)
def test_property_M_is_milli_on_non_resistors(num, et, unit):
    assume(num > 0)
    sym = {C: "F", V: "V"}[et] if unit else ""
    text = f"{num}M{sym}"
    assert parse_value(text, et) == float(num * Decimal("1e-3"))
    assert parse_value(text, et) == parse_value(f"{num}m{sym}", et)


@settings(max_examples=300, deadline=None)
@given(
    num=st.decimals(min_value=Decimal("0"), max_value=Decimal("1e6"),
                    allow_nan=False, allow_infinity=False, places=3),
    unit=st.sampled_from(UNIT_SYMBOLS[R]),
)
def test_property_M_on_resistor_always_ambiguous(num, unit):
    with pytest.raises(AmbiguousPrefixError):
        parse_value(f"{num}M{unit}", R)
    assert parse_value(f"{num}m{unit}", R) == float(num * Decimal("1e-3"))


_ALL_UNIT_CHARS = set("\u03a9\u2126FVohmsOHMS")
_bad_prefix = st.text(
    alphabet=st.characters(codec="utf-8", exclude_characters="0123456789.+-eE \t\n\r\x0b\x0c"),
    min_size=1,
    max_size=4,
).filter(
    lambda s: s not in PREFIX_EXPONENTS
    and not s.isspace()
    and not any(c.isspace() for c in s)
    and not set(s) & _ALL_UNIT_CHARS
)


@settings(max_examples=500, deadline=None)
@given(prefix=_bad_prefix, et=element_types)
def test_property_invalid_prefix_raises_valueerror(prefix, et):
    with pytest.raises(ValueError):
        parse_value("1" + prefix, et)


@settings(max_examples=2000, deadline=None)
@given(text=st.text(max_size=20), et=element_types)
@example(text="1M", et=R)
@example(text="4k7", et=R)
@example(text="1e99999999999999999999", et=C)
def test_property_arbitrary_text_never_crashes(text, et):
    """Either a finite float or ValueError — never another exception or NaN."""
    try:
        got = parse_value(text, et)
    except ValueError:
        return
    assert isinstance(got, float)
    assert math.isfinite(got)


@settings(max_examples=500, deadline=None)
@given(
    text=st.from_regex(
        r"[+-]?([0-9]{1,4}(\.[0-9]{0,4})?|\.[0-9]{1,4})([eE][+-]?[0-9]{1,2})?[ \t]?(Meg|meg|MEG|[kKmuµμn])?",
        fullmatch=True,
    ),
    et=element_types,
)
def test_property_parse_is_unaffected_by_surrounding_whitespace(text, et):
    assert parse_value(text, et) == parse_value(f"  {text}\t", et)
