import { NextResponse } from "next/server";

import { signingLinkHeaders, signingTokenFromRequest, signingTokenHash } from "@/lib/employment/signing-link";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

function error(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers: signingLinkHeaders() });
}

export async function GET(request: Request) {
  const token = signingTokenFromRequest(request);
  if (!token) return error("This secure link is missing or invalid.", 401);
  const supabase = await createClient();
  const { data, error: queryError } = await supabase.rpc("get_employment_contract_signing_request", { p_token_hash: signingTokenHash(token) });
  if (queryError) return error("The agreement could not be loaded. Ask Betanor to send a new link.", 500);
  return NextResponse.json(data ?? { status: "invalid" }, { headers: signingLinkHeaders() });
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && new URL(origin).origin !== new URL(request.url).origin) return error("This request could not be verified.", 403);
  const token = signingTokenFromRequest(request);
  if (!token) return error("This secure link is missing or invalid.", 401);
  const body = await request.json().catch(() => ({})) as Record<string, unknown>;
  if (body.action !== "accept" || typeof body.name !== "string" || body.consent !== true) {
    return error("Review the agreement, enter your full name, and confirm your electronic acceptance.", 422);
  }
  const supabase = await createClient();
  const { data, error: acceptError } = await supabase.rpc("accept_employment_contract_with_email_link", {
    p_token_hash: signingTokenHash(token),
    p_typed_name: body.name.slice(0, 160),
    p_consent: true,
  });
  if (acceptError) return error(acceptError.message || "Your acceptance could not be recorded.", acceptError.code === "42501" ? 403 : 422);
  return NextResponse.json(data ?? { status: "employee_signed" }, { headers: signingLinkHeaders() });
}
