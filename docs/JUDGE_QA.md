# Likely judge questions, with honest answers

*Draft by Claude, updated for V6. Answers marked ⟨verify⟩ depend on laptop results.*

**1. How accurate is the recognition, really?**
"On 30 real photos of hand-drawn circuits, ⟨X⟩% were fully correct after at most two correction taps. ⟨Y⟩% were correct with zero taps." If not yet measured: "We haven't finished the 30-photo benchmark, so we won't quote a number. What we can show is that every error we've seen is either flagged or caught by the electrical validator."

**2. Why not just use an LLM vision model to read the circuit?**
"A model can propose a reading, but it can't guarantee the reading is electrically valid. Our validator and SPICE check the proposal, and the UI makes the user resolve doubts. Whatever does the recognising, the guarantee comes from the pipeline around it."

**3. How do you avoid telling a student they're wrong when the app misread the circuit?**
"Grading is gated. If any part the answer depends on is unconfirmed, or the circuit is invalid, or simulation failed, we say 'not judging yet' and name the reason. We never show a verdict from a doubtful circuit."

**4. Is the simulation real?**
"Yes, twice. A TypeScript MNA solver in the browser gives instant previews for probes and waveforms. Native ngspice on the server is the reference. When ngspice is reachable, Check runs both, and if they disagree, or ngspice fails, the verdict is withheld (`ENGINE_DISAGREEMENT`). They agree to 1e-6 on 150 random networks across ngspice 26, 39 and 42. With no server, the app still works offline and says the grade is preview-only."

**5. What did Kiro actually do?**
Show `KIRO_LOG.md` and specific commits: which specs Kiro generated, which tasks it implemented, and the hooks firing. Be explicit that some drafts came from Claude and were integrated through Kiro, with the log as evidence. Judges reward honesty more than inflated claims.

**6. Why does this fit the Frankenstein category?**
"Pencil graphite, a vision model, a 1980s-lineage C circuit simulator and a modern TypeScript solver, a React canvas, and an AI IDE with an MCP server, stitched into one app. The two simulators are the creature's two hearts: it only speaks when both beat together."

**7. How does it scale or make money?** (2025 had a startup prize, so check 2026)
"Schools and EdTech platforms: TA tooling for checking lab pre-work, and integration with LMS assignments. Previews run on the client. ngspice is cheap CPU on the server, and vision is the only paid call, behind a passcode, rate limits and a daily cap."

**8. What happens with bigger circuits, op-amps or transistors?**
"ngspice handles them. Our correction UI and recognizer currently cover R, C, L and sources ⟨verify scope⟩, and nonlinear parts are next. The preview solver deliberately stays linear and says so."

**9. What was the hardest bug?**
Have one real story from the laptop work ready. An example from this prototype: "SPICE treats a zero-rise-time pulse as rising over one timestep; our preview initially jumped instantly and disagreed at t = 0. A test caught it."

**10. How do you know your benchmark isn't rigged?**
"The kit is frozen with checksums (⟨42/42 verified⟩). A Kiro hook re-verifies them whenever anything under bench/ is touched, and the MCP server can read the kit but not write to it. A checksum pass only proves the files are unchanged. The ⟨N⟩/15 simulation result comes from actually running ngspice."

**11. What if the two simulators disagree during the demo?**
"Then it's working. The banner tells the student grading is paused and lists the usual causes: an extreme value, a time step too coarse, or a misread unit. In the video, we stage this with a deliberately skewed copy of ngspice and say so on screen."

**12. Is it secure enough to put online?**
"It isn't public yet, by choice. The server refuses to start publicly with a key and no passcode. The simulator also needs a session. The page has a hash-based CSP. The container is read-only and non-root with all capabilities dropped, verified by a CI job. V6 found and fixed a netlist-injection gap in waveform validation; it was never exploitable, because a second layer caught it."
