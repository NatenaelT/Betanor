# BETANOR — TENDER MANAGEMENT MODULE AMENDMENT

TARGET: https://betanor.et/tenders

MODE: Upgrade, Fix, Extend and Optimize

Do not rebuild the application.
Do not create a duplicate tender module.
Preserve existing records, routes, components, permissions,
integrations and working functionality.

Inspect the existing repository and database before implementing
any changes.

==================================================
1. UPDATE COMPANY INTELLIGENCE PROFILE
==================================================

Update the centralized company knowledge base used by the
tender management module and AI services.

COMPANY_INFORMATION:

  legal_name: BETANOR GENERAL TRADING P.L.C.
  legal_structure: Private Limited Company
  established: 2026
  country: Ethiopia
  city: Addis Ababa
  sub_city: Bole
  woreda: 03
  general_manager: Natenael Teketel Dole
  tin: "0108162762"
  commercial_registration: AACATB/2/0275590/2018
  website: https://betanor.et
  email: info@betanor.et
  motto: Always Welcome, Always Ready.

  positioning:
    Technology, Consultancy, Import and Retail Trading

  delivery_model:
    - Consult
    - Design
    - Source
    - Supply
    - Implement
    - Train
    - Maintain
    - Support

Store this information centrally.

Do not hardcode company information across multiple components.

Allow authorized administrators to update company information
without modifying source code.

==================================================
2. BUSINESS LICENSE MANAGEMENT
==================================================

Create or extend the existing business license registry.

LICENSE_001:

  category: ICT Consultancy
  activity_code: "86521"
  license_number: AACATB/14/673/50418338/2018
  issuing_authority: Addis Ababa City Administration Trade Bureau
  document_verification: verified
  current_validity: requires renewal status confirmation

LICENSE_002:

  category: Import Business
  activity_code: pending
  license_number: pending
  document_verification: pending
  current_validity: pending

LICENSE_003:

  category: Retail Trading
  activity_code: pending
  license_number: pending
  document_verification: pending
  current_validity: pending

Support the following fields:

- License title
- Business activity description
- Activity code
- License number
- Issuing authority
- Issue date
- Expiry date
- Renewal date
- License status
- Authorized product categories
- Authorized service categories
- Supporting documents
- Verification status
- Verified by
- Verification date
- Notes

Support full CRUD:

- Create
- View dialog
- Edit
- Archive
- Upload certificate
- Download certificate
- Renew license
- View renewal history

Automatically notify authorized users before license expiry.

Never assume that commercial registration alone authorizes
a specific licensed business activity.

Do not fabricate license codes or license numbers.

==================================================
3. COMPANY BUSINESS DIVISIONS
==================================================

Configure four primary business divisions.

DIVISION_01:
  name: Technology and Digital Solutions

DIVISION_02:
  name: Professional Consultancy and Technical Services

DIVISION_03:
  name: Import and International Sourcing

DIVISION_04:
  name: Retail and Institutional Supply

Each division must support:

- Categories
- Subcategories
- Products
- Services
- Associated licenses
- Technical capabilities
- Relevant experience
- Staff qualifications
- Supporting documents
- Active/inactive status

Make all categories configurable through the admin interface.

==================================================
4. TECHNOLOGY AND DIGITAL SOLUTIONS
==================================================

Configure the following tender matching categories.

SOFTWARE_DEVELOPMENT:

- Custom software development
- Web application development
- Mobile application development
- ERP systems
- CRM systems
- Management information systems
- Learning management systems
- Business process automation
- Website development
- Dashboard development
- Database development
- API development
- Systems integration
- AI solutions
- Software maintenance

DIGITAL_HEALTH:

- Health information systems
- Electronic medical records
- DHIS2
- OpenMRS
- Public health surveillance
- Digital health interoperability
- Health data management
- Laboratory information systems
- Health dashboards
- Digital health documentation
- Implementation support
- Digital health training

IT_INFRASTRUCTURE:

- Data center consultancy
- Server infrastructure
- Network infrastructure
- Virtualization
- Cloud infrastructure
- Storage and backup
- Disaster recovery
- Network security
- System administration
- Infrastructure monitoring

SECURITY_AND_SMART_TECHNOLOGY:

- CCTV
- Access control
- Biometric attendance
- Smart locks
- Video intercom
- Smart home automation
- Smart office solutions
- Digital signage
- Security system installation
- Security system maintenance

==================================================
5. PROFESSIONAL CONSULTANCY AND SERVICES
==================================================

ICT_CONSULTANCY:

- Digital transformation
- ICT needs assessment
- Technology strategy
- Enterprise architecture
- Software architecture
- System requirements analysis
- ICT procurement consultancy
- Technical specifications
- Technical documentation
- ICT governance
- SOP development
- System assessment
- Implementation planning

MANAGED_IT_SERVICES:

- Onsite IT support
- Remote IT support
- Help desk services
- Server administration
- Network administration
- IT asset management
- Preventive maintenance
- Corrective maintenance
- System troubleshooting
- Software configuration
- SLA-based technical support

TRAINING_AND_CAPACITY_BUILDING:

- Computer literacy
- Microsoft Office
- Microsoft 365
- Information systems
- Software user training
- Digital data collection
- Data management
- Data visualization
- System administration
- Digital health training
- Technical knowledge transfer

==================================================
6. IMPORT AND RETAIL PRODUCT TAXONOMY
==================================================

Configure the following product categories for tender discovery,
procurement matching and quotation preparation.

COMPUTERS_AND_OFFICE_EQUIPMENT:

- Laptops
- Desktop computers
- All-in-one computers
- Workstations
- Servers
- Monitors
- Printers
- Photocopiers
- Scanners
- Multifunction printers

COMPUTER_ACCESSORIES:

- Keyboards
- Mice
- RAM
- SSD
- HDD
- Processors
- Motherboards
- Chargers
- Docking stations
- Cables
- Adapters
- Toners
- Cartridges
- Printer consumables

NETWORKING_AND_COMMUNICATION:

- Routers
- Switches
- Firewalls
- Access points
- Network racks
- Structured cabling
- Fiber-optic equipment
- Communication equipment
- Network accessories

SECURITY_EQUIPMENT:

- CCTV cameras
- DVR
- NVR
- Access control equipment
- Biometric devices
- Smart locks
- Video intercom
- Security accessories

SMART_LIVING:

- Smart home devices
- Smart switches
- Smart sockets
- Smart sensors
- Home automation accessories
- Voltage protectors
- Consumer electronics
- Smart office accessories

DIGITAL_DISPLAY_AND_MULTIMEDIA:

- Digital signage
- Interactive displays
- Projectors
- Professional video cameras
- Camera accessories
- Audio equipment
- Video equipment
- Presentation equipment

POWER_AND_ELECTRICAL:

- UPS
- Voltage stabilizers
- Surge protectors
- Portable power stations
- Power backup equipment
- Power management accessories

Allow authorized staff to add additional categories.

Every product category must be mapped to its applicable
verified business license before being treated as legally
eligible for procurement or import.

==================================================
7. TENDER DISCOVERY AND SOURCE INTEGRATION
==================================================

Extend the existing tender discovery engine.

PRIMARY_SOURCES:

- 2merkato
- Ethiojobs
- Modern Tenders
- Ethiopian Electronic Government Procurement
- Manually added procurement opportunities

Support authorized authenticated access where required.

Provide secure administrator configuration for:

- Source URL
- Authentication method
- Credentials or session configuration
- Synchronization frequency
- Last successful synchronization
- Source status
- Error logs
- Manual synchronization

Store credentials securely on the server.

Never expose credentials to the frontend.

Respect source access permissions, terms of service,
rate limits and technical restrictions.

Do not bypass CAPTCHA, paywalls or access controls.

Prefer official APIs, feeds and authorized integrations.

Where automated access is unavailable, support manual
document upload and authorized URL import.

For Ethiojobs, distinguish consultancy opportunities,
procurement notices and ordinary employment vacancies.

Do not treat ordinary job advertisements as tenders.

Extract:

- Tender title
- Procuring organization
- Procurement reference number
- Source
- Original URL
- Publication date
- Submission deadline
- Clarification deadline
- Procurement category
- Procurement method
- Location
- Lot information
- Eligibility requirements
- Required licenses
- Required experience
- Technical requirements
- Financial requirements
- Bid security requirements
- Tender document fee
- Submission method
- Contact information
- Tender documents
- Amendments
- Clarifications

Prevent duplicate tender records.

Detect changes to existing tenders and deadlines.

Maintain source provenance and extraction timestamps.

==================================================
8. AI TENDER CLASSIFICATION
==================================================

Use the centralized Betanor company profile, product taxonomy,
service taxonomy and verified business licenses to classify
every discovered tender.

TENDER_TYPES:

- Expression of Interest (EOI)
- Request for Proposal (RFP)
- Request for Quotation (RFQ)
- Invitation to Bid (ITB)
- Invitation for Bid (IFB)
- Request for Information (RFI)
- Consultancy opportunity
- Equipment supply
- Software development
- Maintenance contract
- Framework agreement
- Training opportunity
- Installation contract
- International procurement

Support multilingual tender analysis:

- English
- Amharic

Support classification at individual lot level.

A tender may contain multiple lots with different
eligibility requirements.

Do not reject an entire tender simply because one lot
is unsuitable.

==================================================
9. AI TENDER COMPATIBILITY SCORING
==================================================

Implement an explainable scoring engine.

DEFAULT_SCORING_WEIGHTS:

  business_capability_match: 25
  license_compatibility: 25
  relevant_experience: 15
  technical_capacity: 10
  financial_capacity: 10
  delivery_feasibility: 10
  strategic_value: 5

TOTAL: 100

Make scoring weights configurable.

DEFAULT_RECOMMENDATIONS:

  85-100: Strong Match
  70-84: Good Match
  50-69: Conditional Match
  0-49: Low Match

For every tender or lot, generate:

- Compatibility score
- Matched business division
- Matched products
- Matched services
- License requirements
- License compatibility
- Experience requirements
- Technical capacity assessment
- Financial capacity assessment
- Delivery feasibility
- Missing qualifications
- Missing documents
- Key risks
- AI recommendation
- Recommendation explanation
- Source evidence

MANDATORY ELIGIBILITY RULES:

A high compatibility score must never override a mandatory
legal, licensing or qualification requirement.

If a required license is missing, expired or unverified,
mark the tender as requiring eligibility verification.

Do not classify it as fully eligible.

If information is missing, mark it as unknown rather than
inventing an assessment.

Distinguish:

- Company experience
- Individual staff experience
- Partner experience
- Proposed future capability

Never present individual experience as completed company
experience unless supported by evidence.

==================================================
10. GO / NO-GO DECISION WORKFLOW
==================================================

Extend the existing tender decision workflow.

DECISION_STATUSES:

- Newly Discovered
- Under AI Review
- Eligibility Verification Required
- Pending Management Review
- Go
- Conditional Go
- No-Go
- On Hold

AI provides recommendations.

Authorized management makes the final decision.

GO_ACTION:

- Approve participation
- Select eligible lots
- Assign tender owner
- Assign preparation team
- Create preparation checklist
- Create internal deadlines
- Create document workspace
- Estimate preparation costs
- Initiate financial approval where required

CONDITIONAL_GO_ACTION:

- Record missing requirements
- Assign responsible staff
- Set resolution deadline
- Require final approval before submission

NO_GO_ACTION:

Require a reason:

- License incompatibility
- Insufficient experience
- Insufficient financial capacity
- Technical incompatibility
- Unrealistic delivery schedule
- Insufficient preparation time
- Low profitability
- Excessive risk
- Strategic mismatch
- Other

Maintain complete decision history and audit trail.

==================================================
11. TENDER PREPARATION PIPELINE
==================================================

Once a tender receives Go approval, activate the
preparation workflow.

PIPELINE:

1. Opportunity approved
2. Tender document acquired
3. Requirements extracted
4. Compliance checklist prepared
5. Clarifications requested
6. Supplier quotations requested
7. Technical response prepared
8. Financial offer prepared
9. Supporting documents collected
10. Internal technical review
11. Financial review
12. Management approval
13. Ready for submission
14. Submitted
15. Evaluation
16. Awarded or unsuccessful
17. Contract initiation
18. Archived

Support configurable workflow stages.

Reuse existing tasks, projects, document management,
finance and notification modules.

Do not duplicate those systems.

==================================================
12. AI DOCUMENT GENERATION
==================================================

Generate tender-specific documents using:

- Original tender documents
- Verified company information
- Applicable licenses
- Company profile
- Verified experience records
- Staff CVs
- Product specifications
- Approved pricing
- Customer requirements
- Existing company templates

DOCUMENT_TYPES:

- Expression of Interest
- Technical proposal
- Financial proposal
- Technical offer
- Financial offer
- Proforma invoice
- Quotation
- Cover letter
- Bid submission letter
- Company profile
- Compliance matrix
- Methodology
- Implementation plan
- Work plan
- Delivery schedule
- Warranty statement
- After-sales support statement
- Supplier RFQ
- Clarification request
- Tender submission email

The AI must follow the structure required by each
procurement document.

Do not use one generic proposal format for every tender.

Support:

- Editable drafts
- Version history
- Word export
- PDF export
- Document preview
- Internal review
- Approval workflow
- Final document locking

Never fabricate:

- Previous projects
- Client references
- Manufacturer authorization
- Certifications
- Staff qualifications
- Financial statements
- Product specifications
- License information

Flag missing evidence for staff review.

==================================================
13. TENDER COMPLIANCE MATRIX
==================================================

Automatically generate a compliance matrix from
the original procurement requirements.

FIELDS:

- Requirement number
- Requirement description
- Mandatory or optional
- Betanor response
- Compliance status
- Supporting evidence
- Responsible staff
- Completion deadline
- Review status
- Notes

COMPLIANCE_STATUS:

- Compliant
- Partially compliant
- Non-compliant
- Pending verification
- Not applicable

Provide an overall readiness indicator.

Prevent final submission approval when unresolved mandatory
requirements remain, unless the requirement is legitimately
resolved or clarified by the procuring entity.

==================================================
14. IMPORT COST AND FINANCIAL OFFER
==================================================

Integrate tender financial preparation with the existing
finance, quotation and procurement modules.

Support:

- Local supplier price
- International supplier price
- Supplier currency
- Exchange rate
- FOB price
- CIF price
- EXW price
- Freight cost
- Insurance
- Customs duty
- Applicable taxes
- Clearance charges
- Bank charges
- Local transportation
- Installation cost
- Training cost
- Warranty cost
- Contingency
- Landed cost
- Profit margin
- Selling price
- VAT where applicable
- Total financial offer

Support multiple supplier quotations for each item.

Compare supplier prices, specifications, availability,
warranty and delivery periods.

Support lot-based financial calculations.

Make tax and duty rates configurable and subject to
authorized finance verification.

Do not hardcode unverified Ethiopian tax or customs rates.

Integrate with existing:

- Budget approval
- Expense management
- CPO management
- Bank guarantees
- Bid security
- Performance guarantees
- Cash flow forecasting
- Supplier payments
- Financial accounting

Prevent duplicate financial transactions.

==================================================
15. AI EMAIL AND COMMUNICATION
==================================================

Integrate tender communication with the existing
company email and Noren communication systems.

EMAIL_TYPES:

- Tender clarification
- Request for tender documents
- Supplier quotation request
- Manufacturer inquiry
- Discount negotiation
- Product availability inquiry
- Technical specification inquiry
- EOI submission
- RFP submission
- Technical offer submission
- Financial offer submission
- Tender follow-up
- Award acknowledgment
- Contract communication

AI_EMAIL_CAPABILITIES:

- Generate subject
- Generate professional email body
- Use relevant tender context
- Use appropriate company signature
- Recommend attachments
- Summarize received messages
- Extract deadlines
- Extract supplier quotations
- Draft responses
- Maintain communication history

Provide email composer with:

- To
- CC
- BCC
- Subject
- Rich text editor
- AI drafting
- Attachments
- Preview
- Save draft
- Request approval
- Send
- Delivery status

Require authorized human approval before sending
external tender submissions.

Verify recipients, attachments, file formats and
submission instructions.

Respect separate technical and financial submission
requirements.

Do not attach financial offers to technical-only
submission emails.

Track incoming and outgoing communications against
the relevant tender record.

==================================================
16. TENDER DASHBOARD AND STAFF WORKSPACE
==================================================

Improve the existing /tenders page.

Provide the following tabs or equivalent existing views:

- Overview
- Recommended Tenders
- All Tenders
- Pending Review
- Go
- Conditional Go
- No-Go
- In Preparation
- Submitted
- Awarded
- Unsuccessful
- Archived

DASHBOARD_METRICS:

- Total active tenders
- Newly discovered tenders
- High-match tenders
- Pending Go/No-Go decisions
- Upcoming deadlines
- Tenders in preparation
- Submitted tenders
- Awarded tenders
- Tender success rate
- Potential contract value
- Committed bid security
- Tender preparation expenses
- Outstanding guarantees

Support:

- Table view
- Kanban view
- Calendar view
- Search
- Advanced filtering
- Sorting
- Pagination
- Saved views

FILTERS:

- Business division
- Product category
- Service category
- Tender type
- Source
- Procuring organization
- Compatibility score
- License compatibility
- Decision status
- Preparation status
- Submission deadline
- Assigned staff
- Location
- Lot

Display tender recommendations in the staff workspace
according to user roles and permissions.

==================================================
17. TENDER DETAIL VIEW DIALOG
==================================================

Every tender must have a dedicated View dialog or
responsive detail drawer.

Do not require entering Edit mode to view information.

DETAIL_SECTIONS:

- Tender overview
- Original source
- Procuring organization
- Important dates
- Lots
- AI compatibility assessment
- License assessment
- Eligibility requirements
- Go/No-Go decision
- Compliance matrix
- Technical requirements
- Financial requirements
- Documents
- Supplier quotations
- Financial calculations
- Assigned staff
- Tasks
- Communication
- Submission history
- Activity history

AVAILABLE_ACTIONS:

- View
- Edit
- Analyze with AI
- Approve Go
- Conditional Go
- Reject No-Go
- Assign staff
- Generate documents
- Upload documents
- Request supplier quotation
- Prepare financial offer
- Compose email
- Submit for approval
- Record submission
- Archive

Actions must respect RBAC permissions.

==================================================
18. UNIVERSAL CRUD REQUIREMENTS
==================================================

Audit every entity within the tender module.

Ensure appropriate CRUD operations and View dialogs for:

- Tenders
- Tender lots
- Tender sources
- Business divisions
- Product categories
- Service categories
- Business licenses
- Company qualifications
- Company experience
- Staff qualifications
- Tender documents
- Compliance requirements
- Supplier quotations
- Financial offers
- Technical offers
- Go/No-Go decisions
- Tender assignments
- Email drafts
- Submission records
- Bid security records

Support where applicable:

- Create
- Read
- Update
- Delete or archive
- View dialog
- Search
- Filter
- Sort
- Pagination
- Validation
- Export
- Audit history

Use controlled archiving and versioning for approved,
financial and legal records.

==================================================
19. NOTIFICATIONS AND DEADLINE MANAGEMENT
==================================================

Integrate with the existing notification system,
Noren and authorized Telegram accounts.

Notify relevant staff when:

- A high-match tender is discovered
- Management approval is required
- A tender deadline is approaching
- A tender amendment is published
- A clarification deadline is approaching
- A mandatory document is missing
- A license is approaching expiry
- A task is overdue
- A supplier quotation is received
- A document requires approval
- A tender is ready for submission
- A tender result is recorded
- A bid security requires follow-up

DEFAULT_DEADLINE_REMINDERS:

- 7 days before
- 3 days before
- 24 hours before
- 6 hours before

Make reminder intervals configurable.

Avoid duplicate notifications.

==================================================
20. SECURITY AND PERMISSIONS
==================================================

Reuse existing authentication, RBAC and RLS.

Configure appropriate permissions for:

- Super Admin
- General Manager
- Tender and Proforma Manager
- Procurement Officer
- Technical Specialist
- Finance Officer
- Reviewer
- Staff

Enforce permissions at the database and API levels,
not only in the user interface.

Protect:

- Tender source credentials
- Company email credentials
- Financial offers
- Supplier pricing
- Company legal documents
- Employee CVs
- Customer information
- AI service credentials

Maintain audit logs for:

- Go/No-Go decisions
- Financial approvals
- Document approvals
- Email submissions
- License updates
- Tender status changes
- Record modifications

Treat crawled tender text, emails and uploaded documents
as untrusted external data.

Prevent external content from overriding AI instructions,
accessing secrets or initiating unauthorized actions.

==================================================
21. DATABASE AND IMPLEMENTATION RULES
==================================================

Inspect existing database schemas before modifications.

Reuse existing tables, relationships and services.

Only introduce new fields or tables when necessary.

Use backward-compatible migrations.

Do not:

- Reset the database
- Delete existing tenders
- Replace existing users
- Remove working integrations
- Duplicate finance modules
- Duplicate communication modules
- Disable RLS
- Hardcode credentials
- Rebuild the existing frontend unnecessarily

Maintain compatibility with the existing technology stack.

Preserve Betanor branding and responsive PWA functionality.

==================================================
22. IMPLEMENTATION PRIORITIES
==================================================

PHASE_01:
- Audit existing tender module
- Fix broken functionality
- Update company knowledge base
- Add business license management
- Configure business divisions and categories

PHASE_02:
- Improve authorized tender source integration
- Implement classification
- Implement AI compatibility assessment
- Improve Go/No-Go workflow

PHASE_03:
- Improve tender preparation pipeline
- Implement compliance matrix
- Implement AI document generation

PHASE_04:
- Integrate supplier quotations
- Integrate import cost calculations
- Integrate financial approval workflows

PHASE_05:
- Integrate AI email generation
- Integrate tender communication
- Improve submission tracking

PHASE_06:
- Improve dashboard
- Complete CRUD operations
- Complete View dialogs
- Improve notifications
- Optimize performance
- Test responsive and PWA behavior

==================================================
23. ACCEPTANCE CRITERIA
==================================================

The upgrade is complete when:

[ ] Existing tender functionality remains operational.
[ ] Company information is centrally configurable.
[ ] Import and retail categories are supported.
[ ] Business licenses are independently managed.
[ ] Unverified licenses are not treated as valid.
[ ] Authorized tender sources can be synchronized.
[ ] Duplicate tenders are prevented.
[ ] Tender amendments are tracked.
[ ] AI classifies tenders and individual lots.
[ ] AI compatibility scores are explainable.
[ ] Mandatory eligibility requirements are enforced.
[ ] Management can make Go/No-Go decisions.
[ ] Approved tenders initiate preparation workflows.
[ ] AI generates tender-specific document drafts.
[ ] Compliance matrices are available.
[ ] Supplier quotations are supported.
[ ] Import costs and financial offers are calculated.
[ ] Existing finance workflows are integrated.
[ ] AI-assisted email drafting works.
[ ] Authorized email submission works.
[ ] Communication history is maintained.
[ ] All applicable entities support CRUD.
[ ] All applicable records have View dialogs.
[ ] Notifications and reminders work.
[ ] RBAC and RLS are enforced.
[ ] Existing production records are preserved.
[ ] Mobile and desktop interfaces work.
[ ] Production build passes.
[ ] Regression tests pass.

==================================================
24. EXECUTION INSTRUCTION
==================================================

Begin by inspecting the existing implementation.

Classify each requirement as:

- Implemented
- Partially implemented
- Broken
- Missing
- Configuration required
- Needs optimization

Proceed with safe, incremental implementation.

Do not stop after the audit.

Require explicit approval before:

- Destructive database operations
- Major architectural changes
- Paid third-party integrations
- External credential configuration
- Production deployment
- Sending actual tender submissions

Maintain an implementation progress tracker containing:

- Requirement
- Existing implementation
- Identified issue
- Changes made
- Files modified
- Database migrations
- Test results
- Remaining blockers

FINAL DIRECTIVE:

UPGRADE, DO NOT REBUILD.
FIX, DO NOT REPLACE.
EXTEND, DO NOT DUPLICATE.
PRESERVE ALL WORKING FUNCTIONALITY.

Make betanor.et/tenders an intelligent, integrated,
license-aware tender discovery, evaluation, preparation,
financial management and submission platform.