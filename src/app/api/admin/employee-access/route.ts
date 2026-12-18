import { NextResponse } from "next/server";

import { createClient } from "@/lib/supabase/server";
import { readFunctionError } from "@/lib/supabase/function-error";
import { employmentContractPayload } from "@/lib/employment/contracts";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const supabase = await createClient();
  const body = await request.json().catch(() => ({}));
  const { data, error } = await supabase.functions.invoke("admin-user-management", {
    body: { ...body, action: body.action || "provision_employee" },
  });
  if (error) {
    const result = await readFunctionError(error);
    const status = /not authorized|permission|authentication|session/i.test(result.message) ? 403 : result.status;
    return NextResponse.json({ error: result.message }, { status });
  }
  if (body.action === "provision_employee" && body.employee?.generateAgreement === true) {
    const employeeId = typeof data?.employeeAccess?.employeeId === "string" ? data.employeeAccess.employeeId : "";
    const employee = body.employee as Record<string, unknown>;
    const payload = employmentContractPayload({
      title: employee.contractTitle || "Employment contract",
      starts_on: employee.hireDate,
      salary_amount: employee.salary == null ? "" : String(employee.salary),
      employment_type: employee.employmentType || "full_time",
      duration_type: employee.employmentType === "fixed_term" ? "fixed_term" : "permanent",
      compensation_model: "fixed_monthly",
      weekly_hours: 40,
    });
    const { error: contractError } = employeeId
      ? await supabase.rpc("create_employment_contract_draft", { p_employee_id: employeeId, p_payload: payload })
      : { error: new Error("The employee profile was created but could not be linked for agreement generation.") };
    if (contractError) {
      return NextResponse.json({ ...data, warning: `System access was created, but the agreement draft was not: ${contractError.message}. Create it from Employment agreements.` }, { status: 201 });
    }
  }
  return NextResponse.json(data, { status: body.action === "provision_employee" ? 201 : 200 });
}
