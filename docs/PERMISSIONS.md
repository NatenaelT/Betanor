# Permissions and RLS Strategy

## Recruitment workflow permissions

| Capability | Recruitment manager / HR | Other staff | Public applicant | Customer account |
|---|---:|---:|---:|---:|
| View/manage vacancies, typed applicant fields, publish status, delete | Yes (`recruitment.manage`) | No | No | No |
| Create, read, update, use, and delete vacancy templates in own workspace | Yes (`recruitment.manage`) | No | No | No |
| View candidate profiles and shortlist data | Yes (`recruitment.manage`) | No | Own submission only (confirmation) | No |
| Open CV/cover-letter attachments | Yes, short-lived signed URL | No | Cannot read uploaded files after upload | No |
| Review, schedule interviews, change pipeline stage | Yes (`recruitment.manage`) | No | No | No |
| Mark candidate Hired and create/link employee record | Yes; DB trigger validates this permission | No | No | No |
| Submit an application | No login required; RPC validates vacancy, email and uploaded CV | — | Yes | Yes, same public flow |

Server actions verify an active staff role and `recruitment.manage`; Supabase table RLS remains the second authorization layer. The public application RPC is a narrow SECURITY DEFINER intake boundary: it accepts only an active/date-valid vacancy ID, valid email, uploaded private CV, optional valid cover-letter/custom files, and answers matching the saved typed schema (including choices, numeric/date/time values, and conditions). Template CRUD is workspace-scoped in RLS and independently checks linked department/position ownership in a database trigger. Storage policies prohibit public reads and updates; authorized HR receives short-lived signed attachment links. HR does not receive applicant login access automatically; hiring creates an employee profile only, after which the existing invite/account-provisioning workflow controls access.

## Noren notification access

| Capability | Active staff | Support staff | Management | Customer |
|---|---:|---:|---:|---:|
| View own notification inbox and unread count | Yes | Yes | Yes | No staff inbox |
| Mark own item read/unread | Yes | Yes | Yes | No staff inbox |
| Open linked task | Assignment or task RLS | Assignment or task RLS | Existing task RBAC/RLS | No |
| Open linked support/chat/letter/tender/project | Existing module permission and RLS | Existing scoped permissions | Existing module permission and RLS | No staff route |
| Insert a notification for someone else | No | No | No | No |

`authenticated` has no direct INSERT grant on `notifications`. Its SELECT and read-state UPDATE policies require `recipient_id = auth.uid()`. The staff Noren API checks active staff identity, filters every query by that profile and only maps links to modules in the current permission set. Customer notifications are limited to support tickets visible through their current active organization link and ticket RLS; the customer page function is `SECURITY INVOKER`, not a service-role bypass. Realtime subscriptions filter by recipient ID and cannot bypass RLS.

## Calendar access

/workspace/calendar is available to active staff accounts. The page does not
use a service-role client: each dated activity is read from its canonical
module with the user's signed-in Supabase session, and source-table RLS decides
which rows are visible. Queries are also limited to the selected month and
workspace. A visible calendar link does not grant access to an underlying
project, customer, candidate, tender, ticket, leave request, contract, or
invoice. Candidate interviews require recruitment.manage; finance dates
require finance permissions; tender and support dates require their own module
permissions; leave rows remain self/approver scoped.

task_deadline_reminder_events has RLS enabled and no browser grants. Only
database triggers and the scheduled security-definer worker can maintain it.
The worker resolves recipients from current task assignments and active staff
profiles, and inserts TASK_DUE into the existing recipient-bound notification
system. Users can still control work notification delivery through Noren's
existing preference rules; tender deadline alerts retain their tender-scoped
recipient selector.

## Initial roles

`SUPER_ADMIN`, `MANAGEMENT`, `ADMIN`, `HR_MANAGER`, `HR_STAFF`, `FINANCE_MANAGER`, `FINANCE_STAFF`, `SALES_MANAGER`, `SALES_STAFF`, `PROJECT_MANAGER`, `TEAM_LEAD`, `TECHNICAL_STAFF`, `SUPPORT_STAFF`, `CONTENT_EDITOR`, `EMPLOYEE`, and `VIEWER` are the master-specified initial role bundles. They remain extensible and map to granular permissions such as `cms.publish`, `quotation.approve`, `task.assign`, `kpi.review`, `payroll.manage`, and `audit.read`.

Tender permissions are seeded by `202609220003_tender_management.sql`,
`202609280001_tender_delete_permission.sql`,
`20261216131305_tender_registered_decisions_deadlines.sql`, and
`20261219120000_tender_offer_workspaces.sql`: `tender.read`,
`tender.create`, `tender.edit`, `tender.delete`, `tender.manage_guarantees`,
`tender.submit`, `tender.view_all`, `tender.decide`, `tender.archive`, and
`tender.restore`, `tender.offer_review`, and `tender.view_financial_offer`.
The atomic submission, snapshot integrity, and activity migrations are
`20261219124000_atomic_tender_submission.sql`,
`20261219124500_tender_submission_integrity.sql`, and
`20261219125000_tender_submission_activity.sql`, and
`20261222080837_tender_requirement_review.sql`.
They are workspace-scoped through `private.has_permission`;
`tender.read` is assignment/owner scoped while `tender.view_all` is reserved for
management/admin roles. Guarantee writes require `tender.manage_guarantees` and
final snapshots require `tender.submit`. Only `SUPER_ADMIN` and `ADMIN` receive
`tender.delete`; `SUPER_ADMIN`, `ADMIN`, and `MANAGEMENT` receive decision,
archive, and restore permissions. PostgreSQL requires authorized decision RPCs
for GO/NO-GO and archive fields, keeps decision history append-only, and still
blocks deletion or updates to a tender after its final submitted snapshot is
recorded. `tender.offer_review` controls approval/return status; technical and
financial authoring requires `tender.edit`, while financial reads additionally
require `tender.view_financial_offer`. Offer RLS repeats these checks so hiding
the tab does not expose confidential prices through direct API/database calls.
Checklist-file review uses the same `tender.offer_review` permission. Editors
can request review, reviewers can approve or request changes, and changing the
requirement or its attachment resets approval. RLS and triggers lock checklist
updates/deletes after final submission, closure, or archive; a database trigger
also rejects any final snapshot that includes an unapproved attachment.

## Authorization model

### IT Support permissions (production migration applied 2026-09-23)

`IT_SUPPORT_TECHNICIAN` receives only `support.read` and `support.respond`; ticket RLS additionally scopes visibility to tickets assigned to the employee linked to `auth.uid()`. `SUPER_ADMIN` and `ADMIN` receive the `support.*` capabilities, including assignment, configuration and reporting. Customer roles receive only `customer.support.read/create/respond`, and customer ticket rows are checked through `private.customer_portal_has_access(customer_id)`. Internal support activity is separately guarded by `support.internal_note`; customer messages are always non-internal. Assignment, status transitions, and customer resolution confirmation are enforced by narrow authenticated RPCs, not direct table updates. The video provider button remains disabled until a provider is configured. Telegram linking and preferences are profile-scoped; bot administration requires `settings.manage`, internal staff conversations require `chat.manage`, support ticket replies require the assigned `support.respond` scope or `support.view_all`, and customer conversations require a matching active customer portal access record. Internal notes are not bridged. The service-role Edge Function independently verifies signed Betanor sessions for user actions and a Vault-held transport secret for Telegram webhooks/dispatch.

Authorization has three layers: Supabase Auth identifies a user; an organization membership assigns one or more roles; PostgreSQL RLS restricts rows by organization and responsibility. Role names below are proposals. Permission grants should be capability-based, with role bundles stored in database configuration or version-controlled seed data.

Phase 5 implements this model with a secure `auth.users → profiles` trigger, 18 seeded system roles (including staff/customer role typing), 40 capability records, and database-held role assignments. Identity metadata may set a display name, but never grants a role or permission. The permission helper is in a non-exposed `private` schema, executes with a fixed search path, and is used only by RLS policies.

The role matrix is a capability summary; its columns are mapped to the master-specified role bundles above during Phase 5.

| Capability | Platform Admin | Org Admin | Sales | Delivery | HR | Finance | Strategy | Manager | Employee | Customer |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Organization, roles, integrations | manage | manage | — | — | — | — | — | — | self | — |
| Customers, leads, RFQs | all | all | manage | read assigned | — | read billing | read summary | read team | — | own only |
| Quotations and revisions | all | all | manage | read linked | — | read approved | read summary | approve scoped | — | accept own |
| Contracts and projects | all | all | read | manage | staffing read | financial read | read summary | manage own/team | assigned tasks | own contract/project read |
| Tasks and comments | all | all | read | manage | read assignments | read cost context | read KPI links | team manage | own manage | project visibility only |
| Candidates and recruitment | all | all | — | — | manage | — | — | hiring scoped | — | — |
| Support tickets, chat and sessions | all | all | — | — | — | — | — | assigned/team | assigned only | own customer only |
| Support contracts, SLAs, assets and schedule | all | all | — | — | — | — | — | scoped read | assigned read | own summary |
| Employees, contracts, leave | all | all | — | staffing read | manage | payroll input read | KPI read | approve team leave | self only | — |
| Payroll and expenses | all | all | sales expenses | project expenses | payroll input | manage | financial result read | approve scoped | own requests/payslips | — |
| Strategy, goals, KPIs | all | all | contribute | contribute | people KPI contribute | financial input | manage | team goals/KPIs | own KPIs | — |
| Audit and security logs | read | read scoped | — | — | HR scoped | finance scoped | — | — | — | — |

`all` is organization-scoped; platform administration should only exist for a trusted internal operator and is not a normal customer-organization role.

## RLS policy pattern

1. Enable RLS on every public-schema tenant table.
2. Require `organization_id` and use a security-definer membership helper that validates `auth.uid()` membership without recursive policy evaluation.
3. `SELECT`: permit organization membership plus record-specific filters (assigned employee, manager chain, customer portal relationship).
4. `INSERT/UPDATE/DELETE`: require both membership and named capability; use `WITH CHECK` to prevent changing tenant ownership or impersonating approvers.
5. Customer-portal rows use a separate portal membership/contact mapping and must never receive staff privileges.
6. Storage buckets use object paths prefixed by organization and policies that mirror document access records.
7. Service-role access is server-only, logged, and restricted to approved jobs; no browser client gets it.

### Current Phase 5 access surface

- Public visitors can read only published CMS records; operational records remain non-readable.
- Every authenticated user receives a matching profile automatically, but no workspace placement or role automatically. A trusted administrator must create the employee record and role assignment.
- Signed-in staff can read their own profile, notifications, employee record, leave requests, and payslips. They can create or revise only their own draft leave request.
- Staff holding `leave.approve` can review and approve/reject submitted leave requests within their authorized workspace. Staff holding `payroll.manage`, `hr.read`, `hr.manage`, or `users.manage` receive only the narrow data reads expressly defined for those capabilities.
- CRM, commercial, projects, finance, recruitment, documents, audits, and write-capable CMS data remain deny-by-default until their module-specific implementation phase.

People-module enforcement now follows the same least-privilege model: `hr.read` can read employee and contract records, `hr.manage` can create/update employee profiles, positions, contracts, vacancies, candidates, and applications, and `recruitment.manage` can operate the recruitment pipeline. HR can read eligible staff profiles to link an employee to an authenticated portal account. Employees can read their own profile/contract and request leave with `leave.request`; an immediate manager can move a direct report's submitted leave to `in_review`, while HR (`hr.manage`) is required to approve or reject. Public visitors can only read currently active, date-valid job openings and can submit applications through the validated public RPC; candidate records remain hidden from anonymous and non-HR roles.

### Phase 7 CMS access surface

- `industries`, `services`, `case_studies`, and `insights` now use RLS-backed editorial permissions. Public visitors retain read access only to active/published records.
- A CMS writer (`cms.write`) can read the editorial collections and create or revise a draft. A CMS publisher (`cms.publish`) can release a record and set its publication time.
- Every CMS insert and update is recorded in `audit_events` with the actor, entity, action, slug, status, and publication timestamp. The audit trigger has a fixed safe search path and cannot be invoked directly by browser roles.

### Phase 8 catalogue access surface

- `product_categories` and `products` follow the same `cms.read`, `cms.write`, and `cms.publish` access model as the Phase 7 editorial collections. This avoids duplicate role assignments and lets a later catalogue-specific role be added only if the business requires it.
- Category and product writers can create and revise drafts; publishers control release. Public callers can select only active records with a publication timestamp.
- Catalogue writes use the protected CMS audit function and have no browser delete permission, preserving a traceable commercial catalogue history.

### Phase 18 finance access surface

- `finance.read` can read the workspace finance dashboard, categories, vendors, budgets, expenses, invoices, invoice lines, payments, and the employee/project/customer labels needed for reconciliation.
- `finance.create` can create and revise finance records; `finance.approve` can approve budgets, expenses, and invoices. Expense requesters receive `expense.request` and can submit only their own draft/submitted requests.
- Expense approvals record the decision and timestamp in `expense_approvals`. The approver identity is resolved from the signed-in employee profile when available; it is never trusted from a browser form.
- Invoice VAT/TIN fields are auditable evidence and configurable per invoice. The application does not claim to be a statutory fiscal invoicing device.

## Sensitive-data controls

- Payslips, compensation, bank/tax identifiers, medical/leave detail, candidate attachments, and signed contracts need narrow policies and audit reads.
- Approval decisions must bind approver identity, scope, timestamp, and decision; never trust a client-supplied approver ID.
- Use private storage buckets; issue short-lived signed URLs after a server/RLS authorization check.
- Enforce MFA for privileged roles if product tier supports it. Rate-limit public RFQ and chat intake, apply CAPTCHA/abuse controls, and validate uploads.
- Public users may only read published content, submit RFQ/consultation/job applications, start/send their own guest-chat messages, and access a specifically shared quotation. They must never list internal records or other guest conversations.

## Segregation of duties

No single ordinary role should create, approve, and pay the same expense. Finance finalization of payroll should be separated from HR data preparation; contract acceptance should preserve customer consent evidence; role changes and RLS helper changes require an audited administrator action.

## Phase A employee account provisioning

| Capability | SUPER_ADMIN | ADMIN | HR_MANAGER | HR_STAFF | EMPLOYEE |
|---|---:|---:|---:|---:|---:|
| Create/update HR employee record | yes | yes | yes | yes | no |
| Invite/provision employee account | yes | yes | yes | limited to `EMPLOYEE`/`HR_STAFF` | no |
| Assign elevated staff role | yes | yes | approval required | no | no |
| Change role/department/manager | yes | yes | yes | no | no |
| Activate/suspend/disable access | yes | yes | yes | yes, scoped | no |
| Resend invitation/password reset | yes | yes | yes | yes, scoped | self-service reset only |
| View current password | never | never | never | never | never |

The Edge Function validates the caller and selected role before calling the Auth admin API. `employee_access` is readable by the linked employee and authorized HR/users managers, but browser clients do not receive insert/update/delete grants; lifecycle writes go through the audited server function. Supabase Auth remains the only credential store. A temporary-password account sets `profiles.password_change_required` and can enter the workspace only after completing the first-login change flow.

Access status semantics:

- `pending_activation`: invitation sent; the employee has not completed activation.
- `active`: login permitted; temporary-password accounts may still be required to change password.
- `suspended`, `disabled`, `employment_ended`: Auth is banned and profile access is inactive. Historical employee, project, task, approval, letter, document, and audit rows are retained.

## Support permission catalogue (RTSL demo)

Migration `202609230001_it_support_managed_support.sql` adds `support.read`, `support.view_all`, `support.create`, `support.assign`, `support.respond`, `support.internal_note`, `support.manage_contracts`, `support.manage_assets`, `support.manage_schedule`, and `support.view_reports`, plus customer portal permissions `customer.support.read/create/respond`. `IT_SUPPORT_TECHNICIAN` gets assigned-scope read/respond only; Admin/Super Admin get the support management bundle. Customer roles never receive `support.internal_note`, employee data, or another customer's rows. Future `support.resolve`, `support.close`, `support.reopen`, and `support.start_video` capabilities are not created yet; the current status RPC enforces role and transition rules, and video is disabled until configured.

## Account-control implementation

- `profiles.account_type` is either `staff` or `customer`; `roles.role_type` makes the same distinction. The admin control panel rejects mismatched assignments, and customer accounts cannot enter `/workspace`.
- Supabase Auth identities are provisioned only by the `admin-user-management` Edge Function. It validates the caller's active `users.manage` capability, creates the Auth UUID, writes the profile, assigns a compatible role, and records an audit event. Service credentials remain inside the Edge Function.
- `user_permissions` stores explicit per-user allow/deny overrides. A matching override wins over the role bundle, so an administrator can switch any catalogue capability on or off without creating a new role. The table is RLS-protected; browser mutations go through the authenticated Edge Function.
- Customer provisioning creates the customer record and `customer_portal_access` link in the same admin flow. Revoking or deleting an identity disables the link while preserving commercial history.
- Customer support and staff collaboration share storage, not access. Customer RLS sees only its own support conversation and non-internal messages. Active staff granted `chat.internal.read` can use participant-scoped direct chats, groups, and channels. `chat.manage` controls customer-support administration, but does not bypass membership for a private staff thread or group. Telegram group replies retain their dedicated authorization check. `start_internal_direct_chat` verifies same-workspace active staff identities and creates both participants atomically; no task or topic is required. Group owners/admins manage membership; the configured `can_add_members` capability is also enforced by the membership RPC.

The chat collaboration migration keeps presence and pinned activity workspace-scoped. `list_chat_staff_roster()` checks active staff with `chat.internal.read`, returns directory/profile fields but no email addresses. `chat_staff_presence` has the same active-staff workspace restriction; its heartbeat RPC derives actor/workspace from the authenticated session. Authors can edit/delete their own customer/staff messages; `chat.manage` moderators may delete customer and staff replies only in conversations they can access. Deletion redacts content and keeps an inaccessible revision audit. Archive/trash operations use an authenticated RPC; direct threads are participant-controlled, support administration requires `chat.manage`, and ticket-linked threads cannot be trashed. Chat task creation accepts a unique `@staffname` selection but still calls `create_task_with_assignee`, which enforces task assignment permissions and sends the normal notification. Project creation requires `project.manage`; chat access never grants broader task/project access. Scheduled delivery, polls, reactions, folders, channels, and group permissions are guarded by RLS and server-side functions; the scheduled worker rechecks membership when it sends.

## Email permissions

| Role scope | Read own/participant mail | Send from registered mailbox | Connect own mailbox / signature | Configure organization mail servers | Read all workspace mail |
|---|---:|---:|---:|---:|---:|
| Super Admin | Yes | Yes | Yes | Yes | Yes |
| Admin | Yes | Yes | Yes | Yes | Yes |
| Built-in staff roles | Yes | Yes | Yes | No | No |
| Customer roles | No | No | No | No | No |

The application uses email.read, email.send, email.read_all, and email.manage. Mailbox connection and signature updates are self-scoped to the authenticated profile; a server trigger ensures the address matches auth.users.email. email.manage is required to change shared host/port/TLS/attachment-size settings; email.read_all separately controls workspace-wide message visibility. Encrypted credentials are not readable through normal table grants. Supabase RLS scopes standard staff reads to the sender/mailbox owner or a matched internal participant; only users with email.read_all can read all workspace messages. Customer users receive none of these permissions. Linking a message to a business record additionally relies on that record's existing RLS policy; no module permission bypass is added.

## Employment agreements, compensation, and performance

| Permission | Purpose | Typical grant |
|---|---|---|
| `employment.contract.read_self` | View own agreement/history | Employees |
| `employment.contract.read_all` | Read workspace register | HR, management |
| `employment.contract.manage` | Create/edit draft agreements | HR, admins |
| `employment.contract.approve` | Approve agreements/amendments | HR managers, management |
| `employment.contract.publish` | Generate/publish official documents | HR managers, admins |
| `employment.contract.sign` | Electronically sign and finalize after employee acceptance | CEO/authorized company signers |
| `email.send` + `employment.contract.publish` | Email a one-time employee signing link and branded agreement PDF | HR publishers, selected admins |
| `employment.contract.archive` | Suspend, complete, terminate, archive | HR managers, management |
| `employment.template.manage` | Manage agreement and scope templates | HR, admins |
| `employment.compensation.read` | Read compensation history | Finance, HR, management |
| `employment.compensation.manage` | Draft/approve compensation changes | HR, finance approvers |
| `employment.commission.manage` | Manage commission rules and entries | Finance, sales management |
| `employment.deliverable.manage` | Assign/review contractual deliverables | Managers, HR |
| `employment.performance.read_self` | Read own reviews | Employees |
| `employment.performance.read_team` | Read team/department reviews | Team leads, management |
| `employment.performance.manage` | Create, update, submit, approve reviews | HR, authorized managers |
| `employment.reminder.manage` | Configure agreement, probation, deliverable, and review reminder offsets | Admin, HR managers |
| `employment.statutory.manage` | Add future tax/pension rules | Finance manager, super admin |

Signed agreements, approved compensation, approved reviews, published payroll, and paid commissions are protected by database workflow/RLS controls. Employee self-service is scoped to the linked employee. The salary column is not directly readable through Supabase; a permission-checked RPC supplies it to the employee and explicit compensation/payroll/HR readers. Version snapshots, amendment payloads, and private agreement files cannot bypass that rule.
