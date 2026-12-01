import { NextRequest, NextResponse } from "next/server";
import { z, ZodError } from "zod";
import { currentAccount } from "@/lib/auth";
import { getDatabase } from "@/lib/database";
import { createToken, listTokens, revokeToken } from "@/lib/agent";
import { sameOrigin } from "@/lib/same-origin";

// Signed-in users manage the agent tokens for their own workspace.
export const dynamic = "force-dynamic";
const body = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("create"),
    name: z.string().trim().min(1).max(80),
  }),
  z.object({ type: z.literal("revoke"), id: z.string().min(1) }),
]);

export async function GET() {
  const account = await currentAccount();
  if (!account)
    return NextResponse.json(
      { error: "Please log in again." },
      { status: 401 },
    );
  return NextResponse.json(
    await listTokens(await getDatabase(), account.userId),
  );
}

export async function POST(request: NextRequest) {
  if (!sameOrigin(request))
    return NextResponse.json(
      { error: "Cross-origin writes are not allowed." },
      { status: 403 },
    );
  const account = await currentAccount();
  if (!account)
    return NextResponse.json(
      { error: "Please log in again." },
      { status: 401 },
    );
  try {
    const input = body.parse(await request.json());
    const db = await getDatabase();
    if (input.type === "create") {
      const created = await createToken(db, account.userId, input.name);
      return NextResponse.json({
        created,
        tokens: await listTokens(db, account.userId),
      });
    }
    await revokeToken(db, account.userId, input.id);
    return NextResponse.json({ tokens: await listTokens(db, account.userId) });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof ZodError
            ? "Give the token a name."
            : error instanceof Error
              ? error.message
              : "Could not update tokens.",
      },
      { status: 400 },
    );
  }
}
