import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  execute,
  openDatabase,
  readWorkspace,
  type Database,
} from "../src/lib/database";
import {
  createToken,
  listTokens,
  logActivity,
  readCommandCenter,
  revokeToken,
  createCommand,
  listCommands,
  claimCommands,
  reportCommand,
  cancelCommand,
  saveCommandCenter,
  syncItems,
  userFromToken,
} from "../src/lib/agent";

let db: Database;
let scratch: string;
const A = "user-a";
const B = "user-b";
beforeEach(async () => {
  scratch = mkdtempSync(path.join(tmpdir(), "forma-agent-"));
  db = await openDatabase(`file:${path.join(scratch, "db.sqlite")}`);
  await db.run("INSERT INTO users(id,name) VALUES (?,?),(?,?)", A, "A", B, "B");
});
afterEach(() => {
  db.close();
  rmSync(scratch, { recursive: true, force: true });
});

const payload = {
  projects: [
    { extKey: "kg:project:alpha", name: "Alpha", category: "Research" },
    { extKey: "kg:project:beta", name: "Beta", priority: "High" },
  ],
  tasks: [
    {
      extKey: "kg:task:blog",
      projectExtKey: "kg:project:alpha",
      title: "Publish blog",
      status: "Ready",
    },
  ],
};

describe("agent tokens", () => {
  it("authenticates a bearer token, records use, and stops after revoke", async () => {
    const { token, id, prefix } = await createToken(db, A, "Coordinator");
    expect(token.startsWith("forma_")).toBe(true);
    expect(token.startsWith(prefix)).toBe(true);
    expect(await userFromToken(db, `Bearer ${token}`)).toEqual({
      userId: A,
      tokenName: "Coordinator",
    });
    expect((await listTokens(db, A))[0].lastUsedAt).not.toBeNull();
    // Only a hash is stored.
    expect(
      JSON.stringify(await db.all("SELECT * FROM api_tokens")),
    ).not.toContain(token);
    await expect(revokeToken(db, B, id)).rejects.toThrow("Token not found.");
    await revokeToken(db, A, id);
    expect(await userFromToken(db, `Bearer ${token}`)).toBeNull();
  });
  it("rejects malformed and unknown tokens", async () => {
    expect(await userFromToken(db, null)).toBeNull();
    expect(await userFromToken(db, "Bearer nope")).toBeNull();
    expect(
      await userFromToken(db, `Bearer forma_${"x".repeat(43)}`),
    ).toBeNull();
  });
});

describe("sync", () => {
  it("creates once and updates on repeat, without duplicates", async () => {
    const first = await syncItems(db, A, payload);
    expect(first).toMatchObject({ projectsCreated: 2, tasksCreated: 1 });
    const second = await syncItems(db, A, {
      ...payload,
      projects: [
        { ...payload.projects[0], name: "Alpha v2" },
        payload.projects[1],
      ],
    });
    expect(second).toMatchObject({
      projectsCreated: 0,
      projectsUpdated: 2,
      tasksUpdated: 1,
    });
    const ws = await readWorkspace(db, A);
    expect(ws.projects.map((p) => p.name).sort()).toEqual(["Alpha v2", "Beta"]);
    expect(ws.tasks).toHaveLength(1);
    expect(ws.taskHistory.length).toBeGreaterThan(0);
  });
  it("keeps status changes made in Forma, but lets the agent finish a task", async () => {
    await syncItems(db, A, payload);
    const task = (await readWorkspace(db, A)).tasks[0];
    await execute(
      db,
      { type: "status", data: { id: task.id, status: "Blocked" } },
      A,
    );
    await syncItems(db, A, payload); // still says "Ready"
    expect((await readWorkspace(db, A)).tasks[0].status).toBe("Blocked");
    await syncItems(db, A, {
      ...payload,
      tasks: [{ ...payload.tasks[0], status: "Done" }],
    });
    const done = (await readWorkspace(db, A)).tasks[0];
    expect(done.status).toBe("Done");
    expect(done.completedAt).not.toBeNull();
  });
  it("archives synced projects that disappear, and never touches manual ones", async () => {
    await execute(db, { type: "project", data: { name: "Manual" } }, A);
    await syncItems(db, A, payload);
    const r = await syncItems(db, A, {
      projects: [payload.projects[0]],
      archiveMissing: true,
    });
    expect(r.projectsArchived).toBe(1);
    const byName = Object.fromEntries(
      (await readWorkspace(db, A)).projects.map((p) => [p.name, p.status]),
    );
    expect(byName).toEqual({
      Manual: "Active",
      Alpha: "Active",
      Beta: "Archived",
    });
  });
  it("is scoped per user and rolls back on a bad task", async () => {
    await syncItems(db, A, payload);
    expect((await readWorkspace(db, B)).projects).toHaveLength(0);
    await expect(
      syncItems(db, B, {
        projects: [{ extKey: "x", name: "X" }],
        tasks: [{ extKey: "t", projectExtKey: "kg:project:alpha", title: "T" }],
      }),
    ).rejects.toThrow(/Unknown project/);
    // The whole sync rolled back, including the project.
    expect((await readWorkspace(db, B)).projects).toHaveLength(0);
  });
});

describe("command center", () => {
  it("stores the latest snapshot and an activity feed per user", async () => {
    expect((await readCommandCenter(db, A)).snapshot).toBeNull();
    const counts = await saveCommandCenter(db, A, {
      generatedAt: "2026-12-02T04:00:00Z",
      machines: [
        {
          id: "vm:gpu-1",
          name: "GPU box",
          gpu: { usedMb: 0, totalMb: 81920 },
          disk: { usedPercent: 78, free: "229G" },
          services: [{ name: "inference server" }],
        },
      ],
      nodes: [
        {
          id: "project:alpha",
          type: "project",
          label: "Alpha",
          meta: { owner: "sam" },
        },
      ],
      edges: [{ src: "project:alpha", rel: "lives_on", dst: "vm:gpu-1" }],
    });
    expect(counts).toEqual({ machines: 1, nodes: 1, edges: 1 });
    await logActivity(db, A, "coordinator", {
      kind: "done",
      message: "Freed disk space",
    });
    const state = await readCommandCenter(db, A);
    expect(state.snapshot?.machines[0].services[0].status).toBe("running");
    expect(state.activity[0]).toMatchObject({
      actor: "coordinator",
      kind: "done",
    });
    expect((await readCommandCenter(db, B)).activity).toHaveLength(0);
  });
  it("rejects invalid snapshots and empty activity", async () => {
    await expect(
      saveCommandCenter(db, A, { machines: "nope" }),
    ).rejects.toThrow();
    await expect(logActivity(db, A, "x", { message: "" })).rejects.toThrow();
  });
});

describe("commands", () => {
  it("queues, hands each command to one agent, and records the result", async () => {
    await createCommand(db, A, "  What is running?  ");
    await createCommand(db, A, "Second");
    expect((await listCommands(db, B)).length).toBe(0);
    const first = await claimCommands(db, A, "bridge", 1);
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({
      text: "What is running?",
      status: "running",
      agent: "bridge",
    });
    const second = await claimCommands(db, A, "other", 5);
    expect(second.map((c) => c.text)).toEqual(["Second"]);
    expect(await claimCommands(db, A, "bridge", 5)).toHaveLength(0);
    await reportCommand(db, A, {
      id: first[0].id,
      status: "done",
      result: "Nothing heavy.",
    });
    await expect(
      reportCommand(db, A, {
        id: first[0].id,
        status: "done",
        result: "again",
      }),
    ).rejects.toThrow(/already finished/);
    await expect(
      reportCommand(db, B, { id: second[0].id, status: "done" }),
    ).rejects.toThrow();
    const done = (await listCommands(db, A)).find((c) => c.id === first[0].id);
    expect(done).toMatchObject({ status: "done", result: "Nothing heavy." });
    expect((await readCommandCenter(db, A)).commands).toHaveLength(2);
  });
  it("lets the user cancel only waiting commands, and rejects empty ones", async () => {
    const id = await createCommand(db, A, "Later");
    await cancelCommand(db, A, id);
    expect(await claimCommands(db, A, "bridge")).toHaveLength(0);
    await expect(cancelCommand(db, A, id)).rejects.toThrow();
    await expect(createCommand(db, A, "   ")).rejects.toThrow();
  });
});
