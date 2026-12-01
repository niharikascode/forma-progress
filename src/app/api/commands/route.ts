import { NextRequest, NextResponse } from "next/server";
import { z, ZodError } from "zod";
import { currentAccount } from "@/lib/auth";
import { getDatabase } from "@/lib/database";
import { cancelCommand, createCommand, listCommands } from "@/lib/agent";
import { sameOrigin } from "@/lib/same-origin";

// Signed-in users send instructions to their agents and see the results.
export const dynamic = "force-dynamic";
const body = z.discriminatedUnion("type", [
  z.object({ type: z.literal("create"), text: z.string() }),
  z.object({ type: z.literal("cancel"), id: z.string().min(1) }),
]);
const unauthorized = () =>
  NextResponse.json({ error: "Please log in again." }, { status: 401 });

export async function GET() {
  const account = await currentAccount();
  if (!account) return unauthorized();
  return NextResponse.json(
    await listCommands(await getDatabase(), account.userId),
  );
}

export async function POST(request: NextRequest) {
  if (!sameOrigin(request))
    return NextResponse.json(
      { error: "Cross-origin writes are not allowed." },
      { status: 403 },
    );
  const account = await currentAccount();
  if (!account) return unauthorized();
  try {
    const input = body.parse(await request.json());
    const db = await getDatabase();
    if (input.type === "create")
      await createCommand(db, account.userId, input.text);
    else await cancelCommand(db, account.userId, input.id);
    return NextResponse.json(await listCommands(db, account.userId));
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof ZodError
            ? "Write a command first (up to 4000 characters)."
            : error instanceof Error
              ? error.message
              : "Could not send the command.",
      },
      { status: 400 },
    );
  }
}
