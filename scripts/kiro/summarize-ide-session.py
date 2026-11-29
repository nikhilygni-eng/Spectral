#!/usr/bin/env python3
# Summarise one Kiro IDE session from its local records (authored by Claude, 2026-11-29).
# Writes ONLY metadata and counts: event types, tool names, file paths the tools touched, timestamps.
# It never copies message text, reasoning, tool output, account details or credentials.
#   python3 -I scripts/kiro/summarize-ide-session.py ~/.kiro/sessions/<ws>/sess_<id> out.json [--kiro-version X]
import collections, json, re, sys, pathlib

def main(src: str, out: str, version: str) -> None:
    d = pathlib.Path(src).expanduser()
    meta = json.loads((d / "session.json").read_text())
    events, tools, files, ts = collections.Counter(), collections.Counter(), collections.Counter(), []
    pending = resolved = 0
    root = (meta.get("rootPaths") or [""])[0].rstrip("/") + "/"
    for line in (d / "messages.jsonl").read_text().splitlines():
        try: e = json.loads(line)
        except ValueError: continue
        p = e.get("payload") or {}
        kind = p.get("type", "?"); events[kind] += 1
        if e.get("timestamp"): ts.append(e["timestamp"])
        if kind == "tool_call":
            name = p.get("toolName") or p.get("name") or "?"; tools[name] += 1
            for v in re.findall(r'"(?:path|paths|file|filePath|targetFile)"\s*:\s*"([^"]+)"', json.dumps(p.get("input") or p.get("args") or p)):
                files[v.replace(root, "").replace(str(pathlib.Path.home()), "~")] += 1
        if kind == "pending_interaction": pending += 1
        if kind == "interaction_resolved": resolved += 1
    if not tools:  # some versions nest tool calls inside assistant events
        for line in (d / "messages.jsonl").read_text().splitlines():
            for n in re.findall(r'"toolName"\s*:\s*"([^"]+)"', line): tools[n] += 1
    summary = {
        "source": "Kiro IDE local session records (~/.kiro/sessions); metadata and counts only, no message text",
        "kiro_ide_version": version, "session_id": meta.get("id"), "title": meta.get("title"),
        "agentMode": meta.get("agentMode"), "modelId": meta.get("modelId"), "autopilot": meta.get("autopilot"),
        "createdAt": meta.get("createdAt"), "first_event": min(ts) if ts else None, "last_event": max(ts) if ts else None,
        "status_at_capture": meta.get("status"), "events": len(ts), "event_types": dict(events.most_common()),
        "tool_calls_by_tool": dict(tools.most_common()), "files_referenced": dict(files.most_common(40)),
        "owner_interactions": {"asked": pending, "answered": resolved},
    }
    blob = json.dumps(summary, indent=1)
    if re.search(r"@[a-z0-9-]+\.[a-z]{2,}|sk-ant-|AIza|ghp_|BEGIN [A-Z ]*PRIVATE", blob, re.I):
        sys.exit("Refusing: the summary would contain an email or key-like string.")
    pathlib.Path(out).write_text(blob + "\n")
    print(f"wrote {out}: {summary['events']} events, {sum(tools.values())} tool calls")

if __name__ == "__main__":
    a = sys.argv[1:]; v = "1.4.178"
    if "--kiro-version" in a: i = a.index("--kiro-version"); v = a[i + 1]; del a[i:i + 2]
    if len(a) != 2: sys.exit(__doc__ or "usage: summarize-ide-session.py <session-dir> <out.json> [--kiro-version X]")
    main(a[0], a[1], v)
