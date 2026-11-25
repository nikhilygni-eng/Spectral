# Property-based testing strategy for Spectral

*Written by Claude. Section A describes tests that exist and pass in `core/test/property.test.ts`, `units.test.ts` and `netlist.test.ts`. Section B is a plan.*

## Why properties
Hand-picked examples catch the bugs we thought of. Circuits have physical laws that must hold for **every** valid input, so we generate thousands of random circuits and check the laws. That catches sign errors, stamping mistakes and ordering bugs that a voltage divider never would.

## Generator
`randomResistorNetwork(seed)` builds 2–8 nodes, a random spanning tree of resistors (so every node has a DC path to ground), 0–2n extra random resistors (parallel edges included), and one grounded DC source of −24…+24 V. Resistances are log-uniform from 10 Ω to 1 MΩ, a 5-decade spread that stresses conditioning. The PRNG is seeded Park–Miller, and every assertion message includes the seed.

fast-check could not be installed in this offline session. Moving to fast-check later would add shrinking (minimal failing circuits); the properties stay the same.

## A. Implemented and passing (run 2026-11-25)
| Property | Runs | Catches |
|---|---|---|
| KCL: net current into every node ≈ 0 (rel 1e-9) | 500 circuits | wrong stamps, sign flips |
| Tellegen: Σ absorbed power ≈ 0 | 500 | inconsistent current/voltage sign conventions |
| Resistors never deliver power | 500 | conductance sign errors |
| Linearity: scale source ×k → every voltage ×k | 200 | hidden nonlinearity, caching bugs |
| Maximum principle: with one source, every v(n) lies in [0, Vs] | 500 | solver garbage that still satisfies KCL by accident |
| Relabelling nodes changes nothing | 200 | name-dependent ordering bugs |
| Netlist independent of component order | 300 | non-determinism (breaks golden tests and caching) |
| Netlist element lines well-formed and ending `.end` | 200 | formatting regressions |
| `parse(format(x)) == x` (rel 1e-11) | 5000 values over 27 decades | unit-suffix bugs (the `M`/`MEG` trap) |

## B. Planned (needs the laptop, real data, or ngspice)
1. **Preview ≡ ngspice** on random linear circuits: same generator, compare node voltages within 1e-6 (op) and against the BE error bound (tran). Requires ngspice.
2. **Graph matcher invariance**: **now implemented** on Claude's model (`core/test/match.test.ts`, 3 properties × 300 circuits: scramble → match; one value +50% → exactly one VALUE_MISMATCH; split node → never match). Still pending: the same properties on the real Task 3 schema and benchmark circuits.
3. **Recognition robustness** (metamorphic): small rotations, scale changes, JPEG re-compression and brightness shifts of the same photo must give the same graph after matching. Needs the real photos.
4. **Correction idempotence**: applying the same alternative twice equals applying it once; undo after any sequence returns to the original state.
5. **Transient convergence**: halving the step reduces the error against the analytic RC/RL solution roughly by half (first order). This confirms the integrator is what we think it is.
6. **Validator soundness**: for random circuits that `validate()` accepts, the MNA matrix is non-singular. For random mutations that remove a ground path, `validate()` reports NO_DC_PATH or FLOATING_SUBCIRCUIT.

## Rules
- A failing seed becomes a named regression test before the fix lands.
- Property tests run in the save hook (`core-tests-on-save.json`); the full suite takes under 2 s.
- Never loosen a tolerance to make a property pass without a written reason in the test.
