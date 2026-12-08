# Betanor system upgrade progress

Updated: 2026-12-08 (Africa/Addis_Ababa)

## Working rules

- Upgrade the existing app incrementally; preserve routes, records, permissions, UI, and integrations.
- Treat migrations as forward-only and review RLS before applying them.
- Do not post historical transactions or infer opening balances.
- Production deployment and database changes require explicit owner authorization. The owner has authorized the current production release and incremental database changes; unresolved statutory, historical-posting, and external-provider decisions remain gated.

## Specification and baseline

- Created [`BETANOR_MASTER_SPECIFICATION.md`](../BETANOR_MASTER_SPECIFICATION.md) from the user's pasted upgrade instruction, requirements in this conversation, and current repository documentation. No separate source master was provided; tax, legal, accounting, provider, and business decisions remain explicitly open in the created specification.
- Existing architecture and implementation documents were reviewed. They describe a single Betanor workspace on Next.js, Supabase, and Vercel; they state that finance is operational management finance and that statutory/accounting policy needs approved business rules.
- Baseline branch: `main`; initial working commit: `dd1d536` (`Attach letter PDFs to email and improve rich editor`). Production `main` had advanced to `8a08066`; that newer work was merged before this release. Finance baseline release: `34bfe4b` (`Advance Ethiopia finance workflows`), deployed to `betanor.et` by Vercel deployment `dpl_7q1mYVyh4DVYx1ZPyRZihvS2ctka`. Existing untracked user files were preserved.
- Live Supabase project: 123 public tables; inspected finance tables had four invoices and four payments, with no chart-of-account rows, journal headers, or journal lines. The approved migrations added functions and changed function grants only; no business or financial rows were changed.
- Supabase issue checks completed for security, performance, and health. Before this release the checks found 12 anon-executable and 37 authenticated-executable SECURITY DEFINER functions, plus multiple-policy, unindexed-FK, and Auth configuration warnings. After the migrations, `anon` can no longer execute `publish_payroll_cycle`; the receipt RPC is authenticated-only and performs explicit user and finance permission checks. Other advisory findings remain for individual review.

## Module classification

| Area | Classification | Evidence / remaining work |
|---|---|---|
| Finance operations | Expanded | Dashboard, invoices/receipts, expenses, budgets, VAT and withholding are present. Finance Managers can maintain finance policy. The production workspace has an editable 36-account starter chart; no journal entries or opening balances have been inserted. Approved statutory mappings and reports remain open. |
| Manual journal and ledger | Deployed | Multi-line balanced drafts save atomically. Journal status cannot be changed through direct table updates; posting uses a finance-approver RPC. Register search, period filters, account movements, and paging are live. The ledger starts with 36 editable operating accounts; the live journal remains empty. |
| Invoice register/dialogs | Implemented; source-reviewed | Search, status filtering, pagination, draggable View/Update/Delete/Print dialog, draft-only delete, and A4 print are present. Live workflow and role checks have not yet been exercised with finance users. |
| Invoice receipts | Deployed; RPC grants verified | Multi-receipt and collapsed entry controls existed, but the old action allowed a one-cent overage and checked balance before a separate insert, permitting concurrent over-allocation. Receipt entry is now limited to submitted/in-review/approved invoices and saved atomically under an invoice row lock. Role-based workflow has not yet been exercised with finance users. |
| Tenders | Implemented; source-reviewed | Existing tender CRUD, checklist, guarantee records, linked letter/task workflows, and immutable submission exist. The register has server search/status filters, accurate workspace totals, validation, and guarantee update/cancel controls. Permanent deletion is now limited to attachment-free drafts in both UI/API and Supabase RLS/trigger; other tender history is retained. External discovery, paid integrations, and AI-assisted submission remain gated on provider/credential decisions. |
| Support / RTSL | Expanded; source-reviewed | Ticket intake, assignment/status workflows, customer portal, activity, and RLS are present. Register search, validated status filters, filter-preserving pagination, permission-aligned navigation, and record view/create/update/archive controls for support contracts, assets, scheduled visits, lifecycle records, and SLAs are implemented. Existing status fields retain closed, retired, cancelled, or inactive records; deletion is limited to future visits and recurring rules. Live role workflows have not been submitted with production support accounts. |
| CRM records | Deployed | Customers, contacts, leads, and opportunities have permission-checked create/update/view, reversible archive/restore, search, and pagination. Production deployment `dpl_43uh5aWvBvmq4HdJC3637CXgDQwv` is `READY` on `betanor.et`; no CRM rows were changed. |
| RFQs, quotations, and contracts | Deployed | Searchable, filterable, paginated registers; RFQ view/update/status control; multi-line VAT-aware quotation drafts with atomic saving; and controlled contract draft/approval workflows. Production deployment `dpl_DYQRXfGHnKQayynbqCHoWG1y4b6o` is `READY` on `betanor.et`. |
| Projects and tasks | Deployed | Project register filters/searches in Postgres before pagination; project records can be archived/restored without deleting milestones, tasks, or finance links. Customer portal RLS hides archived project/task rows. Deployment `dpl_7F4opwL14ws7FiYKorcfDcPNdrd2` is `READY` on `betanor.et`. |
| Strategy and performance | Deployed | Strategy, annual goal, department goal, initiative, and KPI registers now support permission-scoped read, draft create/update, reviewer activation, reversible archive/restore, server-side search/status filters, pagination, and audit events. Supabase RLS, column grants, relationship checks, indexes, and owner-label RPC are applied and verified; no records were seeded. |
| Recruitment vacancies | Implemented; source-reviewed | Server-side title/code search, pagination, and current/archived/all views; archive removes a vacancy from public listings while preserving applications, evaluations, and private files; restore returns it as a draft. The live database denies hard delete to both `authenticated` and `anon`; HR's scoped update remains available. |
| CMS and public content | Implemented; source-reviewed | CMS controls now match read/write/publish permissions, legacy publish/archive actions require publisher access, and advertisements have a draft update form. Existing RLS continues to restrict deletion to drafts/archived rows; no database change or content mutation was needed. |
| Noren and communications | Partially implemented | Recipient-scoped notifications, internal/customer chats, mailbox folders, business email, and linked correspondence routes exist. Third-party calls, broad Telegram automation, and AI channel work still depend on provider, credentials, consent, and retention decisions. |
| Letters, email, and print | Implemented; source-reviewed | The rich editor, A4/PDF/Word flows, automatic letter-PDF email attachment, and electronic signature/stamp metadata exist. Rich formatting and nested list conversion are source-reviewed; Noto Sans Ethiopic is embedded for Amharic. No live business letter was sent or signed as a test. |
| Cross-module CRUD audit | In progress | Invoice, CRM, RFQ, quotation, contract, support, project, strategy/KPI, recruitment, and CMS controls have been source-reviewed. Communications and other workspace entities still need an item-by-item review; live role-specific workflows have not been exercised with production users. |

## Completed in this increment

- Added an atomic, permission-checked manual journal save RPC. Saving or editing the header and its balanced ETB lines now happens as one PostgreSQL function call; any failure rolls the full operation back.
- Expanded the existing journal form from one debit/credit pair to multiple account lines with live debit/credit totals and a balance check. The server and database both validate line count, account scope/status, ETB precision, and matching totals.
- Added visible success and validation/save failure feedback to the journal form.
- Made invoice receipt entry available only after invoice submission, retained the collapsed-by-default multi-receipt form, and added clear saved/validation/balance feedback while preserving the current invoice filters/page.
- Replaced the separate payment-read and insert calls with a permission-checked, row-locked RPC. It computes withholding in Postgres numeric arithmetic and rejects any amount above the exact remaining invoice balance, including concurrent submissions. Receipt dates default to Ethiopia time.
- Updated the shared rich-text-to-plain-text conversion so ordered lists retain decimal, lower/upper alphabetic, lower/upper Roman, start values, and nested numbering in email text alternatives and Word/PDF exports.
- The current production PDF renderer uses WinAnsi bullet encoding; the shared text conversion now retains bullet markers for plain-text alternatives and document exports.
- Created this master specification and used its invoice/receipt requirements to select the next implementation increment.
- Preserved the current draft/posted state model, active-account requirement, ETB currency, and immutable posted-entry rule. No chart-of-account seed or historical posting was added.

### Files changed

- `src/app/workspace/finance/ledger/page.tsx`
- `src/app/workspace/invoices/page.tsx`
- `src/components/finance/journal-entry-form.tsx`
- `src/lib/letters/sanitize.ts`
- `BETANOR_MASTER_SPECIFICATION.md`
- `supabase/migrations/20261207084705_atomic_manual_journal_save.sql`
- `supabase/migrations/20261207084712_restrict_payroll_publish_rpc.sql`
- `supabase/migrations/20261207084731_atomic_invoice_receipt.sql`
- `docs/UPGRADE_PROGRESS.md`

### Database and release state

- All three migrations were applied to production on 2026-12-07 and recorded in Supabase migration history.
- Read-only verification confirms both finance RPCs exist; `anon` cannot execute them or publish payroll, and `authenticated` can execute them. No financial rows were changed.
- GitHub `main` is at commit `1025aa09d8b56501b8c3c933c335e04b05f61bdf`. Vercel deployment `dpl_3yxY1Pe3B57W57CJR4jazuPZPFmp` is `READY` and assigned to `betanor.et`.
- `https://betanor.et` returned HTTP 200 after the deployment. No financial rows were changed during release.

## Verification

- `pnpm lint`: passed with 7 existing `<img>` optimization warnings and no errors.
- `pnpm exec tsc --noEmit`: passed after the latest changes.
- `git diff --check`: passed after the latest changes.
- Vercel production build: passed on commit `1025aa0`; Next.js compiled successfully, TypeScript completed, and all 36 static pages generated.
- `pnpm build`: the local build remains blocked before app compilation because the installed `@next/swc-darwin-arm64` binary has a macOS code-signature Team ID mismatch.
- No automated test script is defined in `package.json`. The RPCs and execute grants are verified; finance/payroll role-based workflows have not been exercised with production users. No test invoices or journal records were created in production.

## Next safe work

1. Continue the entity-level CRUD/RBAC/RLS/responsiveness audit across communications and remaining workspace records; HR/recruitment, strategy, and CMS controls have now been source-reviewed.
2. Keep opening balances, historical mappings, statutory reports, and Ethiopian tax calculations on approved business rules; no historical financial rows were changed.
3. Verify email delivery and signed/stamped output only with approved provider settings and authorized signature/stamp assets; no live business letter was sent or signed as a test.

## Finance workflow increment (2026-12-07)

- Added server-side search, date/status filtering, pagination, separate record detail expansion, and account movement lookup to the journal register.
- Added chart-of-account update and unused-account delete actions; accounts referenced by journal lines are preserved. Destructive draft/account actions require an in-app confirmation.
- Added expense draft create, update, submit, view, delete, review, and supplier-withholding evidence actions. Expense approval plus its audit record now commits atomically.
- Added budget draft create, update, delete, review, and approve actions. Budget and expense management actions derive workspace/permission from the signed-in session instead of hidden form fields.
- Fixed fiscal-year budget calculations to use the workspace-configured start month/day, clamp the configured day to each month, and aggregate approved spend in Postgres for that period.
- Corrected the Finance dashboard to show fiscal-year approved spend, fiscal-year supplier withholding, approved budget baseline, and the configured start day; the prior all-time spend value was being compared with a fiscal-year plan.
- Added database column grants and permission-checked RPCs so direct table updates cannot post journals, approve budgets, change expense decisions, or submit expense drafts. Account/expense/budget deletions are limited to unused or draft records. No historical or posted finance records were edited.
- Applied the migrations to production Supabase. Verification confirms anonymous execution is denied, authenticated execution is granted for the protected workflows, and authenticated direct status-column updates are denied.

### Finance files in this increment

- `src/app/workspace/finance/ledger/page.tsx`
- `src/app/workspace/finance/page.tsx`
- `src/app/workspace/expenses/page.tsx`
- `src/app/workspace/budgets/page.tsx`
- `src/components/ui/confirm-action-button.tsx`
- `supabase/migrations/20261207104521_finance_approval_and_register_controls.sql`
- `supabase/migrations/20261207104833_finance_dashboard_fiscal_periods.sql`

### Finance release status

- Supabase recorded `finance_approval_and_register_controls` at `20261207104521` and `finance_dashboard_fiscal_periods` at `20261207104833`; local filenames now match those versions.
- The Supabase security/performance advisor still reports existing broad workspace warnings, including legacy public/authenticated SECURITY DEFINER routines and multiple permissive policies. The new finance mutation RPCs are callable only by `authenticated`, verify `auth.uid()` and the finance permission, and are not available to `anon`.
- Application lint and TypeScript checks pass. Vercel deployment `dpl_7q1mYVyh4DVYx1ZPyRZihvS2ctka` reached `READY` for commit `34bfe4bced3a60e28317f37db3ac41bb67a48723`, has the `betanor.et` alias, and `https://betanor.et` returned HTTP 200 after release. No test or financial rows were created.

## Tender register and guarantee increment (2026-12-07)

- Tender search and status filters now run in Postgres before pagination, so results cover the accessible register instead of only the currently loaded page.
- Tender pipeline totals now use workspace-scoped row counts rather than counting only the visible page. Pagination keeps filters and corrects out-of-range pages.
- Tender deadlines display in `Africa/Addis_Ababa`; currency display uses the locale consistently.
- Tender create and list APIs now validate status filters, references, text lengths, currency, dates, amounts, and workspace department relationships. Search terms are normalized before constructing PostgREST OR filters.
- CPO and bank guarantee records now expose create and update forms for their recorded fields, with status-aware badges and Ethiopian birr defaults. Draft cancellation is confirmed and retains the row as `CANCELLED`; issued or active records cannot be deleted through that action.
- Guarantee API mutations require an active signed-in user with `tender.manage_guarantees`, validate fields, scope the tender to the active workspace, reject submitted tenders, and restrict cancellation to requested or in-preparation records.
- No tender or guarantee records were created or changed during implementation. No database schema or permission changes were needed.
- TypeScript and lint pass; lint reports only the seven existing `<img>` optimization warnings. `git diff --check` passes.
- Commit `0985d0d36ea2c99ca3b78364a5750f9136b23ca0` is live on Vercel deployment `dpl_4iyVA84zNQ72izcMrKukyzb9rPHN`, state `READY`, with the `betanor.et` production alias. The signed-in live site showed the new full-register filter controls and counts; searching for `FHI360` returned 1 of 1 matching tenders, and an existing draft detail page showed the guarantee controls. No production tender or guarantee record was modified.

### Tender files in this increment

- `src/app/workspace/tenders/page.tsx`
- `src/app/workspace/tenders/[id]/page.tsx`
- `src/app/api/tenders/route.ts`
- `src/app/api/tenders/[id]/guarantees/route.ts`
- `src/components/tenders/tender-management-panel.tsx`
- `src/components/tenders/tender-detail-panel.tsx`
- `src/components/tenders/tender-guarantees-section.tsx`

## Support register, chat safeguards, and Ethiopic PDFs (2026-12-07)

- Added server-side search to applicable support lists and status filters for tickets, contracts, remote sessions, assets, lifecycle records, SLAs, and reports. Search terms are normalized before they reach PostgREST filters; UUID-only relations use exact UUID matching.
- Pagination retains the active search and status filter. Lists continue to load a maximum of 50 rows at a time and rely on existing RLS for ticket, event, session, task, and document visibility.
- Support dashboard links now follow the user's specific support permissions; a create-only role sees a ticket creation path instead of unrelated management modules.
- Chat status changes now require an active staff account in addition to chat.manage; search excludes PostgREST filter syntax and wildcard characters.
- The custom letter PDF renderer now embeds Noto Sans Ethiopic with Unicode character mapping. A rendered Amharic letter displayed its text and ordered-list numbering correctly; its PDF page media box is 595.28 × 841.89 points (A4).
- Added the SIL Open Font License text beside the bundled Noto Sans Ethiopic font. The upstream metadata identifies the font as supporting Amharic and licensing it under OFL; the license permits embedding and redistribution when bundled with its notice.
- No Supabase migration or production business-record change was needed.
- pnpm exec tsc --noEmit passes; pnpm lint has no errors and reports the same seven existing img optimization warnings. git diff --check passes.
- Release state: commit 4bbbfeda2ec1121bd8860c0d2d5a93f842d8eb68 is live on Vercel production deployment dpl_BSZp8tJifdvXXaqnUYzRuPFhh6g9, state READY, with the betanor.et alias. Vercel compiled the application, completed TypeScript, and generated all 36 static pages. The domain and bundled Noto font both returned HTTP 200. No production business records or Supabase schema were changed.

## Support record management increment (2026-12-07)

- Added a single support record API for contract, asset, visit, lifecycle, and SLA create/update operations. It checks active staff status, workspace, and the exact support-management permission on every request; Supabase RLS remains the database enforcement layer.
- Added separate View and Update dialogs, field validation, relationship checks, and action feedback to the relevant existing registers.
- Closing a support contract, retiring an asset, cancelling a lifecycle record, and deactivating an SLA retain their records. Only future appointments and recurring schedule rules can be deleted; completed and past visits are preserved.
- Added read-only, workspace-scoped RLS policies for customer and project labels needed by support managers. CRM and project edits remain under their existing permissions. Employee assignment controls appear only for users with HR/user-directory read access.
- Applied `20261207121216_support_management_context_reads` to Supabase production. Policy verification confirms the two SELECT policies exist; no support, CRM, project, or financial business rows were changed.
- `pnpm exec tsc --noEmit` passes. `pnpm lint` has no errors and retains the same seven existing image optimization warnings. `git diff --check` passes.
- The full multi-module CRUD/RBAC/RLS/mobile audit remains underway; this increment covers the specified support registers only.
- Release state: commit `063a8745dedcbe05d1898e255d60e367ccca9dc5` is live on Vercel production deployment `dpl_3NrV1jWvJawTLFo8LivrKxN7ihUo`, state `READY`, assigned to `betanor.et`. The home page returned HTTP 200 and the signed-out support register returned HTTP 307 to `/login`. No support, CRM, project, or financial business rows were changed.

### Files changed in this increment

- src/app/workspace/support/[section]/page.tsx
- src/app/workspace/support/page.tsx
- src/app/workspace/chats/page.tsx
- src/lib/letters/pdf.ts
- public/fonts/NotoSansEthiopic.ttf
- public/fonts/OFL-NotoSansEthiopic.txt
- BETANOR_MASTER_SPECIFICATION.md
- docs/UPGRADE_PROGRESS.md

## CRM record management increment (2026-12-07)

- Replaced the CRM's create-only forms and limited latest-record lists with managed registers for customers, contacts, leads, and opportunities.
- Added permission-checked create/update flows, distinct responsive View and Update dialogs, reversible archive/restore, search, workspace scoping, and paginated registers. Server actions resolve workspace and permissions from the authenticated session rather than trusting browser-supplied workspace IDs.
- Customer fields include Ethiopian TIN, VAT registration, city, sub-city, and woreda details. Amount input rejects negative, non-finite, and out-of-range values; ETB remains the default currency.
- Applied the forward-only `crm_record_archive` migration to production Supabase. It adds nullable archive timestamps and partial indexes; the existing CRM RLS policies and audit triggers remain active. No CRM, finance, project, or customer data rows were altered.
- `pnpm exec tsc --noEmit` passes. `pnpm lint` passes with the same seven existing image optimization warnings. `git diff --check` passes. The production app deployment state will be recorded after its build completes.

### CRM files changed in this increment

- `src/app/workspace/crm/page.tsx`
- `src/app/workspace/crm/actions.ts`
- `src/components/crm/crm-record-manager.tsx`
- `supabase/migrations/20261207123102_crm_record_archive.sql`
- `docs/DATABASE.md`
- `BETANOR_MASTER_SPECIFICATION.md`

### CRM production release

- Supabase recorded CRM archive migration `20261207123102`; columns and partial indexes were verified in production.
- Commit `5ff853f04010b0390b92ad9210cbf74e4fa3f0ca` is deployed on Vercel production as `dpl_43uh5aWvBvmq4HdJC3637CXgDQwv`, state `READY`, with the `betanor.et` alias. The home page returned HTTP 200; signed-out `/workspace/crm` returned HTTP 307 to `/login`.
- TypeScript and lint pass; lint reports the same seven existing image optimization warnings. No CRM business rows were changed.

## RFQ, quotation, and contract management increment (2026-12-08)

- Replaced the read-only RFQ list with workspace-scoped search, status filters, pagination, create/view/update forms, explicit status transitions, and archive/restore for rejected or cancelled requests.
- Expanded quotations from one-line create-only entry to searchable/paginated registers, separate View/Update dialogs, up to 50 editable draft lines, configurable VAT and tax-inclusive inputs, ETB default, payment/delivery terms, and submit/approve/reject actions. A permission-checked database function saves the draft header and all line items atomically. Replaced draft lines are archived; submitted and approved quotations cannot be edited through this workflow.
- Expanded contracts from create-only entry to searchable/paginated records, View/Update dialogs, Ethiopian agreement fields (language, place, governing law, TINs, expiry notice), draft submission, approval/rejection, and reversible archive of drafts. Submitted and approved contracts retain their status and cannot be edited by the draft workflow.
- Applied Supabase migrations `20261208061517` and `20261208062710`. They add archive timestamps/indexes, the authenticated-only `save_quotation_draft` RPC, and private audit triggers for RFQs, contracts, and quotation lines. Verified all archive columns/indexes and audit triggers; `anon` cannot execute the quotation save or private audit function, while `authenticated` can execute only the save RPC. No RFQ, quotation, contract, or quotation-line business records were changed.
- TypeScript and lint pass; lint reports the same seven image optimization warnings. `git diff --check` passes.
- Application release: commit `7b674e21ab64b159038ed39ebcaf3f43d2408607` is live on Vercel production deployment `dpl_DYQRXfGHnKQayynbqCHoWG1y4b6o`, state `READY`, with the `betanor.et` alias. The public home page returned HTTP 200. No production commercial records were changed.

### Commercial register files changed

- `src/app/workspace/rfqs/page.tsx`
- `src/app/workspace/rfqs/actions.ts`
- `src/components/rfqs/rfq-register.tsx`
- `src/app/workspace/quotations/page.tsx`
- `src/app/workspace/quotations/actions.ts`
- `src/components/quotations/quotation-register.tsx`
- `src/app/workspace/contracts/page.tsx`
- `src/app/workspace/contracts/actions.ts`
- `src/components/contracts/contract-register.tsx`
- `supabase/migrations/20261208061517_commercial_register_archives_and_quote_save.sql`
- `supabase/migrations/20261208062710_commercial_record_audit.sql`
- `docs/DATABASE.md`
- `BETANOR_MASTER_SPECIFICATION.md`

## Project archive, server-side register, and user manual (2026-12-08)

- Changed project deletion to reversible archive/restore. Archived projects become read-only and no longer appear in the active portfolio; milestones, project tasks, finance references, and correspondence remain intact.
- Added server-side project search and status filtering before pagination, a dedicated archived-project view, and filter-preserving page controls. Customer portal queries and RLS no longer expose archived projects or their linked tasks.
- Expanded the role-based staff manual with actionable finance steps for balanced journals, invoice CRUD/print, multiple receipts, withholding evidence, and expenses/budgets. Added commercial register guidance, project archive/restore, Word-style email/letter formatting, A4 PDF/Word output, and electronic signature/stamp instructions.
- Applied Supabase migration `20261208064537_reversible_project_archive`. Verified `projects.archived_at`, both partial indexes, and customer portal project/task policies. The migration changed no project/task/finance rows; zero projects were archived.
- Applied `20261208080125_project_archive_no_hard_delete`, removing the old project-delete policy and revoking direct DELETE grants from `authenticated` and `anon`. Production verification confirms both grants and the legacy delete policy are absent; archive/restore remains available through the permission-checked update path.
- TypeScript passes. Lint passes with the same seven existing `<img>` optimization warnings; `git diff --check` passes.
- Application release: commit `375697b20689a4862e1ff8e8b31175a7168ceaa5` is live on Vercel production deployment `dpl_7F4opwL14ws7FiYKorcfDcPNdrd2`, state `READY`, with the `betanor.et` alias. GitHub reports deployment success. The site home page returned HTTP 200, and signed-out `/workspace/projects` and `/workspace/help` returned HTTP 307 to `/login`.

### Files changed in this increment

- `src/app/workspace/projects/page.tsx`
- `src/app/workspace/projects/[id]/page.tsx`
- `src/app/workspace/projects/actions.ts`
- `src/components/projects/project-portfolio.tsx`
- `src/components/projects/archive-project-button.tsx`
- `src/app/portal/page.tsx`
- `src/lib/help-content.ts`
- `supabase/migrations/20261208064537_reversible_project_archive.sql`
- `supabase/migrations/20261208080125_project_archive_no_hard_delete.sql`
- `docs/DATABASE.md`
- `BETANOR_MASTER_SPECIFICATION.md`

## Strategy and KPI management (2026-12-08)

- Replaced the display-only KPI page with a responsive strategy workflow covering strategies, annual goals, department goals, initiatives, and KPIs. Each register has server-side search/status filtering and pagination, create/update forms, and status controls; hard delete is replaced by reversible archive/restore to retain strategy history.
- Added draft-first controls. Review permission is required to activate or deactivate records. KPI owners can read only their own assigned rows; team readers see their workspace. Parent IDs, departments, employee owners, and workspace relationships are validated by RLS-backed policies and security-definer scope helpers.
- Added an authenticated-only directory-options function for form labels, `updated_at` triggers, concise audit events, register indexes, and column-level grants without `DELETE`. Finance or statutory targets are not seeded or inferred. Ethiopian fiscal-year interpretation remains the organization's approved setting.
- Applied Supabase migration version `20261208085516` (database migration name `strategy_kpi_access_and_audit_20261208081300`). Production verification confirmed the policies and write/read privileges, all five tables have RLS plus audit/update triggers, `anon` cannot read KPI records, and strategy, goal, initiative, and KPI row counts remain zero.
- `pnpm exec tsc --noEmit` passes. `pnpm lint` has zero errors and the same seven existing image optimization warnings. `git diff --check` passes.
- Application release: commit `c07dfcc5279bd24ff2832983ccfa8684b81426b5` is live on Vercel production deployment `dpl_g4RaMfnMGHUegM1CUpRJUA8JzU1i`, state `READY`, assigned to `betanor.et`. The production home page returned HTTP 200 and signed-out `/workspace/kpis` returned HTTP 307 to `/login`.

## Recruitment history preservation (2026-12-08)

- Replaced vacancy hard deletion with reversible archive and restore. Archived vacancies no longer appear publicly; restore returns them as drafts that must be reviewed before republishing.
- Added current, archived, and all vacancy views. Archive preserves applications, evaluation scores, candidate records, and uploaded applicant documents.
- Applied Supabase migration version `20261208103016` to drop the HR vacancy-delete policy and revoke DELETE from `authenticated` and `anon`. Live verification confirms both DELETE grants are false, the old delete policy is absent, and the HR update policy remains present. No vacancy or applicant records were changed.
- TypeScript passes. Lint has no errors and retains the seven existing image-optimization warnings. `git diff --check` passes. The searchable register release, commit `29b12c134c5b4cc7eb8cc11b4b4d9716dcbad127`, is live in Vercel production deployment `dpl_7jPGovRdJ2739CGY4vRLD6DzCxom`, state `READY`, with the `betanor.et` alias. The home page returned HTTP 200; signed-out `/workspace/recruitment` returned HTTP 307 to `/login`.
- The Vercel build compiled Next.js and TypeScript and generated all 36 static pages. The local `pnpm build` remains blocked before app compilation by the installed macOS SWC binary's code-signature Team ID mismatch. No vacancy or applicant records were changed. No automated test suite was run.
- Added a role-filtered Recruitment and hiring section to the staff manual covering vacancies, rubric-based evaluation, applicant stages, templates, and safe archive/restore.
- Added Postgres-backed vacancy search by title/reference and exact-count pagination. Active and draft dashboard totals now use exact workspace-scoped counts instead of counting only the displayed page.

### Files changed in this increment

- `src/app/workspace/recruitment/actions.ts`
- `src/components/recruitment/recruitment-workspace.tsx`
- `src/lib/help-content.ts`
- `BETANOR_MASTER_SPECIFICATION.md`
- `supabase/migrations/20261208103016_recruitment_vacancy_archive_no_hard_delete_retry_202612081025.sql`
- `docs/UPGRADE_PROGRESS.md`

### Files changed in this increment

- `src/app/workspace/kpis/page.tsx`
- `src/app/workspace/kpis/actions.ts`
- `src/lib/navigation-settings.ts`
- `src/lib/help-content.ts`
- `supabase/migrations/20261208085516_strategy_kpi_access_and_audit.sql`
- `docs/DATABASE.md`
- `BETANOR_MASTER_SPECIFICATION.md`

## CMS permissions and advertisement editing (2026-12-08)

- Matched visible CMS controls to the signed-in account's read, write, and publish permissions. Server actions now check authorization before legacy content create/edit/publish/archive operations; database RLS remains the enforcement boundary.
- Added the missing update form for draft advertisements. Publishers alone see publish controls; writers can draft, edit, archive, and delete only drafts/archived advertisements under the existing RLS policies.
- Publishing legacy content now revalidates the public service, industry, and insight routes. The role-based manual explains writer and publisher responsibilities.
- No database migration or content changes were needed. TypeScript passes; lint has zero errors and the seven existing image-optimization warnings; `git diff --check` passes. No automated tests were run.

### Files changed in this increment

- `src/app/workspace/cms/page.tsx`
- `src/lib/help-content.ts`
- `docs/UPGRADE_PROGRESS.md`

## Tender deletion history protection (2026-12-08)

- Restricted permanent deletion to tenders in `DRAFT` with no linked checklist attachment. The list and detail screens hide Delete for other statuses; the API returns HTTP 409 for non-drafts; Supabase RLS and a database trigger enforce the rule if a caller bypasses the UI/API.
- Updated the in-app staff manual, workflow guide, database reference, and master specification. Non-draft records stay in history; staff can update them or mark them cancelled.
- Applied Supabase migration version `20261208110352` (`tender_draft_only_delete_20261208111700`). Production verification confirmed the scoped `tender_delete` policy, the draft-only trigger function, and 3 existing tender rows. No tender or related business records were changed.
- TypeScript passes; lint has zero errors and the seven existing image-optimization warnings. `git diff --check` passes. No automated tests were run. Commit `da997d0647f13adf31751e58c0c88bfdfdef48e2` is live on Vercel deployment `dpl_8NrsfTnen5wWbWEnT7auXxvyoaVP`, state `READY`, assigned to `betanor.et`; the home page returned HTTP 200 and signed-out `/workspace/tenders` redirected to `/login`.

### Files changed in this increment

- `src/app/api/tenders/[id]/route.ts`
- `src/components/tenders/tender-detail-panel.tsx`
- `src/components/tenders/tender-management-panel.tsx`
- `src/lib/help-content.ts`
- `supabase/migrations/20261208111700_tender_draft_only_delete.sql`
- `docs/WORKFLOWS.md`
- `docs/DATABASE.md`
- `docs/UPGRADE_PROGRESS.md`
- `BETANOR_MASTER_SPECIFICATION.md`

## Ethiopian finance policy and starter chart (2026-12-08)

- Added a Finance settings page for Finance Managers and system settings administrators. It validates VAT, payment terms, real fiscal dates, and ETB approval thresholds; the admin settings area now links to the same finance-specific page.
- Set Ethiopia's federal fiscal-year default to July 8 through July 7 and aligned the budget screen and staff guide. The reporting year remains configurable for entities with a different approved accounting period.
- Added 36 editable starter accounts covering cash, receivables, VAT input/output, withholding receivable/payable, equity, income, and expenses. This is an operating template, not a statutory chart. No opening balances, journals, or historical transactions are seeded.
- Added visible account create/update/delete/reactivate feedback. Existing database rules still block deletion when journal history references an account; staff can deactivate it instead.
- Supabase migration `20261208114925` (`ethiopian_finance_defaults_and_starter_chart`) is applied. Read-only production verification confirms fiscal start 7/8, 36 starter accounts, zero journal entries, Finance Manager policy scope, and the existing delete-only-if-unused account policy. No invoice, payment, expense, budget, journal, or opening-balance rows were changed.
- TypeScript passes; lint reports no errors and the seven existing image-optimization warnings; `git diff --check` passes. No automated tests were run. Commit `466f36efa33a42bc19003e427cec958c8a9de8ac` is live on Vercel deployment `dpl_6XM6RDmsrAFGTKCs9BqK9crm29ra`, state `READY`, assigned to `betanor.et`. The home page returned HTTP 200; signed-out Finance dashboard, ledger, and settings routes redirected to `/login`.

### Files changed in this increment

- `src/app/workspace/finance/settings/page.tsx`
- `src/app/workspace/finance/page.tsx`
- `src/app/workspace/finance/ledger/page.tsx`
- `src/app/workspace/budgets/page.tsx`
- `src/app/workspace/admin/settings/page.tsx`
- `src/lib/help-content.ts`
- `supabase/migrations/20261208114925_ethiopian_finance_defaults_and_starter_chart.sql`
- `docs/DATABASE.md`
- `docs/UPGRADE_PROGRESS.md`
- `BETANOR_MASTER_SPECIFICATION.md`
