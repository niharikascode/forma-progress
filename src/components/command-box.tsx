"use client";
import { useEffect, useState } from "react";
import {
  CheckCircle2,
  CircleDashed,
  CircleX,
  Loader2,
  Send,
  X,
} from "lucide-react";
import type { AgentCommand } from "@/lib/command-center";
import { ago } from "./command-center";
import { Avatar, CHARACTERS } from "./characters";

const ACTIVE = new Set(["queued", "running"]);
const STATUS_LABEL: Record<AgentCommand["status"], string> = {
  queued: "Waiting for the coordinator",
  running: "Working on it",
  done: "Done",
  failed: "Failed",
  cancelled: "Cancelled",
};

/**
 * Type an instruction for your coordinator agent. A bridge on your machine
 * picks it up, runs it, and the reply appears here.
 */
export default function CommandBox({
  compact = false,
  initial = [],
}: {
  compact?: boolean;
  initial?: AgentCommand[];
}) {
  const [commands, setCommands] = useState<AgentCommand[]>(initial);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const pending = commands.some((c) => ACTIVE.has(c.status));
  // Poll quickly while something is running, slowly otherwise.
  useEffect(() => {
    const timer = setTimeout(
      () => setTick((n) => n + 1),
      pending ? 4000 : 30000,
    );
    return () => clearTimeout(timer);
  }, [pending, tick]);
  useEffect(() => {
    let alive = true;
    fetch("/api/commands")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((list: AgentCommand[]) => alive && setCommands(list))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [tick]);

  async function send(body: object) {
    setBusy(true);
    try {
      const res = await fetch("/api/commands", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || "Could not send.");
      setCommands(result);
      setError(null);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not send.");
      return false;
    } finally {
      setBusy(false);
    }
  }
  const shown = compact ? commands.slice(0, 3) : commands;

  return (
    <section
      className={`card cc-section command-box ${compact ? "compact" : ""}`}
    >
      <div className="section-heading">
        <h3>
          <Avatar character={CHARACTERS.coordinator} size={26} /> Ask{" "}
          {CHARACTERS.coordinator.name}, your coordinator
        </h3>
        <span>Runs on your machine · replies show here</span>
      </div>
      <form
        className="command-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await send({ type: "create", text })) setText("");
        }}
      >
        <textarea
          aria-label="Command for the coordinator"
          value={text}
          maxLength={4000}
          rows={compact ? 2 : 3}
          placeholder="e.g. What's running on the A100? · Summarize today's progress · Ask novnc-agent to check the deploy"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              e.currentTarget.form?.requestSubmit();
            }
          }}
        />
        <button className="button primary" disabled={busy || !text.trim()}>
          <Send size={14} /> Send
        </button>
      </form>
      {error && (
        <p className="cc-error" role="alert">
          {error}
        </p>
      )}
      {shown.length > 0 && (
        <ol className="command-list">
          {shown.map((c) => (
            <li key={c.id} className={`command-item command-${c.status}`}>
              <div className="command-head">
                <StatusIcon status={c.status} />
                <strong>{c.text}</strong>
                {c.status === "queued" && (
                  <button
                    className="icon-button"
                    aria-label="Cancel command"
                    title="Cancel"
                    disabled={busy}
                    onClick={() => send({ type: "cancel", id: c.id })}
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
              <small>
                {STATUS_LABEL[c.status]} · sent {ago(c.createdAt)}
                {c.status !== "queued" && c.agent && <> · {c.agent}</>}
              </small>
              {c.result && (
                <div className="command-reply">
                  <Avatar character={CHARACTERS.coordinator} size={24} />
                  <pre className="command-result">{c.result}</pre>
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function StatusIcon({ status }: { status: AgentCommand["status"] }) {
  if (status === "running") return <Loader2 size={15} className="cc-spin" />;
  if (status === "done") return <CheckCircle2 size={15} />;
  if (status === "failed") return <CircleX size={15} />;
  return <CircleDashed size={15} />;
}
