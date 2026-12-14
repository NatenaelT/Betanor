import Link from "next/link";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { resolveWorkspace } from "@/lib/workspace-context";
import { companyIntelligenceFields, companyIntelligenceSchema } from "@/lib/company-intelligence";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, FieldLabel } from "@/components/ui/input";

export const dynamic = "force-dynamic";

async function saveCompany(data: FormData) {
  "use server";
  const db = await createClient();
  const access = await resolveWorkspace(db);
  if (!access.workspaceId || !access.isActive || !access.permissions.has("settings.manage")) redirect("/workspace");
  const raw = Object.fromEntries(companyIntelligenceFields.map(([key]) => [key, String(data.get(key) ?? "")]));
  const result = companyIntelligenceSchema.safeParse({ ...raw, established: Number(raw.established), delivery_model: String(data.get("delivery_model") ?? "").split("\n").map(v => v.trim()).filter(Boolean) });
  const legalName = String(data.get("legal_name") ?? "").trim();
  const tin = String(data.get("tin") ?? "").trim();
  if (!result.success || !legalName || legalName.length > 200 || !/^\d{10}$/.test(tin)) redirect("/workspace/tenders/company?error=invalid");
  const { data: saved, error } = await db.from("workspaces").update({ legal_name: legalName, tin, company_intelligence: result.data }).eq("id", access.workspaceId).select("id").maybeSingle();
  if (error || !saved) redirect("/workspace/tenders/company?error=save");
  revalidatePath("/workspace/tenders/company");
  revalidatePath("/workspace/admin/settings");
  redirect("/workspace/tenders/company?saved=1");
}

export default async function CompanyPage({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string }> }) {
  const params = await searchParams;
  const db = await createClient();
  const access = await resolveWorkspace(db);
  if (!access.workspaceId || !access.isActive || !(access.permissions.has("settings.manage") || access.permissions.has("tender.read") || access.permissions.has("tender.view_all"))) redirect("/workspace");
  const { data: company, error } = await db.from("workspaces").select("legal_name,tin,company_intelligence").eq("id", access.workspaceId).maybeSingle();
  const profile = company?.company_intelligence as Record<string, unknown> | undefined;
  const canEdit = access.permissions.has("settings.manage");
  return <main className="mx-auto max-w-5xl px-5 py-8">
    <Link href="/workspace/tenders" className="text-sm text-blue-700">← Tender management</Link>
    <h1 className="mt-4 text-3xl font-semibold">Company intelligence</h1>
    <p className="mt-3 text-sm text-slate-600">Central company facts for tender preparation. Commercial registration does not establish eligibility for a licensed activity.</p>
    {params.saved ? <p role="status" className="mt-4 text-green-800">Company information saved.</p> : null}
    {params.error ? <p role="alert" className="mt-4 text-red-700">{params.error === "invalid" ? "Review the fields, including the ten-digit TIN, email, HTTPS website, and establishment year." : "Company information could not be saved."}</p> : null}
    {error ? <Card className="mt-6 p-6">Company information is unavailable. Contact your administrator.</Card> : <Card className="mt-6 p-6"><form action={saveCompany} className="grid gap-5 sm:grid-cols-2">
      <div><FieldLabel htmlFor="legal_name">Legal name</FieldLabel><Input id="legal_name" name="legal_name" defaultValue={company?.legal_name ?? ""} readOnly={!canEdit} required maxLength={200}/></div>
      <div><FieldLabel htmlFor="tin">TIN</FieldLabel><Input id="tin" name="tin" defaultValue={company?.tin ?? ""} readOnly={!canEdit} required pattern="[0-9]{10}"/></div>
      {companyIntelligenceFields.map(([key,label]) => <div key={key}><FieldLabel htmlFor={key}>{label}</FieldLabel><Input id={key} name={key} defaultValue={String(profile?.[key] ?? "")} readOnly={!canEdit} required type={key === "established" ? "number" : key === "email" ? "email" : key === "website" ? "url" : "text"}/></div>)}
      <div className="sm:col-span-2"><FieldLabel htmlFor="delivery_model">Delivery model (one step per line)</FieldLabel><textarea id="delivery_model" name="delivery_model" rows={8} readOnly={!canEdit} className="w-full rounded-lg border p-3" defaultValue={Array.isArray(profile?.delivery_model) ? profile.delivery_model.join("\n") : ""}/></div>
      {canEdit ? <Button type="submit">Save company information</Button> : null}
    </form></Card>}
  </main>;
}
