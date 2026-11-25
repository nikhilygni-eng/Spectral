<!-- DRAFT by Claude — compare against the spec Kiro generates; do not commit as Kiro's work. -->
# Requirements: recognition correction workflow

## Introduction
Recognition will be wrong sometimes. This feature turns each likely error into a one-tap decision and blocks confident grading until the doubts are resolved.

## Requirement 1: flag doubtful recognitions
**User story:** As a student, I want the app to point out what it is unsure about, so that I only need to check a few things.

Acceptance criteria (EARS):
1. WHEN recognition returns a component with confidence below the low-confidence threshold THE SYSTEM SHALL mark it flagged and draw a dashed halo and a text label "needs confirmation".
2. WHEN recognition returns alternatives for a flagged component THE SYSTEM SHALL offer each alternative as a single-tap choice.
3. WHEN the user taps an alternative THE SYSTEM SHALL apply it, mark the component confirmed and move selection to the next flagged component.
4. WHEN the user taps "Looks right" THE SYSTEM SHALL mark the component confirmed without changing it.
5. THE SYSTEM SHALL count every correction action (alternative, confirm, kind change, value edit, delete, wire edit) and display the count.

## Requirement 2: structural corrections
1. WHEN the user removes a component THE SYSTEM SHALL re-validate and re-simulate within 100 ms for circuits of up to 30 components using the preview solver.
2. WHEN the user connects or disconnects a terminal THE SYSTEM SHALL update the netlist nodes and re-validate.
3. WHEN validation finds an error THE SYSTEM SHALL highlight the components and nodes involved and give a plain-language message saying what is wrong and which correction is likely.
4. THE SYSTEM SHALL support undo of every correction (Ctrl/Cmd+Z and a visible Undo button).

## Requirement 3: no unsupported verdicts
1. WHILE any component is flagged and unconfirmed THE SYSTEM SHALL refuse to grade an answer and SHALL name the components the answer depends on.
2. WHILE the circuit has validation errors THE SYSTEM SHALL refuse to grade.
3. IF simulation fails THEN THE SYSTEM SHALL show the error code and message and SHALL NOT show any reference value.
4. WHEN grading THE SYSTEM SHALL state which engine produced the reference value (ngspice or preview).

## Requirement 4: value entry
1. WHEN the user types a value THE SYSTEM SHALL parse SPICE notation (k, meg, m, u, n, p, f, with optional unit letters).
2. IF the text uses an uppercase "M" suffix THEN THE SYSTEM SHALL warn that SPICE reads it as milli.
3. IF the text is not a valid SPICE number THEN THE SYSTEM SHALL keep the previous value and show an inline error.

## Requirement 5: measurement
1. THE SYSTEM SHALL log, per benchmark image, the number of correction taps needed to reach a circuit that matches the reference (Task 4 matcher), so the "≥70% correct within ≤2 taps" metric can be computed from logs rather than estimated.
