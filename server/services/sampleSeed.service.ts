import { and, eq } from 'drizzle-orm';
import { db } from '../../src/db/index.ts';
import { knowledgeBases } from '../../src/db/schema.ts';
import { recordAuditLog } from './audit.service.ts';
import type { AuthenticatedContext, RequestMeta } from './auth.service.ts';
import type { ChunkingStrategyName } from './chunking.service.ts';
import { uploadAndIngestDocument } from './document.service.ts';
import { createKnowledgeBase } from './knowledgeBase.service.ts';
import type { CanonicalRoleName } from './rbac.service.ts';

interface SampleKnowledgeBaseSpec {
  slug: string;
  name: string;
  department: string;
  description: string;
  visibility: 'organization' | 'restricted' | 'private';
  allowedRoles: CanonicalRoleName[];
  tags: string[];
  chunkingStrategy: ChunkingStrategyName;
  documents: Array<{
    title: string;
    fileName: string;
    category: string;
    tags: string[];
    content: string;
  }>;
}

const SAMPLE_KNOWLEDGE_BASES: SampleKnowledgeBaseSpec[] = [
  {
    slug: 'hr-policies-benefits',
    name: 'HR Policies & Benefits',
    department: 'HR Policies',
    description:
      'Official company policies covering paid time off, parental leave, hybrid work schedules, home-office stipends, and corporate travel & expense reimbursement.',
    visibility: 'organization',
    allowedRoles: ['super_admin', 'org_admin', 'manager', 'employee'],
    tags: ['hr', 'leave', 'hybrid-work', 'expenses', '2026'],
    chunkingStrategy: 'structure_aware',
    documents: [
      {
        title: 'Global Leave and Hybrid Work Policy 2026',
        fileName: 'Global_Leave_and_Hybrid_Work_Policy_2026.md',
        category: 'HR Policy',
        tags: ['pto', 'parental-leave', 'hybrid', 'sabbatical', '2026'],
        content: `# Global Leave and Hybrid Work Policy (2026 Edition)

## 1. Purpose and Scope
This policy governs paid time off (PTO), sick leave, parental leave, sabbatical eligibility, and hybrid work expectations for all full-time employees across global operating entities. Effective date: January 1, 2026. Policy owner: People Operations.

## 2. Annual Paid Time Off (PTO) and Holidays
Full-time employees accrue 22 business days of paid vacation per calendar year, accrued monthly at 1.83 days per month. Unused vacation balances up to 10 days may carry over into the following calendar year; any balance exceeding 10 days is forfeited on March 31 unless prohibited by local labor law.

In addition to accrued PTO, employees receive:
- 10 regional public holidays based on primary office location.
- 12 paid sick and mental-health days per year (no doctor note required for absences of 3 consecutive business days or fewer).
- 2 paid volunteer impact days per year for registered non-profit organizations.

Leave requests of 5 or more consecutive business days must be submitted in the HRIS portal at least 15 business days in advance for manager approval.

\f
## 3. Parental Leave and Family Care
All full-time employees with at least 6 months of continuous tenure are eligible for 16 weeks of 100% paid parental leave following the birth, adoption, or foster placement of a child. Parental leave applies equally to primary and secondary caregivers and may be taken continuously or split into two blocks within 12 months of the qualifying event.

Employees returning from parental leave are entitled to a 4-week ramp-back schedule at 80% hours with 100% base compensation. Family medical care leave provides up to 4 weeks of paid leave per calendar year to care for a seriously ill spouse, domestic partner, child, or parent.

## 4. Hybrid Work and Home Office Stipend
EnterpriseIQ operates a structured hybrid model for employees residing within 45 miles of a hub office:
- Core anchor days: Tuesday, Wednesday, and Thursday in-office.
- Focus remote days: Monday and Friday remote by default.
- Flexible Work-From-Anywhere (WFA): Up to 4 weeks per calendar year from any approved jurisdiction with manager notice 14 days prior.

Every full-time employee receives a $1,200 annual Home Office and Ergonomics Stipend (reimbursed via the expense portal for monitors, ergonomic chairs, standing desks, and high-speed internet upgrades).

\f
## 5. Paid Sabbatical Program
Employees who complete 5 consecutive years of full-time service earn a 4-week fully paid sabbatical in addition to regular PTO. Sabbaticals must be scheduled at least 90 days in advance with department leadership to ensure handoff coverage. A second 4-week sabbatical is earned at the 10-year service milestone.
`,
      },
      {
        title: 'Corporate Travel and Expense Reimbursement Policy 2026',
        fileName: 'Corporate_Travel_and_Expense_Policy_2026.md',
        category: 'Finance & HR Policy',
        tags: ['travel', 'expenses', 'per-diem', 'reimbursement'],
        content: `# Corporate Travel and Expense Reimbursement Policy (2026)

## 1. Approval Thresholds and Booking Rules
All business travel must be booked through the approved corporate travel portal at least 14 days in advance whenever feasible.
- Domestic trips under $1,500 total estimated cost: Direct Manager approval required.
- International trips or any trip exceeding $1,500: Department Director or VP approval required.
- Airfare class: Standard Economy for flights under 6 hours scheduled duration. Premium Economy or Business Class is permitted for direct international flights exceeding 6 hours with VP pre-approval.

## 2. Lodging and Daily Meal Allowances
Hotel rates are capped at $275 per night (before taxes) for standard markets and $360 per night for Tier-1 cities (New York, San Francisco, London, Singapore, Tokyo, Zurich).

Daily meal per diem limits (including tax and gratuity):
- Domestic travel: $85 per day.
- International travel: $115 per day.
- Client entertainment meals require itemized receipts, attendee names, company names, and stated business purpose regardless of amount.

\f
## 3. Receipts, Deadlines, and Non-Reimbursable Items
Itemized receipts are mandatory for any single expense of $25 or more. Expense reports must be submitted within 14 business days of trip completion; reports submitted more than 45 days after the transaction date require Finance Controller exception approval.

Approved expense reports are reimbursed via direct deposit within 7 business days. Non-reimbursable items include airline lounge memberships (unless traveling 10+ trips/year with VP sign-off), personal travel upgrades, traffic fines, and alcohol exceeding 2 drinks per meal without client hospitality context.
`,
      },
    ],
  },
  {
    slug: 'engineering-security-architecture',
    name: 'Engineering & Security Architecture',
    department: 'Security & IT',
    description:
      'Production incident response SLAs, escalation runbooks, breach notification timelines, zero-trust infrastructure standards, and key rotation policies.',
    visibility: 'organization',
    allowedRoles: ['super_admin', 'org_admin', 'manager', 'employee'],
    tags: ['engineering', 'security', 'incident-response', 'sla', 'runbook'],
    chunkingStrategy: 'structure_aware',
    documents: [
      {
        title: 'Production Incident Response Runbook v4',
        fileName: 'Production_Incident_Response_Runbook_v4.md',
        category: 'Engineering Runbook',
        tags: ['sev1', 'incident', 'sla', 'gdpr', 'postmortem'],
        content: `# Production Incident Response Runbook (Version 4.2)

## 1. Incident Severity Classification and Response SLAs
Engineering On-Call and Site Reliability Engineering (SRE) classify production incidents into three severity tiers:

- SEV-1 (Critical Outage or Active Data Exposure): Complete unavailability of core customer-facing services, authentication failures affecting >10% of users, or confirmed unauthorized access to customer data.
  - Initial Acknowledgment SLA: 15 minutes (24x7 PagerDuty escalation).
  - Incident Commander Assignment: Within 20 minutes.
  - Executive & Customer Status Page Update Cadence: Every 30 minutes until mitigated.
  - Target Mitigation SLA: 4 hours.

- SEV-2 (Major Degradation): High error rates (1% to 10%), elevated p95 latency exceeding 3 seconds, or partial feature failure with a documented workaround.
  - Initial Acknowledgment SLA: 30 minutes.
  - Status Update Cadence: Every 2 hours.
  - Target Mitigation SLA: 24 hours.

- SEV-3 (Minor Defect): Non-critical background job delay or UI defect with negligible customer impact.
  - Initial Acknowledgment SLA: Next business day.
  - Target Resolution SLA: 5 business days.

\f
## 2. Security Incident and Data Breach Escalation
If an incident involves suspected or confirmed exposure of personal data or customer documents:
1. Immediately isolate affected credentials, revoke compromised JWT refresh tokens, and preserve immutable audit logs.
2. Notify the Chief Information Security Officer (CISO) and Legal Counsel within 4 hours of initial detection (maximum 24 hours for unconfirmed anomalies).
3. Under GDPR Article 33 and EnterpriseIQ Data Processing Agreements, external regulatory notification must be issued within 72 hours of confirming a personal data breach, and affected enterprise customers must be notified within 48 hours of confirmation.

## 3. Infrastructure Access and Credential Rotation
Production databases and cloud consoles enforce Zero-Trust short-lived credentials:
- Direct SSH to production nodes is disabled; break-glass access requires dual-party approval and expires automatically after 2 hours.
- Service account keys, API secrets, and TLS certificates must rotate every 90 days (automated via Secret Manager).
- All RAG vector databases enforce tenant-scoped row isolation and pre-retrieval role filtering.

\f
## 4. Blameless Post-Mortem Requirements
Every SEV-1 and SEV-2 incident requires a written blameless Root Cause Analysis (RCA) document published in the Engineering Knowledge Base within 3 business days of incident resolution. The RCA must contain a minute-by-minute timeline, root cause contributing factors, customer impact quantification, and tracked corrective action items with assigned owners and due dates.
`,
      },
    ],
  },
  {
    slug: 'legal-compliance-governance',
    name: 'Legal & Compliance Governance',
    department: 'Legal & Compliance',
    description:
      'Restricted governance repository covering data retention schedules, SOC 2 Type II controls, vendor subprocessor approvals, and GDPR/CCPA obligations.',
    visibility: 'restricted',
    allowedRoles: ['super_admin', 'org_admin', 'manager'],
    tags: ['legal', 'compliance', 'soc2', 'gdpr', 'retention'],
    chunkingStrategy: 'structure_aware',
    documents: [
      {
        title: 'Enterprise Data Retention and Vendor Compliance Policy',
        fileName: 'Enterprise_Data_Retention_and_Vendor_Compliance_Policy.md',
        category: 'Compliance Policy',
        tags: ['soc2', 'gdpr', 'ccpa', 'retention', 'subprocessors'],
        content: `# Enterprise Data Retention and Vendor Compliance Policy

## 1. Access Classification
This policy is restricted to Managers, Organization Admins, and Super Admins. It establishes mandatory data lifecycle controls across all EnterpriseIQ customer environments and internal corporate systems.

## 2. Data Retention Schedules
All organizational records must adhere to the following retention windows unless subject to an active legal hold:
- Financial, invoicing, and tax records: 7 years from fiscal year end.
- Security and governance audit logs: 3 years active queryable storage, followed by 2 years encrypted cold archive.
- Customer-uploaded knowledge base documents and vector embeddings: Retained for the duration of active subscription; permanently purged (including pgvector chunks and version records) within 30 calendar days of tenant termination.
- Ephemeral database backups and snapshots: Rolling 90-day retention window with AES-256 encryption at rest.

\f
## 3. Regulatory Compliance and Privacy Requests
EnterpriseIQ maintains annual SOC 2 Type II certification audited by an independent AICPA firm each Q3.
- GDPR and CCPA Data Subject Access Requests (DSAR) and deletion requests must be verified and fulfilled within 30 calendar days of receipt.
- Confirmed security breaches involving personal data follow the 72-hour regulatory reporting mandate and 48-hour enterprise customer notice obligation defined jointly with Engineering Incident Response.

## 4. Vendor and Subprocessor Onboarding
Before onboarding any third-party SaaS vendor or AI subprocessor that handles confidential company or customer data:
1. Complete a Vendor Security Assessment (SOC 2 Type II or ISO 27001 attestation required).
2. Execute a Data Processing Addendum (DPA) with Standard Contractual Clauses (SCCs) for cross-border transfers.
3. Obtain written sign-off from both Information Security and Legal Counsel at least 30 days prior to production data transfer.
`,
      },
    ],
  },
];

export async function seedSampleKnowledgeBases(
  auth: AuthenticatedContext,
  meta: RequestMeta = {},
) {
  let knowledgeBasesCreated = 0;
  let knowledgeBasesExisting = 0;
  let documentsIndexed = 0;
  let documentsSkipped = 0;
  let totalChunks = 0;

  const summary: Array<{
    knowledgeBaseId: string;
    knowledgeBaseName: string;
    documentsProcessed: number;
    newlyIndexed: number;
  }> = [];

  for (const spec of SAMPLE_KNOWLEDGE_BASES) {
    const [existingKb] = await db
      .select()
      .from(knowledgeBases)
      .where(
        and(
          eq(knowledgeBases.organizationId, auth.organization.id),
          eq(knowledgeBases.slug, spec.slug),
        ),
      )
      .limit(1);

    let kbId: string;
    let kbName: string;

    if (existingKb) {
      kbId = existingKb.id;
      kbName = existingKb.name;
      knowledgeBasesExisting += 1;
    } else {
      const createdKb = await createKnowledgeBase(
        auth,
        {
          name: spec.name,
          description: spec.description,
          department: spec.department,
          visibility: spec.visibility,
          allowedRoles: spec.allowedRoles,
          tags: spec.tags,
          chunkingStrategy: spec.chunkingStrategy,
        },
        meta,
      );
      kbId = createdKb.id;
      kbName = createdKb.name;
      knowledgeBasesCreated += 1;
    }

    let kbNewlyIndexed = 0;
    for (const docSpec of spec.documents) {
      const buffer = Buffer.from(docSpec.content, 'utf8');
      const result = await uploadAndIngestDocument(
        auth,
        {
          knowledgeBaseId: kbId,
          fileBuffer: buffer,
          fileName: docSpec.fileName,
          mimeType: 'text/markdown',
          title: docSpec.title,
          category: docSpec.category,
          tags: docSpec.tags,
          chunkingStrategy: spec.chunkingStrategy,
          changeNotes: 'Pre-loaded EnterpriseIQ sample policy document',
          extraMetadata: {
            source: 'enterpriseiq_sample_pack',
            samplePackVersion: '2026.1',
          },
        },
        meta,
      );

      if (result.duplicate) {
        documentsSkipped += 1;
      } else {
        documentsIndexed += 1;
        kbNewlyIndexed += 1;
        totalChunks += result.chunkCount ?? 0;
      }
    }

    summary.push({
      knowledgeBaseId: kbId,
      knowledgeBaseName: kbName,
      documentsProcessed: spec.documents.length,
      newlyIndexed: kbNewlyIndexed,
    });
  }

  await recordAuditLog({
    organizationId: auth.organization.id,
    userId: auth.user.id,
    action: 'knowledge_base.sample_pack_seeded',
    resourceType: 'knowledge_base',
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    details: {
      knowledgeBasesCreated,
      knowledgeBasesExisting,
      documentsIndexed,
      documentsSkipped,
      totalChunks,
    },
  });

  return {
    knowledgeBasesCreated,
    knowledgeBasesExisting,
    documentsIndexed,
    documentsSkipped,
    totalChunks,
    summary,
  };
}
