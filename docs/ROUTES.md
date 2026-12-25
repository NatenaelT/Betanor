# Proposed Route Map

## Recruitment

| Route | Purpose | Access |
|---|---|---|
| `/careers` | Public active vacancies and application submission with private CV and optional cover-letter upload | Public; active/date-valid vacancies only |
| `/workspace/recruitment` | Create, edit, publish/unpublish, archive, or delete vacancies; configure typed and conditional applicant questions; start from a saved template | Staff with `recruitment.manage` |
| `/workspace/recruitment/shortlisting` | Candidate review, names, score, notes, attachments, and pipeline stage | Staff with `recruitment.manage` |
| `/workspace/recruitment/interviews` | Shortlist/interview queue, date/time/location/notes, outcome, and attachments | Staff with `recruitment.manage` |
| `/workspace/recruitment/templates` | Create, list, update, and delete reusable vacancy posting/form templates | Staff with `recruitment.manage` |

The People navigation exposes Recruitment, Shortlisting, Interviews, and Vacancy templates as role-filtered links. Private candidate files are opened through short-lived signed URLs; no public object URL is issued.

## Noren and CRM communication

- `/workspace/noren` redirects to `/workspace/chats?view=internal&kind=all`.
- `/workspace/noren/inbox` shows the signed-in staff member's canonical notifications, unread and assigned-task filters, read/unread actions and authorized links.
- `/api/noren/notifications` provides recipient-scoped paginated GET and own-read-state PATCH. It does not create notifications.
- `/portal/notifications` shows customer support notifications only for currently authorized customer tickets, with the same read/unread interactions.
- `/workspace/chats?view=internal` is the Noren staff surface. `kind=all|private|groups|channels|unread|directory` filters the participant-scoped conversation register; archive and trash are recoverable staff views. Groups, channels, personal folders, scheduling, polls, reactions, replies, and presence controls reuse existing conversation/message tables.
- `/workspace/chats?view=support` is the CRM customer-chat inbox and requires `chat.manage`. It is exposed under Sales & clients, not Noren. Customer users remain on the public/portal chat surfaces and cannot see this staff inbox.
- `/workspace/support` and `/workspace/support/tickets/[id]` remain the separate IT support workflow.
- Audio/video call routes and provider-backed session screens are not implemented in this release; no menu item suggests that calls are available.

The route map below records the target App Router surface. Public and core workspace routes marked as implemented are live; remaining routes stay planned until their module phase is approved.

| Area | Proposed paths | Access |
|---|---|---|
| Public site | `/`, `/about`, `/services`, `/products`, `/solutions`, `/industries`, `/insights`, `/company`, `/careers`, `/contact` | public (`/careers` reads active Supabase job openings) |
| Public intake | `/rfq`, `/consultation`, `/chat`, `/q/[secure-token]` | public/token holder |
| Auth | `/login`, `/auth/callback`, `/invite/accept`, `/reset-password`, `/account/change-password` | public/session (change-password requires an authenticated session) |
| Customer portal | `/portal`, `/portal/rfqs`, `/portal/quotations/[id]`, `/portal/contracts/[id]`, `/portal/projects/[id]` | mapped customer contact |
| Workspace | `/workspace` (role-filtered module landing), `/workspace/overview` (personalized dashboard), `/workspace/inbox`, `/workspace/search`, `/workspace/calendar` | staff; module and dashboard data filtered by permissions |
| CRM & sales | `/workspace/customers`, `/workspace/leads`, `/workspace/rfqs`, `/workspace/quotations`, `/workspace/contracts`, `/workspace/chats` | sales/scoped staff |

RFQ document exports use `/api/rfqs/[id]/export/pdf`, `/api/rfqs/[id]/export/docx`, and `/api/rfqs/[id]/export/xlsx`. Each endpoint requires an active staff session and `rfq.read` or `rfq.write` for the RFQ's workspace.
| Staff collaboration | `/workspace/chats?view=internal` | active staff with `chat.internal.read` or `chat.manage`; direct threads are participant-only; staff roster/presence is workspace-scoped |
| Customer support inbox | `/workspace/chats?view=support` | `chat.manage`; customer conversations are separate from internal staff chat |
| Delivery | `/workspace/projects`, `/workspace/projects/[id]`, `/workspace/tasks`, `/workspace/tasks/[id]`, `/workspace/my-work` | delivery/scoped staff (implemented) |
| HR | `/workspace/recruitment`, `/workspace/jobs`, `/workspace/employees`, `/workspace/employees/[id]`, `/workspace/leave`, `/workspace/payslips` | HR/scoped staff (`recruitment`, employee profiles, and leave implemented) |
| Finance | `/workspace/finance`, `/workspace/expenses`, `/workspace/budgets`, `/workspace/invoices` | finance/scoped staff (implemented dashboard, expense approvals, budgets, invoices/payments) |
| Strategy | `/workspace/annual-plan`, `/workspace/goals`, `/workspace/kpis`, `/workspace/reports` | management/scoped staff |
| Content & docs | `/workspace/products`, `/workspace/services`, `/workspace/insights`, `/workspace/cms`, `/workspace/documents`, `/workspace/templates` | scoped staff |
| Administration | `/workspace/admin/users`, `/workspace/admin/roles`, `/workspace/admin/departments`, `/workspace/admin/workflows`, `/workspace/admin/settings`, `/workspace/admin/audit-logs` | administrators |
| Tender management | `/workspace/tenders`, `/workspace/tenders/[id]`, `/workspace/tenders/reports`, `/workspace/tenders/settings` | newest-first Draft Tenders default; Active, Submitted, Awarded, Unsuccessful, Archived, Reports and Settings; GO tenders open a 10-tab preparation workspace with scoped offers, task links, checklist, guarantees, email links and immutable final package |
| Personal area | `/workspace/profile`, `/account/profile` | authenticated staff/customer; own profile, private avatar, Telegram link and notification preference |
| Employee access API | `/api/admin/employee-access` | HR/admin server boundary; invitation, reset, status, and provisioning actions |
| Role-based help | `/workspace/help`, `/portal/help` | Signed-in staff and customer manuals; workspace topics are filtered using the current role permissions |
| Programmer guide | `/workspace/admin/guides` | Admin-only technical guide screen with downloadable Markdown guide |

## Support routes (IT Support / Managed Support)

| Area | Planned paths | Access |
|---|---|---|
| Staff support | `/workspace/support`, `/workspace/support/[section]`, `/workspace/support/tickets/new`, `/workspace/support/tickets/[id]` | support-scoped staff |
| Customer support | `/portal/support`, `/portal/support/tickets/[id]` | authenticated customer, tenant-scoped |
| Public support intake | future `/support/request` | guest intake is not in this demo module |

Route access is a usability guard only. Each loader, action, API endpoint, and database query must independently authorize access.

Phase 8 implements `/workspace/products` as a protected catalogue console and turns `/products` into a dynamic public catalogue reading only published product records.

Payroll managers can edit draft payroll directly at `/workspace/payslips`; each cycle exposes Excel-compatible, Word-compatible, and PDF downloads through `/api/payroll/cycles/[id]/export/[format]`.
# IT Support / Managed Support

- `/workspace/support` — assignment-aware staff dashboard.
- `/workspace/support/[section]` — Customers, Contracts, Tickets, Remote, On-site, Assets, Lifecycle, Calendar, Tasks, Documents, SLA, Activity and Reports.
- `/workspace/support/tickets/[id]` — ticket detail, service workflow, activity and live customer chat.
- `/portal/support` — customer support request and ticket status view.

Telegram is configured from the existing `/workspace/admin/settings` page (`settings.manage`) and linked from `/workspace/profile` or `/account/profile`; the Telegram webhook and dispatcher are server-side Supabase Edge Function actions, not public application pages.

The chat workspace supports `folder=inbox|archived|trash`; archive/trash controls are staff-side, recoverable soft state. Ticket-linked conversations can be archived but not trashed from this inbox.

## Embedded mailbox and business correspondence

- /workspace/mailbox — account-scoped inbox, sent/drafts/archive/trash, compose, reply/reply-all/forward, flags, signature settings and optional administrator transport settings.
- /workspace/emails — linked business correspondence register and search.
- /workspace/emails/new — linked compose route; send uses the authenticated user's connected mailbox.
- /workspace/emails/[id] — view stored correspondence and linked business records.
- /workspace/emails/[id]/edit — update the sender's draft.
- /api/mailbox/connection, /api/mailbox/settings — connect/disconnect a user's registered mailbox and administrator-managed organization server settings.
- /api/mailbox/messages, /api/mailbox/messages/[id], /api/mailbox/messages/[id]/send, /api/mailbox/messages/[id]/actions — scoped message list/detail, send and mailbox actions.
- /api/mailbox/sync — bounded IMAP inbox sync for the authenticated mailbox.
- /api/mailbox/attachments — attach metadata after private resumable upload; /api/mailbox/attachments/[id] creates a short-lived signed download.
- /api/emails, /api/emails/[id], /api/emails/related-options — existing authenticated correspondence routes with RBAC/RLS.

Letter details offer an email-to-recipient shortcut; project and task details offer linked compose shortcuts. Customer roles do not see the staff mailbox or its APIs.

- /workspace/emails — paginated email register, filtered by status/search and scoped by email RBAC.
- /workspace/emails/new — compose, save draft, send, and attach verified letter/project/task/tender/quotation/contract/RFQ/customer/support/employee links.
- /workspace/emails/[id] — view the saved message and linked records; create a follow-up.
- /workspace/emails/[id]/edit — edit and send the user's own drafts.
- /api/emails, /api/emails/[id], /api/emails/related-options — authenticated server routes with RBAC and RLS.

Letter details offer an email-to-recipient shortcut, project details offer email-project, and task details offer email-task-team. Customer roles do not see the Emails navigation or API.

## Employment agreements and staff performance

- `/workspace/employment-contracts` — role-scoped, server-paginated register; employees see their own agreements.
- `/workspace/employment-contracts/[id]` — agreement lifecycle, compensation, commissions, deliverables, reviews, amendments, and history.
- `/workspace/employment-contracts/templates` — reusable agreement and scope templates.
- `/workspace/employment-performance` — employee self-service or permission-scoped management dashboard.
- `/api/employment-contracts` and `/api/employment-contracts/[id]` — paginated create/read/update/delete of drafts.
- `/api/employment-contracts/[id]/actions` — submit, approve, publish, activate, suspend, renew, complete, terminate, and archive; signing is finalized through the employee/company execution route.
- `/api/employment-contracts/[id]/signing` — staff-only email invitation and authenticated company sign/approve finalization.
- `/employment/sign` — public no-password review and acceptance for one employee agreement; the same private link reveals a short-lived final-PDF download after company execution. Link token is carried in the URL fragment and removed before API calls; no agreement list is exposed.
- `/api/employment-signing` and `/api/employment-signing/document` — bearer-token-scoped review, branded PDF preview, and acceptance APIs; no user account is required.
- `/api/employment-contracts/[id]/documents/{pdf,docx,signed}` — protected generated or preserved document downloads.
- `/api/employment-contracts/[id]/signed-document` — retired; executed files are generated and preserved by the approval workflow.
- `/api/employment-contracts/[id]/related` and `/api/employment-records/[kind]/[id]` — linked compensation, commission, deliverable, review, and amendment records.
- `/api/employment-contract-templates` — template create/read/update/archive operations.
- `/api/employment/reminder-settings` — authorized HR/Admin read and update of reminder offsets.

Employee registration may request an initial draft agreement. Agreement documents use central workspace branding and existing Tasks, KPI, payroll, finance, notification, and audit systems.
