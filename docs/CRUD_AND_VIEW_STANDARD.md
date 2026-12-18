# CRUD and Record View Standard

Every new module, entity, settings area, and generated workflow in the Betanor
platform must provide a complete, permission-aware record lifecycle. This is a
standing implementation requirement for future work.

## Required record actions

- **Create:** an authorized user can create a record with clear required and
  optional fields, validation, and useful success/error feedback.
- **Read:** authorized users can find permitted records in a list or register.
- **View:** every record row/card has an explicit, read-only detail view. A
  preview, edit form, status badge, or link to a generic dashboard does not
  replace this action. View complete accessible fields, relationships,
  attachments, status, and relevant history.
- **Update:** authorized users can change fields allowed by the record's
  lifecycle. Save/cancel behavior and resulting state must be clear.
- **Delete/archive:** provide the appropriate action when business policy
  allows it. Confirm within the application and update the visible register
  immediately. Use archive, void, correction, or replacement records where
  deletion would destroy business or audit history.

## Lifecycle and security

- Enforce permissions in server handlers and database RLS/RPCs; hiding a button
  is not authorization.
- Apply tenant/workspace scoping to list, view, mutation, attachment, and export
  queries.
- Preserve immutable or financially significant records. Signed, published,
  paid, submitted, or otherwise finalized records use a controlled amendment,
  reversal, or archive workflow instead of destructive editing.
- Limit update/delete to eligible states both in application logic and at the
  database boundary.
- Mask confidential fields consistently in list, detail, history, exports, and
  notifications.
- Audit high-risk create, update, approval, publish, delete, restore, and
  lifecycle transitions.

## List and detail experience

- Put a visible **View** action on each record wherever records are listed.
- Detail views must be responsive, read-only, and grouped into sensible
  sections. Include linked records and downloadable/previewable files when the
  user's permissions allow them.
- Keep create/edit forms separate from read-only detail views.
- Use server-side pagination for large collections and preserve active search
  and filters while changing pages.
- After create/update/delete/archive, the list and related counts must reflect
  the saved result without requiring a full-page refresh.

## Acceptance checklist

| Check | Required result |
|---|---|
| Create | Valid authorized input creates one correctly scoped record. |
| Read and View | Lists show only permitted records; every record opens its full read-only detail. |
| Update | Eligible records save changes; finalized records reject unsafe edits. |
| Delete/archive | Eligible records disappear from active lists; historical records remain traceable. |
| Unauthorized access | Direct API/route/database attempts are rejected by server checks and RLS. |
| Responsive use | Lists, details, dialogs, and forms work on small screens. |

## Employment module application

Employment agreements, templates, compensation items, commission rules and
entries, deliverables, performance reviews, amendments, version snapshots, and
effective-dated payroll rules follow this standard. Agreements and historical
versions remain immutable according to their lifecycle. Future-dated statutory
rules can be corrected or deleted only before they take effect.

Singleton configuration such as reminder preferences is read/update rather
than create/delete. System-owned audit entries and snapshots are read-only and
retained; their explicit View action is required.
