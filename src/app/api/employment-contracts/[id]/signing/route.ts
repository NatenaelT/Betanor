import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";

import { deliverPortalEmail } from "@/lib/emails/server";
import type { EmailPdfAttachment } from "@/lib/emails/letter-attachments";
import { generateEmploymentAgreementPdf, type EmploymentAgreement, type EmploymentExecutionRecord, type EmploymentPerson } from "@/lib/employment/contracts";
import { signingTokenHash } from "@/lib/employment/signing-link";
import { employmentContext, getEmploymentAgreement, parseJsonObject } from "@/lib/employment/server";

export const dynamic = "force-dynamic";
const bucket = "betanor-employment-contracts";

function fail(message: string, status = 400) { return NextResponse.json({ error: message }, { status, headers: { "Cache-Control": "private, no-store" } }); }
function html(value: string) { return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;"); }

async function sendAgreementEmail(input: {
  supabase: Awaited<ReturnType<typeof import("@/lib/supabase/server").createClient>>;
  workspaceId: string;
  profileId: string;
  recipient: string;
  employeeId: string;
  subject: string;
  bodyText: string;
  bodyHtml: string;
  deliveryText: string;
  deliveryHtml: string;
  attachment: EmailPdfAttachment;
}) {
  const [{ data: auth }, { data: profile }, { data: mailbox }] = await Promise.all([
    input.supabase.auth.getUser(),
    input.supabase.from("profiles").select("full_name,email_address").eq("id", input.profileId).maybeSingle(),
    input.supabase.from("email_mailboxes").select("id,email_address,status").eq("profile_id", input.profileId).eq("workspace_id", input.workspaceId).maybeSingle(),
  ]);
  const senderEmail = auth.user?.email?.trim().toLowerCase();
  if (!senderEmail) throw new Error("Add a work email address to your staff account before emailing this agreement.");
  const mailboxId = mailbox?.status === "CONNECTED" && mailbox.email_address.toLowerCase() === senderEmail ? mailbox.id : null;
  const { data: message, error: insertError } = await input.supabase.from("email_messages").insert({
    workspace_id: input.workspaceId,
    mailbox_id: mailboxId,
    sender_profile_id: input.profileId,
    sender_email: senderEmail,
    sender_name: profile?.full_name?.trim() || senderEmail,
    to_addresses: [input.recipient],
    cc_addresses: [],
    bcc_addresses: [],
    participant_profile_ids: [input.profileId],
    subject: input.subject,
    body_text: input.bodyText,
    body_html: input.bodyHtml,
    status: "DRAFT",
    mail_folder: "DRAFTS",
  }).select("id").single();
  if (insertError || !message) throw new Error("The agreement email could not be added to the mail register.");
  const { error: linkError } = await input.supabase.from("email_message_links").insert({
    workspace_id: input.workspaceId,
    email_message_id: message.id,
    module: "employees",
    record_id: input.employeeId,
    record_label: "Employment agreement",
    created_by: input.profileId,
  });
  if (linkError) {
    await input.supabase.from("email_messages").update({ delivery_error: "The message could not be linked to its employee record." }).eq("id", message.id);
    throw new Error("The agreement email could not be linked to the employee record.");
  }
  try {
    const sent = await deliverPortalEmail({
      supabase: input.supabase,
      workspaceId: input.workspaceId,
      profileId: input.profileId,
      to: [input.recipient],
      cc: [],
      subject: input.subject,
      body: input.deliveryText,
      bodyHtml: input.deliveryHtml,
      attachments: [input.attachment],
      replyTo: senderEmail,
    });
    if (!sent.configured) throw new Error("Connect your registered staff mailbox in Noren before sending this agreement.");
    await input.supabase.from("email_messages").update({ status: "SENT", mail_folder: "SENT", provider_message_id: sent.messageId, sent_at: new Date().toISOString(), delivery_error: null }).eq("id", message.id);
    return message.id as string;
  } catch (caught) {
    await input.supabase.from("email_messages").update({ status: "DRAFT", mail_folder: "DRAFTS", delivery_error: caught instanceof Error ? caught.message.slice(0, 500) : "Email delivery failed." }).eq("id", message.id);
    throw caught;
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, access } = await employmentContext();
  if (!access.workspaceId || !access.userId || !access.hasStaffRole) return fail("Staff employment access is required.", 401);
  const body = parseJsonObject(await request.json().catch(() => ({})));
  const action = typeof body.action === "string" ? body.action : "";

  if (action === "invite") {
    if (!access.permissions.has("employment.contract.publish") || !access.permissions.has("email.send")) return fail("Agreement publish and staff email permissions are required.", 403);
    const { data: detail, error: detailError } = await getEmploymentAgreement(supabase, id);
    if (detailError || !detail?.agreement || !detail.employee) return fail(detailError?.message || "Agreement not found.", 404);
    const agreement = detail.agreement as unknown as EmploymentAgreement;
    const employee = detail.employee as unknown as EmploymentPerson;
    if (agreement.workflow_status !== "published") return fail("Publish the approved agreement before sending it for employee acceptance.", 422);
    const { data: compensationRows } = await supabase.rpc("get_employment_compensation", { p_employee_ids: [employee.id] });
    const compensation = Array.isArray(compensationRows) ? (compensationRows as Record<string, unknown>[]).find((row) => row.contract_id === agreement.id) : null;
    if (!compensation) return fail("Compensation access is required to share the complete employment agreement. Ask HR to send it.", 403);
    agreement.salary_amount = compensation.salary_amount as number | string | null;
    agreement.currency_code = String(compensation.currency_code || agreement.currency_code);
    const recipient = employee.work_email?.trim().toLowerCase();
    if (!recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) return fail("Add a valid employee work email before sharing this agreement.", 422);
    const signerResult = agreement.signatory_employee_id
      ? await supabase.from("employees").select("id,employee_number,first_name,last_name,work_email,hire_date,employment_status,positions(title)").eq("id", agreement.signatory_employee_id).maybeSingle()
      : { data: null };
    const signatory = signerResult.data ? {
      ...signerResult.data,
      position_title: Array.isArray(signerResult.data.positions) ? signerResult.data.positions[0]?.title : (signerResult.data.positions as { title?: string } | null)?.title,
    } as unknown as EmploymentPerson : null;
    const workspace = {
      id: access.workspaceId,
      name: access.workspace?.name || "Betanor",
      legal_name: access.workspace?.legal_name ?? null,
      registered_address: access.workspace?.registered_address ?? null,
      tin: access.workspace?.tin ?? null,
      vat_registration_number: access.workspace?.vat_registration_number ?? null,
      timezone: access.workspace?.timezone || "Africa/Addis_Ababa",
    };
    let pdf: Buffer;
    try { pdf = generateEmploymentAgreementPdf(agreement, employee, workspace, signatory); }
    catch (caught) { return fail(caught instanceof Error ? caught.message : "The branded agreement PDF could not be generated.", 500); }
    const draftPdfHash = createHash("sha256").update(pdf).digest("hex");
    const token = randomBytes(32).toString("base64url");
    const { data: signingRequest, error: createError } = await supabase.rpc("create_employment_contract_signing_request", {
      p_contract_id: id,
      p_token_hash: signingTokenHash(token),
      p_agreement_snapshot: agreement,
      p_employee_snapshot: employee,
      p_signatory_snapshot: signatory,
      p_workspace_snapshot: workspace,
      p_draft_pdf_hash: draftPdfHash,
    });
    if (createError || !signingRequest?.id) return fail(createError?.message || "The employee signing request could not be prepared.", createError?.code === "42501" ? 403 : 400);

    const employeeName = `${employee.first_name} ${employee.last_name}`.trim();
    const signingUrl = new URL("/employment/sign", request.url);
    signingUrl.hash = token;
    const safeName = html(employeeName || "Employee");
    const safeReference = html(agreement.contract_number);
    const bodyText = `Dear ${employeeName || "Employee"},\n\nPlease review the attached Betanor employment agreement (${agreement.contract_number}) and use the private link below to accept it. The acceptance window expires in seven days. You do not need to create a username or password.\n\n${signingUrl.toString()}\n\nAfter Betanor completes its signature or approval, reopen this same link to download the finalized PDF. The download remains available for 30 days after company execution. The link is limited to this agreement.\n\nIf you have questions, contact Betanor HR.`;
    const bodyHtml = `<p>Dear ${safeName},</p><p>Please review the attached Betanor employment agreement <strong>${safeReference}</strong>. Open the private review page to read the branded PDF and accept electronically. No username or password is required.</p><p><a href="${html(signingUrl.toString())}" style="display:inline-block;background:#0b264f;color:#fff;text-decoration:none;padding:12px 18px;border-radius:8px;font-weight:600">Review and sign agreement</a></p><p>The acceptance window expires in seven days. After Betanor completes its signature or approval, reopen this same link to download the finalized PDF for 30 days. This link is limited to this agreement.</p>`;
    try {
      const emailMessageId = await sendAgreementEmail({
        supabase, workspaceId: access.workspaceId, profileId: access.userId, recipient, employeeId: employee.id,
        subject: `Review and sign your employment agreement · ${agreement.contract_number}`,
        // The durable mail register deliberately omits the bearer link.
        bodyText: `A secure, single-use agreement link was sent to ${recipient}. The bearer link is not retained in the Betanor mail register.`,
        bodyHtml: `<p>A secure, single-use agreement link was sent to ${html(recipient)}. The bearer link is not retained in the Betanor mail register.</p>`,
        deliveryText: bodyText,
        deliveryHtml: bodyHtml,
        attachment: { filename: `${agreement.contract_number.replace(/[^A-Za-z0-9._-]/g, "_")}.pdf`, content: pdf, contentType: "application/pdf" },
      });
      const { error: sentError } = await supabase.rpc("finish_employment_contract_signing_invitation", { p_request_id: signingRequest.id, p_sent: true, p_email_message_id: emailMessageId });
      if (sentError) return NextResponse.json({ warning: "The email server accepted the message, but the signing status could not be confirmed. Check the agreement before sending another link." }, { status: 202 });
      return NextResponse.json({ signingRequest: { ...signingRequest, status: "pending" }, message: `Agreement sent to ${recipient}. Acceptance is available for seven days; after Betanor completes execution, the same private link provides the signed PDF for 30 days.` });
    } catch (caught) {
      await supabase.rpc("finish_employment_contract_signing_invitation", { p_request_id: signingRequest.id, p_sent: false, p_email_message_id: null });
      const message = caught instanceof Error ? caught.message : "The agreement could not be emailed.";
      return fail(message, message.includes("Connect your registered") ? 503 : 502);
    }
  }

  if (action === "execute") {
    const companyAction = body.companyAction === "approve" ? "approve" : body.companyAction === "sign" ? "sign" : "";
    if (!companyAction || typeof body.name !== "string" || body.consent !== true) return fail("Choose sign or approve, enter your Betanor profile name, and confirm the execution.", 422);
    const { data: prepared, error: prepareError } = await supabase.rpc("prepare_employment_contract_company_execution", {
      p_contract_id: id, p_action: companyAction, p_typed_name: body.name.slice(0, 160), p_consent: true,
    });
    if (prepareError || !prepared) return fail(prepareError?.message || "Company execution could not be prepared.", prepareError?.code === "42501" ? 403 : 422);
    const snapshot = prepared as Record<string, unknown>;
    const agreement = snapshot.agreement as unknown as EmploymentAgreement;
    const employee = snapshot.employee as unknown as EmploymentPerson;
    const workspace = snapshot.workspace as Parameters<typeof generateEmploymentAgreementPdf>[2];
    const execution: EmploymentExecutionRecord = {
      employeeName: String(snapshot.employee_typed_name || snapshot.employee_name),
      employeeEmail: String(snapshot.employee_email),
      employeeSignedAt: String(snapshot.employee_signed_at),
      employeeDocumentHash: String(snapshot.draft_pdf_hash),
      companyAction: companyAction,
      companySignerName: String(snapshot.company_signer_name),
      companySignerTitle: String(snapshot.company_signer_title),
      companySignedAt: String(snapshot.company_signed_at),
    };
    const finalPath = String(snapshot.final_pdf_path);
    let finalPdf: Buffer;
    const { data: storedPdf } = await supabase.storage.from(bucket).download(finalPath);
    if (storedPdf) {
      finalPdf = Buffer.from(await storedPdf.arrayBuffer());
    } else {
      try {
        finalPdf = generateEmploymentAgreementPdf(agreement, employee, workspace, null, execution);
      } catch (caught) {
        return fail(caught instanceof Error ? caught.message : "The final branded agreement PDF could not be generated.", 500);
      }
      const { error: uploadError } = await supabase.storage.from(bucket).upload(finalPath, finalPdf, { contentType: "application/pdf", upsert: false });
      if (uploadError) {
        const { data: retryPdf } = await supabase.storage.from(bucket).download(finalPath);
        if (!retryPdf) return fail("The final agreement PDF could not be safely stored. Retry this execution action.", 500);
        finalPdf = Buffer.from(await retryPdf.arrayBuffer());
      }
    }
    const finalPdfHash = createHash("sha256").update(finalPdf).digest("hex");
    const downloadExpiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    const downloadName = `${agreement.contract_number.replace(/[^A-Za-z0-9._-]/g, "_")}.pdf`;
    const { data: publicDownload, error: publicDownloadError } = await supabase.storage
      .from(bucket)
      .createSignedUrl(finalPath, Math.floor((downloadExpiresAt.getTime() - Date.now()) / 1000), { download: downloadName });
    if (publicDownloadError || !publicDownload?.signedUrl) {
      return fail("The signed agreement was saved, but its secure employee download could not be prepared. Retry the company execution step.", 502);
    }
    const { data: completed, error: completeError } = await supabase.rpc("complete_employment_contract_company_execution", {
      p_contract_id: id, p_request_id: String(snapshot.id), p_final_pdf_hash: finalPdfHash,
      p_final_pdf_download_url: publicDownload.signedUrl,
      p_download_url_expires_at: downloadExpiresAt.toISOString(),
    });
    if (completeError || !completed) return fail(completeError?.message || "The signed agreement could not be finalized.", completeError?.code === "42501" ? 403 : 400);
    return NextResponse.json({ ...completed, message: "The agreement is finalized. Its signed PDF is available through the employee-specific email link for 30 days and through the employee portal when access is active." });
  }

  return fail("Choose an agreement signing action.", 422);
}
