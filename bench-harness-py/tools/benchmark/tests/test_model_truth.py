"""Tests for Task 3: circuit/model.py, labels/truth.py, schema v2 parsing.

Covers validate_schema / parse_recognition (circuit/parser.py) and the
frozen-truth loader (labels/truth.py).  Frozen files under benchmark/ are
read only; tests assert their bytes are unchanged.
"""

from __future__ import annotations

import copy
import dataclasses
import hashlib
import json
from pathlib import Path

import jsonschema
import pytest

from benchmark.circuit import parser as parser_mod
from benchmark.circuit.model import Answer, Circuit, Element, ElementType
from benchmark.circuit.parser import (
    SCHEMA_PATH,
    AmbiguousPrefixError,
    parse_recognition,
    parse_value,
    validate_schema,
)
from benchmark.labels.truth import get_circuit, load_answer_key, load_netlist

REPO = Path(__file__).resolve().parents[3]
GT = REPO / "benchmark" / "ground_truth"
ANSWER_KEY = GT / "answer_key.json"
ALL_IDS = [f"D0{i}" for i in range(1, 6)] + [f"T{i:02d}" for i in range(1, 11)]


def _sha(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


# --------------------------------------------------------------------------
# Fixtures: a valid schema v2 document
# --------------------------------------------------------------------------

def valid_raw() -> dict:
    return {
        "schema_version": "2",
        "nodes": [
            {"id": "A", "label_as_written": "A", "label_box": [0.1, 0.1, 0.15, 0.15]},
            {"id": "B", "label_as_written": None},
            {"id": "0", "label_as_written": None, "label_box": None},
        ],
        "ground_node": "0",
        "elements": [
            {"name": "V1", "type": "voltage_source", "value": 12, "unit": "volt",
             "node_1": "A", "node_2": "0", "waveform": "dc",
             "box": [0.0, 0.2, 0.1, 0.4], "confidence": 0.9},
            {"name": "R1", "type": "resistor", "value": 4700.0, "value_as_written": "4.7k",
             "unit": "ohm", "node_1": "A", "node_2": "B",
             "box": [0.2, 0.1, 0.3, 0.2], "confidence": 0.8, "current_arrow": None},
            {"name": "C1", "type": "capacitor", "value": 1e-6, "unit": "farad",
             "node_1": "B", "node_2": "0", "box": [0.4, 0.3, 0.5, 0.5], "confidence": 0.7},
        ],
        "answers": [
            {"question_id": "Q1", "text_as_written": "Q1: V(B) = 3.83 V", "quantity": "V(B)",
             "value": 3.83, "unit": "V", "box": [0.5, 0.6, 0.9, 0.7], "confidence": 0.95},
            {"text_as_written": "I = -1.74 mA", "quantity": "I(R1)",
             "value": -1.74, "unit": "mA", "box": [0.5, 0.75, 0.9, 0.8], "confidence": 0.6},
        ],
        "uncertain": ["R1 value smudged"],
    }


# --------------------------------------------------------------------------
# model.py
# --------------------------------------------------------------------------

def test_model_fields_match_design() -> None:
    names = lambda cls: [f.name for f in dataclasses.fields(cls)]  # noqa: E731
    assert names(Element) == ["name", "type", "value", "value_as_written", "unit",
                              "node_1", "node_2", "waveform", "confidence"]
    assert names(Circuit) == ["elements", "nodes", "ground_node", "uncertain"]
    assert names(Answer) == ["text_as_written", "quantity", "value", "unit", "box",
                             "confidence", "question_id"]


@pytest.mark.parametrize("cls", [Element, Circuit, Answer])
def test_model_has_no_defaults(cls) -> None:
    for f in dataclasses.fields(cls):
        assert f.default is dataclasses.MISSING, f.name
        assert f.default_factory is dataclasses.MISSING, f.name


def test_element_type_is_shared_with_parser() -> None:
    assert parser_mod.ElementType is ElementType
    assert ElementType.resistor == "resistor"
    assert {t.value for t in ElementType} == {"resistor", "capacitor", "voltage_source"}


# --------------------------------------------------------------------------
# validate_schema
# --------------------------------------------------------------------------

def test_schema_path_is_frozen_schema() -> None:
    assert SCHEMA_PATH == REPO / "benchmark" / "kiro" / "recognition_schema.json"
    assert SCHEMA_PATH.is_file()


def test_validate_schema_accepts_valid() -> None:
    validate_schema(valid_raw())


def _mutations():
    def drop(path):
        def f(r):
            obj = r
            for k in path[:-1]:
                obj = obj[k]
            del obj[path[-1]]
        return f

    def set_(path, value):
        def f(r):
            obj = r
            for k in path[:-1]:
                obj = obj[k]
            obj[path[-1]] = value
        return f

    return {
        "missing_schema_version": drop(["schema_version"]),
        "wrong_schema_version": set_(["schema_version"], "1"),
        "int_schema_version": set_(["schema_version"], 2),
        "missing_elements": drop(["elements"]),
        "missing_uncertain": drop(["uncertain"]),
        "element_missing_node_2": drop(["elements", 1, "node_2"]),
        "element_missing_box": drop(["elements", 1, "box"]),
        "element_bad_type": set_(["elements", 1, "type"], "inductor"),
        "element_bad_unit": set_(["elements", 1, "unit"], "kohm"),
        "element_value_string": set_(["elements", 1, "value"], "4.7k"),
        "element_value_bool": set_(["elements", 1, "value"], True),
        "element_written_not_str": set_(["elements", 1, "value_as_written"], 4700),
        "element_bad_waveform": set_(["elements", 0, "waveform"], "sine"),
        "confidence_above_1": set_(["elements", 0, "confidence"], 1.5),
        "box_three_items": set_(["elements", 0, "box"], [0, 0, 1]),
        "box_out_of_range": set_(["elements", 0, "box"], [0, 0, 1.2, 1]),
        "box_negative": set_(["answers", 0, "box"], [-0.1, 0, 1, 1]),
        "node_missing_label": drop(["nodes", 1, "label_as_written"]),
        "node_id_not_str": set_(["nodes", 1, "id"], 3),
        "ground_not_str": set_(["ground_node"], 0),
        "answer_bad_unit": set_(["answers", 0, "unit"], "kV"),
        "answer_missing_quantity": drop(["answers", 0, "quantity"]),
        "answer_qid_int": set_(["answers", 0, "question_id"], 1),
        "uncertain_not_strings": set_(["uncertain"], [1]),
    }


@pytest.mark.parametrize("name", sorted(_mutations()))
def test_validate_schema_rejects(name: str) -> None:
    raw = valid_raw()
    _mutations()[name](raw)
    with pytest.raises(jsonschema.ValidationError):
        validate_schema(raw)
    with pytest.raises(jsonschema.ValidationError):
        parse_recognition(raw)


@pytest.mark.parametrize("bad", [None, [], "x", 3])
def test_validate_schema_rejects_non_object(bad) -> None:
    with pytest.raises(jsonschema.ValidationError):
        validate_schema(bad)


# --------------------------------------------------------------------------
# parse_recognition — valid input
# --------------------------------------------------------------------------

def test_parse_recognition_round_trip() -> None:
    raw = valid_raw()
    before = copy.deepcopy(raw)
    circuit, answers = parse_recognition(raw)
    assert raw == before  # input not mutated

    assert circuit.nodes == ["A", "B", "0"]
    assert circuit.ground_node == "0"
    assert circuit.uncertain == ["R1 value smudged"]
    v1, r1, c1 = circuit.elements
    assert v1 == Element("V1", ElementType.voltage_source, 12.0, None, "volt",
                         "A", "0", "dc", 0.9)
    assert r1 == Element("R1", ElementType.resistor, 4700.0, "4.7k", "ohm",
                         "A", "B", None, 0.8)
    assert c1 == Element("C1", ElementType.capacitor, 1e-6, None, "farad",
                         "B", "0", None, 0.7)

    assert answers == [
        Answer("Q1: V(B) = 3.83 V", "V(B)", 3.83, "V", (0.5, 0.6, 0.9, 0.7), 0.95, "Q1"),
        Answer("I = -1.74 mA", "I(R1)", -1.74, "mA", (0.5, 0.75, 0.9, 0.8), 0.6, None),
    ]
    assert isinstance(answers[0].box, tuple)
    # Fresh lists, not aliases of the input.
    assert circuit.uncertain is not raw["uncertain"]


def test_missing_written_value_keeps_schema_value() -> None:
    raw = valid_raw()
    raw["elements"][1].pop("value_as_written")
    raw["elements"][1]["value"] = 4712.5
    circuit, _ = parse_recognition(raw)
    assert circuit.elements[1].value == 4712.5
    assert circuit.elements[1].value_as_written is None


@pytest.mark.parametrize(
    ("etype", "unit", "name", "written", "value"),
    [
        ("resistor", "ohm", "R1", "4k7", 4700.0),
        ("resistor", "ohm", "R1", "1Meg", 1e6),
        ("resistor", "ohm", "R1", "2.2 kΩ", 2200.0),
        ("resistor", "ohm", "R1", "470", 470.0),
        ("capacitor", "farad", "C1", "10uF", 1e-5),
        ("capacitor", "farad", "C1", "100n", 1e-7),
        ("capacitor", "farad", "C1", "4.7µF", 4.7e-6),
        ("voltage_source", "volt", "V1", "12V", 12.0),
        ("voltage_source", "volt", "V1", "-5", -5.0),
        ("voltage_source", "volt", "V1", "500mV", 0.5),
    ],
)
def test_written_prefix_conversion(etype, unit, name, written, value) -> None:
    raw = valid_raw()
    nodes = ("A", "0")
    raw["elements"] = [{"name": name, "type": etype, "value": value,
                        "value_as_written": written, "unit": unit,
                        "node_1": nodes[0], "node_2": nodes[1],
                        "box": [0, 0, 1, 1], "confidence": 1}]
    circuit, _ = parse_recognition(raw)
    el = circuit.elements[0]
    assert el.value == parse_value(written, etype) == value
    assert el.value_as_written == written  # original preserved


def test_written_value_is_authoritative_within_float_noise() -> None:
    raw = valid_raw()
    raw["elements"][2]["value_as_written"] = "4.7uF"
    raw["elements"][2]["value"] = 4.7 * 1e-6  # 4.7e-06 with binary error
    circuit, _ = parse_recognition(raw)
    assert circuit.elements[2].value == parse_value("4.7uF", "capacitor")


def test_source_polarity_node1_plus_node2_minus() -> None:
    raw = valid_raw()
    raw["elements"][0]["node_1"], raw["elements"][0]["node_2"] = "0", "A"
    circuit, _ = parse_recognition(raw)
    v1 = circuit.elements[0]
    assert (v1.node_1, v1.node_2) == ("0", "A")  # + at 0, - at A; not reordered


def test_source_without_waveform_is_none() -> None:
    raw = valid_raw()
    del raw["elements"][0]["waveform"]
    circuit, _ = parse_recognition(raw)
    assert circuit.elements[0].waveform is None


@pytest.mark.parametrize("wf", ["dc", "step", "square", "unknown"])
def test_source_waveforms_preserved(wf) -> None:
    raw = valid_raw()
    raw["elements"][0]["waveform"] = wf
    assert parse_recognition(raw)[0].elements[0].waveform == wf


def test_degenerate_box_allowed_and_empty_lists() -> None:
    raw = valid_raw()
    raw["answers"][0]["box"] = [0.5, 0.5, 0.5, 0.5]
    raw["uncertain"] = []
    _, answers = parse_recognition(raw)
    assert answers[0].box == (0.5, 0.5, 0.5, 0.5)
    raw["answers"] = []
    raw["elements"] = []
    circuit, answers = parse_recognition(raw)
    assert circuit.elements == [] and answers == []


def test_answer_question_id_null_preserved() -> None:
    raw = valid_raw()
    raw["answers"][0]["question_id"] = None
    assert parse_recognition(raw)[1][0].question_id is None


# --------------------------------------------------------------------------
# parse_recognition — semantic rejections (ValueError)
# --------------------------------------------------------------------------

def _set(raw, path, value):
    obj = raw
    for k in path[:-1]:
        obj = obj[k]
    obj[path[-1]] = value


@pytest.mark.parametrize(
    ("path", "value", "match"),
    [
        (["elements", 1, "value_as_written"], "47k", "refusing"),       # 47000 != 4700
        (["elements", 1, "value_as_written"], "4.7", "refusing"),
        (["elements", 1, "value_as_written"], "4.7kF", "unrecognised"),  # wrong unit
        (["elements", 1, "value_as_written"], "4.7 V", "unrecognised"),
        (["elements", 1, "value_as_written"], "", "empty"),
        (["elements", 1, "value_as_written"], "abc", "malformed"),
        (["elements", 1, "value_as_written"], "4.7G", "unrecognised"),
        (["elements", 2, "value_as_written"], "1uV", "unrecognised"),
        (["elements", 1, "unit"], "farad", "unit"),
        (["elements", 0, "unit"], "ohm", "unit"),
        (["elements", 2, "unit"], "volt", "unit"),
        (["elements", 1, "node_1"], "X", "node_1"),
        (["elements", 1, "node_2"], "", "node_2"),
        (["elements", 0, "node_1"], "a", "node_1"),  # case-sensitive node ids
        (["ground_node"], "GND", "ground_node"),
        (["elements", 1, "box"], [0.3, 0.1, 0.2, 0.2], "x0<=x1"),
        (["elements", 1, "box"], [0.2, 0.3, 0.3, 0.2], "y0<=y1"),
        (["answers", 0, "box"], [0.9, 0.6, 0.5, 0.7], "x0<=x1"),
        (["nodes", 0, "label_box"], [0.2, 0.2, 0.1, 0.1], "x0<=x1"),
        (["nodes", 1, "id"], "A", "duplicate node"),
        (["nodes", 1, "id"], "", "empty node"),
        (["elements", 1, "name"], "V1", "duplicates"),
        (["elements", 1, "name"], "v1", "duplicates"),
        (["elements", 1, "name"], "C9", "conflicts"),
        (["elements", 0, "name"], "R9", "conflicts"),
        (["elements", 1, "name"], "", "non-empty"),
        (["elements", 1, "name"], " R1", "non-empty"),
        (["elements", 1, "waveform"], "dc", "waveform"),
        (["elements", 2, "waveform"], "step", "waveform"),
        (["elements", 2, "value"], 0.0, "> 0"),
        (["elements", 2, "value"], -1e-6, "> 0"),
        (["elements", 1, "value"], float("nan"), "non-finite"),
        (["elements", 0, "value"], float("inf"), "non-finite"),
        (["answers", 0, "value"], float("nan"), "non-finite"),
        (["answers", 0, "confidence"], float("nan"), "non-finite"),
        (["elements", 0, "box"], [0.0, float("nan"), 0.1, 0.4], "non-finite"),
    ],
)
def test_parse_recognition_rejects(path, value, match) -> None:
    raw = valid_raw()
    if path[:2] == ["elements", 1] and path[2] in ("value",):
        raw["elements"][1].pop("value_as_written")
    _set(raw, path, value)
    with pytest.raises(ValueError, match=match):
        parse_recognition(raw)


def test_ambiguous_M_propagates_with_hint() -> None:
    raw = valid_raw()
    raw["elements"][1]["value_as_written"] = "1M"
    raw["elements"][1]["value"] = 1e6
    with pytest.raises(AmbiguousPrefixError) as ei:
        parse_recognition(raw)
    assert "Meg" in ei.value.hint
    # Even if the model's numeric value agrees with ngspice's milli reading.
    raw["elements"][1]["value"] = 1e-3
    with pytest.raises(AmbiguousPrefixError):
        parse_recognition(raw)


def test_resistor_value_without_written_must_be_positive() -> None:
    raw = valid_raw()
    raw["elements"][1].pop("value_as_written")
    raw["elements"][1]["value"] = -100
    with pytest.raises(ValueError, match="> 0"):
        parse_recognition(raw)


def test_negative_source_value_allowed() -> None:
    raw = valid_raw()
    raw["elements"][0]["value"] = -9
    assert parse_recognition(raw)[0].elements[0].value == -9.0


# --------------------------------------------------------------------------
# labels/truth.py — the 15 frozen circuits
# --------------------------------------------------------------------------

@pytest.fixture(scope="module")
def answer_key() -> dict:
    return load_answer_key(ANSWER_KEY)


def test_answer_key_has_15_circuits(answer_key) -> None:
    assert sorted(answer_key["circuits"]) == sorted(ALL_IDS)


@pytest.mark.parametrize("cid", ALL_IDS)
def test_truth_circuit_faithful(cid: str, answer_key) -> None:
    before = copy.deepcopy(answer_key)
    circuit = get_circuit(cid, answer_key)
    assert answer_key == before  # not mutated

    graph = answer_key["circuits"][cid]["graph"]
    assert circuit.nodes == graph["nodes"]
    assert circuit.ground_node == graph["ground"] == "0"
    assert circuit.uncertain == []
    assert len(circuit.elements) == len(graph["elements"])
    for el, raw in zip(circuit.elements, graph["elements"]):
        assert el.name == raw["name"]
        assert el.type == raw["type"] and isinstance(el.type, ElementType)
        assert el.value == raw["value"] and isinstance(el.value, float)
        assert el.unit == raw["unit"]
        assert el.value_as_written is None
        assert el.confidence == 1.0
        if raw["type"] == "voltage_source":
            assert (el.node_1, el.node_2) == (raw["node_plus"], raw["node_minus"])
            assert el.waveform == (raw["waveform"] or {}).get("type")
        else:
            assert (el.node_1, el.node_2) == (raw["node_1"], raw["node_2"])
            assert el.waveform is None
        assert el.node_1 in circuit.nodes and el.node_2 in circuit.nodes


@pytest.mark.parametrize("cid", ALL_IDS)
def test_truth_circuit_agrees_with_frozen_netlist(cid: str, answer_key) -> None:
    """Cross-check names, terminal order and R/C values against the .cir."""
    circuit = get_circuit(cid, answer_key)
    rel = answer_key["circuits"][cid]["netlist_file"]
    text = load_netlist(GT / rel)
    lines = {}
    for line in text.splitlines():
        tok = line.split()
        if not tok or tok[0].startswith(("*", ".")) or tok[0][0] not in "RCV":
            continue
        lines[tok[0]] = tok
    assert sorted(lines) == sorted(e.name for e in circuit.elements)
    for el in circuit.elements:
        tok = lines[el.name]
        assert (tok[1], tok[2]) == (el.node_1, el.node_2)
        if el.type != ElementType.voltage_source:
            assert parse_value(tok[3], el.type) == pytest.approx(el.value, rel=1e-12)


def test_truth_polarity_examples(answer_key) -> None:
    t07 = {e.name: e for e in get_circuit("T07", answer_key).elements}
    assert (t07["V2"].node_1, t07["V2"].node_2) == ("0", "N")
    d04 = {e.name: e for e in get_circuit("D04", answer_key).elements}
    assert (d04["V2"].node_1, d04["V2"].node_2) == ("B", "A")
    d05 = {e.name: e for e in get_circuit("D05", answer_key).elements}
    assert d05["V1"].waveform == "square" and d05["V1"].value == 3.3
    d03 = {e.name: e for e in get_circuit("D03", answer_key).elements}
    assert d03["V1"].waveform == "step"


def test_truth_files_unchanged(answer_key) -> None:
    before = {p: _sha(p) for p in [ANSWER_KEY, SCHEMA_PATH, *sorted((GT / "netlists").glob("*.cir"))]}
    for cid in ALL_IDS:
        get_circuit(cid, answer_key)
        load_netlist(GT / answer_key["circuits"][cid]["netlist_file"])
    load_answer_key(ANSWER_KEY)
    parse_recognition(valid_raw())
    assert {p: _sha(p) for p in before} == before


def test_unknown_circuit_id(answer_key) -> None:
    with pytest.raises(KeyError):
        get_circuit("D99", answer_key)


def _key_with(mutate) -> dict:
    key = load_answer_key(ANSWER_KEY)
    mutate(key["circuits"]["D01"]["graph"])
    return key


@pytest.mark.parametrize(
    ("mutate", "match"),
    [
        (lambda g: g.update(ground="G"), "ground"),
        (lambda g: g.pop("ground"), "ground"),
        (lambda g: g.update(nodes=["0", "A", "A", "B"]), "duplicate node"),
        (lambda g: g["nodes"].append(""), "non-empty"),
        (lambda g: g.update(nodes="0AB"), "nodes"),
        (lambda g: g.pop("elements"), "elements"),
        (lambda g: g["elements"][0].pop("node_plus"), "node_plus"),
        (lambda g: g["elements"][0].update(node_1="A"), "unexpected terminal"),
        (lambda g: g["elements"][1].update(node_plus="A"), "unexpected terminal"),
        (lambda g: g["elements"][1].pop("node_2"), "node_2"),
        (lambda g: g["elements"][1].update(node_2="Z"), "not in graph.nodes"),
        (lambda g: g["elements"][1].update(type="inductor"), "unsupported element"),
        (lambda g: g["elements"][1].update(unit="farad"), "unit"),
        (lambda g: g["elements"][1].update(value="4.7k"), "finite number"),
        (lambda g: g["elements"][1].update(value=True), "finite number"),
        (lambda g: g["elements"][1].update(value=0), "> 0"),
        (lambda g: g["elements"][1].pop("waveform"), "waveform"),
        (lambda g: g["elements"][1].update(waveform={"type": "step", "to": 1}), "waveform on"),
        (lambda g: g["elements"][0].update(waveform={"type": "sine"}), "unsupported waveform"),
        (lambda g: g["elements"][0].update(waveform="dc"), "unsupported waveform"),
        (lambda g: g["elements"][0].update(waveform={"type": "step", "from": 0, "to": 5}),
         "high level"),
        (lambda g: g["elements"][2].update(name="r1"), "duplicate element"),
        (lambda g: g["elements"][2].update(name=""), "non-empty"),
    ],
)
def test_truth_malformed_rejected(mutate, match) -> None:
    with pytest.raises(ValueError, match=match):
        get_circuit("D01", _key_with(mutate))


def test_load_answer_key_rejects_bad_files(tmp_path: Path) -> None:
    p = tmp_path / "k.json"
    p.write_text(json.dumps({"no_circuits": {}}))
    with pytest.raises(ValueError, match="circuits"):
        load_answer_key(p)
    p.write_text('{"circuits": {"X": {"v": NaN}}}')
    with pytest.raises(ValueError, match="NaN"):
        load_answer_key(p)
    p.write_text("[]")
    with pytest.raises(ValueError):
        load_answer_key(p)
    with pytest.raises(FileNotFoundError):
        load_answer_key(tmp_path / "missing.json")


def test_load_netlist_returns_exact_text() -> None:
    p = GT / "netlists" / "D01.cir"
    assert load_netlist(p) == p.read_text(encoding="utf-8")
    assert load_netlist(str(p)).startswith("* Spectral benchmark D01")
