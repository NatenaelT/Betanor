import { notFound, redirect } from "next/navigation";

import { EmploymentContractDetail } from "@/components/employment/employment-contract-detail";
import { canReadEmployment, employmentContext, getEmploymentAgreement } from "@/lib/employment/server";

export const dynamic = "force-dynamic";

export default async function EmploymentAgreementPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, access } = await employmentContext();
  if (!access.workspaceId || !canReadEmployment(access)) redirect("/workspace");
  const { data, error } = await getEmploymentAgreement(supabase, id);
  if (error || !data?.agreement) notFound();
  return <EmploymentContractDetail agreementId={id} />;
}
