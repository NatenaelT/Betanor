# Betanor system upgrade progress

Updated: 2026-12-07 (Africa/Addis_Ababa)

## Working rules

- Upgrade the existing app incrementally; preserve routes, records, permissions, UI, and integrations.
- Treat migrations as forward-only and review RLS before applying them.
- Do not post historical transactions or infer opening balances.
- Production deployment and database changes remain gated until explicitly approved against the supplied instruction.

## Specification and baseline

- Created [`BETANOR_MASTER_SPECIFICATION.md`](../BETANOR_MASTER_SPECIFICATION.md) from the user's pasted upgrade instruction, requirements in this conversation, and current repository documentation. No separate source master was provided; tax, legal, accounting, provider, and business decisions remain explicitly open in the created specification.
- Existing architecture and implementation documents were reviewed. They describe a single Betanor workspace on Next.js, Supabase, and Vercel; they state that finance is operational management finance and that statutory/accounting policy needs approved business rules.
- Baseline branch: `main`; starting commit: `dd1d536` (`Attach letter PDFs to email and improve rich editor`). Existing untracked files were preserved.
- Live Supabase project: 123 public tables; all inspected tables had RLS enabled. Existing finance has four invoices and four payments; no chart-of-account rows, journal headers, or journal lines. No production rows were changed.
- Supabase issue checks completed for security, performance, and health. Findings include 12 anon-executable SECURITY DEFINER functions, 37 authenticated-executable SECURITY DEFINER functions, 126 multiple-permissive-policy findings, 78 unindexed foreign keys, and Auth configuration warnings. These require per-function/policy review; public token/intake RPCs may be intentional. A read-only privilege query confirmed `anon` could execute `publish_payroll_cycle`; a local migration now limits it to authenticated callers while retaining its permission check.

## Module classification

| Area | Classification | Evidence / remaining work |
|---|---|---|
| Finance operations | Partially implemented | Dashboard, invoices/receipts, expenses, budgets, VAT and withholding are present. Accounting schema/UI exists, but the live chart and journal are empty. Master-spec reporting and approved account mappings are unavailable. |
| Manual journal save | Improved locally; staging verification pending | The old draft editor used separate header/delete/insert requests. The local update supports multiple balanced lines and saves them atomically. |
| Invoice register/dialogs | Implemented; source-reviewed | Search, status filtering, pagination, draggable View/Update/Delete/Print dialog, draft-only delete, and A4 print are present. Workflow/RBAC behavior still needs staging verification. |
| Invoice receipts | Improved locally; staging verification pending | Multi-receipt and collapsed entry controls existed, but the old action allowed a one-cent overage and checked balance before a separate insert, permitting concurrent over-allocation. Receipt entry is now limited to submitted/in-review/approved invoices and saved atomically under an invoice row lock. |
| Tenders | Partially implemented | Existing tender register, checklist, guarantee records, linked letter/task workflows, and immutable submission are documented. Authorized external discovery, paid integrations, and AI-assisted submission remain gated on specification, provider approval, and credentials. |
| Noren and communications | Partially implemented | Recipient-scoped notifications, chats, mailbox, and correspondence routes exist. The full requested channel/call/email automation scope is not evidenced as complete. |
| Letters, email, and print | Improved locally; end-to-end verification pending | The rich editor and A4/PDF flows exist. Plain-text conversion now keeps nested decimal, alphabetic, Roman, and bullet markers; PDF output uses WinAnsi bullets. Rich formatting through edit, save, preview, and send still needs visual staging verification. |
| Cross-module CRUD audit | In progress | The application has 61 workspace route paths. Invoice listing already uses search/status filtering, pagination, and record dialogs. A complete entity-by-entity CRUD/RBAC/RLS/mobile audit remains to be recorded. |

## Completed in this increment

- Added an atomic, permission-checked manual journal save RPC. Saving or editing the header and its balanced ETB lines now happens as one PostgreSQL function call; any failure rolls the full operation back.
- Expanded the existing journal form from one debit/credit pair to multiple account lines with live debit/credit totals and a balance check. The server and database both validate line count, account scope/status, ETB precision, and matching totals.
- Added visible success and validation/save failure feedback to the journal form.
- Made invoice receipt entry available only after invoice submission, retained the collapsed-by-default multi-receipt form, and added clear saved/validation/balance feedback while preserving the current invoice filters/page.
- Replaced the separate payment-read and insert calls with a permission-checked, row-locked RPC. It computes withholding in Postgres numeric arithmetic and rejects any amount above the exact remaining invoice balance, including concurrent submissions. Receipt dates default to Ethiopia time.
- Updated the shared rich-text-to-plain-text conversion so ordered lists retain decimal, lower/upper alphabetic, lower/upper Roman, start values, and nested numbering in email text alternatives and Word/PDF exports.
- Updated generated PDF font encoding so bullet markers remain visible; circle and square bullets use readable text-safe marks in the PDF output.
- Created this master specification and used its invoice/receipt requirements to select the next implementation increment.
- Preserved the current draft/posted state model, active-account requirement, ETB currency, and immutable posted-entry rule. No chart-of-account seed or historical posting was added.

### Files changed

- `src/app/workspace/finance/ledger/page.tsx`
- `src/app/workspace/invoices/page.tsx`
- `src/components/finance/journal-entry-form.tsx`
- `src/lib/letters/sanitize.ts`
- `src/lib/letters/pdf.ts`
- `BETANOR_MASTER_SPECIFICATION.md`
- `supabase/migrations/202612040001_atomic_manual_journal_save.sql`
- `supabase/migrations/202612040002_restrict_payroll_publish_rpc.sql`
- `supabase/migrations/202612070001_atomic_invoice_receipt.sql`
- `docs/UPGRADE_PROGRESS.md`

### Database and release state

- All three migrations are local only and have not been applied to Supabase.
- No live data, schema, privileges, records, roles, RLS policies, or credentials were changed.
- No commit, GitHub push, or production deployment was made.

## Verification

- `pnpm lint`: passed with 7 existing `<img>` optimization warnings and no errors.
- `pnpm exec tsc --noEmit`: passed after the latest changes.
- `git diff --check`: passed after the latest changes.
- `pnpm build`: blocked before app compilation because the installed `@next/swc-darwin-arm64` binary has a macOS code-signature Team ID mismatch; the WASM fallback is not installed.
- No automated test script is defined in `package.json`. Journal and receipt workflows need a staging DB migration and finance/payroll role-based verification before release.

## Next safe work

1. Review all three local migrations against a staging Supabase project, then verify journal save/edit/post, receipt installments/over-balance rejection, and payroll publish with the correct roles.
2. Verify rich email/letter formatting visually through edit, save, preview, and send; inspect generated A4 PDF and Word output, including nested lists. Complete any remaining layout and signature/stamp audit against Section 7.
3. Continue the CRUD/RBAC/RLS/responsiveness audit by business entity and inspect the remaining Supabase findings before proposing policy changes.
4. Obtain finance approval for chart-of-account structure, opening balances, historical mappings, and reporting definitions before extending the accounting model; obtain provider/credential approval before external integrations.
