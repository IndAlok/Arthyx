import { NextRequest, NextResponse } from "next/server";
import { probeSupabase } from "@/lib/supabase";

export const runtime = "edge";
export const dynamic = "force-dynamic";

function isAuthorized(request: NextRequest): boolean {
  const expectedToken = process.env.HEARTBEAT_TOKEN;

  if (!expectedToken) {
    return true;
  }

  const bearerToken = request.headers
    .get("authorization")
    ?.replace(/^Bearer\s+/i, "");
  const queryToken = request.nextUrl.searchParams.get("token");

  return bearerToken === expectedToken || queryToken === expectedToken;
}

export async function GET(request: NextRequest) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supabase = await probeSupabase();
  const ok = supabase.status === "ok";

  return NextResponse.json(
    {
      status: ok ? "ok" : "error",
      timestamp: new Date().toISOString(),
      checks: {
        supabase,
      },
      message: ok
        ? "Heartbeat completed successfully"
        : "Heartbeat detected a dependency issue",
    },
    { status: ok ? 200 : 503 },
  );
}
