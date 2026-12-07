import Link from "next/link";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmActionButton } from "@/components/ui/confirm-action-button";
import { PageControls } from "@/components/ui/page-controls";
import { FieldLabel, Input } from "@/components/ui/input";
import { financeTone, formatEtb, titleCase } from "@/lib/finance";
import { createClient } from "@/lib/supabase/server";
import { resolveWorkspace } from "@/lib/workspace-context";

export const dynamic = "force-dynamic";
const PAGE_SIZE = 25;
const EXPENSE_SELECT = "id,expense_number,amount,currency_code,expense_date,description,receipt_path,status,created_at,withholding_base_amount,withholding_rate,withholding_amount,withholding_certificate_number,withholding_certificate_date,requested_by,department_id,project_id,category_id,vendor_id,employees!expenses_requested_by_fkey(first_name,last_name,employee_number),projects(name,project_code),finance_categories(name),vendors(name),expense_approvals(decision,note,decided_at)";

function relationName(value: unknown) {
  if (Array.isArray(value)) return String((value[0] as { name?: string } | undefined)?.name ?? "");
  return value && typeof value === "object" ? String((value as { name?: string }).name ?? "") : "";
}

function validMoney(value: string) {
  return /^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/.test(value) && Number(value) > 0;
}

function moneyToCents(value: string) {
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole) * BigInt(100) + BigInt((fraction + "00").slice(0, 2));
}

function centsToMoney(value: bigint) {
  return `${value / BigInt(100)}.${String(value % BigInt(100)).padStart(2, "0")}`;
}

async function saveExpense(expenseId: string | null, data: FormData) {
  "use server";
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  const workspaceId = access.workspaceId;
  const canManage = access.permissions.has("finance.create");
  const canRequest = access.permissions.has("expense.request");
  if (!workspaceId || (!canManage && !canRequest) || !access.userId) return;

  const description = String(data.get("description") ?? "").trim();
  const amount = String(data.get("amount") ?? "").trim();
  const expenseDate = String(data.get("expenseDate") ?? "");
  const receiptPath = String(data.get("receiptPath") ?? "").trim();
  if (!description || description.length > 1000 || !validMoney(amount) || !/^\d{4}-\d{2}-\d{2}$/.test(expenseDate) || (receiptPath && !/^https:\/\//i.test(receiptPath) && !/^[A-Za-z0-9/_ .-]{1,240}$/.test(receiptPath))) redirect("/workspace/expenses?expense_error=invalid");

  const employeeResult = canManage
    ? { data: null }
    : await supabase.from("employees").select("id,department_id").eq("profile_id", access.userId).eq("workspace_id", workspaceId).maybeSingle();
  if (!canManage && !employeeResult.data) redirect("/workspace/expenses?expense_error=access");
  const requestedBy = employeeResult.data?.id ?? null;
  const departmentId = canManage ? String(data.get("departmentId") ?? "") || null : employeeResult.data?.department_id ?? null;
  const projectId = String(data.get("projectId") ?? "") || null;
  const categoryId = String(data.get("categoryId") ?? "") || null;
  const vendorId = String(data.get("vendorId") ?? "") || null;
  const refs = await Promise.all([
    departmentId ? supabase.from("departments").select("id").eq("id", departmentId).eq("workspace_id", workspaceId).maybeSingle() : Promise.resolve({ data: { id: "" } }),
    projectId ? supabase.from("projects").select("id").eq("id", projectId).eq("workspace_id", workspaceId).maybeSingle() : Promise.resolve({ data: { id: "" } }),
    categoryId ? supabase.from("finance_categories").select("id").eq("id", categoryId).eq("workspace_id", workspaceId).eq("category_type", "expense").maybeSingle() : Promise.resolve({ data: { id: "" } }),
    vendorId ? supabase.from("vendors").select("id").eq("id", vendorId).eq("workspace_id", workspaceId).maybeSingle() : Promise.resolve({ data: { id: "" } }),
  ]);
  if (refs.some((ref) => !ref.data)) redirect("/workspace/expenses?expense_error=reference");

  const fields = { department_id: departmentId, project_id: projectId, category_id: categoryId, vendor_id: vendorId, expense_date: expenseDate, amount, currency_code: "ETB", description, receipt_path: receiptPath || null, updated_at: new Date().toISOString() };
  if (expenseId) {
    const { data: existing } = await supabase.from("expenses").select("id,requested_by,status").eq("id", expenseId).eq("workspace_id", workspaceId).eq("status", "draft").maybeSingle();
    if (!existing || (!canManage && existing.requested_by !== requestedBy)) redirect("/workspace/expenses?expense_error=access");
    const { error } = await supabase.from("expenses").update(fields).eq("id", expenseId).eq("workspace_id", workspaceId).eq("status", "draft");
    if (error) redirect("/workspace/expenses?expense_error=save");
  } else {
    const { data: created, error } = await supabase.from("expenses").insert({ ...fields, requested_by: requestedBy, workspace_id: workspaceId, expense_number: `BTNR-EXP-${new Date().getFullYear()}-${crypto.randomUUID().replaceAll("-", "").slice(0, 6).toUpperCase()}`, status: "draft" }).select("id").maybeSingle();
    if (error || !created) redirect("/workspace/expenses?expense_error=save");
    if (data.get("expenseIntent") === "submit") {
      const { error: submitError } = await supabase.rpc("finance_submit_expense", { p_expense_id: created.id, p_workspace_id: workspaceId });
      if (submitError) redirect("/workspace/expenses?expense_error=submit");
    }
  }

  if (expenseId && data.get("expenseIntent") === "submit") {
    const { error } = await supabase.rpc("finance_submit_expense", { p_expense_id: expenseId, p_workspace_id: workspaceId });
    if (error) redirect("/workspace/expenses?expense_error=submit");
  }
  revalidatePath("/workspace/expenses");
  revalidatePath("/workspace/finance");
  redirect(data.get("expenseIntent") === "submit" ? "/workspace/expenses?expense_notice=submitted" : "/workspace/expenses?expense_notice=saved");
}

async function deleteExpense(expenseId: string) {
  "use server";
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  if (!access.workspaceId || (!access.permissions.has("finance.create") && !access.permissions.has("expense.request"))) return;
  const { error } = await supabase.from("expenses").delete().eq("id", expenseId).eq("workspace_id", access.workspaceId).eq("status", "draft");
  if (!error) { revalidatePath("/workspace/expenses"); revalidatePath("/workspace/finance"); redirect("/workspace/expenses?expense_notice=deleted"); }
}

async function decideExpense(expenseId: string, decision: "approved" | "rejected") {
  "use server";
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  if (!access.workspaceId || !access.permissions.has("finance.approve")) return;
  const note = decision === "approved" ? "Approved in finance workspace." : "Returned for correction.";
  const { error } = await supabase.rpc("finance_decide_expense", { p_expense_id: expenseId, p_workspace_id: access.workspaceId, p_decision: decision, p_note: note });
  if (!error) { revalidatePath("/workspace/expenses"); revalidatePath("/workspace/finance"); revalidatePath("/workspace/budgets"); redirect(decision === "approved" ? "/workspace/expenses?expense_notice=approved" : "/workspace/expenses?expense_notice=returned"); }
}

async function saveSupplierWithholding(expenseId: string, data: FormData) {
  "use server";
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  if (!access.workspaceId || !access.permissions.has("finance.create")) return;
  const baseText = String(data.get("withholdingBase") ?? "").trim() || "0";
  const rateText = String(data.get("withholdingRate") ?? "").trim() || "0";
  const certificate = String(data.get("withholdingCertificate") ?? "").trim();
  const certificateDate = String(data.get("withholdingCertificateDate") ?? "");
  if (!/^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/.test(baseText) || !/^(?:100(?:\.0{1,4})?|\d{1,2}(?:\.\d{1,4})?)$/.test(rateText) || (certificateDate && !/^\d{4}-\d{2}-\d{2}$/.test(certificateDate))) return;
  const { data: expense } = await supabase.from("expenses").select("id,amount").eq("id", expenseId).eq("workspace_id", access.workspaceId).maybeSingle();
  if (!expense) return;
  const rateUnits = BigInt(Math.round(Number(rateText) * 10000));
  const withholdingCents = (moneyToCents(baseText) * rateUnits + BigInt(500000)) / BigInt(1000000);
  if (withholdingCents > moneyToCents(String(expense.amount))) return;
  const { error } = await supabase.from("expenses").update({ withholding_base_amount: baseText, withholding_rate: rateText, withholding_amount: centsToMoney(withholdingCents), withholding_certificate_number: certificate || null, withholding_certificate_date: certificateDate || null, updated_at: new Date().toISOString() }).eq("id", expenseId).eq("workspace_id", access.workspaceId);
  if (!error) { revalidatePath("/workspace/expenses"); revalidatePath("/workspace/finance"); }
}

export default async function ExpensesPage({ searchParams }: { searchParams: Promise<{ page?: string; q?: string; status?: string; from?: string; to?: string; edit?: string; expense_notice?: string; expense_error?: string }> }) {
  const params = await searchParams;
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  const { workspaceId, permissions } = access;
  const canCreate = permissions.has("finance.create");
  const canRequest = permissions.has("expense.request");
  const canApprove = permissions.has("finance.approve");
  const canRead = permissions.has("finance.read");
  const page = Math.max(1, Math.min(5000, Number(params.page) || 1));
  const search = String(params.q ?? "").replace(/[^\p{L}\p{N} \-]/gu, "").trim().slice(0, 80);
  const statusFilter = ["draft", "submitted", "in_review", "approved", "rejected", "cancelled"].includes(String(params.status)) ? String(params.status) : "";
  const fromDate = /^\d{4}-\d{2}-\d{2}$/.test(String(params.from ?? "")) ? String(params.from) : "";
  const toDate = /^\d{4}-\d{2}-\d{2}$/.test(String(params.to ?? "")) ? String(params.to) : "";
  const [categoriesResult, projectsResult, vendorsResult, departmentsResult, expensesResult] = workspaceId
    ? await Promise.all([
      supabase.from("finance_categories").select("id,name,category_type").eq("workspace_id", workspaceId).eq("category_type", "expense").order("name").limit(500),
      supabase.from("projects").select("id,name,project_code").eq("workspace_id", workspaceId).order("name").limit(500),
      supabase.from("vendors").select("id,name").eq("workspace_id", workspaceId).order("name").limit(500),
      canCreate ? supabase.from("departments").select("id,name,code").eq("workspace_id", workspaceId).order("name").limit(500) : Promise.resolve({ data: [] }),
      (async () => {
        let query = supabase.from("expenses").select(EXPENSE_SELECT, { count: "exact" }).eq("workspace_id", workspaceId);
        if (statusFilter) query = query.eq("status", statusFilter);
        if (fromDate) query = query.gte("expense_date", fromDate);
        if (toDate) query = query.lte("expense_date", toDate);
        if (search) query = query.or(`expense_number.ilike.%${search}%,description.ilike.%${search}%`);
        return query.order("created_at", { ascending: false }).order("id", { ascending: false }).range((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
      })(),
    ])
    : [{ data: [] }, { data: [] }, { data: [] }, { data: [] }, { data: [], count: 0 }];
  const expenses = (expensesResult.data ?? []).slice(0, PAGE_SIZE);
  const hasNextPage = (expensesResult.data?.length ?? 0) > PAGE_SIZE;
  const canSeeRows = canRead || canCreate || canApprove || canRequest;
  const pageSubmitted = expenses.filter((expense) => expense.status === "submitted" || expense.status === "in_review").reduce((sum, expense) => sum + Number(expense.amount ?? 0), 0);
  const pageApproved = expenses.filter((expense) => expense.status === "approved").reduce((sum, expense) => sum + Number(expense.amount ?? 0), 0);
  const pageEdit = expenses.find((expense) => expense.id === params.edit && expense.status === "draft");
  const editExpense = params.edit && workspaceId
    ? pageEdit ?? (await supabase.from("expenses").select(EXPENSE_SELECT).eq("id", params.edit).eq("workspace_id", workspaceId).eq("status", "draft").maybeSingle()).data
    : null;
  const action = workspaceId && (canCreate || canRequest) ? saveExpense.bind(null, editExpense?.id ?? null) : undefined;
  const expenseNotice = ({ saved: "Expense draft saved.", submitted: "Expense sent to finance for review.", deleted: "Expense draft deleted.", approved: "Expense approved and recorded.", returned: "Expense returned for correction." } as Record<string, string>)[String(params.expense_notice ?? "")];
  const expenseError = ({ invalid: "Check the date, ETB amount, business purpose, and evidence reference.", access: "This expense is no longer available for your role.", reference: "Choose a department, project, category, or supplier from this workspace.", save: "The expense was not saved. Review the fields and try again.", submit: "The expense draft is saved, but it could not be submitted. Open the draft and retry." } as Record<string, string>)[String(params.expense_error ?? "")];

  return <main className="mx-auto max-w-7xl px-5 py-8 sm:px-6 lg:px-8 lg:py-10">
    <div className="flex flex-col justify-between gap-5 md:flex-row md:items-end"><div><p className="text-sm font-semibold tracking-[0.14em] text-[var(--betanor-blue)] uppercase">Finance · expenses</p><h1 className="mt-3 text-3xl font-semibold tracking-tight text-[var(--betanor-navy)]">Expense control</h1><p className="mt-3 max-w-2xl text-sm leading-6 text-[var(--betanor-muted)]">Save a draft first or submit it for finance review. Keep the ETB amount, business reason, supplier, allocation, and receipt reference together.</p></div><Link href="/workspace/finance" className="text-sm font-semibold text-[var(--betanor-blue)] hover:underline">← Finance overview</Link></div>
    {expenseNotice ? <p role="status" className="mt-5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{expenseNotice}</p> : null}{expenseError ? <p role="alert" className="mt-5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{expenseError}</p> : null}
    {!workspaceId || !canSeeRows ? <Card className="mt-8 p-6">Finance access is required.</Card> : <>
      <div className="mt-8 grid gap-4 sm:grid-cols-3"><Card className="p-5"><p className="text-xs font-semibold tracking-wide text-[var(--betanor-muted)] uppercase">Awaiting review · this page</p><p className="mt-2 text-2xl font-semibold text-[var(--betanor-navy)]">{formatEtb(pageSubmitted)}</p><p className="mt-1 text-xs text-[var(--betanor-muted)]">Current filtered page</p></Card><Card className="p-5"><p className="text-xs font-semibold tracking-wide text-[var(--betanor-muted)] uppercase">Approved · this page</p><p className="mt-2 text-2xl font-semibold text-[var(--betanor-navy)]">{formatEtb(pageApproved)}</p><p className="mt-1 text-xs text-[var(--betanor-muted)]">Current filtered page</p></Card><Card className="p-5"><p className="text-xs font-semibold tracking-wide text-[var(--betanor-muted)] uppercase">Currency</p><p className="mt-2 text-2xl font-semibold text-[var(--betanor-navy)]">ETB</p><p className="mt-1 text-xs text-[var(--betanor-muted)]">Tax fields follow recorded transaction policy</p></Card></div>
      {action ? <Card className="mt-8 p-5 sm:p-6"><h2 className="text-lg font-semibold text-[var(--betanor-navy)]">{editExpense ? "Update expense draft" : "Record an expense"}</h2><p className="mt-1 text-sm text-[var(--betanor-muted)]">Use the amount on the supplier document. Finance review is recorded separately from draft entry.</p><form action={action} className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3"><div><FieldLabel htmlFor="expense-date">Expense date</FieldLabel><Input id="expense-date" name="expenseDate" required type="date" defaultValue={editExpense?.expense_date ?? ""}/></div><div><FieldLabel htmlFor="expense-amount">Amount (ETB)</FieldLabel><Input id="expense-amount" name="amount" min="0.01" required step="0.01" type="number" defaultValue={editExpense ? Number(editExpense.amount).toFixed(2) : ""}/></div><div><FieldLabel htmlFor="expense-category">Cost category</FieldLabel><select id="expense-category" name="categoryId" defaultValue={editExpense?.category_id ?? ""} className="min-h-10 w-full rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm"><option value="">Category to be assigned</option>{categoriesResult.data?.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></div>{canCreate ? <div><FieldLabel htmlFor="expense-department">Department</FieldLabel><select id="expense-department" name="departmentId" defaultValue={editExpense?.department_id ?? ""} className="min-h-10 w-full rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm"><option value="">No department assigned</option>{departmentsResult.data?.map((department) => <option key={department.id} value={department.id}>{department.name} · {department.code}</option>)}</select></div> : null}<div><FieldLabel htmlFor="expense-project">Project allocation</FieldLabel><select id="expense-project" name="projectId" defaultValue={editExpense?.project_id ?? ""} className="min-h-10 w-full rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm"><option value="">No project allocation</option>{projectsResult.data?.map((project) => <option key={project.id} value={project.id}>{project.name} · {project.project_code}</option>)}</select></div><div><FieldLabel htmlFor="expense-vendor">Supplier / vendor</FieldLabel><select id="expense-vendor" name="vendorId" defaultValue={editExpense?.vendor_id ?? ""} className="min-h-10 w-full rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm"><option value="">No supplier selected</option>{vendorsResult.data?.map((vendor) => <option key={vendor.id} value={vendor.id}>{vendor.name}</option>)}</select></div><div className="md:col-span-2 xl:col-span-3"><FieldLabel htmlFor="expense-receipt">Receipt link or private document path</FieldLabel><Input id="expense-receipt" name="receiptPath" defaultValue={editExpense?.receipt_path ?? ""} placeholder="Optional evidence reference"/></div><div className="md:col-span-2 xl:col-span-3"><FieldLabel htmlFor="expense-description">Business purpose</FieldLabel><textarea id="expense-description" name="description" required rows={3} defaultValue={editExpense?.description ?? ""} className="w-full rounded-lg border border-[var(--betanor-border)] bg-white px-3 py-2 text-sm"/></div><div className="flex flex-wrap gap-2 md:col-span-2 xl:col-span-3"><Button name="expenseIntent" value="draft" type="submit">Save as draft</Button><Button name="expenseIntent" value="submit" type="submit" variant="outline">Submit for review</Button>{editExpense ? <Link href="/workspace/expenses" className="rounded-lg border border-[var(--betanor-border)] px-4 py-2 text-sm font-semibold">Cancel</Link> : null}</div></form></Card> : <Card className="mt-8 p-6">Your role can review these records but cannot submit expense requests.</Card>}
      {canCreate ? <Card className="mt-6 overflow-hidden"><div className="border-b border-[var(--betanor-border)] px-5 py-4"><h2 className="font-semibold text-[var(--betanor-navy)]">Supplier withholding register</h2><p className="mt-1 text-xs text-[var(--betanor-muted)]">Enter the taxable base, actual applied rate, and certificate details from the transaction evidence.</p></div>{expenses.filter((expense) => relationName(expense.vendors)).length ? <div className="divide-y divide-[var(--betanor-border)]">{expenses.filter((expense) => relationName(expense.vendors)).map((expense) => <div key={expense.id} className="flex flex-col justify-between gap-4 px-5 py-4 xl:flex-row xl:items-center"><div><p className="text-sm font-semibold text-[var(--betanor-navy)]">{relationName(expense.vendors)} · {expense.expense_number}</p><p className="mt-1 text-xs text-[var(--betanor-muted)]">Gross {formatEtb(expense.amount)} · Recorded withholding {formatEtb(expense.withholding_amount)}{expense.withholding_certificate_number ? ` · Certificate ${expense.withholding_certificate_number}` : " · Certificate not recorded"}</p></div><form action={saveSupplierWithholding.bind(null, expense.id)} className="grid flex-1 gap-2 sm:grid-cols-2 xl:max-w-3xl xl:grid-cols-5"><Input aria-label="Supplier withholding base ETB" name="withholdingBase" min="0" max={expense.amount} step="0.01" type="number" defaultValue={expense.withholding_base_amount || ""} placeholder="Taxable base ETB"/><Input aria-label="Supplier withholding rate percent" name="withholdingRate" min="0" max="100" step="0.0001" type="number" defaultValue={expense.withholding_rate || ""} placeholder="Applied rate %"/><Input aria-label="Supplier withholding certificate number" name="withholdingCertificate" defaultValue={expense.withholding_certificate_number ?? ""} placeholder="Certificate no."/><Input aria-label="Supplier withholding certificate date" name="withholdingCertificateDate" type="date" defaultValue={expense.withholding_certificate_date ?? ""}/><Button size="sm" type="submit">Save evidence</Button></form></div>)}</div> : <p className="px-5 py-5 text-sm text-[var(--betanor-muted)]">Supplier withholding records appear here when a vendor is selected on an expense.</p>}</Card> : null}
      <Card className="mt-8 overflow-hidden"><div className="border-b border-[var(--betanor-border)] px-5 py-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-semibold text-[var(--betanor-navy)]">Expense register</h2><p className="mt-1 text-xs text-[var(--betanor-muted)]">{expensesResult.count ?? expenses.length} records match these filters.</p></div><Badge tone="info">ETB</Badge></div><form method="get" className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-6"><Input aria-label="Search expenses" name="q" defaultValue={search} placeholder="Expense no. or purpose"/><select aria-label="Filter expense status" name="status" defaultValue={statusFilter} className="min-h-10 rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm"><option value="">All statuses</option>{["draft","submitted","in_review","approved","rejected","cancelled"].map((status) => <option key={status} value={status}>{titleCase(status)}</option>)}</select><Input aria-label="Expenses from date" name="from" type="date" defaultValue={fromDate}/><Input aria-label="Expenses to date" name="to" type="date" defaultValue={toDate}/><Button type="submit" variant="outline">Apply filters</Button><Link href="/workspace/expenses" className="rounded-lg border border-[var(--betanor-border)] px-3 py-2 text-center text-sm font-semibold">Clear</Link></form></div>
        {expenses.length ? <div className="divide-y divide-[var(--betanor-border)]">{expenses.map((expense) => { const latest = expense.expense_approvals?.[expense.expense_approvals.length - 1]; const employee = Array.isArray(expense.employees) ? expense.employees[0] : expense.employees; const vendor = relationName(expense.vendors); const project = relationName(expense.projects); const category = relationName(expense.finance_categories); return <details key={expense.id} className="group px-5 py-5"><summary className="flex cursor-pointer list-none flex-col gap-4 lg:flex-row lg:items-center lg:justify-between"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><p className="text-sm font-semibold text-[var(--betanor-navy)]">{expense.description || "Expense request"}</p><Badge tone={financeTone(expense.status)}>{titleCase(expense.status)}</Badge></div><p className="mt-1 text-xs text-[var(--betanor-muted)]">{expense.expense_number} · {expense.expense_date} · {employee ? `${employee.first_name} ${employee.last_name}` : "Finance staff"}</p><p className="mt-2 text-xs text-[var(--betanor-muted)]">{category || "Uncategorised"}{project ? ` · ${project}` : ""}{vendor ? ` · ${vendor}` : ""}{expense.receipt_path ? " · Evidence linked" : " · Evidence pending"}</p></div><div className="flex flex-wrap items-center gap-2"><span className="mr-2 text-lg font-semibold text-[var(--betanor-navy)]">{formatEtb(expense.amount)}</span><span className="rounded-md border px-3 py-2 text-xs font-semibold text-[var(--betanor-blue)]">View details</span>{expense.status === "draft" && canCreate ? <Link href={`/workspace/expenses?edit=${expense.id}`} className="rounded-md border px-3 py-2 text-xs font-semibold text-[var(--betanor-blue)]">Update</Link> : null}{expense.status === "draft" && (canCreate || canRequest) ? <ConfirmActionButton action={deleteExpense.bind(null, expense.id)} confirmation="Permanently delete this expense draft? This cannot be undone." className="rounded-md border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700">Delete</ConfirmActionButton> : null}{canApprove && (expense.status === "submitted" || expense.status === "in_review") ? <><form action={decideExpense.bind(null, expense.id, "approved")}><Button size="sm" type="submit">Approve</Button></form><form action={decideExpense.bind(null, expense.id, "rejected")}><Button size="sm" type="submit" variant="outline">Return</Button></form></> : null}</div></summary><div className="mt-4 grid gap-3 border-t pt-4 text-xs text-[var(--betanor-muted)] sm:grid-cols-2"><p>Business purpose: {expense.description || "—"}</p><p>Supplier: {vendor || "—"}</p><p>Project: {project || "—"}</p><p>Receipt or evidence: {expense.receipt_path || "Not linked"}</p><p>Withholding base: {formatEtb(expense.withholding_base_amount)}</p><p>Withholding rate: {Number(expense.withholding_rate)}%</p><p>Withholding amount: {formatEtb(expense.withholding_amount)}</p><p>Certificate: {expense.withholding_certificate_number || "Not recorded"}{expense.withholding_certificate_date ? ` · ${expense.withholding_certificate_date}` : ""}</p>{latest?.note ? <p className="sm:col-span-2">Latest review: {latest.note}</p> : null}</div></details>; })}</div> : <p className="px-5 py-10 text-sm text-[var(--betanor-muted)]">No expense requests match these filters.</p>}
        <PageControls page={page} hasPrevious={page > 1} hasNext={hasNextPage} hrefForPage={(next) => { const query = new URLSearchParams(); if (search) query.set("q", search); if (statusFilter) query.set("status", statusFilter); if (fromDate) query.set("from", fromDate); if (toDate) query.set("to", toDate); query.set("page", String(next)); return `/workspace/expenses?${query.toString()}`; }} label="Expense page"/>
      </Card>
    </>}
  </main>;
}
