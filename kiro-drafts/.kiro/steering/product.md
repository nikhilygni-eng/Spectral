---
inclusion: always
---
<!-- DRAFT by Claude. Review and edit before use. -->
# Spectral — product

Spectral turns a photo of a hand-drawn circuit into an editable schematic, simulates it with SPICE, and checks a student's numeric answers against the simulation.

## Users
- Students checking homework or lab pre-work on a phone or laptop.
- TAs who need a fast and honest second opinion.

## Core flow (the demo must always work)
Upload/draw → recognize → correct → simulate → inspect (ghost probes, waveforms) → check answer.

## Non-negotiables
- **Never give a confident verdict without support.** If any component is low-confidence and unconfirmed, or the circuit fails validation, or simulation fails, the answer check says "not judging yet" and names the reason.
- **ngspice is the source of truth** for grading. The in-browser preview solver is only for instant feedback, and the UI must say which engine produced a number.
- **Corrections are cheap.** Every flagged recognition needs at most one tap to fix. The benchmark target is ≥70% of images fully correct after ≤2 taps.
- **Mock data is always labelled.** No fake screenshots, invented benchmark numbers or simulated "AI" text presented as real.
- Accessibility: keyboard-operable canvas (parts and wires are focusable), 44 px touch targets, visible focus, reduced-motion respected.
