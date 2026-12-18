import { NextResponse } from "next/server";

import { employmentContext, getEmploymentAgreement } from "@/lib/employment/server";

export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, access } = await employmentContext();
  if (!access.workspaceId || !access.userId) return NextResponse.json({ error: "Sign in to upload a signed agreement." }, { status: 401 });
  const { data, error } = await getEmploymentAgreement(supabase, id);
  if (error || !data?.agreement) return NextResponse.json({ error: "Agreement not found." }, { status: 404 });
  const agreement = data.agreement;
  const { data: actorEmployee } = await supabase.from("employees").select("id").eq("profile_id", access.userId).maybeSingle();
  const isSignatory = agreement.signatory_employee_id && actorEmployee?.id === agreement.signatory_employee_id;
  if (agreement.workflow_status !== "published" || (!isSignatory && !access.permissions.has("employment.contract.sign"))) return NextResponse.json({ error: "Only the assigned signatory or an authorized signer may attach the signed agreement." }, { status: 403 });
  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File) || file.type !== "application/pdf" || file.size < 1 || file.size > 25 * 1024 * 1024) return NextResponse.json({ error: "Choose a PDF no larger than 25 MB." }, { status: 422 });
  const path = `${access.workspaceId}/${id}/signed.pdf`;
  const { error: uploadError } = await supabase.storage.from("betanor-employment-contracts").upload(path, file, { contentType: "application/pdf", upsert: false });
  if (uploadError) return NextResponse.json({ error: uploadError.message }, { status: 400 });
  return NextResponse.json({ path });
}
