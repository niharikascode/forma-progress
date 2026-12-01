"use client";
import { useEffect, useState } from "react";
import { Bot, Copy, KeyRound, Trash2 } from "lucide-react";
import { Badge } from "./ui";
import type { ApiToken } from "@/lib/command-center";
import { ago } from "./command-center";

/** Settings section: personal tokens that let agents read and update Forma. */
export default function AgentAccess() {
  const [tokens, setTokens] = useState<ApiToken[]>([]);
  const [name, setName] = useState("Coordinator");
  const [created, setCreated] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    fetch("/api/tokens")
      .then((r) => (r.ok ? r.json() : []))
      .then(setTokens)
      .catch(() => setError("Could not load tokens."));
  }, []);
  async function send(body: object) {
    setBusy(true);
    try {
      const res = await fetch("/api/tokens", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || "Could not save.");
      setTokens(result.tokens);
      setError(null);
      return result;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="card settings-section">
      <div className="section-heading">
        <h3>
          <Bot size={15} /> Agent access
        </h3>
        <Badge color="purple">For Claude & scripts</Badge>
      </div>
      <p className="cc-muted">
        A token lets an agent (your coordinator, a noVNC browser agent, a
        script) sync projects and tasks, update progress and post to the Command
        center, as you. Treat it like a password. It is shown once.
      </p>
      <form
        className="cc-token-form"
        onSubmit={async (e) => {
          e.preventDefault();
          const result = await send({ type: "create", name });
          if (result?.created) setCreated(result.created.token);
        }}
      >
        <input
          aria-label="Token name"
          value={name}
          maxLength={80}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Coordinator on AI-T4-02"
        />
        <button className="button primary" disabled={busy || !name.trim()}>
          <KeyRound size={14} /> Create token
        </button>
      </form>
      {created && (
        <div className="cc-token-new" role="status">
          <p>Copy this token now. You won’t see it again.</p>
          <code>{created}</code>
          <button
            className="button"
            onClick={() => navigator.clipboard?.writeText(created)}
          >
            <Copy size={14} /> Copy
          </button>
          <button className="button" onClick={() => setCreated(null)}>
            Done
          </button>
        </div>
      )}
      {error && (
        <p className="cc-error" role="alert">
          {error}
        </p>
      )}
      <ul className="cc-tokens">
        {tokens.map((t) => (
          <li key={t.id}>
            <div>
              <strong>{t.name}</strong>
              <small>
                {t.prefix}… · created {ago(t.createdAt)} · last used{" "}
                {ago(t.lastUsedAt)}
              </small>
            </div>
            <button
              className="button danger"
              disabled={busy}
              onClick={() => {
                if (
                  confirm(`Revoke "${t.name}"? Agents using it stop working.`)
                )
                  send({ type: "revoke", id: t.id });
              }}
            >
              <Trash2 size={14} /> Revoke
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
