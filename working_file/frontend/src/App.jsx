import { useEffect, useMemo, useRef, useState } from "react";

const NO_REPLY = new Set(["Warning", "Refer to HR"]);

function usd(value) {
  return "$" + (value || 0).toFixed(value >= 1 ? 2 : 4);
}

function formatDuration(seconds) {
  if (seconds == null) return "–";
  if (seconds < 60) return `${seconds.toFixed(1)} s`;
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return `${m} min ${String(s).padStart(2, "0")} s`;
}

function costLine(r) {
  if (r.source === "mock") return "Mock result: no AI call, $0";
  if (r.source === "saved") return `Saved result: $0 now (first run cost ${usd(r.original_cost_usd)})`;
  const t = r.tokens || {};
  const parts = [`${usd(r.cost_usd)}`, `${t.input ?? 0} in / ${t.output ?? 0} out tokens`];
  if (t.cache_read) parts.push(`${t.cache_read} from prompt cache`);
  if (r.duration_seconds != null) parts.push(`answered in ${formatDuration(r.duration_seconds)}`);
  return parts.join(" · ");
}

function categoryClass(category) {
  return "badge badge-" + (category || "pending").toLowerCase().replace(/\s+/g, "-");
}

// Reads the NDJSON stream from the backend and calls onEvent for each line.
async function streamProcess(file, { fresh }, onEvent) {
  const body = new FormData();
  body.append("file", file);
  body.append("fresh", fresh ? "true" : "false");
  const res = await fetch("/api/process", { method: "POST", body });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.detail || `Upload failed (${res.status})`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop();
    for (const line of lines) if (line.trim()) onEvent(JSON.parse(line));
  }
}

export default function App() {
  const [health, setHealth] = useState(null);
  const [messages, setMessages] = useState([]);
  const [results, setResults] = useState({});
  const [replies, setReplies] = useState({});
  const [sent, setSent] = useState({});
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("All");
  const [fileName, setFileName] = useState("");
  const [fresh, setFresh] = useState(false);
  const [elapsed, setElapsed] = useState(null); // seconds, counted in the browser while running
  const [run, setRun] = useState(null); // { totalSeconds, aiCalls } from the backend when finished

  // Live timer while an upload is processing.
  useEffect(() => {
    if (!running) return;
    const startedAt = performance.now();
    setElapsed(0);
    const id = setInterval(() => setElapsed((performance.now() - startedAt) / 1000), 100);
    return () => clearInterval(id);
  }, [running]);
  const fileInput = useRef(null);

  useEffect(() => {
    fetch("/api/health")
      .then((r) => r.json())
      .then(setHealth)
      .catch(() => setHealth({ ok: false }));
  }, []);

  async function handleFile(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setFileName(file.name);
    setMessages([]);
    setResults({});
    setReplies({});
    setSent({});
    setError("");
    setFilter("All");
    setRun(null);
    setRunning(true);
    try {
      await streamProcess(file, { fresh }, (event) => {
        if (event.type === "start") setMessages(event.messages);
        if (event.type === "done") setRun({ totalSeconds: event.total_seconds, aiCalls: event.ai_calls });
        if (event.type === "result") {
          const r = event.result;
          setResults((prev) => ({ ...prev, [r.message_id]: r }));
          setReplies((prev) => ({ ...prev, [r.message_id]: r.reply || "" }));
        }
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setRunning(false);
    }
  }

  const done = Object.keys(results).length;
  const categories = health?.categories || [];

  const totals = useMemo(() => {
    const t = { cost: 0, saved: 0, savedCost: 0, input: 0, output: 0, cacheRead: 0 };
    for (const r of Object.values(results)) {
      t.cost += r.cost_usd || 0;
      if (r.source === "saved") {
        t.saved += 1;
        t.savedCost += r.original_cost_usd || 0;
      } else if (r.tokens) {
        t.input += r.tokens.input;
        t.output += r.tokens.output;
        t.cacheRead += r.tokens.cache_read;
      }
    }
    return t;
  }, [results]);

  const counts = useMemo(() => {
    const c = {};
    for (const r of Object.values(results)) if (r.category) c[r.category] = (c[r.category] || 0) + 1;
    return c;
  }, [results]);

  // Accuracy against expected_category, if the uploaded CSV has that column.
  const accuracy = useMemo(() => {
    const graded = Object.values(results).filter((r) => r.expected_category && r.category);
    if (!graded.length) return null;
    const correct = graded.filter((r) => r.category === r.expected_category).length;
    return { correct, total: graded.length, pct: Math.round((correct / graded.length) * 100) };
  }, [results]);

  const visible = messages.filter((m) => {
    if (filter === "All") return true;
    if (filter === "Mismatch") {
      const r = results[m.message_id];
      return r?.category && r.expected_category && r.category !== r.expected_category;
    }
    return results[m.message_id]?.category === filter;
  });

  return (
    <div className="page">
      <header className="header">
        <div>
          <h1>Inbox Helper</h1>
          <p className="subtitle">
            Sorts candidate emails and drafts replies. You review and decide what to send.
          </p>
        </div>
        <div className="header-actions">
          <label className="checkbox">
            <input type="checkbox" checked={fresh} disabled={running} onChange={(e) => setFresh(e.target.checked)} />
            Ignore saved results
          </label>
          <input ref={fileInput} type="file" accept=".csv,text/csv" hidden onChange={handleFile} />
          <button className="btn btn-primary" disabled={running} onClick={() => fileInput.current.click()}>
            {running ? "Processing…" : "Upload Message CSV"}
          </button>
        </div>
      </header>

      {health && !health.ok && (
        <div className="alert alert-error">Cannot reach the backend. Is it running on port 8000?</div>
      )}
      {health?.ok && !health.api_key_configured && (
        <div className="alert alert-error">
          No Anthropic API key found. Set ANTHROPIC_API_KEY in your shell or in the project's .env file, then
          restart.
        </div>
      )}
      {health?.mock && (
        <div className="alert alert-info">
          Mock mode is on (MOCK_AI=true). No AI calls are made and nothing is billed. Results are fake.
        </div>
      )}
      {health?.ok && (
        <p className="settings">
          Model <code>{health.model}</code> · effort <code>{health.effort}</code>
        </p>
      )}
      {error && <div className="alert alert-error">{error}</div>}

      {messages.length > 0 && (
        <section className="summary">
          <div className="stat">
            <span className="stat-label">File</span>
            <span className="stat-value">{fileName}</span>
          </div>
          <div className="stat">
            <span className="stat-label">Processed</span>
            <span className="stat-value">
              {done} / {messages.length}
            </span>
            <div className="progress">
              <div className="progress-bar" style={{ width: `${(done / messages.length) * 100}%` }} />
            </div>
          </div>
          <div className="stat">
            <span className="stat-label">Total time</span>
            <span className="stat-value">
              {run ? formatDuration(run.totalSeconds) : formatDuration(elapsed)}
              {running && <small> (running…)</small>}
            </span>
            {run && (
              <small className="stat-sub">
                {run.aiCalls > 0
                  ? `${run.aiCalls} AI calls, ${formatDuration(run.totalSeconds / run.aiCalls)} average per message`
                  : "No AI calls needed"}
              </small>
            )}
          </div>
          <div className="stat">
            <span className="stat-label">Cost of this upload (estimate)</span>
            <span className="stat-value">{usd(totals.cost)}</span>
            <small className="stat-sub">
              {totals.input.toLocaleString()} in / {totals.output.toLocaleString()} out tokens
              {totals.cacheRead ? ` · ${totals.cacheRead.toLocaleString()} from prompt cache` : ""}
            </small>
            {totals.saved > 0 && (
              <small className="stat-sub">
                {totals.saved} saved results reused, {usd(totals.savedCost)} not spent again
              </small>
            )}
          </div>
          {accuracy && (
            <div className="stat">
              <span className="stat-label">Category accuracy</span>
              <span className="stat-value">
                {accuracy.pct}% <small>({accuracy.correct}/{accuracy.total})</small>
              </span>
            </div>
          )}
        </section>
      )}

      {messages.length > 0 && (
        <nav className="filters">
          {["All", ...categories, ...(accuracy ? ["Mismatch"] : [])].map((c) => (
            <button key={c} className={"chip" + (filter === c ? " chip-active" : "")} onClick={() => setFilter(c)}>
              {c}
              {c !== "All" && c !== "Mismatch" && counts[c] ? ` (${counts[c]})` : ""}
              {c === "Mismatch" ? ` (${accuracy.total - accuracy.correct})` : ""}
            </button>
          ))}
        </nav>
      )}

      {messages.length === 0 && !running && (
        <div className="empty">
          Upload a <code>candidate_messages.csv</code> file to start. It needs the columns{" "}
          <code>sender_email</code> and <code>message_body</code>; <code>message_id</code>, <code>subject</code>,{" "}
          <code>received_at</code> and <code>expected_category</code> are optional.
        </div>
      )}

      <main className="list">
        {visible.map((m) => {
          const r = results[m.message_id];
          const noReply = r && NO_REPLY.has(r.category);
          const mismatch = r?.category && m.expected_category && r.category !== m.expected_category;
          return (
            <article key={m.message_id} className="card">
              <div className="card-message">
                <div className="meta">
                  <span className="msg-id">{m.message_id}</span>
                  <span>{m.received_at}</span>
                </div>
                <div className="from">{m.sender_email}</div>
                <div className="subject">{m.subject}</div>
                <p className="body">{m.message_body}</p>
              </div>

              <div className="card-output">
                {!r && <div className="pending">Waiting for AI…</div>}
                {r?.error && <div className="alert alert-error">{r.error}</div>}
                {r && !r.error && (
                  <>
                    <div className="output-head">
                      <span className={categoryClass(r.category)}>{r.category}</span>
                      {m.expected_category && (
                        <span className={mismatch ? "expected expected-bad" : "expected expected-ok"}>
                          {mismatch ? `Expected: ${m.expected_category}` : "Matches expected"}
                        </span>
                      )}
                    </div>

                    {r.hr_note && (
                      <div className={noReply ? "hr-note hr-note-strong" : "hr-note"}>
                        <strong>Note for HR:</strong> {r.hr_note}
                      </div>
                    )}

                    <div className="cost">{costLine(r)}</div>

                    {noReply ? (
                      <div className="no-reply">No reply drafted. This message goes to HR.</div>
                    ) : (
                      <>
                        <label className="reply-label" htmlFor={`reply-${m.message_id}`}>
                          Suggested reply (you can edit it)
                        </label>
                        <textarea
                          id={`reply-${m.message_id}`}
                          className="reply"
                          value={replies[m.message_id] ?? ""}
                          onChange={(e) => setReplies((p) => ({ ...p, [m.message_id]: e.target.value }))}
                          rows={10}
                        />
                        <div className="reply-actions">
                          {sent[m.message_id] && <span className="sent">Marked as sent (demo only)</span>}
                          <button
                            className="btn btn-primary"
                            disabled={!replies[m.message_id]?.trim() || sent[m.message_id]}
                            onClick={() => setSent((p) => ({ ...p, [m.message_id]: true }))}
                          >
                            Send
                          </button>
                        </div>
                      </>
                    )}
                  </>
                )}
              </div>
            </article>
          );
        })}
      </main>
    </div>
  );
}
