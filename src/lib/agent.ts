import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  queries,
  readWorkspace,
  recordHistory,
  type Database,
  type Db,
} from "./database";
import {
  commandResultSchema,
  commandTextSchema,
  type AgentCommand,
  activitySchema,
  commandCenterSchema,
  syncSchema,
  type Activity,
  type ApiToken,
  type CommandCenterState,
} from "./command-center";

const TOKEN_PREFIX = "forma_";
const MAX_SNAPSHOT_CHARS = 2_000_000;
const ACTIVITY_KEEP = 2000;
const hash = (token: string) =>
  createHash("sha256").update(token).digest("hex");

/** Creates a personal API token. The plain token is returned only once. */
export async function createToken(db: Db, userId: string, name: string) {
  const clean = name.trim().slice(0, 80) || "Agent";
  const token = TOKEN_PREFIX + randomBytes(32).toString("base64url");
  const id = randomUUID();
  const prefix = token.slice(0, TOKEN_PREFIX.length + 6);
  await db.run(
    "INSERT INTO api_tokens(id,userId,name,tokenHash,prefix,createdAt) VALUES (?,?,?,?,?,?)",
    id,
    userId,
    clean,
    hash(token),
    prefix,
    new Date().toISOString(),
  );
  return { id, name: clean, prefix, token };
}
export async function listTokens(db: Db, userId: string) {
  return (await db.all(
    "SELECT id,name,prefix,createdAt,lastUsedAt FROM api_tokens WHERE userId=? ORDER BY createdAt DESC",
    userId,
  )) as ApiToken[];
}
export async function revokeToken(db: Db, userId: string, id: string) {
  const result = await db.run(
    "DELETE FROM api_tokens WHERE id=? AND userId=?",
    id,
    userId,
  );
  if (!result.rowsAffected) throw new Error("Token not found.");
}
/** Resolves `Authorization: Bearer forma_…` to its owner, or null. */
export async function userFromToken(db: Db, header: string | null) {
  const token = header?.match(/^Bearer\s+(forma_[A-Za-z0-9_-]{20,})$/)?.[1];
  if (!token) return null;
  const row = (await db.get(
    "SELECT id,userId,name FROM api_tokens WHERE tokenHash=?",
    hash(token),
  )) as { id: string; userId: string; name: string } | undefined;
  if (!row) return null;
  await db.run(
    "UPDATE api_tokens SET lastUsedAt=? WHERE id=?",
    new Date().toISOString(),
    row.id,
  );
  return { userId: row.userId, tokenName: row.name };
}

export async function logActivity(
  db: Db,
  userId: string,
  actor: string,
  input: unknown,
) {
  const a = activitySchema.parse(input);
  await db.run(
    "INSERT INTO agent_activity(userId,at,actor,kind,ref,message) VALUES (?,?,?,?,?,?)",
    userId,
    new Date().toISOString(),
    actor.slice(0, 80) || "agent",
    a.kind,
    a.ref,
    a.message,
  );
  await db.run(
    `DELETE FROM agent_activity WHERE userId=? AND id NOT IN (SELECT id FROM agent_activity WHERE userId=? ORDER BY id DESC LIMIT ${ACTIVITY_KEEP})`,
    userId,
    userId,
  );
}

export async function saveCommandCenter(
  db: Db,
  userId: string,
  input: unknown,
) {
  const snapshot = commandCenterSchema.parse(input);
  const data = JSON.stringify(snapshot);
  if (data.length > MAX_SNAPSHOT_CHARS)
    throw new Error("Command center snapshot is too large.");
  await db.run(
    "INSERT INTO command_center(userId,data,updatedAt) VALUES (?,?,?) ON CONFLICT(userId) DO UPDATE SET data=excluded.data,updatedAt=excluded.updatedAt",
    userId,
    data,
    new Date().toISOString(),
  );
  return {
    machines: snapshot.machines.length,
    nodes: snapshot.nodes.length,
    edges: snapshot.edges.length,
  };
}

export async function readCommandCenter(
  db: Db,
  userId: string,
  activityLimit = 150,
): Promise<CommandCenterState> {
  const row = (await db.get(
    "SELECT data,updatedAt FROM command_center WHERE userId=?",
    userId,
  )) as { data: string; updatedAt: string } | undefined;
  const activity = (await db.all(
    `SELECT id,at,actor,kind,ref,message FROM agent_activity WHERE userId=? ORDER BY id DESC LIMIT ${Math.max(1, Math.min(500, activityLimit))}`,
    userId,
  )) as Activity[];
  return {
    snapshot: row ? JSON.parse(row.data) : null,
    updatedAt: row?.updatedAt ?? null,
    activity,
    commands: await listCommands(db, userId),
  };
}

// ---- Commands: the user types an instruction in Forma; an agent picks it up.
const COMMAND_COLUMNS = "id,text,status,result,agent,createdAt,updatedAt";
export async function listCommands(db: Db, userId: string, limit = 30) {
  return (await db.all(
    `SELECT ${COMMAND_COLUMNS} FROM agent_commands WHERE userId=? ORDER BY createdAt DESC LIMIT ${Math.max(1, Math.min(200, limit))}`,
    userId,
  )) as AgentCommand[];
}
export async function createCommand(db: Db, userId: string, text: unknown) {
  const clean = commandTextSchema.parse(text);
  const now = new Date().toISOString();
  const id = randomUUID();
  await db.run(
    "INSERT INTO agent_commands(id,userId,text,status,createdAt,updatedAt) VALUES (?,?,?,'queued',?,?)",
    id,
    userId,
    clean,
    now,
    now,
  );
  return id;
}
/** The user withdraws a command that no agent has started yet. */
export async function cancelCommand(db: Db, userId: string, id: string) {
  const r = await db.run(
    "UPDATE agent_commands SET status='cancelled',updatedAt=? WHERE id=? AND userId=? AND status='queued'",
    new Date().toISOString(),
    id,
    userId,
  );
  if (!r.rowsAffected)
    throw new Error("Only waiting commands can be cancelled.");
}
/** An agent takes waiting commands (oldest first); each is handed out once. */
export async function claimCommands(
  db: Db,
  userId: string,
  agent: string,
  limit = 1,
) {
  const queued = (await db.all(
    `SELECT id FROM agent_commands WHERE userId=? AND status='queued' ORDER BY createdAt LIMIT ${Math.max(1, Math.min(10, limit))}`,
    userId,
  )) as { id: string }[];
  const claimed: AgentCommand[] = [];
  for (const { id } of queued) {
    const r = await db.run(
      "UPDATE agent_commands SET status='running',agent=?,updatedAt=? WHERE id=? AND status='queued'",
      agent.slice(0, 80),
      new Date().toISOString(),
      id,
    );
    if (r.rowsAffected)
      claimed.push(
        (await db.get(
          `SELECT ${COMMAND_COLUMNS} FROM agent_commands WHERE id=?`,
          id,
        )) as AgentCommand,
      );
  }
  return claimed;
}
export async function reportCommand(db: Db, userId: string, input: unknown) {
  const d = commandResultSchema.parse(input);
  const r = await db.run(
    "UPDATE agent_commands SET status=?,result=?,updatedAt=? WHERE id=? AND userId=? AND status IN ('running','queued')",
    d.status,
    d.result,
    new Date().toISOString(),
    d.id,
    userId,
  );
  if (!r.rowsAffected)
    throw new Error("Command not found or already finished.");
}

/**
 * Upserts projects and tasks by extKey in one transaction.
 * Status rules keep people in charge: a synced task's status is set when it is
 * created, and afterwards only moved forward to Done by the agent. Changes made
 * in Forma (start, block, complete) are never overwritten by a later sync.
 */
export async function syncItems(db: Database, userId: string, input: unknown) {
  const data = syncSchema.parse(input);
  const counts = {
    projectsCreated: 0,
    projectsUpdated: 0,
    projectsArchived: 0,
    tasksCreated: 0,
    tasksUpdated: 0,
  };
  const transaction = await db.client.transaction("write");
  try {
    const tx = queries(transaction);
    const before = await readWorkspace(tx, userId);
    const projectIds = new Map<string, string>();
    for (const p of data.projects) {
      const existing = (await tx.get(
        "SELECT id FROM projects WHERE userId=? AND extKey=?",
        userId,
        p.extKey,
      )) as { id: string } | undefined;
      const id = existing?.id ?? randomUUID();
      if (existing) {
        await tx.run(
          "UPDATE projects SET name=?,description=?,category=?,status=?,priority=?,color=?,targetDate=? WHERE id=?",
          p.name,
          p.description,
          p.category,
          p.status,
          p.priority,
          p.color,
          p.targetDate,
          id,
        );
        counts.projectsUpdated++;
      } else {
        await tx.run(
          "INSERT INTO projects(id,userId,name,description,category,status,priority,targetDate,color,extKey) VALUES (?,?,?,?,?,?,?,?,?,?)",
          id,
          userId,
          p.name,
          p.description,
          p.category,
          p.status,
          p.priority,
          p.targetDate,
          p.color,
          p.extKey,
        );
        counts.projectsCreated++;
      }
      projectIds.set(p.extKey, id);
    }
    if (data.archiveMissing) {
      const keep = new Set(data.projects.map((p) => p.extKey));
      const synced = (await tx.all(
        "SELECT id,extKey,status FROM projects WHERE userId=? AND extKey IS NOT NULL",
        userId,
      )) as { id: string; extKey: string; status: string }[];
      for (const p of synced)
        if (!keep.has(p.extKey) && p.status !== "Archived") {
          await tx.run(
            "UPDATE projects SET status='Archived' WHERE id=?",
            p.id,
          );
          counts.projectsArchived++;
        }
    }
    const now = new Date().toISOString();
    for (const t of data.tasks) {
      let projectId = projectIds.get(t.projectExtKey);
      if (!projectId) {
        const row = (await tx.get(
          "SELECT id FROM projects WHERE userId=? AND extKey=?",
          userId,
          t.projectExtKey,
        )) as { id: string } | undefined;
        if (!row)
          throw new Error(
            `Unknown project "${t.projectExtKey}" for task "${t.extKey}".`,
          );
        projectId = row.id;
        projectIds.set(t.projectExtKey, projectId);
      }
      const existing = (await tx.get(
        "SELECT tasks.id, tasks.status FROM tasks JOIN projects ON projects.id=tasks.projectId WHERE projects.userId=? AND tasks.extKey=?",
        userId,
        t.extKey,
      )) as { id: string; status: string } | undefined;
      if (existing) {
        const finish = t.status === "Done" && existing.status !== "Done";
        await tx.run(
          `UPDATE tasks SET projectId=?,title=?,description=?,priority=?,dueDate=?${finish ? ",status='Done',completedAt=?" : ""} WHERE id=?`,
          ...([
            projectId,
            t.title,
            t.description,
            t.priority,
            t.dueDate,
            ...(finish ? [now] : []),
            existing.id,
          ] as (string | null)[]),
        );
        counts.tasksUpdated++;
      } else {
        await tx.run(
          "INSERT INTO tasks(id,projectId,title,description,priority,status,dueDate,completedAt,extKey,position) VALUES (?,?,?,?,?,?,?,?,?,(SELECT COALESCE(MAX(position),0)+1 FROM tasks))",
          randomUUID(),
          projectId,
          t.title,
          t.description,
          t.priority,
          t.status,
          t.dueDate,
          t.status === "Done" ? now : null,
          t.extKey,
        );
        counts.tasksCreated++;
      }
    }
    await recordHistory(tx, before, await readWorkspace(tx, userId));
    await transaction.commit();
    return counts;
  } finally {
    transaction.close();
  }
}
