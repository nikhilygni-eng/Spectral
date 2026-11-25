<!-- DRAFT by Claude. -->
# Tasks: simulation, ghost probes and waveforms

- [ ] 1. Choose and vendor an ngspice-WASM build, record its licence and version, and smoke-test it with the divider netlist. _Req 2.1_
- [ ] 2. Worker wrapper with id-tagged requests, a 5 s timeout and restart; tests for timeout and stale results. _Req 2.2_
- [ ] 3. Error mapping from ngspice output to typed codes; fixtures for singular and timestep errors. _Req 2.3_
- [ ] 4. **Release gate:** run the 15 frozen reference netlists through native ngspice and WASM and compare against the kit tolerance. Laptop only. _Req 2.5_
- [ ] 5. Cross-check the preview solver against ngspice on all linear reference netlists and log disagreements. _design_
- [ ] 6. Ghost probes: focusable wire hit areas, 4 colours, tag placement that avoids labels. _Req 3_
- [ ] 7. Waveform panel: cursor by drag, click and keys; decimation; op-analysis bars. _Req 4_
- [ ] 8. Performance test: 30-part circuit, preview solve under 10 ms, re-render under 16 ms on a mid-range phone profile.
