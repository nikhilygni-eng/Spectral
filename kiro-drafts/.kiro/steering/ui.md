---
inclusion: fileMatch
fileMatchPattern: "app/**/*.tsx"
---
<!-- DRAFT by Claude. -->
# UI rules

- Visual identity: cyanotype lab notebook. Prussian ground `#0c2a4a`, chalk ink `#eef5ff`, pencil `#9db6d6`, doubt/coral `#ff7a63`, probe inks `#ffd84a #ff7a63 #7fe3c4 #c8b2ff`. Archivo for headings, IBM Plex Sans for text, Plex Mono for readings, Caveat only for pencil notes.
- Low confidence is shown with a dashed coral halo plus text. Never rely on colour alone.
- Every number shows its unit and engine ("preview" or "ngspice").
- One purposeful motion: ink drawing over the sketch after recognition. Disabled under `prefers-reduced-motion`.
- No layout may cause horizontal scroll at 360 px. Test at 390×844 and 1366×900.
- Parts and wires are focusable (Tab), activated with Enter/Space; Escape deselects; Ctrl/Cmd+Z undoes.
