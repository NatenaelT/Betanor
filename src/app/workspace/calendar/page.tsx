import { redirect } from "next/navigation";

import { WorkspaceCalendar, type WorkspaceCalendarEvent } from "@/components/calendar/workspace-calendar";
import { createClient } from "@/lib/supabase/server";
import { relationArray } from "@/lib/supabase/relations";
import { resolveWorkspace } from "@/lib/workspace-context";

export const dynamic = "force-dynamic";

function dateInTimezone(value: string | null | undefined, timezone: string) {
  if (!value) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(value));
  const fields = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return String(fields.year) + "-" + String(fields.month) + "-" + String(fields.day);
}

function localMidnightUtc(year: number, monthIndex: number, timezone: string) {
  const target = Date.UTC(year, monthIndex, 1);
  let guess = target;
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
    hourCycle: "h23",
  });
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const fields = Object.fromEntries(formatter.formatToParts(new Date(guess)).map((part) => [part.type, part.value]));
    const represented = Date.UTC(Number(fields.year), Number(fields.month) - 1, Number(fields.day), Number(fields.hour), Number(fields.minute), Number(fields.second));
    guess += target - represented;
  }
  return new Date(guess);
}

function formatDate(value: string | null | undefined, timezone: string) {
  if (!value) return null;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(value + "T12:00:00Z") : new Date(value);
  return new Intl.DateTimeFormat("en", { day: "numeric", month: "short", year: "numeric", timeZone: timezone }).format(date);
}

function dateOrFilter(columns: string[], start: string, end: string) {
  return columns.map((column) => "and(" + column + ".gte." + start + "," + column + ".lt." + end + ")").join(",");
}

export default async function WorkspaceCalendarPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const [supabase, params] = await Promise.all([createClient(), searchParams]);
  const access = await resolveWorkspace(supabase);
  if (!access.userId || !access.hasStaffRole || !access.isActive) redirect("/portal");

  const timezone = access.workspace?.timezone || "Africa/Addis_Ababa";
  const currentMonth = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit" }).format(new Date()).slice(0, 7);
  const requestedMonth = typeof params.month === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(params.month) ? params.month : currentMonth;
  const [year, monthNumber] = requestedMonth.split("-").map(Number);
  const monthIndex = monthNumber - 1;
  const startDate = requestedMonth + "-01";
  const nextMonthStartDate = new Date(Date.UTC(year, monthNumber, 1)).toISOString().slice(0, 10);
  const lastDate = new Date(Date.UTC(year, monthNumber, 0)).toISOString().slice(0, 10);
  const startIso = localMidnightUtc(year, monthIndex, timezone).toISOString();
  const endIso = localMidnightUtc(year, monthIndex + 1, timezone).toISOString();

  const taskAccess = access.hasStaffRole;
  const projectAccess = ["project.manage", "finance.read", "finance.create"].some((permission) => access.permissions.has(permission));
  const milestoneAccess = access.permissions.has("project.manage");
  const tenderAccess = ["tender.read", "tender.view_all", "tender.create", "tender.submit", "tender.manage_guarantees"].some((permission) => access.permissions.has(permission));
  const supportAccess = ["support.read", "support.view_all", "support.respond", "support.manage_schedule"].some((permission) => access.permissions.has(permission));
  const leaveAccess = access.permissions.has("leave.request") || access.permissions.has("leave.approve");
  const financeAccess = ["finance.read", "finance.create", "finance.approve"].some((permission) => access.permissions.has(permission));
  const recruitmentAccess = access.permissions.has("recruitment.manage");
  const crmAccess = access.permissions.has("crm.read") || access.permissions.has("crm.write");
  const contractAccess = ["contract.create", "contract.approve"].some((permission) => access.permissions.has(permission));
  const hasWorkspace = Boolean(access.workspaceId);
  const taskFilter = dateOrFilter(["starts_on", "due_on"], startDate, nextMonthStartDate);
  const projectFilter = dateOrFilter(["starts_on", "ends_on"], startDate, nextMonthStartDate);
  const tenderFilter = dateOrFilter(["submission_deadline", "clarification_deadline", "pre_bid_meeting_at", "opening_date"], startIso, endIso);
  const supportTicketDateFilter = dateOrFilter(["first_response_due_at", "resolution_due_at"], startIso, endIso);

  const [
    taskRows,
    projectRows,
    milestoneRows,
    tenderRows,
    guaranteeRows,
    supportRows,
    supportSessionRows,
    recurringSupportRows,
    supportTicketRows,
    leaveRows,
    interviewRows,
    openingRows,
    leadActivityRows,
    contractRows,
    invoiceRows,
  ] = await Promise.all([
    taskAccess && hasWorkspace
      ? supabase.from("tasks").select("id,title,status,priority,starts_on,due_on,projects(name,project_code)").eq("workspace_id", access.workspaceId!).or(taskFilter).order("due_on", { ascending: true }).limit(500)
      : Promise.resolve({ data: [] }),
    projectAccess && hasWorkspace
      ? supabase.from("projects").select("id,name,project_code,status,starts_on,ends_on,archived_at").eq("workspace_id", access.workspaceId!).is("archived_at", null).or(projectFilter).limit(300)
      : Promise.resolve({ data: [] }),
    milestoneAccess && hasWorkspace
      ? supabase.from("milestones").select("id,title,due_on,status,project_id,projects!inner(workspace_id,name,project_code)").gte("due_on", startDate).lt("due_on", nextMonthStartDate).limit(300)
      : Promise.resolve({ data: [] }),
    tenderAccess && hasWorkspace
      ? supabase.from("tenders").select("id,title,reference_number,procuring_organization,status,decision_status,archived_at,submission_deadline,clarification_deadline,pre_bid_meeting_at,opening_date").eq("workspace_id", access.workspaceId!).is("archived_at", null).or(tenderFilter).limit(500)
      : Promise.resolve({ data: [] }),
    tenderAccess
      ? supabase.from("tender_guarantees").select("id,tender_id,reference_number,guarantee_type,expiry_date,status,tenders!inner(id,title,workspace_id,archived_at)").gte("expiry_date", startDate).lt("expiry_date", nextMonthStartDate).limit(300)
      : Promise.resolve({ data: [] }),
    supportAccess && hasWorkspace
      ? supabase.from("support_schedule_entries").select("id,title,weekday,starts_at,ends_at,scheduled_for,location,entry_type,assigned_employee_id").eq("workspace_id", access.workspaceId!).gte("scheduled_for", startIso).lt("scheduled_for", endIso).order("scheduled_for").limit(300)
      : Promise.resolve({ data: [] }),
    supportAccess && hasWorkspace
      ? supabase.from("support_sessions").select("id,ticket_id,session_type,starts_at,ends_at,status,support_tickets!inner(workspace_id,ticket_number,title)").gte("starts_at", startIso).lt("starts_at", endIso).order("starts_at").limit(300)
      : Promise.resolve({ data: [] }),
    supportAccess && hasWorkspace
      ? supabase.from("support_schedule_entries").select("id,title,weekday,starts_at,ends_at,location,entry_type,assigned_employee_id").eq("workspace_id", access.workspaceId!).is("scheduled_for", null).not("weekday", "is", null).limit(200)
      : Promise.resolve({ data: [] }),
    supportAccess && hasWorkspace
      ? supabase.from("support_tickets").select("id,ticket_number,title,status,first_response_due_at,resolution_due_at").eq("workspace_id", access.workspaceId!).not("status", "in", "(Resolved,Closed,Cancelled)").or(supportTicketDateFilter).limit(300)
      : Promise.resolve({ data: [] }),
    leaveAccess
      ? supabase.from("leave_requests").select("id,starts_on,ends_on,status,employees!leave_requests_employee_id_fkey(first_name,last_name,employee_number)").eq("status", "approved").lte("starts_on", lastDate).gte("ends_on", startDate).limit(300)
      : Promise.resolve({ data: [] }),
    recruitmentAccess && hasWorkspace
      ? supabase.from("job_applications").select("id,stage,interview_at,interview_location,job_openings!inner(workspace_id,title)").gte("interview_at", startIso).lt("interview_at", endIso).limit(300)
      : Promise.resolve({ data: [] }),
    recruitmentAccess && hasWorkspace
      ? supabase.from("job_openings").select("id,title,closes_on,status").eq("workspace_id", access.workspaceId!).gte("closes_on", startDate).lt("closes_on", nextMonthStartDate).limit(200)
      : Promise.resolve({ data: [] }),
    crmAccess
      ? supabase.from("lead_activities").select("id,lead_id,activity_type,body,due_at,completed_at,leads!inner(title,workspace_id)").gte("due_at", startIso).lt("due_at", endIso).is("completed_at", null).limit(300)
      : Promise.resolve({ data: [] }),
    contractAccess && hasWorkspace
      ? supabase.from("contracts").select("id,title,contract_number,status,ends_on,archived_at").eq("workspace_id", access.workspaceId!).is("archived_at", null).gte("ends_on", startDate).lt("ends_on", nextMonthStartDate).limit(300)
      : Promise.resolve({ data: [] }),
    financeAccess && hasWorkspace
      ? supabase.from("invoices").select("id,invoice_number,status,due_on,workspace_id").eq("workspace_id", access.workspaceId!).gte("due_on", startDate).lt("due_on", nextMonthStartDate).limit(300)
      : Promise.resolve({ data: [] }),
  ]);

  const events: WorkspaceCalendarEvent[] = [];
  const add = (event: Omit<WorkspaceCalendarEvent, "startDay" | "endDay"> & { date: string | null; endDate?: string | null }) => {
    const startDay = dateInTimezone(event.date, timezone);
    if (!startDay) return;
    events.push({ ...event, startDay, endDay: dateInTimezone(event.endDate, timezone) });
  };
  const addTimestamp = (event: Omit<WorkspaceCalendarEvent, "startDay" | "endDay" | "startsAt"> & { date: string | null }) => {
    const startDay = dateInTimezone(event.date, timezone);
    if (!startDay) return;
    events.push({ ...event, startDay, startsAt: event.date });
  };

  for (const task of taskRows.data ?? []) {
    const project = relationArray(task.projects)[0] as { name?: string; project_code?: string } | undefined;
    const title = project?.name ? project.name + " · " + task.title : task.title;
    add({ id: "task-start-" + task.id, title, kind: "task", label: "Task start", href: "/workspace/tasks/" + task.id, date: task.starts_on, status: task.status });
    add({ id: "task-due-" + task.id, title, kind: "task", label: "Task deadline", href: "/workspace/tasks/" + task.id, date: task.due_on, status: task.status });
  }
  for (const project of projectRows.data ?? []) {
    add({ id: "project-start-" + project.id, title: project.project_code ? project.project_code + " · " + project.name : project.name, kind: "project", label: "Project starts", href: "/workspace/projects/" + project.id, date: project.starts_on, status: project.status });
    add({ id: "project-end-" + project.id, title: project.project_code ? project.project_code + " · " + project.name : project.name, kind: "project", label: "Project target end", href: "/workspace/projects/" + project.id, date: project.ends_on, status: project.status });
  }
  for (const milestone of milestoneRows.data ?? []) {
    const project = relationArray(milestone.projects)[0] as { name?: string; project_code?: string } | undefined;
    add({ id: "milestone-" + milestone.id, title: (project?.project_code ? project.project_code + " · " : "") + milestone.title, kind: "milestone", label: "Project milestone", href: "/workspace/projects/" + milestone.project_id, date: milestone.due_on, status: milestone.status });
  }
  for (const tender of tenderRows.data ?? []) {
    if (tender.decision_status === "NO_GO" || ["CANCELLED", "EXPIRED", "SUBMITTED", "AWARDED", "LOST"].includes(String(tender.status).toUpperCase())) continue;
    const labelTitle = (tender.reference_number ? tender.reference_number + " · " : "") + tender.title;
    const base = { id: "", title: labelTitle, kind: "tender" as const, href: "/workspace/tenders/" + tender.id, status: tender.status };
    addTimestamp({ ...base, id: "tender-submission-" + tender.id, label: "Submission deadline", date: tender.submission_deadline });
    addTimestamp({ ...base, id: "tender-clarification-" + tender.id, label: "Clarification deadline", date: tender.clarification_deadline });
    addTimestamp({ ...base, id: "tender-prebid-" + tender.id, label: "Pre-bid meeting", date: tender.pre_bid_meeting_at });
    addTimestamp({ ...base, id: "tender-opening-" + tender.id, label: "Tender opening", date: tender.opening_date });
  }
  for (const guarantee of guaranteeRows.data ?? []) {
    const tender = relationArray(guarantee.tenders)[0] as { id?: string; title?: string; workspace_id?: string; archived_at?: string | null } | undefined;
    if (!tender?.id || tender.workspace_id !== access.workspaceId || tender.archived_at) continue;
    add({ id: "guarantee-expiry-" + guarantee.id, title: (guarantee.reference_number ? guarantee.reference_number + " · " : "") + (tender.title || "Tender guarantee"), kind: "tender", label: String(guarantee.guarantee_type).replaceAll("_", " ") + " expiry", href: "/workspace/tenders/" + tender.id, date: guarantee.expiry_date, status: guarantee.status });
  }
  for (const session of supportRows.data ?? []) {
    addTimestamp({ id: "support-schedule-" + session.id, title: session.title, kind: "support", label: session.entry_type === "onsite" ? "On-site visit" : "Support session", href: "/workspace/support/visits", date: session.scheduled_for });
  }
  for (const session of supportSessionRows.data ?? []) {
    const ticket = relationArray(session.support_tickets)[0] as { workspace_id?: string; ticket_number?: string; title?: string } | undefined;
    if (!ticket || ticket.workspace_id !== access.workspaceId) continue;
    addTimestamp({ id: "support-session-" + session.id, title: (ticket.ticket_number ? ticket.ticket_number + " · " : "") + (ticket.title || "Support appointment"), kind: "support", label: String(session.session_type).replaceAll("_", " ") + " session", href: "/workspace/support/sessions", date: session.starts_at, status: session.status });
  }
  for (const entry of recurringSupportRows.data ?? []) {
    const weekday = Number(entry.weekday);
    for (let day = 1; day <= new Date(Date.UTC(year, monthNumber, 0)).getUTCDate(); day += 1) {
      const date = new Date(Date.UTC(year, monthIndex, day));
      if (date.getUTCDay() !== weekday) continue;
      const dateValue = date.toISOString().slice(0, 10);
      add({ id: "support-recurring-" + entry.id + "-" + dateValue, title: entry.title, kind: "support", label: entry.entry_type === "onsite" ? "Recurring on-site support" : "Recurring support", href: "/workspace/support/visits", date: dateValue, localTime: entry.starts_at ? String(entry.starts_at).slice(0, 5) : null, details: entry.location });
    }
  }
  for (const ticket of supportTicketRows.data ?? []) {
    addTimestamp({ id: "support-first-response-" + ticket.id, title: ticket.ticket_number + " · " + ticket.title, kind: "support", label: "First response target", href: "/workspace/support/tickets/" + ticket.id, date: ticket.first_response_due_at, status: ticket.status });
    addTimestamp({ id: "support-resolution-" + ticket.id, title: ticket.ticket_number + " · " + ticket.title, kind: "support", label: "Resolution target", href: "/workspace/support/tickets/" + ticket.id, date: ticket.resolution_due_at, status: ticket.status });
  }
  for (const leave of leaveRows.data ?? []) {
    const employee = relationArray(leave.employees)[0] as { first_name?: string; last_name?: string; employee_number?: string } | undefined;
    const actualStart = String(leave.starts_on);
    const actualEnd = String(leave.ends_on);
    const displayStart = actualStart < startDate ? startDate : actualStart;
    add({ id: "leave-" + leave.id, title: employee ? employee.first_name + " " + employee.last_name + " · " + employee.employee_number : "Approved leave", kind: "leave", label: "Approved leave · through " + (formatDate(actualEnd, timezone) || actualEnd), href: "/workspace/leave", date: displayStart, endDate: actualEnd, status: leave.status });
  }
  for (const application of interviewRows.data ?? []) {
    const opening = relationArray(application.job_openings)[0] as { title?: string } | undefined;
    addTimestamp({ id: "interview-" + application.id, title: opening?.title || "Candidate interview", kind: "people", label: "Recruitment interview" + (application.interview_location ? " · " + application.interview_location : ""), href: "/workspace/recruitment/interviews", date: application.interview_at, status: application.stage });
  }
  for (const opening of openingRows.data ?? []) {
    add({ id: "vacancy-close-" + opening.id, title: opening.title, kind: "people", label: "Vacancy closing date", href: "/workspace/recruitment", date: opening.closes_on, status: opening.status });
  }
  for (const activity of leadActivityRows.data ?? []) {
    const lead = relationArray(activity.leads)[0] as { title?: string } | undefined;
    addTimestamp({ id: "lead-followup-" + activity.id, title: lead?.title || "CRM follow-up", kind: "sales", label: activity.activity_type.replaceAll("_", " "), href: "/workspace/crm", date: activity.due_at });
  }
  for (const contract of contractRows.data ?? []) {
    add({ id: "contract-end-" + contract.id, title: contract.contract_number ? contract.contract_number + " · " + contract.title : contract.title, kind: "contract", label: "Contract end date", href: "/workspace/contracts", date: contract.ends_on, status: contract.status });
  }
  for (const invoice of invoiceRows.data ?? []) {
    if (["paid", "cancelled", "void"].includes(String(invoice.status).toLowerCase())) continue;
    add({ id: "invoice-due-" + invoice.id, title: invoice.invoice_number, kind: "finance", label: "Invoice due date", href: "/workspace/invoices", date: invoice.due_on, status: invoice.status });
  }

  events.sort((a, b) => a.startDay.localeCompare(b.startDay) || (a.startsAt || a.localTime || "").localeCompare(b.startsAt || b.localTime || "") || a.title.localeCompare(b.title));
  return <WorkspaceCalendar events={events} month={requestedMonth} timezone={timezone} notificationsHref="/workspace/noren/inbox" />;
}
