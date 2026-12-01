import { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import { execute, getDatabase, readWorkspace } from "@/lib/database";
import {
  claimCommands,
  reportCommand,
  logActivity,
  readCommandCenter,
  saveCommandCenter,
  syncItems,
  userFromToken,
} from "@/lib/agent";

// Machine access for agents. Authenticates with `Authorization: Bearer forma_…`
// (create tokens in Settings → Agent access). No cookies are read here, so
// cross-site requests cannot ride on a signed-in browser session.
export const dynamic = "force-dynamic";
const MAX_BODY = 2_500_000;

const fail = (error: string, status = 400) =>
  NextResponse.json({ error }, { status });

async function authorize(request: NextRequest) {
  const db = await getDatabase();
  const who = await userFromToken(db, request.headers.get("authorization"));
  const actor =
    request.headers.get("x-forma-agent")?.trim().slice(0, 80) ||
    who?.tokenName ||
    "agent";
  return { db, who, actor };
}

export async function GET(request: NextRequest) {
  const { db, who } = await authorize(request);
  if (!who) return fail("A valid agent token is required.", 401);
  return NextResponse.json({
    workspace: await readWorkspace(db, who.userId),
    commandCenter: await readCommandCenter(db, who.userId, 50),
  });
}

export async function POST(request: NextRequest) {
  const { db, who, actor } = await authorize(request);
  if (!who) return fail("A valid agent token is required.", 401);
  const raw = await request.text();
  if (raw.length > MAX_BODY) return fail("Request is too large.", 413);
  let body: { type?: string; data?: unknown };
  try {
    body = JSON.parse(raw);
  } catch {
    return fail("Body must be JSON.");
  }
  try {
    switch (body.type) {
      case "sync": {
        const result = await syncItems(db, who.userId, body.data);
        const changed =
          result.projectsCreated +
          result.tasksCreated +
          result.projectsArchived;
        if (changed)
          await logActivity(db, who.userId, actor, {
            kind: "sync",
            message: `Synced: ${result.projectsCreated} new projects, ${result.tasksCreated} new tasks, ${result.projectsArchived} archived.`,
          });
        return NextResponse.json({ ok: true, ...result });
      }
      case "snapshot":
        return NextResponse.json({
          ok: true,
          ...(await saveCommandCenter(db, who.userId, body.data)),
        });
      case "activity":
        await logActivity(db, who.userId, actor, body.data);
        return NextResponse.json({ ok: true });
      case "claimCommands": {
        const limit = Number(
          (body.data as { limit?: unknown } | undefined)?.limit ?? 1,
        );
        return NextResponse.json({
          ok: true,
          commands: await claimCommands(
            db,
            who.userId,
            actor,
            Number.isFinite(limit) ? limit : 1,
          ),
        });
      }
      case "commandResult":
        await reportCommand(db, who.userId, body.data);
        return NextResponse.json({ ok: true });
      case "action": {
        // Any workspace action the app itself can perform (status, subtasks, outputs…).
        const workspace = await execute(db, body.data, who.userId);
        return NextResponse.json({ ok: true, tasks: workspace.tasks.length });
      }
      default:
        return fail(
          'type must be "sync", "snapshot", "activity", "claimCommands", "commandResult" or "action".',
        );
    }
  } catch (error) {
    return fail(
      error instanceof ZodError
        ? error.issues
            .map((i) => `${i.path.join(".")}: ${i.message}`)
            .join("; ")
        : error instanceof Error
          ? error.message
          : "Request failed.",
    );
  }
}
