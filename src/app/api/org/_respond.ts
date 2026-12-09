import { NextResponse } from "next/server";
import { TeamError } from "@/lib/org-team";

/** Turn a TeamError into its JSON answer; rethrow anything else. */
export function teamErrorResponse(e: unknown): NextResponse {
  if (e instanceof TeamError) return NextResponse.json({ error: e.message }, { status: e.status });
  throw e;
}

export function signInRequired(): NextResponse {
  return NextResponse.json({ error: "Sign in required" }, { status: 401 });
}

export function invalid(message = "Invalid input"): NextResponse {
  return NextResponse.json({ error: message }, { status: 400 });
}
