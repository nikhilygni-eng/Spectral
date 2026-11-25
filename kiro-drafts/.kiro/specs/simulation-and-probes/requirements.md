<!-- DRAFT by Claude — compare against the spec Kiro generates. -->
# Requirements: SPICE simulation, ghost probes and waveforms

## Requirement 1: netlist generation
1. THE SYSTEM SHALL emit identical netlist text for the same circuit regardless of component order.
2. IF validation reports any error THEN THE SYSTEM SHALL NOT emit a netlist and SHALL return the issues.
3. THE SYSTEM SHALL reject node or component names outside `[A-Za-z0-9_]` and SHALL flatten multi-line titles.
4. THE SYSTEM SHALL emit `.op` or `.tran <step> <stop>` with values in SPICE notation that round-trip to within 1e-11 relative error.

## Requirement 2: ngspice in the browser
1. THE SYSTEM SHALL run ngspice-WASM in a Web Worker.
2. IF a simulation exceeds 5 s THEN THE SYSTEM SHALL terminate the worker, start a fresh one and report `TIMEOUT`.
3. IF ngspice reports a singular matrix or a timestep-too-small error THEN THE SYSTEM SHALL map it to a typed error with a plain-language message.
4. THE SYSTEM SHALL reject transient runs needing more than 200 000 points before starting.
5. WHEN native ngspice and ngspice-WASM run the 15 frozen reference netlists THE SYSTEM SHALL produce values that agree within the kit's tolerance. This is a release gate.

## Requirement 3: ghost probes
1. WHEN the user taps or focuses-and-activates a wire THE SYSTEM SHALL attach a probe showing that node's voltage, with up to 4 probes in distinct colours.
2. WHILE a transient result is shown THE SYSTEM SHALL show probe values at the waveform cursor time.
3. WHEN the user selects a component THE SYSTEM SHALL show voltage across, current through (SPICE sign) and absorbed power.

## Requirement 4: waveforms
1. THE SYSTEM SHALL plot probed node voltages against time with labelled axes in SI units.
2. THE SYSTEM SHALL let the user move the time cursor by drag, click, or the arrow keys (Shift for coarse steps).
3. THE SYSTEM SHALL decimate traces to about 2 points per pixel without dropping the final point.
4. FOR an operating-point analysis THE SYSTEM SHALL show node voltages as labelled bars instead of a time plot.
