# Tender amendment implementation progress

Source: [complete user amendment](TENDER_MODULE_AMENDMENT.md). This extends the master specification. Status: implementation in progress; not accepted as complete.

## Inspected baseline

Repository and production schema inspected. Canonical tables are tenders, tender_requirements, tender_guarantees, tender_task_links, tender_submissions, tender_activities, and tender_reminder_events. Existing company identity is stored in workspaces. No company intelligence, business license, tender lot, source ingestion, or compatibility assessment tables were found.

| Requirements | Classification | Existing implementation and remaining work |
|---|---|---|
| 1 Company intelligence | Partially implemented | Added validated administrator form and shared schema; extends workspaces with company_intelligence rather than duplicating company identity. Migration applied to production following the owner’s release authorization. AI consumption remains to connect. |
| 2 Business licenses | Missing | Registry, certificate access, renewal history, expiry reminders, and verified category mappings required. User-supplied ICT document verification must remain separate from unknown renewal validity. |
| 3–6 Divisions and taxonomy | Missing | Four divisions and all listed categories require configurable records and license mappings. |
| 7 Discovery | Configuration required | No source ingestion tables found. Authorized APIs/feeds and external credentials must be confirmed before configuration; manual import remains to implement. |
| 8–9 Classification and scoring | Missing | Lot-aware evidence scoring, configurable weights and mandatory eligibility gates required. |
| 10 Decisions | Partially implemented | GO_NO_GO tender stage exists; explicit decisions and immutable decision history required. |
| 11 Preparation | Partially implemented | Existing requirements, task links and tender stages; configurable pipeline and approval activation required. |
| 12 Documents | Partially implemented | Existing letters, PDF/Word exports and submission letters can be reused; evidence-based tender generation required. |
| 13 Compliance | Partially implemented | Existing mandatory/completed checklist and attachments; richer compliance states and review gates required. |
| 14 Finance | Partially implemented | Existing guarantees, quotations and finance; supplier comparison and landed-cost calculations required. |
| 15 Communication | Partially implemented | Existing linked email and mailbox; tender approval and attachment-separation gates required. |
| 16–17 Dashboard and details | Partially implemented | Search, status filters, pagination and separate detail page exist. Added /tenders entry redirect and company-intelligence navigation. Views, lots and assessment panels remain. |
| 18 CRUD | Partially implemented | Existing tender/checklist/guarantee operations; new entities need scoped CRUD and archive/history. |
| 19 Notifications | Partially implemented | Existing reminder events; new license, lot and workflow events and hourly intervals required. |
| 20 Security | Partially implemented | Existing RBAC/RLS retained. Company writes use settings.manage; missing tender-only workspace read policy included in migration. New entities require policies and audit history. |
| 21 Preservation | Implemented for this increment | No production mutations, deleted tenders, credential changes, or duplicated domain modules. |
| 22–23 Phases and acceptance | In progress | None of the six phases is represented as fully accepted. |

## Current files

- src/lib/company-intelligence.ts
- src/app/workspace/tenders/company/page.tsx
- src/app/workspace/tenders/page.tsx
- src/app/tenders/page.tsx
- supabase/migrations/20261214061057_tender_company_intelligence.sql

## Verification of the first increment

- TypeScript check passed.
- Targeted ESLint check passed with no findings.
- Git whitespace/error check passed.
- Production schema and existing workspace policies inspected read-only.
- Database migration applied; TypeScript and targeted lint passed. Production build and route checks are being completed. Full browser/responsive and regression acceptance remains open.

The amendment explicitly requires approval before production deployment, external credential configuration, paid integration, destructive operations, or actual tender submission. The owner authorized production deployment with “make it live”; the company-profile increment is being released. The remaining amendment features are not included in this release. No external submissions have been sent.
