# Database Architecture

## Ethiopian finance starter chart and policy (2026-12-08)

Migration `20261208114925_ethiopian_finance_defaults_and_starter_chart.sql` sets the fiscal-start-day default to 8, lets `settings.manage` users and Finance Managers with both `finance.create` and `finance.approve` maintain finance policy, and inserts a missing finance-settings row for the Betanor workspace with a July 8 start. It seeds 36 editable account labels across assets, liabilities, equity, income, and expenses, including VAT input/output and withholding receivable/payable. `ON CONFLICT DO NOTHING` preserves existing settings and account codes. It inserts no balances, journal headers, or journal lines. The chart is an operational starter template, not a statutory chart; confirm the applicable framework and account mapping with the organization's accountant. AABE recognizes IFRS, IFRS for SMEs, and IPSAS frameworks for eligible entities ([AABE standards](https://aabe.gov.et/accounting-and-auditing-standards-2/)). The federal Ministry of Finance glossary describes the Ethiopian Fiscal Year as July 8 to July 7 ([MoF glossary](https://www.mofed.gov.et/media/filer_public/b6/5c/b65c69e3-9e8b-4863-a257-02854d8625c4/merger.pdf#page=11)); finance policy remains configurable for an entity's approved period. Production verification confirms the 36 accounts, fiscal start 7/8, zero journal entries, and preservation of the unused-account deletion safeguard.

## Strategy and KPI access (2026-12-08)

Migration `20261208085516_strategy_kpi_access_and_audit.sql` enables the existing `strategies`, `annual_goals`, `department_goals`, `initiatives`, and `kpis` tables through role-scoped RLS. `kpi.read_self` exposes only KPI rows owned by the signed-in employee; `kpi.read_team` exposes the workspace register; `kpi.configure` creates drafts and edits non-active records; and `kpi.review` activates, deactivates, and reviews records. Parent, department, owner, and workspace relationships are checked in Postgres. No client role receives hard-delete permission; archive/restore preserves history. A guarded `kpi_directory_options` function returns only the labels needed for authorized register choices. Insert/update triggers refresh `updated_at` and add a concise audit event. Production verification confirmed RLS and both triggers on all five tables, the required column privileges, no anon read access, and zero strategy/KPI business records before or after the migration.

## CRM record retention and archive (2026-12-07)

Migration `20261207123102_crm_record_archive.sql` adds a nullable `archived_at` timestamp to the canonical `customers`, `customer_contacts`, `leads`, and `opportunities` records. Partial indexes support active-record and workspace/customer register scans. The existing CRM `crm.write` row-level policies continue to authorize edits; these records have no authenticated hard-delete grant. Archive and restore therefore retain historical links, lead activity, audit rows, and commercial references. This migration changes schema and indexes only; it does not alter CRM or customer data.

## Commercial register retention and quotation drafts (2026-12-08)

Migration `20261208061517_commercial_register_archives_and_quote_save.sql` adds nullable archive timestamps and active-register indexes to the existing RFQ, quotation, contract, and quotation-line records. Replaced quotation draft lines are soft-archived, so each edit keeps prior line data. `public.save_quotation_draft` atomically validates the authenticated active staff member, workspace permission, active same-workspace customer, item count, quantities, prices, VAT rate, and currency; it saves the draft header and line items together. It is executable by `authenticated` only, not `anon`. The function cannot edit submitted/approved quotes. Existing status changes remain governed by quotation and contract RLS policies. Companion migration `20261208062710_commercial_record_audit.sql` records RFQ, contract, and quotation-line inserts/updates in `audit_events` through a private trigger function that is not directly executable by `anon` or `authenticated`. These migrations change schema/functions only; they do not alter existing business rows.

## Project archive and customer visibility (2026-12-08)

Migration `20261208064537_reversible_project_archive.sql` adds nullable `projects.archived_at` with partial indexes for active and archived workspace registers. The existing `project.manage` update policy authorizes archive/restore; project removal no longer deletes milestones, membership, or linked task/finance history. Customer portal RLS excludes archived projects and tasks linked to archived projects, while staff with project access can view and restore archived records. Migration `20261208080125_project_archive_no_hard_delete.sql` removes the legacy project-delete policy and revokes direct `DELETE` privileges from `authenticated` and `anon`. Production verification confirms neither role can hard-delete a project and zero projects are archived. These migrations changed schema, indexes, policies, and grants only; no project or task business rows were changed.

## Recruitment and vacancy workflow (2026-10-12)

Migrations `20261012112049_recruitment_vacancy_workflow.sql` and `20261012115932_vacancy_form_field_types_and_templates.sql` extend existing HR entities without duplicating them:

```text
WORKSPACE ──< JOB_OPENING ──< JOB_APPLICATION >── CANDIDATE
                     │                 │                ├── private CV/resume object
                     │                 │                ├── optional private cover-letter object
                     │                 │                └── optional private custom file-upload answers
                     │                 └── form_responses (JSON, validated against opening schema)
                     ├── DEPARTMENT (optional)
                     ├── POSITION (optional)
                     └── application_form_schema (up to 25 optional, typed, conditional fields)
WORKSPACE ──< JOB_OPENING_TEMPLATE ── (copied into a new JOB_OPENING, never linked as a live template)
JOB_APPLICATION ── optional hired_employee_id ──> EMPLOYEE
```

`job_openings.position_id` references the existing positions catalog. `application_form_schema` supports short answer, long answer, dropdown, radio, checkboxes, yes/no, linear scale, number, date, time, email, phone, URL, and optional private file upload fields. Definitions are data-only (no executable code), limited to 25 questions and constrained choice/range values. `job_applications.form_responses` stores only visible, type-checked answers defined by that vacancy; the public SECURITY DEFINER RPC validates these answers and upload paths again in the database. Applicant email and CV/resume are the only required applicant fields. Names, phone, custom questions, custom attachments, and cover-letter attachment are optional; HR may complete names before hiring. When HR moves an application to `hired`, a database trigger atomically creates or links the employee row and writes `hired_employee_id`. Employee numbers continue to be generated by the existing trigger. Creating the employee record does not create a Supabase Auth identity: HR provisions staff login from the existing employee access workflow.

`job_opening_templates` stores reusable vacancy posting defaults within a workspace, with optional department/position references and the same form-schema format. Its RLS grants read/create/update/delete only through `recruitment.manage`; a database trigger enforces workspace and department consistency. Applying a template copies its current values into a new vacancy draft. Later template edits/deletion do not mutate existing vacancies.

The `betanor-candidate-documents` Storage bucket is private, accepts PDF/DOC/DOCX up to 10 MiB, and grants no public list/read access. Public intake can upload only UUID-scoped resume, cover-letter, and field-key-specific attachment paths. The submission RPC requires custom attachments to share the resume's randomized intake UUID and validates that every referenced object exists. HR can read or remove files only when the associated candidate/application is visible under recruitment RLS; short-lived signed URLs are created on demand. A cleanup policy checks that an object is not linked to a candidate/application before allowing unlinked upload cleanup. Applications retain the existing candidate/opening relationship and are deleted with a vacancy; candidate rows/files still referenced by another opening are preserved.

`job_applications.interview_at`, `interview_location`, and `interview_notes` support a separate HR interview queue. Indexes cover stage/date queue scans and hired employee lookups. Existing `recruitment.manage` remains the authorization capability; no duplicate role or applicant identity table is introduced.

## Noren notification integration (October 2026)

Noren reuses `notifications` as its canonical personal inbox, not a second notification table. `notifications.recipient_id → profiles.id` identifies one recipient; `entity_type` and `entity_id` refer to a task, support ticket, letter, tender, project or conversation. Task-assignment notifications originate from the existing `task_assignees` trigger, which resolves `employees.profile_id`. Existing support/chat, letter and tender producers remain canonical. Linked, opted-in Telegram users receive an asynchronous outbox delivery; Noren does not duplicate it.

Migration `20261005094120_noren_notification_realtime.sql` adds recipient/recent and unread indexes and publishes `notifications` to Supabase Realtime. Recipient RLS is unchanged. `20261005095108_noren_customer_notification_scope.sql` adds a security-invoker page function that joins the recipient's support notifications to currently accessible tickets and active `customer_portal_access`; revoked organization access removes old notices from the customer portal without deleting audit history. Future Noren phases should normalize memberships, threads, calls and delivery preferences only after preserving the existing `chat_conversations`, `chat_messages`, customer access and Telegram bindings.

## Calendar and activity reminders

/workspace/calendar composes dated tasks, project dates, milestones, tender
deadlines and meetings, guarantee expiries, approved leave, recruitment
interviews, CRM follow-ups, support schedules/sessions/SLA targets, contract
end dates, and invoice due dates from their existing owning tables. It does not
copy those records into calendar_events; that older table remains denied to
direct client access and is not used as a second source of truth. Calendar
queries use the signed-in Supabase session, workspace scope, and each source
table's existing RLS policies.

Migration 20261217081438_calendar_activity_and_task_deadline_reminders.sql
adds task_deadline_reminder_events, a private-to-the-application queue keyed
by task, recipient, and due date. Database triggers refresh pending reminders
when a task due date/status or assignment changes. A once-per-minute pg_cron
worker writes one Noren TASK_DUE notification per assigned staff member 24
hours before the due date (immediately when a new assignment has less than 24
hours remaining). Completed/cancelled tasks, changed deadlines, removed
assignments, and inactive accounts cancel pending work. The queue is
RLS-enabled and inaccessible to browser roles; recipients cannot create or
alter reminder events directly. Tender reminders continue to use the existing
48-hour/short-notice tender reminder queue and are not duplicated here.

## Status and conventions

Implemented in Supabase on 15 September 2026 through the tracked migrations in `supabase/migrations/`:

- `202609150001_initial_betanor_platform.sql` establishes the core platform model.
- `202609150002_harden_rls_and_foreign_key_indexes.sql` adds explicit deny-by-default operational policies and foreign-key indexes.
- `202609150003_add_workflow_supporting_domains.sql` adds opportunities, public chat, reusable approvals, document links, vendors, positions, and calendar events.
- `202609150020_phase16_work_management.sql` enables authenticated Work-module access for tasks, assignees, comments, and delivery indexes.
- `202609150021_phase17_people_hr_recruitment.sql` adds automatic employee IDs, standard 8×5 workweek fields, business-day leave calculation, HR recruitment access, and the public application RPC.
- `202609150022_phase17_leave_two_step_guard.sql` ensures managers move leave to review while HR finalizes approval or rejection.
- `202609150023_people_workspace_resolution.sql` lets authorized global staff resolve the single Betanor workspace without exposing unrelated tenants.
- `202609150024_hr_employee_profile_linking.sql` allows HR to read eligible profiles for linking an employee to self-service portal access.
- `202609150025_phase18_finance_access.sql` adds configurable Ethiopian invoice VAT/TIN evidence, money integrity checks, finance permissions, and RLS-backed operational finance access.
- `202609150026_finance_workspace_resolution.sql`, `202609150027_finance_related_reads.sql`, and `202609150028_finance_employee_context.sql` allow finance staff to resolve the tenant and read only the project, department, customer, and requester context needed by finance screens.
- `202609220001_employee_account_provisioning.sql` adds the separate employee access lifecycle and temporary-password activation flag. The corresponding Auth/employee provisioning workflow lives in `supabase/functions/admin-user-management`.
- `202609220003_tender_management.sql` adds tenders, submission requirements, CPO/bank guarantees, tender-task links, activity history, and immutable final submission snapshots with RLS.
- `202609220004_profile_avatars.sql` adds the private `betanor-profile-avatars` Storage bucket and owner-scoped policies, reusing `profiles.avatar_path`.
- `202609220005_tender_immutability.sql` adds database triggers preventing updates/deletes to a submitted tender, its checklist, guarantees, task links, or final submission snapshot.
- `202609220006_tender_expiry_reminders.sql` is applied in production; it adds idempotent reminder events and a security-definer function for 14/7/3/1-day guarantee notifications, and schedules Supabase `pg_cron` at 06:00 UTC.
- `20261219120000_tender_offer_workspaces.sql` adds versioned technical/financial offers, confidential financial RLS, review permissions, checklist assignee/deadline fields, and sent-email linkage on final submission records.
- `20261222080837_tender_requirement_review.sql` adds checklist-file review state and reviewer notes, separate edit/review RLS, guards against editing or deleting checklist rows after submission/close/archive, and validates approved selected files before submission snapshots are inserted.
- `20261222090100_storage_upload_50mb.sql` removes the unrelated signing-request ACL failure during Storage policy evaluation and raises tender/email attachment bucket limits to 50 MiB.
- `20261222091000_isolate_employment_storage_checks.sql` keeps signing requests hidden behind RLS-safe security-definer predicates and permits tender editors to verify their own private uploads.
- `20261207121216_support_management_context_reads.sql` adds read-only, workspace-scoped customer/project context policies for staff who already hold support-management or support-wide permissions. Support record writes remain governed by the existing support-specific RLS policies.

The physical model uses `workspaces` as the tenant/company boundary, UUID primary keys, `timestamptz` audit timestamps, ISO-4217 currency codes, and `numeric(14,2)` money values. Every table in the exposed `public` schema has RLS enabled. Finance now exposes only permission-scoped reads and writes for categories, vendors, budgets, expenses, invoices, invoice lines, payments, and expense approvals; unrelated callers remain blocked. Invoices retain configurable VAT rate, tax amount, tax-inclusive flag, supplier/customer TIN and VAT registration values, place of supply, payment terms, and Ethiopian governing-law evidence. Approved records are management-finance data and do not replace statutory fiscal invoicing.

## RFQ item schedule and exports (2026-12-21)

Migration `202612210001_rfq_item_pricing_and_atomic_edit.sql` extends the existing `rfq_requests` and `rfq_items` records with an ISO currency code, editable unit prices, and item display order. It does not introduce duplicate RFQ or customer entities. Staff update the numbered item schedule through the `replace_rfq_items` security-definer function, which checks `rfq.write` against the owning workspace, limits an RFQ to 100 items, and replaces the schedule transactionally. Normal authenticated clients cannot directly delete or move line items. RFQ readers with `rfq.read` or `rfq.write` may download an access-checked PDF, Word document, or Excel workbook. PDF and Word use the existing Betanor letterhead generator; both contain the request letter followed by a separate numbered item schedule. Excel contains separate `RFQ Letter` and `Item Schedule` worksheets. Unit prices default to zero for historical and existing public submissions.

## Conceptual ERD

### IT Support / Managed Support (production migration applied 2026-09-23)

`202609230001_it_support_managed_support.sql` adds the support service domain without a second customer, employee, task, document, chat, or notification identity model:

```mermaid
erDiagram
  CUSTOMERS ||--o{ SUPPORT_CONTRACTS : covered_by
  CONTRACTS o|--o{ SUPPORT_CONTRACTS : commercial_basis
  PROJECTS o|--o{ SUPPORT_CONTRACTS : delivery_context
  SUPPORT_SLA_POLICIES ||--o{ SUPPORT_CONTRACTS : sets_targets
  CUSTOMERS ||--o{ SUPPORT_TICKETS : requests
  SUPPORT_CONTRACTS o|--o{ SUPPORT_TICKETS : covers
  PROJECTS o|--o{ SUPPORT_TICKETS : linked_work
  EMPLOYEES o|--o{ SUPPORT_TICKETS : assigned_to
  SUPPORT_TICKETS ||--o{ SUPPORT_TICKET_EVENTS : history
  SUPPORT_TICKETS ||--o| CHAT_CONVERSATIONS : communication
  CHAT_CONVERSATIONS ||--o{ CHAT_MESSAGES : messages
  SUPPORT_TICKETS ||--o{ SUPPORT_SESSIONS : remote_video_onsite
  CUSTOMERS ||--o{ SUPPORT_ASSETS : owns
  CUSTOMERS ||--o{ SUPPORT_SCHEDULE_ENTRIES : scheduled_for
  PROJECTS o|--o{ TASKS : uses_existing_project
  TASKS ||--o| SUPPORT_TASK_LINKS : support_context
  PROFILES ||--o| SUPPORT_NOTIFICATION_PREFERENCES : sets
```

Tickets carry customer, optional existing commercial support contract/project, customer requester, and an optional assigned employee. Support conversations extend `chat_conversations` via `support_ticket_id`; messages, presence, private chat attachments and customer portal access remain in the existing chat system. Support tasks link to canonical `tasks`; documents are linked through existing `document_links`; in-app notifications use `notifications`, while email/Telegram requests are queued in a support outbox. Migration `202609240001_telegram_chat_notifications.sql` adds the per-user Telegram link, update deduplication, retryable outbox delivery, protected linking/configuration RPCs, and a Vault-backed asynchronous dispatcher. `202609240002_secure_telegram_rpc_surface.sql` restricts challenge and administrative RPCs to the service-role Edge Function, while `202609240003_fix_telegram_admin_access_check.sql` evaluates the JWT-verified profile's existing RBAC grants rather than relying on `auth.uid()` inside a service-role call. `202609240004_telegram_all_application_notifications.sql` fans out opted-in, non-chat/support application notifications to the same outbox without copying notification titles or bodies to Telegram. `telegram_connections` references the existing `profiles` identity and can select an existing `chat_conversations` row; it does not create a new identity or conversation model. `telegram_link_challenges` stores only a SHA-256 hash of a short-lived linking token, and `telegram_processed_updates` prevents Telegram webhook retries from inserting duplicate canonical chat messages. `support_sessions` stores session metadata only: it does not create a video meeting or persist provider secrets. Lifecycle records describe customer IT joiner/leaver work and do not duplicate HR employee onboarding.

Support managers can read customer and project context in their own workspace to create or maintain service contracts, assets, schedules, and lifecycle records. This is a read-only extension of the existing support permissions; CRM and project mutations remain with their owning modules. The support record API separately checks active staff status, the precise support-management permission, relation workspace ownership, and each record's permitted archive/delete behavior.

The RTSL demonstration uses canonical `customers` and `projects`, a demonstration support contract/SLA, example laptops/workstations, sample tickets/tasks/lifecycle checklists, and a Thursday 09:00–12:00 `Africa/Addis_Ababa` visit entry. Demo customer/project rows are idempotently seeded by the migration. Supabase Auth identities and credentials must be provisioned through the existing protected user-management workflow, never by SQL.

```mermaid
erDiagram
  ORGANIZATION ||--o{ MEMBERSHIP : has
  USER ||--o{ MEMBERSHIP : joins
  ORGANIZATION ||--o{ CUSTOMER : owns
  CUSTOMER ||--o{ CONTACT : has
  CUSTOMER ||--o{ LEAD : originates
  LEAD ||--o{ RFQ : qualifies_to
  CONTACT ||--o{ RFQ : requests
  RFQ ||--o{ QUOTATION : priced_as
  QUOTATION ||--o{ QUOTATION_VERSION : versions
  QUOTATION ||--o| CONTRACT : accepted_as
  CONTRACT ||--o{ PROJECT : authorizes
  PROJECT ||--o{ TASK : contains
  PROJECT ||--o{ FINANCE_TRANSACTION : incurs
  CUSTOMER ||--o{ INVOICE : billed
  CONTRACT ||--o{ INVOICE : supports

  CANDIDATE ||--o{ RECRUITMENT_APPLICATION : submits
  RECRUITMENT_REQUISITION ||--o{ RECRUITMENT_APPLICATION : receives
  RECRUITMENT_APPLICATION ||--o| EMPLOYEE : hired_as
  EMPLOYEE ||--o{ EMPLOYMENT_CONTRACT : signs
  DEPARTMENT ||--o{ EMPLOYEE : assigns
  EMPLOYEE ||--o{ TASK : performs
  EMPLOYEE ||--o{ KPI_ASSIGNMENT : owns
  EMPLOYEE ||--o{ LEAVE_REQUEST : requests
  EMPLOYEE ||--o{ PAYSLIP : receives

  COMPANY_STRATEGY ||--o{ ANNUAL_GOAL : sets
  ANNUAL_GOAL ||--o{ DEPARTMENT_GOAL : cascades_to
  DEPARTMENT ||--o{ DEPARTMENT_GOAL : owns
  DEPARTMENT_GOAL ||--o{ INITIATIVE : funds
  INITIATIVE ||--o{ PROJECT : delivers
  PROJECT ||--o{ TASK : executes
  KPI ||--o{ KPI_ASSIGNMENT : measures
  ANNUAL_GOAL ||--o{ KPI : measured_by
  DEPARTMENT_GOAL ||--o{ KPI : measured_by
  PROJECT ||--o{ KPI : measured_by
  FINANCIAL_RESULT }o--o{ PROJECT : attributes_to
  FINANCIAL_RESULT }o--o{ ANNUAL_GOAL : informs

  TENDER ||--o{ TENDER_REQUIREMENT : checks
  TENDER ||--o{ TENDER_GUARANTEE : secures
  TENDER ||--o{ TENDER_TASK_LINK : schedules
  TASK ||--o{ TENDER_TASK_LINK : supports
  TENDER ||--o{ TENDER_ACTIVITY : records
  TENDER ||--o| TENDER_SUBMISSION : finalizes
  TENDER ||--o{ LETTER : correspondence
  TENDER_GUARANTEE }o--o| DOCUMENT : attaches
```

## Major relationship narratives

### Commercial delivery

`Customer → Lead → RFQ → Quotation → Contract → Project → Task → Finance` is a traceable funnel. A customer can have many leads; a qualified lead can produce RFQs; an RFQ can have multiple quotations and versions, but only an accepted quotation may create a contract. A contract may authorize one or more projects. Project tasks capture delivery effort and can link to approved costs, billable work, invoices, payments, and recognized financial results. Preserve a snapshot of accepted commercial terms so later customer or price changes cannot rewrite history.

### People lifecycle

`Candidate → Recruitment → Employee → Employment Contract → Department → Task → KPI → Leave → Payslip` represents the lifecycle, not a mandatory single linear chain. Candidates apply to requisitions through recruitment applications; a successful application creates or links an employee record. Employees can have multiple time-bounded employment contracts and department assignments. Tasks and KPI assignments tie performance to work. Leave requests affect payroll inputs; a payslip is a period-specific immutable payroll output.

An employee is not an Auth user. `auth.users` owns credentials; `profiles` owns application identity; `employees` owns HR data. `employee_access` is a one-to-one, auditable bridge (`employee_id` + `profile_id`) with provisioning method, activation state, invitation timestamps, and suspension/end dates. `profiles.password_change_required` is a control flag only; no password or reset token is stored in PostgreSQL.

### Strategy execution

`Company Strategy → Annual Goal → Department Goal → Initiative → Project → Task → KPI → Financial Result` aligns work to outcomes. Goals may have several KPIs, and KPIs may be assigned to people, teams, departments, projects, or initiatives. Financial results are periodized facts attributed through explicit allocation records, rather than assuming a one-to-one link.

## Supporting conceptual entities

- `approval_request`, `approval_step`, `approval_decision`: reusable approval workflow for quotations, expenses, leave, contracts, and plans.
- `attachment`, `document_template`, `generated_document`: files and versioned templates stored in Supabase Storage with metadata in Postgres.
- `conversation`, `message`, `rfq_intake`: chat ingestion and human-reviewed RFQ extraction.
- `expense_request`, `expense_line`, `budget`, `budget_allocation`, `finance_transaction`, `invoice`, `payment`.
- `audit_event`, `outbox_event`, `notification`, `comment`, `tag`.

## Tender management domain

`tenders` is the bounded tender register. Each tender owns a mandatory/optional
submission checklist, one or more security records (`tender_guarantees`), links
to existing `tasks` through `tender_task_links`, and an activity timeline. GO
decisions unlock the active preparation workspace without cloning the tender.
New GO decisions do not copy crawled requirements into the checklist; the
existing `add_tender_requirements_on_go` trigger target is now a no-op, while
all existing user-created checklist rows remain intact. Requirement assignment,
due-date, and review state extend the existing checklist rows.
Technical and financial offers live in `tender_offers`, keyed by tender and
offer type; `tender_offer_versions` keeps append-only content snapshots. Financial
offer rows are additionally gated by `tender.view_financial_offer`, independently
of basic tender read access. Offer state transitions are limited to draft →
review → approved/changes requested and are checked in the database. A submitted
tender cannot have its offer content or history changed. A submission letter is
an existing `letters` row linked by `letters.tender_id`;
the tender does not duplicate the correspondence model. `tender_submissions`
stores one immutable final snapshot and SHA-256 content hash per tender. The
database unique constraint prevents two references within one workspace and
the unique tender submission constraint prevents a second final submission.
Guarantee expiry, responsible-user, tender deadline, and status indexes support
the role dashboards without loading the full register. Tender submission records
may link to the sent mailbox message through `tender_submissions.email_message_id`;
the final JSON snapshot also retains selected file IDs and method/location data.
Migrations `20261219124000_atomic_tender_submission.sql`,
`20261219124500_tender_submission_integrity.sql`, and
`20261219125000_tender_submission_activity.sql` finalize the tender and store
its immutable snapshot in one transaction. The database checks
GO/active state, submit permission, mandatory checklist completion, available
selected files, approved offer status, and that the offer snapshot matches the
locked canonical offer rows. This prevents a partial submission record and
serializes concurrent offer/checklist edits with finalization. Postgres computes
the SHA-256 value from the stored JSONB snapshot rather than trusting a
caller-supplied hash. A database trigger writes the submission timeline event
inside the same transaction.

Migration `20261222080837_tender_requirement_review.sql` extends the existing
`tender_requirements` rows with a review workflow. Editors can submit attached
checklist files; `tender.offer_review` reviewers approve or return them with a
note. Editing a requirement or replacing its attachment clears prior approval.
RLS and database triggers prevent review-field spoofing and block checklist
updates/deletes after submission, close, or archive. A trigger on
`tender_submissions` independently verifies that every selected file belongs to
the tender, remains attached, and is approved before it preserves the snapshot.

The `tender_delete` policy permits permanent deletion only while `status =
'DRAFT'`, the tender is active and undecided, and the actor has `tender.delete`
in the tender's workspace. A database trigger independently rejects deletion
of archived or decided tenders and prevents removing a draft while a checklist
attachment is still linked. Submitted tenders also remain protected by the
existing immutable-submission trigger. `tender_decision_history` stores
append-only GO/NO-GO/archive/restore events; `tenders.decision_status` and
archive metadata expose the current state. Narrow authenticated RPCs validate
permissions and are the only path for those state transitions. The existing
`tender_reminder_events` table also stores unique, deadline-specific reminder
jobs with their scheduled time and delivery state; a Supabase Cron worker
creates Noren notifications and lets the Telegram outbox dispatch asynchronously.

Payroll edits remain in the existing `payroll_cycles`/`payslips` model. The
application spreadsheet editor updates only draft/submitted, unpublished slips;
published cycles remain protected by the existing payroll transition/RLS rules.

## Implemented domain inventory

The implemented inventory covers identity/RBAC (`profiles`, roles, permissions, user-role joins); HR/recruitment/leave/payroll; strategy, goals, initiatives and KPIs; CRM, consultation and partner enquiries; RFQ, quotations and contracts; projects, milestones, tasks and comments; finance, budgets, expenses, invoices and payments; CMS content; and platform documents, notifications and audit events. The conceptual ERD above groups these implementation tables by bounded context.

Identifiers required by the master specification—`BTNR-CHAT-YYYY-XXXXX`, `BTNR-RFQ-YYYY-XXXXX`, `BTNR-QTN-YYYY-XXXXX`, `BTNR-CTR-YYYY-XXXXX`, `BTNR-EMP-YYYY-XXXXX`, and job application references—should be generated transactionally from organization/year sequences, protected by unique constraints, and never used as the sole authorization secret.

## Data integrity rules

- Enforce allowed state transitions in database functions or carefully permissioned transactional server operations.
- Accepted quotation version, signed contract version, and finalized payslip are immutable; corrective records supersede them.
- A project’s commercial linkage is optional only for internal projects and must be explicitly classified.
- A user identity, employee, candidate, customer contact, and vendor contact are distinct roles linked through a party/contact design if a shared-party abstraction is later approved.
- Avoid a universal polymorphic foreign key for core accounting links; use typed link tables for integrity and reporting.
- Financial management is operational/management finance, not a statutory-accounting replacement; approved records alone feed official financial KPIs.

## Identity and communication extensions

The control plane adds `profiles.account_type` and `roles.role_type` to keep staff and customer identities distinct. `user_permissions(user_id, permission_id, is_allowed)` is an explicit override layer above role bundles; a false row revokes a role-derived capability and an absent row falls back to the role. A customer account receives a customer role plus a `customer_portal_access` row, while a staff account may optionally be provisioned with an `employees` row using the Betanor 8-hours-per-day, Monday-to-Friday schedule.

Auth administration is intentionally not a public table operation. The `admin-user-management` Supabase Edge Function validates the caller, uses the server-only service key to create/update/delete `auth.users`, writes the linked profile and role, provisions customer/employee records, and appends an `audit_events` record. Auth UUIDs are therefore generated by Supabase and returned to the administrator only after a successful transaction.

`chat_conversations` remains the shared persistence layer. `conversation_type` distinguishes `customer_support`, `staff_group`, `staff_direct`, `staff_channel`, and `telegram_group`. Customer-facing queries are separated from staff collaboration in the UI and remain protected by customer-scoped RLS; customer rows never expose staff conversations. Direct, group, and channel rows use `chat_conversation_participants`; staff users must be active, have `chat.internal.read`, and be a participant. `chat.manage` does not grant access to an unrelated private or group conversation. Telegram group access retains its workspace permission and dedicated reply authorization. Conversation archive/trash state is soft state (`archived_at/by`, `deleted_at/by`); deleted history remains recoverable, while customer reads and guest-token RPCs stop exposing trashed support conversations. Ticket-linked conversations can be archived but not trashed, preserving the support ticket record.

The chat migrations add nullable `chat_messages.project_id` for project activity links, reply links and live revision counters for poll votes and reactions. `chat_message_pins` reference both the source message and conversation and cascade with deletion of either; pin reads/writes now use the same conversation participant boundary, so chat managers cannot inspect pins in unrelated DMs. `chat_channels` stores channel metadata against the canonical conversation. `chat_presence_preferences` stores each staff member's availability/privacy choices. `chat_user_folders` and `chat_user_folder_items` are private, per-user organization shortcuts. `chat_scheduled_messages` stores timezone-aware scheduled text and is delivered by an idempotent `pg_cron` worker that rechecks active account and current membership. `chat_polls`, `chat_poll_options`, and `chat_poll_votes` store poll definitions and votes; vote details are not table-readable by clients and aggregate results are returned by an authorized RPC. `chat_message_reactions` is participant-scoped. Group member management and channel creation use authenticated RPCs; the participant table remains inaccessible to direct client queries. These additions preserve existing conversations and messages.

Staff online/offline indicators use `chat_staff_presence`, a one-row-per-profile heartbeat table. Only `heartbeat_chat_staff_presence()` can write timestamps; it derives the authenticated actor and workspace server-side and requires active staff plus `chat.manage` or `chat.internal.read`. RLS limits reads to active staff in the same workspace, and Postgres Changes payloads inherit that table RLS. Heartbeats expire from the UI after two minutes. `chat_edit_message` preserves message revisions; `chat_delete_message` redacts text and drops attachment metadata while retaining the revision audit. Whole-conversation archive/trash is reversible and never hard-deletes records. These chat changes have been verified in the production schema.

## Support domain (planned Phases B–H)

Support extends the canonical customer instead of creating a second customer identity:

```mermaid
erDiagram
  CUSTOMER ||--o{ SUPPORT_CONTACT : has
  CUSTOMER ||--o{ SUPPORT_CONTRACT : buys
  SUPPORT_CONTRACT ||--o{ SUPPORT_SLA : defines
  CUSTOMER ||--o{ SUPPORT_TICKET : raises
  SUPPORT_TICKET ||--o{ SUPPORT_TICKET_MESSAGE : contains
  SUPPORT_TICKET ||--o{ SUPPORT_ASSIGNMENT : assigned_to
  SUPPORT_TICKET ||--o{ REMOTE_SUPPORT_SESSION : schedules
  SUPPORT_TICKET ||--o{ ONSITE_SUPPORT_VISIT : schedules
  SUPPORT_TICKET ||--o{ VIDEO_SUPPORT_SESSION : enables
  SUPPORT_TICKET }o--o| SUPPORT_ASSET : concerns
  SUPPORT_TICKET ||--o{ SUPPORT_STATUS_HISTORY : records
  SUPPORT_TICKET ||--o| SUPPORT_RATING : receives
  EMPLOYEE ||--o{ SUPPORT_ASSIGNMENT : works
  PROFILE ||--o{ NOTIFICATION : receives
```

The production schema uses `support_sla_policies`, `support_contracts`, `support_tickets`, append-only `support_ticket_events`, `support_sessions`, `support_assets`, `support_schedule_entries`, `support_lifecycle_records`, `support_task_links`, `support_notification_preferences`, and `support_notification_outbox`. It references the canonical `customers`, `employees`, `contracts`, `projects`, `tasks`, `documents`, `chat_conversations`, and `notifications`; it does not create duplicate customer or staff identity tables.

Support ticket numbers (`BTNR-TKT-YYYY-XXXXX`) and guest request numbers (`BTNR-SUP-YYYY-XXXXX`) must be generated by server-side sequences/RPCs. Customer-facing policies must be tenant- and portal-access-scoped; internal notes and staff assignments must never be readable by customer roles.

## Email correspondence and tender checklist extensions

email_messages stores mailbox correspondence and the existing linked-business-email log. email_mailboxes maps exactly one staff profile to the email address on that profile's Supabase Auth user, stores signature and sync cursor, and never contains a plaintext password. email_mailbox_credentials stores AES-256-GCM ciphertext only; its table is not granted to authenticated or anon roles and credential RPCs authorize the mailbox owner. The encryption key is a server-only deployment secret, separate from Supabase.

email_mailbox_settings stores organization IMAP/SMTP host, port, TLS mode and a configurable 1–50 MiB attachment limit. Defaults for Betanor's cPanel service are IMAP TLS 993 and SMTP TLS 465 on ouzo.hostns.io; administrators can change these when the provider's Connect Devices panel specifies other values. email_messages includes mailbox/folder, IMAP UID/UIDVALIDITY, received date, read/starred flags and thread parent. email_attachments stores private-storage object metadata. INBOX, SENT, DRAFTS, ARCHIVE and TRASH are portal views; archive/trash do not delete the source email on the mail server.

Conceptual relationships:

PROFILE → EMAIL_MAILBOX → EMAIL_MAILBOX_CREDENTIALS
WORKSPACE → EMAIL_MAILBOX_SETTINGS
EMAIL_MAILBOX → EMAIL_MESSAGE → EMAIL_ATTACHMENT
EMAIL_MESSAGE → EMAIL_MESSAGE (reply/thread parent)
EMAIL_MESSAGE → EMAIL_MESSAGE_LINK → LETTER / PROJECT / TASK / TENDER / QUOTATION / CONTRACT / RFQ / CUSTOMER / SUPPORT_TICKET / EMPLOYEE

Received messages are synchronized in bounded batches over IMAP; the mailbox page performs a bounded sync while open and offers a manual Sync action. The portal does not keep a permanent IMAP socket open on a serverless host. Message bodies are imported as plain text and rendered as text, not trusted remote HTML. Standard staff email RLS scopes messages to the mailbox owner or authorized workspace readers; customers receive no mailbox access. Attachment objects use a private bucket, short-lived signed downloads, per-user/message paths and Storage RLS. Submitted message content is database-protected from changes; read/star/folder metadata remains mutable.

Conceptual relationships:

PROFILE → EMAIL_MESSAGE → EMAIL_MESSAGE_LINK → LETTER / PROJECT / TASK / TENDER / QUOTATION / CONTRACT / RFQ / CUSTOMER / SUPPORT_TICKET / EMPLOYEE
EMAIL_MESSAGE → EMAIL_MESSAGE (reply/follow-up parent)
TENDER → TENDER_REQUIREMENT → optional private-storage attachment

The recipient_name on letters is nullable; organization, subject, body and signatory retain their existing validation. Tender checklist items include category, optional description, mandatory/completion flags and optional private-storage attachment metadata. The private tender checklist and email attachment buckets allow resumable uploads up to 50 MiB per file; tender read/edit access is enforced by Storage RLS and submitted tender checklist rows/files are locked. CPO and guarantee checklist rows default to optional; authorized staff may mark them mandatory when the actual tender requires it.

MAILBOX_ENCRYPTION_KEY is a server-only Vercel environment secret containing 32 random bytes (base64 or 64-character hex). Keep it stable across production instances and backups; rotating it requires re-encrypting every stored mailbox password. Each user's mail password is entered only by that user and encrypted before storage. Do not add mail passwords to profiles, logs, browser storage or shared SMTP settings.

## Employment agreement and performance extension

The extension reuses `employees`, `employment_contracts`, `departments`, `positions`, `projects`, `tasks`, `kpis`, `payroll_cycles`, `payslips`, `profiles`, `notifications`, and `audit_events`.

```mermaid
erDiagram
  EMPLOYEE ||--o{ EMPLOYMENT_CONTRACT : has
  EMPLOYMENT_CONTRACT_TEMPLATE ||--o{ EMPLOYMENT_CONTRACT : seeds
  EMPLOYMENT_CONTRACT ||--o{ EMPLOYMENT_CONTRACT_VERSION : snapshots
  EMPLOYMENT_CONTRACT ||--o{ EMPLOYMENT_CONTRACT_SIGNING_REQUEST : executes
  EMPLOYMENT_CONTRACT_SIGNING_REQUEST ||--o{ EMPLOYMENT_CONTRACT_SIGNATURE_EVENT : records
  EMPLOYMENT_CONTRACT ||--o{ EMPLOYMENT_CONTRACT_AMENDMENT : amends
  EMPLOYMENT_CONTRACT ||--o{ EMPLOYMENT_COMPENSATION_ITEM : prices
  EMPLOYMENT_CONTRACT ||--o{ EMPLOYMENT_COMMISSION_RULE : defines
  EMPLOYMENT_COMMISSION_RULE ||--o{ EMPLOYMENT_COMMISSION_ENTRY : calculates
  EMPLOYEE ||--o{ EMPLOYMENT_COMMISSION_ENTRY : earns
  EMPLOYMENT_CONTRACT ||--o{ EMPLOYMENT_DELIVERABLE : defines
  EMPLOYMENT_DELIVERABLE ||--o| TASK : creates
  EMPLOYMENT_DELIVERABLE }o--o| KPI : measures
  EMPLOYMENT_CONTRACT ||--o{ EMPLOYMENT_PERFORMANCE_REVIEW : reviewed
  EMPLOYMENT_PERFORMANCE_REVIEW ||--|{ EMPLOYMENT_PERFORMANCE_REVIEW_ITEM : scores
  EMPLOYMENT_PERFORMANCE_REVIEW ||--o{ EMPLOYMENT_REVIEW_NOTICE_EVENT : reminders
  KPI ||--o{ EMPLOYMENT_PERFORMANCE_REVIEW_ITEM : measures
  EMPLOYMENT_DELIVERABLE ||--o{ EMPLOYMENT_PERFORMANCE_REVIEW_ITEM : evidences
  EMPLOYEE ||--o{ PAYSLIP : receives
  PAYROLL_CYCLE ||--o{ PAYSLIP : contains
  PAYSLIP ||--o{ EMPLOYMENT_COMMISSION_ENTRY : pays
  WORKSPACE ||--o{ EMPLOYMENT_STATUTORY_RULE : configures
  WORKSPACE ||--|| EMPLOYMENT_REMINDER_SETTINGS : configures
  EMPLOYMENT_CONTRACT ||--o{ EMPLOYMENT_NOTICE_EVENT : reminds
```

`profiles` remains the authenticated identity and is distinct from an HR `employees` row. Employment classification, duration, work arrangement, and compensation model are stored separately. References use workspace/year/department sequences generated transactionally. Templates seed new agreements; signed agreement versions preserve a snapshot, and approved amendments create linked replacement drafts rather than overwriting signed terms.

Approved compensation items are effective-dated. Commission rules define earning basis, rates, limits, conditions, and schedule; commission entries track verified, approved, paid, rejected, and reversed states and link to an existing payslip. Source-reference uniqueness prevents duplicate earnings. Deliverables can link to existing projects, tasks, and KPIs; a linked task is created in the current task system rather than duplicated. Review items may reference KPIs/deliverables and store baseline, target, actual, frequency, weight, evidence, and calculated score; weights total 100% before submission.

Payroll remains in the existing payroll cycles and payslips. Approved compensation and commission records seed editable drafts. Effective-dated statutory rules are append-only for future dates. Publishing marks included commissions paid and creates a balanced draft finance journal for the existing Finance approval workflow; it does not post the journal automatically. Private PDF/DOCX and signed PDFs are held in a dedicated private storage bucket. Database transition functions, RLS, and storage policies protect drafts, approvals, and signed agreement content.

`employment_contracts.salary_amount` has no direct authenticated SELECT grant. A permission-checked RPC returns salary only to the employee, compensation/payroll-authorized staff, or HR management. Version snapshots and amendment JSON stay server-only, and private agreement downloads use the same compensation-aware access rule.

Email-link execution reuses each `employment_contracts` row and adds private `employment_contract_signing_requests` and immutable `employment_contract_signature_events`. Requests retain frozen agreement, employee, signatory, and company-setting snapshots; a SHA-256 hash of the single-use token; employee consent and timestamp; company signer/action and timestamp; and the final PDF path/hash. RLS denies direct table access. Only narrowly scoped RPCs can create, accept, prepare, and complete the signing request. The raw bearer token is never stored; invitation email logs omit the link. The signed PDF remains in the existing private agreement bucket. After authorized company execution, a short-lived download URL for that exact agreement is returned only through the employee-specific email-link token; the employee does not need an account to retrieve that one document. The employee’s normal self-service permission continues to control portal downloads.

Reminder preferences are workspace-scoped day-offset arrays for agreement expiry, probation end, deliverable due date, and next review. The scheduled processor creates idempotent in-app notices using the existing notification table. `employment_review_notice_events` and `employment_notice_events` prevent repeat notices for the same event/date. Offsets are editable by authorized HR/Admin users; email/Telegram channels for these new reminders are not yet wired into a delivery worker.
