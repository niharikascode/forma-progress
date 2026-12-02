"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity as ActivityIcon,
  AlertTriangle,
  Bot,
  Cpu,
  FolderGit2,
  HardDrive,
  Info,
  Network,
  RefreshCw,
  Server,
  ShieldAlert,
  Workflow,
} from "lucide-react";
import { Badge, Bar } from "./ui";
import CommandBox from "./command-box";
import { AnimeBanner, Avatar, characterFor } from "./characters";
import type { ModalState } from "./dialogs";
import type { Project, Task, Workspace } from "@/lib/types";
import type {
  CommandCenter as Snapshot,
  CommandCenterState,
} from "@/lib/command-center";

type Node = Snapshot["nodes"][number];
const REFRESH_MS = 60_000;
const BOARD: Task["status"][] = ["In Progress", "Ready", "Blocked", "Backlog"];

export function ago(iso: string | null | undefined, now = Date.now()) {
  if (!iso) return "never";
  const minutes = Math.round((now - new Date(iso).valueOf()) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}
/** Days since a YYYY-MM-DD (or ISO) date, or null. */
export function daysSince(value: unknown, now = Date.now()) {
  if (typeof value !== "string" || !value) return null;
  const t = new Date(value).valueOf();
  return isNaN(t) ? null : Math.max(0, Math.floor((now - t) / 86_400_000));
}
function freshness(days: number | null) {
  if (days === null) return "stale";
  if (days <= 2) return "hot";
  if (days <= 7) return "warm";
  return "stale";
}

export default function CommandCenter({
  data,
  open,
}: {
  data: Workspace;
  open: (m: ModalState) => void;
}) {
  const [state, setState] = useState<CommandCenterState | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Each bump of `request` triggers one fetch; `loaded` trails it.
  const [request, setRequest] = useState(0);
  const [loaded, setLoaded] = useState(-1);
  const loading = loaded !== request;
  const reload = useCallback(() => setRequest((n) => n + 1), []);
  useEffect(() => {
    const timer = setInterval(reload, REFRESH_MS);
    return () => clearInterval(timer);
  }, [reload]);
  useEffect(() => {
    let alive = true;
    fetch("/api/command-center", { signal: AbortSignal.timeout(20000) })
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok) throw new Error(body.error || "Could not load.");
        return body as CommandCenterState;
      })
      .then(
        (body) => {
          if (!alive) return;
          setState(body);
          setError(null);
        },
        (e) => {
          if (alive)
            setError(e instanceof Error ? e.message : "Could not load.");
        },
      )
      .finally(() => alive && setLoaded(request));
    return () => {
      alive = false;
    };
  }, [request]);

  const snapshot = state?.snapshot ?? null;
  const openTasks = data.tasks.filter((t) => t.status !== "Done");
  const services = snapshot?.machines.flatMap((m) => m.services) ?? [];
  const activeProjects = data.projects.filter((p) => p.status === "Active");

  return (
    <div className="cc">
      <AnimeBanner
        src="/characters/command-banner.webp"
        caption="✦ everything you’re working on, at a glance"
      />
      <div className="page-heading">
        <div>
          <div className="page-eyebrow">EVERYTHING, AT A GLANCE</div>
          <h1>Command center</h1>
          <p>
            Machines, projects, people and agents in one live picture.
            {state?.updatedAt && (
              <> Last agent update {ago(state.updatedAt)}.</>
            )}
          </p>
        </div>
        <div className="heading-actions">
          <button className="button" onClick={reload} disabled={loading}>
            <RefreshCw size={14} className={loading ? "cc-spin" : ""} />
            Refresh
          </button>
        </div>
      </div>
      {error && (
        <div className="cc-banner cc-alert" role="alert">
          <ShieldAlert size={16} /> {error}
        </div>
      )}
      {snapshot?.highlights.map((h, i) => (
        <div key={i} className={`cc-banner cc-${h.level}`}>
          {h.level === "info" ? (
            <Info size={16} />
          ) : (
            <AlertTriangle size={16} />
          )}
          {h.message}
        </div>
      ))}

      <CommandBox compact />

      <div className="cc-metrics">
        <Metric
          icon={FolderGit2}
          label="Active projects"
          value={activeProjects.length}
          note={`${data.projects.filter((p) => p.extKey).length} kept in sync by agents`}
        />
        <Metric
          icon={Workflow}
          label="Open tasks"
          value={openTasks.length}
          note={`${openTasks.filter((t) => t.status === "In Progress").length} in progress`}
        />
        <Metric
          icon={AlertTriangle}
          label="Blocked"
          value={openTasks.filter((t) => t.status === "Blocked").length}
          note="Need a decision or input"
        />
        <Metric
          icon={Server}
          label="Machines"
          value={snapshot?.machines.length ?? 0}
          note={`${services.length} services running`}
        />
        <Metric
          icon={Bot}
          label="Agents"
          value={snapshot?.agents.length ?? 0}
          note={
            snapshot?.agents.map((a) => a.name).join(", ") || "None reported"
          }
        />
      </div>

      {!snapshot ? (
        <section className="card cc-empty">
          <Network size={28} />
          <h3>No agent has reported yet.</h3>
          <p>
            Create a token in{" "}
            <Link href="/app/settings">Settings → Agent access</Link>, then let
            your coordinator push a snapshot to <code>/api/agent</code>.
            Machines, the work map and activity appear here automatically.
          </p>
        </section>
      ) : (
        <>
          <Machines machines={snapshot.machines} />
          <WorkMap snapshot={snapshot} projects={data.projects} />
        </>
      )}

      <div className="cc-split">
        <FocusBoard data={data} open={open} />
        <section className="card cc-section">
          <div className="section-heading">
            <h3>
              <ActivityIcon size={15} /> Agent activity
            </h3>
            <span>{state?.activity.length ?? 0} recent</span>
          </div>
          {!state?.activity.length ? (
            <p className="cc-muted">
              Agents log what they do here: syncs, finished jobs, decisions they
              need.
            </p>
          ) : (
            <ol className="cc-feed">
              {state.activity.map((a) => (
                <li key={a.id}>
                  <Avatar character={characterFor(a.actor)} size={28} />
                  <span className={`cc-kind cc-kind-${a.kind}`}>{a.kind}</span>
                  <div>
                    <p>{a.message}</p>
                    <small>
                      {a.actor} · {ago(a.at)}
                      {a.ref && <> · {a.ref}</>}
                    </small>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>

      {snapshot && <ProjectPulse snapshot={snapshot} data={data} />}
    </div>
  );
}

function Metric({
  icon: Icon,
  label,
  value,
  note,
}: {
  icon: typeof Server;
  label: string;
  value: number;
  note: string;
}) {
  return (
    <div className="card metric cc-metric">
      <span>
        <Icon size={16} /> {label}
      </span>
      <strong>{value}</strong>
      <p title={note}>{note}</p>
    </div>
  );
}

function Machines({ machines }: { machines: Snapshot["machines"] }) {
  return (
    <section className="cc-section">
      <div className="section-heading">
        <h3>
          <Server size={15} /> Machines
        </h3>
        <span>GPU, disk and what is running</span>
      </div>
      <div className="cc-machines">
        {machines.map((m) => {
          const gpu = m.gpu
            ? Math.round((m.gpu.usedMb / m.gpu.totalMb) * 100)
            : null;
          return (
            <article key={m.id} className="card cc-machine">
              <header>
                <div>
                  <h4>{m.name}</h4>
                  <small>{m.role}</small>
                </div>
                <Badge color="green">{m.hardware.split(",")[0]}</Badge>
              </header>
              <div className="cc-gauge">
                <span>
                  <Cpu size={13} /> GPU memory
                </span>
                <b>
                  {gpu === null
                    ? "—"
                    : `${(m.gpu!.usedMb / 1024).toFixed(1)} / ${(m.gpu!.totalMb / 1024).toFixed(0)} GB · ${m.gpu!.utilization}% busy`}
                </b>
              </div>
              <Bar
                value={gpu ?? 0}
                color={gpu !== null && gpu > 80 ? "orange" : "green"}
              />
              <div className="cc-gauge">
                <span>
                  <HardDrive size={13} /> Disk
                </span>
                <b>
                  {m.disk
                    ? `${m.disk.usedPercent}% used · ${m.disk.free} free`
                    : "—"}
                </b>
              </div>
              <Bar
                value={m.disk?.usedPercent ?? 0}
                color={
                  (m.disk?.usedPercent ?? 0) >= 90
                    ? "pink"
                    : (m.disk?.usedPercent ?? 0) >= 80
                      ? "orange"
                      : "green"
                }
              />
              <ul className="cc-services">
                {m.services.length === 0 && (
                  <li className="cc-muted">Nothing long-running</li>
                )}
                {m.services.map((s) => (
                  <li key={s.name} title={s.note}>
                    <i
                      className={`cc-dot cc-dot-${s.status === "running" ? "on" : "off"}`}
                    />
                    {s.name}
                  </li>
                ))}
              </ul>
            </article>
          );
        })}
      </div>
    </section>
  );
}

const COLUMN_TYPES = [
  { key: "people", types: ["user", "person"], x: 120, title: "People" },
  { key: "projects", types: ["project"], x: 500, title: "Projects" },
  { key: "machines", types: ["vm"], x: 880, title: "Machines" },
];
const ROW = 30;
const TOP = 46;

function WorkMap({
  snapshot,
  projects,
}: {
  snapshot: Snapshot;
  projects: Project[];
}) {
  const [focus, setFocus] = useState<string | null>(null);
  const layout = useMemo(() => {
    const pos = new Map<string, { x: number; y: number; node: Node }>();
    const columns = COLUMN_TYPES.map((col) => ({
      x: col.x,
      nodes: snapshot.nodes
        .filter((n) => col.types.includes(n.type))
        .sort(
          (a, b) =>
            String(a.meta.group ?? "").localeCompare(
              String(b.meta.group ?? ""),
            ) || a.label.localeCompare(b.label),
        ),
    }));
    const rows = Math.max(0, ...columns.map((c) => c.nodes.length));
    for (const col of columns) {
      // Center shorter columns against the tallest one.
      const offset = ((rows - col.nodes.length) * ROW) / 2;
      col.nodes.forEach((node, i) =>
        pos.set(node.id, { x: col.x, y: TOP + offset + i * ROW, node }),
      );
    }
    const edges = snapshot.edges.filter(
      (e) => pos.has(e.src) && pos.has(e.dst),
    );
    return { pos, edges, height: TOP + rows * ROW + 10 };
  }, [snapshot]);

  const neighbors = useMemo(() => {
    if (!focus) return null;
    const set = new Set([focus]);
    for (const e of layout.edges) {
      if (e.src === focus) set.add(e.dst);
      if (e.dst === focus) set.add(e.src);
    }
    return set;
  }, [focus, layout.edges]);
  const linked = (id: string) =>
    projects.find((p) => p.extKey === `kg:${id}`)?.id;

  return (
    <section className="card cc-section">
      <div className="section-heading">
        <h3>
          <Network size={15} /> Work map
        </h3>
        <span>Hover to trace connections · click a project to open it</span>
      </div>
      <div className="cc-map-scroll">
        <svg
          className="cc-map"
          viewBox={`0 0 1000 ${layout.height}`}
          role="img"
          aria-label="How people, projects and machines connect"
        >
          {COLUMN_TYPES.map((c) => (
            <text
              key={c.key}
              x={c.x}
              y={18}
              className="cc-col-title"
              textAnchor="middle"
            >
              {c.title.toUpperCase()}
            </text>
          ))}
          {layout.edges.map((e, i) => {
            const a = layout.pos.get(e.src)!;
            const b = layout.pos.get(e.dst)!;
            const lit = neighbors
              ? neighbors.has(e.src) && neighbors.has(e.dst)
              : true;
            const same = a.x === b.x;
            const d = same
              ? `M${a.x - 8},${a.y} C${a.x - 70},${a.y} ${b.x - 70},${b.y} ${b.x - 8},${b.y}`
              : `M${a.x},${a.y} C${(a.x + b.x) / 2},${a.y} ${(a.x + b.x) / 2},${b.y} ${b.x},${b.y}`;
            return (
              <path
                key={i}
                d={d}
                className={`cc-edge ${same ? "cc-edge-peer" : ""} ${lit ? "" : "cc-dim"} ${neighbors && lit ? "cc-lit" : ""}`}
              >
                <title>{`${a.node.label} — ${e.rel.replaceAll("_", " ")} → ${b.node.label}`}</title>
              </path>
            );
          })}
          {[...layout.pos.entries()].map(([id, { x, y, node }]) => {
            const days = daysSince(node.meta.last_activity);
            const href = node.type === "project" ? linked(id) : undefined;
            const dim = neighbors && !neighbors.has(id);
            const anchor = x < 300 ? "end" : x > 700 ? "start" : "middle";
            const dx = anchor === "end" ? -12 : anchor === "start" ? 12 : 0;
            const body = (
              <g
                className={`cc-node cc-node-${node.type} cc-${freshness(days)} ${dim ? "cc-dim" : ""}`}
                onMouseEnter={() => setFocus(id)}
                onMouseLeave={() => setFocus(null)}
                onFocus={() => setFocus(id)}
                onBlur={() => setFocus(null)}
                tabIndex={0}
              >
                {anchor === "middle" ? (
                  <rect
                    x={x - 160}
                    y={y - 11}
                    width={320}
                    height={22}
                    rx={11}
                    className="cc-pill"
                  />
                ) : null}
                {/* Drawn after the pill so a project's freshness dot stays visible. */}
                <circle cx={x} cy={y} r={node.type === "project" ? 5 : 7} />
                <text
                  x={x + dx}
                  y={y + 4}
                  textAnchor={anchor}
                  className="cc-label"
                >
                  {node.label.length > 44
                    ? node.label.slice(0, 42) + "…"
                    : node.label}
                </text>
                <title>
                  {[
                    node.label,
                    node.status && `status: ${node.status}`,
                    days !== null && `last activity: ${days}d ago`,
                    ...Object.entries(node.meta)
                      .filter(([k]) => !["group", "last_activity"].includes(k))
                      .map(([k, v]) => `${k}: ${v}`),
                  ]
                    .filter(Boolean)
                    .join("\n")}
                </title>
              </g>
            );
            return href ? (
              <a key={id} href={`/app/projects/${href}`}>
                {body}
              </a>
            ) : (
              <g key={id}>{body}</g>
            );
          })}
        </svg>
      </div>
      <div className="cc-legend">
        <span>
          <i className="cc-dot cc-hot-dot" /> active ≤ 2 days
        </span>
        <span>
          <i className="cc-dot cc-warm-dot" /> this week
        </span>
        <span>
          <i className="cc-dot cc-stale-dot" /> older
        </span>
        <span>
          <i className="cc-line" /> works on / runs on
        </span>
        <span>
          <i className="cc-line cc-line-peer" /> related projects
        </span>
      </div>
    </section>
  );
}

function FocusBoard({
  data,
  open,
}: {
  data: Workspace;
  open: (m: ModalState) => void;
}) {
  const projectOf = (t: Task) =>
    data.projects.find((p) => p.id === t.projectId);
  const rank = { High: 0, Medium: 1, Low: 2 } as Record<string, number>;
  return (
    <section className="card cc-section">
      <div className="section-heading">
        <h3>
          <Workflow size={15} /> Focus board
        </h3>
        <span>Open tasks by state, highest priority first</span>
      </div>
      <div className="cc-board">
        {BOARD.map((status) => {
          const tasks = data.tasks
            .filter((t) => t.status === status)
            .sort((a, b) => (rank[a.priority] ?? 1) - (rank[b.priority] ?? 1));
          return (
            <div key={status} className="cc-lane">
              <h4>
                {status} <em>{tasks.length}</em>
              </h4>
              {tasks.slice(0, 12).map((t) => {
                const p = projectOf(t);
                return (
                  <button
                    key={t.id}
                    className="cc-task"
                    onClick={() => open({ kind: "task", task: t })}
                  >
                    <strong>{t.title}</strong>
                    <span>
                      <i className={`project-dot dot-${p?.color ?? "green"}`} />
                      {p?.name ?? "—"}
                    </span>
                    <span className="cc-task-meta">
                      <Badge
                        color={
                          t.priority === "High"
                            ? "orange"
                            : t.priority === "Low"
                              ? "blue"
                              : "green"
                        }
                      >
                        {t.priority}
                      </Badge>
                      {t.extKey && (
                        <Bot size={12} aria-label="Kept in sync by an agent" />
                      )}
                      {t.dueDate && <small>due {t.dueDate}</small>}
                    </span>
                  </button>
                );
              })}
              {tasks.length > 12 && (
                <small className="cc-muted">+{tasks.length - 12} more</small>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function ProjectPulse({
  snapshot,
  data,
}: {
  snapshot: Snapshot;
  data: Workspace;
}) {
  const label = new Map(snapshot.nodes.map((n) => [n.id, n.label]));
  const rows = snapshot.nodes
    .filter((n) => n.type === "project")
    .map((n) => {
      const machine = snapshot.edges.find(
        (e) => e.src === n.id && e.rel === "lives_on",
      )?.dst;
      const project = data.projects.find((p) => p.extKey === `kg:${n.id}`);
      const tasks = project
        ? data.tasks.filter((t) => t.projectId === project.id)
        : [];
      return {
        node: n,
        days: daysSince(n.meta.last_activity),
        machine: machine ? label.get(machine) : "",
        project,
        open: tasks.filter((t) => t.status !== "Done").length,
      };
    })
    .sort((a, b) => (a.days ?? 9999) - (b.days ?? 9999));
  return (
    <section className="card cc-section">
      <div className="section-heading">
        <h3>
          <FolderGit2 size={15} /> Project pulse
        </h3>
        <span>Most recently touched first</span>
      </div>
      <div className="cc-table-scroll">
        <table className="cc-table">
          <thead>
            <tr>
              <th>Project</th>
              <th>Owner</th>
              <th>Machine</th>
              <th>Last activity</th>
              <th>Uncommitted</th>
              <th>Open tasks</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.node.id}>
                <td>
                  <i className={`cc-dot cc-${freshness(r.days)}-dot`} />{" "}
                  {r.project ? (
                    <Link href={`/app/projects/${r.project.id}`}>
                      {r.node.label}
                    </Link>
                  ) : (
                    r.node.label
                  )}
                </td>
                <td>{String(r.node.meta.owner ?? "")}</td>
                <td>{r.machine}</td>
                <td>
                  {r.days === null
                    ? "—"
                    : r.days === 0
                      ? "today"
                      : `${r.days}d ago`}
                </td>
                <td>{r.node.meta.uncommitted ?? "—"}</td>
                <td>{r.open}</td>
                <td>{r.node.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
