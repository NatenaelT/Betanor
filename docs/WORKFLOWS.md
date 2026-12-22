# Proposed Workflows

## Vacancy posting, applicant screening, interviews, and hire

HR creates a draft vacancy, chooses an optional department/position, defines role details, and builds data-only applicant questions: short/long text, dropdown, radio, checkboxes, yes/no, linear scale, number, date, time, email, phone, URL, and optional private file upload. Questions may be conditional on an earlier answer and remain optional. HR can create, read, update, and delete reusable vacancy-post templates; choosing one copies its current fields and questions into a new editable vacancy (not a live template link). Publishing makes the role visible on `/careers`; changing status to inactive/draft/archive unpublishes it. HR archives a closed or cancelled vacancy and can restore it later as a draft; applications, evaluations, candidate records, and private files remain attached. Hard deletion of vacancies is disabled in the database.

An applicant submits a valid email plus a required PDF/DOC/DOCX CV or resume (10 MiB maximum), with optional names, phone, typed custom answers, field-specific file attachments, and optional cover-letter file. Files are uploaded to private UUID-scoped Storage first; the public database RPC then validates the live vacancy, email, file objects, schema keys, answer data types and values, choice/range bounds, and conditional visibility before inserting a candidate and application. Failed submissions can clean up only unlinked intake objects. No public read link is issued.

HR reviews candidates in Shortlisting, adds names/score/notes, and moves applications through Applied → Screening → Shortlisted. The Interviews navigation shows shortlisted/interview-stage candidates and saves an Ethiopia-time interview date, location/link, and notes. CV and cover letter are opened with short-lived signed links. Selecting Hired requires candidate first and last name; a database trigger atomically creates (or links an existing employee with the same work email) and stores the employee ID on the application. The employee appears in the existing staff directory. Auth login is not created by this trigger; HR uses the employee access/invitation workflow to provision a separate Supabase identity safely.

## Noren personal notifications — first release

An authorized action, such as task assignment, support assignment, internal message or letter publication, creates its existing durable notification for the intended profile. The Noren bell and inbox load only `recipient_id = current user` rows in recent-first pages. A recipient-scoped Realtime subscription refreshes the unread count and visible page. Opening an item or choosing Mark read changes only that user's `read_at`; database RLS blocks another user's row. Staff destinations are selected by entity type and current module permission. Customer notices are limited to support tickets still authorized under the active organization link. Telegram delivery remains preference-controlled and asynchronous. This first release does not claim that every event in the full Noren specification has a producer; channels, calls, and event-by-event preferences remain controlled later phases.

Each workflow requires explicit state transitions, approval rules, notifications, and immutable audit events. Exact states and thresholds await approval.

1. **Public RFQ to accepted quotation:** visitor submits validated RFQ (with attachments) → intake generates `BTNR-RFQ-YYYY-XXXXX`, acknowledges sender, and creates/matches customer/contact → sales triages and qualifies the lead → quotation draft/version is prepared → internal review/approval → customer receives a hashed, expiring `/q/[secure-token]` link → client view/accept/reject/revision request is recorded → acceptance locks the accepted version, marks the commercial opportunity won, and triggers contract preparation.
2. **Manual staff-created quotation:** sales selects existing customer or creates a vetted record → creates quotation independently of RFQ with a source marker → prices lines, terms, taxes, and validity → approval/send/acceptance follows the same quotation controls.
3. **Chat to RFQ:** guest creates `BTNR-CHAT-YYYY-XXXXX` session with secure guest token → consent, spam controls, topic queue, and transcript retention apply → staff assigns/transfers and may convert chat to lead/RFQ/consultation/support request → extraction produces a reviewable RFQ draft → staff confirms facts and customer identity → normal RFQ workflow continues. AI extraction must never auto-commit pricing or contractual terms.
4. **Quotation revision:** customer/staff change request opens a new quotation version → prior sent/accepted version remains preserved → recalculation and approval repeat → only one active version can be sent → acceptance records the accepted version.
5. **Quotation to contract:** accepted quotation creates a contract draft from a versioned snapshot → legal/authorized signatory review → signing evidence and final document stored → contract activates only after all required signatures.
6. **Contract to project:** active contract provisions project template, milestones, budget, staffing, and task backlog → project manager accepts ownership → delivery progress, costs, and billing remain traceable to contract.
7. **Recruitment to employee:** requisition approved → candidate/application progresses through configured stages → offer/acceptance captured → employee and employment contract are created with effective dates → department assignment, access onboarding, and payroll eligibility are reviewed separately.
8. **Leave request and approval:** employee submits dates/type/evidence → balance and conflict validation → manager/HR approval chain → approved leave updates leave ledger and payroll input → cancellation/amendment is auditable.
9. **Salary slip generation:** HR validates employee, compensation, attendance/leave, and adjustments → finance/payroll operator calculates draft → review/approval → period locks → payslip PDF and immutable output published privately → corrections use adjustment/replacement records.
10. **Expense request and approval:** requester enters purpose, project/budget, lines, receipts → policy/budget validation → manager and finance approval according to threshold → reimbursement/payment is recorded → approved expense contributes to project and financial reporting.
11. **Annual planning and KPI review:** leadership publishes strategy and annual goals → departments propose cascaded goals/initiatives/budgets → approval locks baseline → projects/tasks and KPI assignments align to goals → periodic reviews capture actuals, commentary, and financial results → revisions are versioned, not overwritten.

12. **Tender to final submission:** authorized staff create a tender → assign proposal/cost-proposal tasks → add mandatory requirements → request/issue CPO or bank guarantee records → prepare a linked official submission letter → complete the final checklist → authorized submitter confirms the immutable snapshot → tender moves to `SUBMITTED`. A second submission is rejected by the unique tender constraint; corrections use a new tender correspondence record or controlled tender amendment rather than rewriting the snapshot.

13. **Tender register and preparation workspace:** the tender register opens on newest-first Draft Tenders and keeps search, filters, sorting, and 10/25/50/100 server-side pagination across Draft, Active, Submitted, Awarded, Unsuccessful, and Archived views. A permissioned GO decision records actor/date and promotes the same tender row into the active workflow; a NO-GO decision requires a reason and archives it. New GO decisions begin with an empty checklist; crawled requirements are not silently copied. Authorized staff add and maintain requirements manually, including category, assignee, deadline, and private attachments. Attached checklist files can be submitted to review; authorized reviewers approve or return them with a note. Editing a requirement or replacing its attachment clears the prior approval. GO unlocks Overview, Requirements & Checklist, Technical Offer, Financial Offer, Supporting Documents, CPO & Bank Guarantee, Tasks & Assignments, Review & Approval, Submission, and Communication & History. Offer authors save versioned drafts, request review, and authorized reviewers approve or return them. Technical and financial offers export to branded Word, PDF, and Excel files. The financial offer and financial-category checklist files use their separate read permission. Existing company intelligence, task, letters, guarantee, notification, and email systems are linked instead of cloned.
14. **Tender package finalization:** authorized staff select only approved supporting checklist files and satisfy mandatory checklist entries. Every saved offer must have approval before finalization. Staff may preview/download a ZIP for physical or external-portal delivery, or compose and send a tender-linked email from the existing mailbox. Email recording requires a sent tender-linked email. Finalization locks the tender and stores method, place, receipt reference, selected files, offer versions, and a database-computed SHA-256 integrity hash in one immutable snapshot transaction. RLS and database triggers prevent changing the checklist after submission and reject snapshots with unapproved files. The same transaction writes the submission activity event and moves the tender to Submitted.

15. **Tender deadline reminders:** registering or editing an active tender schedules one idempotent reminder for exactly 48 hours before its deadline; deadlines already within 48 hours schedule an immediate warning. A one-second Supabase Cron worker rechecks active status and changed deadlines, writes in-app notifications, and queues opted-in Telegram delivery through Noren. Archived, NO-GO, cancelled, expired, and submitted tenders are excluded. Changed deadlines cancel/reschedule pending events.

16. **Tender security expiry:** guarantee issue/expiry and responsible staff are recorded against the tender → the idempotent daily reminder function creates 14/7/3/1-day in-app notification events (and queues email/Telegram delivery asynchronously) → release/return status and date are recorded without deleting the original security history.

Only an active, undecided tender in `DRAFT` may be permanently deleted, and only after its checklist attachment files are removed. Decided or archived tenders remain in the register to preserve their decision and submission history; update the record or move it to `CANCELLED` when the work stops.

16. **RTSL support request:** authenticated RTSL contact submits a support request → database assigns `BTNR-TKT-YYYY-XXXXX` under a concurrency-safe yearly sequence → creates the canonical chat conversation and initial message → assignment and status changes use RBAC-checked RPCs → technician communicates with the customer through realtime chat and private attachments → remote/video/onsite session details and work log are recorded → technician marks resolved → customer confirms to close. The RTSL recurring onsite window is Thursday 09:00–12:00 East Africa Time.

17. **Support notifications:** ticket insert/assignment/status transition writes in-app notification rows where enabled and queues email/Telegram outbox events according to each profile's support preferences. Telegram linking and message delivery use the same Supabase Edge Function; pg_net kicks it after enqueue and a one-minute Supabase Cron job retries queued events. Each attempt occurs asynchronously and cannot hold up a ticket/chat transaction.
18. **Internal staff chat:** active staff open the separate Internal Staff Chat view → click a colleague in the staff roster to create or reuse a participant-scoped direct thread (no topic or task required), or an authorized manager creates an empty/group thread → participants exchange realtime messages and attachments → authorized staff can create/assign tasks using an `@staffname` selection → authors may edit/delete their own messages, while chat managers may remove customer/staff replies → archived threads can be restored; trashed conversations retain audit history and are recoverable. Customer support remains in its separate inbox. Ticket-linked conversations are archive-only so ticket evidence remains available.

## Calendar and activity reminders

Active staff open /workspace/calendar from the Work navigation. The month
and agenda views assemble dated tasks, project dates, milestones, tender
deadlines/meetings, guarantee expiries, support sessions and SLA targets,
approved leave, interviews, CRM follow-ups, contract end dates, and invoice
due dates. Each item links back to its owning module. Data is filtered to the
selected month, workspace, current role, and existing record-level RLS. Users
can filter the calendar by activity type and move between months.

When an assigned task has a due date, database triggers queue one reminder for
each active staff assignee for 24 hours before the due date. If the task is
assigned less than 24 hours before its due date, the reminder is queued
immediately. A once-per-minute worker rechecks the task and current assignment,
then writes a TASK_DUE notification to the existing Noren inbox. Updating the
due date, completing/cancelling the task, or removing an assignee cancels
pending reminders. This is idempotent per task, recipient, and due date.

Tender deadlines continue through the existing dedicated tender workflow:
exactly 48 hours before a deadline, or immediately for tenders registered with
less than 48 hours remaining. Noren/Telegram preference handling and the
existing tender status exclusions are unchanged.

## Cross-workflow controls

Use an approval policy engine with amount, department, project, data sensitivity, and delegation inputs. Every side effect is idempotent, recorded through the outbox, and visible in an audit timeline.

## Updated employee registration and account provisioning (Phase A)

1. HR/Admin opens **People → Employees → New employee** and records HR data (name, work email, department, position, manager, start date, employment type and contract details).
2. If **Create system access** is selected, the server validates the work email, staff role, and caller permission. The browser never creates Auth users directly.
3. For **Invite employee**, the Edge Function calls Supabase Auth invitation delivery. For **Temporary password**, it creates an Auth user with a minimum eight-character password and sets `profiles.password_change_required = true`; the password is never written to Betanor tables.
4. The function creates/links the `profiles` row, assigns the database role and permission overrides, creates/links the `employees` row, and writes `employee_access`. It generates the employee number through the database trigger. Failure removes newly-created Auth/employee records before returning an error.
5. The employee activates the invitation or signs in with the temporary password. Temporary-password accounts are redirected to `/account/change-password` and cannot continue until the flag is cleared.
6. HR/Admin can resend an invitation, request a password reset, change role/department/manager, or set access to `active`, `suspended`, `disabled`, or `employment_ended`. Suspension/disable/end bans Auth and marks the profile inactive; historical work is retained.
7. Every provision, invitation, reset request, status change, role change, and deletion writes an `audit_events` record. No administrator can view a current password.

## Support workflow (planned Phases B–H)

### Guest request to ticket

Guest/customer submits the minimal **Get IT Support** form or chat → server validates/rate-limits and generates `BTNR-SUP-YYYY-XXXXX` → customer receives acknowledgement → support triages and creates `BTNR-TKT-YYYY-XXXXX` → an asynchronous notification event reaches the support team. Guest access is token-scoped and never exposes the staff workspace.

### Ticket to resolution

Ticket is acknowledged → assigned to a support team/technician → technician and customer exchange realtime messages and private attachments → ticket may schedule remote, video, phone, or on-site support → SLA/escalation timers create notification events → technician records resolution → customer confirms/rates → ticket closes. Internal notes remain staff-only.

### Video support

Authorized participant requests video → server checks ticket membership and creates a short-lived provider token/room → customer and technician join through a dynamically loaded WebRTC/provider adapter → call metadata is linked to the ticket after completion. Recording is off by default and requires separate consent/policy.

### Notifications

Business transaction commits → durable notification row is created → in-app delivery uses scoped Supabase Realtime; Telegram fan-out checks the linked profile's opt-in and queues a generic alert through the retryable outbox. Existing chat/support producers avoid duplicate fan-out. Notification titles and bodies are not sent to Telegram; a safe, allowlisted portal destination is included. Email and Telegram workers deliver asynchronously with retry and webhook-update idempotency. A slow provider never blocks ticket save, employee provisioning, or status transitions.

### Telegram chat linking and messaging

An administrator creates the official bot with BotFather and stores `TELEGRAM_BOT_TOKEN` as a Supabase Edge Function secret → a user with `settings.manage` configures the Telegram webhook from System Configuration → a signed-in user generates a single-use link in My Profile → Telegram `/start` consumes its hashed 10-minute challenge → the bot lists only conversations currently authorized for that Betanor profile → selecting one sets the active thread → plain-text replies are inserted into canonical `chat_messages` and appear in the portal in real time. Users can switch threads with `/tickets`; attachments/screenshots remain in the portal chat. Customer accounts cannot see staff-only conversations; staff-only Telegram chat requires `chat.manage`; internal notes in customer/ticket conversations are never forwarded.

Phase B–H will not be started until Phase A checks and acceptance are complete.

### Letter and email correspondence

Recipient name on an official letter is optional; recipient organization and the remaining required letter content keep their current validation. Staff connect their own mailbox with the email address already registered on their Supabase Auth account and enter their mail password once over HTTPS. Betanor tests IMAP/SMTP TLS, encrypts the password with the deployment-only MAILBOX_ENCRYPTION_KEY, and never exposes it back to the browser or administrator. Drafts can be saved, then attached to from private resumable storage; sending authenticates to SMTP as that staff member and automatically appends their signature. Inbox sync reads new IMAP messages into an account-scoped portal folder; content is plain-text-rendered, and archive/trash remain portal views rather than remote-server deletion. Admins configure organization mail hosts/ports/TLS and attachment size; mail-provider size limits can be lower than the portal/storage limit. If the deployment encryption key or mailbox credentials are missing, the portal reports that explicitly and does not claim delivery.

### Tender checklist

Staff create and edit checklist rows under Technical, Financial, Licences & Registrations, Legal, Administrative, Security & Guarantees, Submission, or Other. A row may be marked mandatory, but newly added rows—including CPO and bank guarantee rows—are optional by default. A supporting file may be uploaded to the private tender checklist bucket, replaced or removed while the tender is editable, or downloaded through a short-lived signed link by authorized tender readers. Submitting the tender locks checklist content and attachments.

## Employment agreement and staff performance workflow

HR creates or updates an employee independently from the Supabase Auth profile. During authorized employee/account provisioning, **Generate Agreement** can create a separate draft through a database RPC. The RPC assigns a unique `BTNR/{DEPARTMENT}/{YEAR}/{SEQUENCE}` reference and Addis Ababa company date. HR can also create a draft from the agreement register. Terms separate employment classification, duration, work arrangement, and compensation model; templates seed the scope, responsibilities, and legal/payment terms.

Draft → Under Review → Approved → Published → Employee accepts → CEO/authorized company user signs or approves → Signed → Active. Publication saves the Betanor-branded PDF and Word document in private storage. An authorized publisher with `email.send` sends the employee a seven-day acceptance link and PDF attachment. The link is unique to that employee and that one agreement; it cannot list or open other contracts. The employee reviews/downloads the complete PDF and accepts by entering their full name and confirming consent; no username or password is required. The token is random, stored only as a SHA-256 hash, removed from the browser URL before API calls, and omitted from the portal sent-mail log. After acceptance, the page checks for company execution while open. The employee can also reopen the same email link; after authorized signature or approval it provides a temporary download URL for only the finalized PDF for 30 days, with no portal login required. A user with `employment.contract.sign` may sign or a user with `employment.contract.approve` may approve and finalize. Betanor generates a final branded PDF containing both execution records and stores its SHA-256 hash. A failed email delivery leaves the request failed and eligible for resend. Renewal or approved amendment creates a linked draft with a new reference; historical signed terms remain preserved. Completion, suspension, termination, and archival require the appropriate permissions.

The employee email link records electronic acceptance based on control of the employee’s registered mailbox and a typed-name match. It is not a certified digital signature or government-issued identity verification. If a regulated/certified signature is required for a particular agreement, use a licensed trust-service provider and retain its signature evidence with the agreement.

HR/Finance record effective-dated compensation components; approval prevents rewriting historical entries. Commission rules define earning basis and conditions. Entries are verified, approved, attached to an existing draft payslip, and paid only when its payroll cycle is published. Duplicate source references are rejected. Payroll uses the existing editable pay-run, applies effective-dated Ethiopian tax/pension rules, and creates a balanced draft journal for Finance review; it does not post to the ledger automatically.

Contract deliverables create assigned tasks in the existing task system. Employees update progress and submit evidence; managers review, accept, or request a revision. Performance reviews use measurable KPI/deliverable criteria with baseline, target, actual, frequency, evidence, reviewer, and weights totaling 100%. Scores derive from recorded results and do not automatically reduce salary. The employee can acknowledge an approved review.

Contract/probation/deliverable/review reminders create Noren in-app notifications through an idempotent scheduled database job. Admin and HR can edit each reminder's day offsets on the employment performance page. The existing personal Telegram link is not yet wired to these employment reminder events; email delivery also remains a follow-up. AI-assisted drafting remains a future integration.

Employee self-service on the employment performance page includes the signed-in employee's agreement base, approved allowances, own commission statuses, deliverables, reviews, KPI, tasks, leave, and payslip links. RLS scopes compensation and commission records to the linked employee unless a separate team-wide permission is granted. HR/management views include pending agreement/review work, department review summaries, and upcoming unpublished payroll cycles where the user's role permits.
