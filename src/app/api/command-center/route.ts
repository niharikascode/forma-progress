import { NextResponse } from "next/server";
import { currentAccount } from "@/lib/auth";
import { getDatabase } from "@/lib/database";
import { readCommandCenter } from "@/lib/agent";

// The signed-in user's latest agent snapshot and activity feed.
export const dynamic = "force-dynamic";
export async function GET() {
  const account = await currentAccount();
  if (!account)
    return NextResponse.json(
      { error: "Please log in again." },
      { status: 401 },
    );
  return NextResponse.json(
    await readCommandCenter(await getDatabase(), account.userId),
  );
}
