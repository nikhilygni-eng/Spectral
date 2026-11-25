<!-- CLAUDE-AUTHORED DRAFT (Anthropic Claude, 2026-11-25). Not generated or executed by Kiro. Record any Kiro edits in KIRO_LOG.md. -->
# Requirements: answer grading safety

1. THE SYSTEM SHALL decide verdicts only in `gradeAnswer`.
2. IF any of: validation error, unacknowledged warning, unconfirmed reading, ambiguous junction, unsupported part, unacknowledged recognition doubt, unproven graph match, disallowed engine, failed simulation, unavailable measurement, or step-halving disagreement THEN THE SYSTEM SHALL withhold the verdict and list every reason.
3. WHEN withholding THE SYSTEM SHALL NOT reveal the reference value.
4. THE SYSTEM SHALL parse answers with human SI prefixes (m = milli, M = mega) and reject unit mismatches.
5. EVERY verdict message SHALL name the engine that produced the reference.
