// Spectral UI prototype — authored by Claude.
// V6: a small explicit hash router so the single-file build keeps working everywhere (file://,
// static hosting, the Spectral server):  #/ → landing · #/workspace → workspace ·
// #/workspace/sample/<key> → workspace on that sample. Back/forward work (real history entries).
import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { Landing } from "./Landing.tsx";
import { parseRoute } from "./route.ts";

function Root() {
  const [hash, setHash] = useState(() => location.hash);
  useEffect(() => {
    const f = () => setHash(location.hash);
    addEventListener("hashchange", f);
    return () => removeEventListener("hashchange", f);
  }, []);
  const route = parseRoute(hash);
  const viewKey = route.view === "workspace" ? `ws:${route.sample ?? ""}` : "landing";
  const first = useRef(true);
  useEffect(() => {
    document.title = route.view === "workspace" ? "Spectral workspace" : "Spectral: bring your circuits to life";
    if (first.current) { first.current = false; return; } // don't steal focus on first load
    window.scrollTo(0, 0);
    // move focus to the new view's heading so keyboard and screen-reader users land in the right place
    requestAnimationFrame(() => document.querySelector<HTMLElement>("h1[tabindex]")?.focus({ preventScroll: true }));
  }, [viewKey]);
  return route.view === "workspace" ? <App key={viewKey} initialSample={route.sample} /> : <Landing />;
}

createRoot(document.getElementById("root")!).render(<Root />);
