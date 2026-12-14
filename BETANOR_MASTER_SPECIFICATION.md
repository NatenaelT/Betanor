# BETANOR Master Specification

The tender-specific requirements are extended by [the Tender Module Amendment](docs/TENDER_MODULE_AMENDMENT.md). Track its phased implementation and outstanding acceptance criteria in [the tender amendment tracker](docs/TENDER_AMENDMENT_PROGRESS.md). The amendment's explicit approval boundaries apply to its production releases, credentials, paid integrations, destructive changes, and external submissions.

**Revision:** 1.0  
**Created:** 2026-12-07  
**Purpose:** Target capabilities for the incremental upgrade of the existing Betanor application.

## 1. Authority and scope

This specification was created from the user's pasted **Existing System Upgrade and Improvement** instruction, the requirements stated in this conversation, and the repository's current architecture, workflow, route, and database documentation. No separate master specification file was supplied. The requirements below preserve explicit user requests; decisions that need accounting, legal, security, provider, or business-owner input are listed as open and must not be guessed.

The objective is to improve and complete the operational Betanor system. It is not a rebuild, redesign from scratch, database replacement, or migration to a new platform. The running application and its existing data are the foundation.

The upgrade tracker is [docs/UPGRADE_PROGRESS.md](docs/UPGRADE_PROGRESS.md). It records implementation classification, files changed, database state, tests, limitations, and the next safe work item. Update it after each completed increment.

## 2. Preserve the existing system

Retain the current Next.js App Router application, Supabase Auth/Postgres/Storage/Realtime, Vercel deployment, established routes, branding, shared UI, permissions, integrations, and business records. Extend the current domain modules and canonical records instead of creating parallel finance, tender, chat, email, or notification systems.

Before any change, inspect the relevant UI, data model, RLS policies, permissions, server actions, APIs, and workflow. Classify the requirement as implemented, partially implemented, broken, needing improvement, missing, duplicated, or configuration-required. Make the smallest compatible change and preserve working behavior.

Never reset or recreate the database, delete production records, remove existing relationships, replace accounts, disable RLS, or automatically post historical financial activity. Preserve legal and financial history with controlled corrections, reversals, cancellation, versioning, or archive behavior where the domain already supports it.

## 3. Common record-management standard

Audit each applicable business entity for:

- Create, read, update, delete or archive, and a record detail view or **View** dialog separate from edit mode.
- Search, filters, sorting, pagination, validation, permission checks, and useful empty/error/success feedback.
- Responsive keyboard-accessible behavior and safe handling on small screens.
- Tenant scoping in PostgreSQL RLS and server-side authorization for every mutation. Hiding a button is not authorization.
- Audit history and retention appropriate to financial, legal, HR, and customer records.

Keep destructive actions visibly distinct and confirm them. Use soft delete, archive, cancellation, or a controlled reversal when required to preserve history. Do not add hard-delete behavior to posted financial, signed legal, or finalized payroll records.

## 4. Finance for Ethiopia

### 4.1 User experience and ownership

Maintain a dedicated, responsive Finance dashboard within the current workspace. Give finance staff clear, familiar labels and task-focused forms; show ETB amounts and dates consistently. The Finance Head must be able to perform the finance activities allowed by their existing assigned permissions, including reviewing and managing finance records, approvals, and reports. Preserve existing role-based access; do not create a permission bypass.

Keep the dashboard useful at mobile, tablet, and desktop widths. Load summaries efficiently, aggregate heavy analysis in the database/server where practical, and paginate operational records rather than loading unbounded history.

### 4.2 Accounting and ledger

Extend the existing chart-of-accounts, journal-entry, and journal-line tables. Support clear account setup, balanced double-entry journals with multiple debit and credit lines, draft edit/delete, approval-controlled posting, and ledger reporting by account and period. Show the debit total, credit total, and balance state before saving or posting.

Posted entries must remain immutable. Corrections must follow an approved reversal or adjustment workflow. Every journal line must use an active account in the same workspace. Database constraints/RPCs and RLS must enforce the same rules as the UI.

Do not seed a statutory chart of accounts, infer opening balances, classify historical invoices or payments, or post historical activity without finance review and reconciliation approval. The current code describes finance as operational/management finance; statutory-accounting use requires an explicit acceptance decision.

### 4.3 Invoices, receipts, VAT, and withholding

Preserve the existing invoice, invoice-line, payment, customer, and project records. The invoice register must provide search, status filtering, pagination, record view, update, permitted delete/archive, and print. Use a clear dialog with separate View, Update, Delete, and Print actions; the dialog must be movable and responsive.

Keep receipt entry collapsed/hidden by default after invoice submission. Staff should expand it only when they intend to record a receipt. Allow multiple receipt records against one invoice. Show the invoice amount, amount already received, withholding credits, and remaining balance so the cumulative receipt entries reconcile to the invoice. Validate each receipt and prevent over-allocation according to the approved settlement rules.

Capture Ethiopian TIN/VAT evidence and customer and supplier withholding information, rates, certificate references, dates, and supporting documents where applicable. Preserve both customer withholding credits and supplier withholding amounts. Do not present operational totals as filed tax returns.

Tax rates, thresholds, taxable bases, withholding exemptions, fiscal-year start, treatment of withholding against receivables, rounding, and tax-report formats must follow confirmed Ethiopian requirements and Betanor's approved finance policy. Do not hard-code an unverified legal or accounting rule.

### 4.4 Other finance records and reporting

Continue using the existing expense, approval, budget, invoice/payment, quotation, payroll-output, CPO, bank-guarantee, and financial-report records. Connect these records to finance reporting without duplicating transactions. Preserve their existing approval and permission boundaries. Add income statements, payroll posting, financial results, and KPI reporting only with approved definitions, controls, and data mappings.

## 5. Tender management

Extend the existing tender register, checklist, guarantees, linked tasks/projects, letters, documents, notifications, and immutable submission record. Do not create another tender module.

Target capabilities include authorized discovery through 2merkato and Ethiojobs, compatibility assessment, Go/No-Go decisions, requirement extraction, EOI/RFP responses, technical and financial offers, document generation, company-email drafting, submission controls, and communication history. AI-produced analysis and drafts must remain reviewable; a human with the proper permission makes Go/No-Go and submission decisions. A final tender submission must retain its immutable snapshot and audit history.

External scraping or integration, paid services, account credentials, outbound messages, and final submission require approved providers, authorization, credentials, and user review. Do not claim a source is integrated until it has been authorized and verified.

## 6. Noren and communications

Preserve canonical staff/customer conversations, chat messages, attachments, user identities, and recipient-scoped notifications. Improve the existing communication surfaces rather than duplicating them.

Target capabilities include internal messaging, customer support, document sharing, audio/video calls, personal Telegram integration, company email, notifications, and AI-assisted communication. Customer access and internal notes must remain separated by existing role and row-level policies. External delivery must be asynchronous where the current outbox supports it; failures must not corrupt or block the source business record.

Calls, new providers, broader Telegram/email automation, AI services, recording, consent, retention, and third-party credentials require owner approval and security review. Do not expose a channel as available until configured and verified.

## 7. Letters, email, signatures, and print

Improve the current letter and email editor. Rich-text formatting must retain text color, bullets, numbered lists, and common Microsoft Word-style paragraph/list options through edit, save, preview, and send. Generated documents and printable records must use A4 page dimensions and preserve page breaks and layout. Preserve Unicode text, including Amharic/Ethiopic script, in Word and PDF output; embed a suitable licensed font in PDFs when needed.

When an authorized user emails a generated letter, attach the generated PDF and make the message a usable email communication. Support electronic signing and stamping using an approved signature/stamp asset and capture the associated record/audit metadata. Do not describe an image stamp or electronic mark as a legally qualified signature unless its legal validity and signing provider have been approved.

## 8. Performance and responsive behavior

Retain the current design system and improve the existing UI. Fix broken controls, missing actions, inconsistent states, weak validation, and mobile overflow. Keep dashboards responsive. Collapse long entry forms where useful. Use server-side filtering/pagination and indexed queries, defer nonessential analysis, and lazy-load heavy features such as document editors or call providers. Optimize query count and payload size without weakening RLS or authorization.

## 9. Data, security, and migrations

Supabase Postgres remains the source of truth. Every tenant-owned table and storage path must retain appropriate RLS and workspace/user scoping. Inspect grants, RLS policies, constraints, foreign keys, triggers, and functions before changing a data boundary. Keep service-role credentials server-side only.

Use small, forward-only, backward-compatible migrations. Record the intended rollback/forward plan and verify schema, RLS, and performance behavior before application. Do not apply production migrations or change production data until the required approval and verification gate is satisfied. The migration history and checked-in SQL remain the schema source of truth.

## 10. Verification and release

For each increment, run applicable lint, type, unit/integration, role/RLS, and affected workflow checks. Verify existing routes, authentication, permissions, records, CRUD, integration behavior, financial integrity, responsiveness, PWA behavior, and production build when the local environment permits. Report checks that could not run and their exact blocker.

No increment is complete until its prior issue, preserved behavior, changes, files, database impact, tests, limitations, and release state are documented in the upgrade tracker. Production deployment is a separate approval gate; a local migration is not a live database change.

## 11. Approval gates and unresolved decisions

Pause dependent work for approval when it requires destructive database operations, a major architecture change, historical financial migration/posting, paid third-party services, external account credentials, an unverified accounting/business/legal rule, or production deployment.

Resolve and record:

1. Approved chart of accounts, account codes, opening balances, and historical transaction mapping/reconciliation owner.
2. Finance roles, approval thresholds, posting authority, fiscal-year definition, currency/rounding policy, and reversal/adjustment rules.
3. Current Ethiopian tax/VAT/withholding rules, certificate requirements, and treatment of withholding in invoice settlement.
4. Required tender sources, permitted integration method, providers, budget, credentials owner, and human approval steps.
5. Email, AI, Telegram, audio/video, e-signature, stamp, and PDF provider/retention choices.
6. Legal validity, consent, recording, document retention, and data-residency rules.
7. Brand assets and approved letterhead/signature/stamp artwork.
8. Required multi-workspace behavior, customer portal access, and final module acceptance owners.

## 12. Initial implementation baseline

The reviewed baseline had Finance dashboard, expenses, budgets, invoices/payments, VAT/withholding fields, tender register, notification inbox, chats, mailbox, letters, generated PDFs, and the role-based in-app user manual in the repository. Their presence does not by itself establish that every target workflow is complete. At that baseline, the accounting schema and ledger UI existed but the live chart and journal were empty; the finance setup increment below now fills an editable operating chart without posting balances or historical activity. The current upgrade tracker records the verified findings and delivered increments; the complete cross-module CRUD and responsive audit remains in progress. CRM provides permission-checked create, View, Update, reversible archive/restore, search, and pagination for customers, contacts, leads, and opportunities. The commercial registers support RFQ request management and status transitions, multi-line quotation draft create/edit with atomic VAT calculations, and controlled contract draft create/edit/approval. The user manual documents finance receipts and withholding, ledger controls, quotation/contract workflows, recruitment archive and restore, A4 correspondence, electronic signing/stamping, and mailbox folders. Project records now have server-side search/filter/pagination and reversible archive/restore; customer portal RLS hides archived projects and their linked tasks. The project/manual baseline release was deployed to `betanor.et` at deployment `dpl_7F4opwL14ws7FiYKorcfDcPNdrd2`; the latest recruitment release is recorded in the upgrade tracker. Broader entity/mobile review, live role-specific workflow verification, statutory finance definitions, and external provider/legal choices remain open as recorded in the upgrade tracker.

## 13. Strategy and KPI implementation update (2026-12-08)

The existing Strategy & KPIs area now manages strategies, annual goals, department goals, initiatives, and KPIs with role-scoped read access, draft-first create/update, reviewer activation, reversible archive/restore, search, status filters, pagination, and audit events. KPI owners see only their assigned records; team access is limited to the authorized workspace. No sample targets, fiscal-year rules, or financial metric mappings were invented.

## 14. Recruitment history preservation update (2026-12-08)

Vacancy records now use reversible archive/restore. The current, archived, and all-record views let HR find prior postings; server-side search covers titles/reference codes and paging runs against the full register. Archived vacancies are removed from public listings while applications, evaluations, candidate records, and applicant files remain attached. Restore returns a vacancy as a draft for review before publishing. The production Supabase policy and grants deny hard deletion of vacancies to `authenticated` and `anon`, while preserving HR's scoped update capability. See [the upgrade tracker](docs/UPGRADE_PROGRESS.md) for the migration version, verification, and deployment state.

## 15. CMS role and advertisement update (2026-12-08)

The CMS page now shows read, write, and publish actions according to the signed-in account. Legacy publish/archive server actions enforce publisher permission; draft content and advertisements remain writer-managed under existing RLS policies. Advertisements now have a draft update form, and publishing legacy content refreshes its public routes. No Supabase schema or record changes were needed. See [the upgrade tracker](docs/UPGRADE_PROGRESS.md) for verification and deployment state.

Release: commit `c07dfcc5279bd24ff2832983ccfa8684b81426b5` is live at `betanor.et` in Vercel deployment `dpl_g4RaMfnMGHUegM1CUpRJUA8JzU1i` (`READY`).

## 16. Ethiopian finance setup update (2026-12-08)

The Finance Manager can maintain finance-specific VAT/payment defaults, fiscal-year start, and invoice/expense approval thresholds from the Finance settings page. The Ethiopian federal-year default is July 8 through July 7; it remains configurable when the entity has an approved different reporting year. The finance ledger uses a 36-account editable starter chart for cash, receivables/payables, VAT, withholding, equity, income, and expenses. This template is not a statutory chart, and the migration creates no opening balances, journals, or historical transactions. Finance account actions report success/failure, and the existing rule preserves accounts referenced by journal lines. Supabase migration `20261208114925` is applied. Commit `466f36efa33a42bc19003e427cec958c8a9de8ac` is live on `betanor.et` in Vercel deployment `dpl_6XM6RDmsrAFGTKCs9BqK9crm29ra` (`READY`); the public home page returned HTTP 200 and protected finance routes redirected signed-out visitors to login. The applicable IFRS, IFRS for SMEs, or IPSAS framework and statutory account mapping remain decisions for the organization and its accountant. See [the upgrade tracker](docs/UPGRADE_PROGRESS.md) and [database reference](docs/DATABASE.md) for migration and release verification.

## 17. Tender history retention update (2026-12-08)

The tender register now permits permanent deletion only for a draft tender with no linked checklist attachment. The workspace interface and API enforce the same rule as Supabase row-level security and the database delete trigger. Submitted, evaluated, awarded, lost, cancelled, and other non-draft tenders retain their record history; staff update the record or mark it cancelled when work stops. The live policy and trigger were verified, and no tender records were modified. See the upgrade tracker for the migration version and production release.
