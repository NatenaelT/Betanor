import { createHash } from "node:crypto";

import { generateEmploymentAgreementPdf, type EmploymentAgreement, type EmploymentPerson } from "@/lib/employment/contracts";
import { signingLinkHeaders, signingTokenFromRequest, signingTokenHash } from "@/lib/employment/signing-link";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

function error(message: string, status: number) {
  return Response.json({ error: message }, { status, headers: signingLinkHeaders() });
}

export async function GET(request: Request) {
  const token = signingTokenFromRequest(request);
  if (!token) return error("This secure link is missing or invalid.", 401);
  const supabase = await createClient();
  const { data, error: queryError } = await supabase.rpc("get_employment_contract_signing_request", { p_token_hash: signingTokenHash(token) });
  const signing = data as Record<string, unknown> | null;
  if (queryError) return error("The agreement could not be loaded.", 500);
  if (signing?.status !== "pending") return error("This agreement is no longer available for review.", 410);
  try {
    const pdf = generateEmploymentAgreementPdf(
      signing.agreement as unknown as EmploymentAgreement,
      signing.employee as unknown as EmploymentPerson,
      signing.workspace as Parameters<typeof generateEmploymentAgreementPdf>[2],
      signing.signatory as unknown as EmploymentPerson | null,
    );
    const hash = createHash("sha256").update(pdf).digest("hex");
    if (hash !== signing.draft_pdf_hash) return error("The saved agreement preview could not be verified. Ask Betanor to send a new link.", 409);
    return new Response(pdf as unknown as BodyInit, {
      headers: { ...signingLinkHeaders(), "Content-Type": "application/pdf", "Content-Disposition": 'inline; filename="Betanor-employment-agreement.pdf"' },
    });
  } catch (caught) {
    return error(caught instanceof Error ? caught.message : "The agreement PDF could not be created.", 500);
  }
}
