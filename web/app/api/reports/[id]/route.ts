import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { dbStore } from '@/lib/store';
import {
  getDemoUser,
  isMemoryAssessmentInDemoWorkspace,
  demoAssessmentWhere,
} from '@/lib/demoWorkspace';
import {
  buildAuditReport,
  type AuditReport,
  type ReportInput,
} from '@/lib/reporting/buildReport';
import { DOMAIN_LABELS } from '@/lib/scoring/priority';

function safeFilename(value: string) {
  return value.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'assessment';
}

function isValidId(value: string): boolean {
  return /^[a-zA-Z0-9_-]{2,128}$/.test(value);
}

function pdfText(value: string) {
  return value
    .replace(/[^\x20-\x7E]/g, '?')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function wrapPdfLine(value: string) {
  const words = value.replace(/[^\x20-\x7E]/g, '?').split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    if (line && `${line} ${word}`.length > 88) {
      lines.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function createPdf(lines: string[]) {
  const linesPerPage = 46;
  const pages = Array.from(
    { length: Math.max(1, Math.ceil(lines.length / linesPerPage)) },
    (_, i) => lines.slice(i * linesPerPage, (i + 1) * linesPerPage),
  );
  const objects: string[] = [];
  const pageObjectIds = pages.map((_, index) => 4 + index * 2);
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[2] = `<< /Type /Pages /Kids [${pageObjectIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`;
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';

  pages.forEach((pageLines, index) => {
    const pageId = pageObjectIds[index];
    const contentId = pageId + 1;
    const footerLine = `Page ${index + 1} of ${pages.length} - Warden AI Pre-Deployment Audit Report`;
    const text = [
      'BT',
      '/F1 10 Tf',
      '50 790 Td',
      '14 TL',
      ...pageLines.map((line) => `(${pdfText(line)}) Tj T*`),
      'ET',
      'BT',
      '/F1 8 Tf',
      '50 32 Td',
      `(${pdfText(footerLine)}) Tj`,
      'ET',
    ].join('\n');
    objects[pageId] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>`;
    objects[contentId] =
      `<< /Length ${Buffer.byteLength(text, 'ascii')} >>\nstream\n${text}\nendstream`;
  });

  const chunks = [Buffer.from('%PDF-1.4\n', 'ascii')];
  const offsets = [0];
  let offset = chunks[0].length;
  for (let id = 1; id < objects.length; id += 1) {
    const object = Buffer.from(`${id} 0 obj\n${objects[id]}\nendobj\n`, 'ascii');
    offsets[id] = offset;
    chunks.push(object);
    offset += object.length;
  }
  const xrefOffset = offset;
  const xref = [
    `xref\n0 ${objects.length}\n`,
    '0000000000 65535 f \n',
    ...offsets.slice(1).map((value) => `${String(value).padStart(10, '0')} 00000 n \n`),
    `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
  ].join('');
  chunks.push(Buffer.from(xref, 'ascii'));
  return Buffer.concat(chunks);
}

export function reportPdfLines(report: AuditReport): string[] {
  const lines: string[] = [
    `WARDEN AI PRE-DEPLOYMENT AUDIT REPORT: ${report.aiSystem.name}`,
    `================================================================================`,
    `Assessment ID: ${report.id}`,
    `Status: ${report.status}`,
    `Domain Context: ${report.aiSystem.domainContext}`,
    `Model Type: ${report.aiSystem.modelType}`,
    `Risk Tier: ${report.aiSystem.riskTier ?? 'Not classified'}`,
    `Owner: ${report.aiSystem.owner ?? 'Unassigned'}`,
    `Assessor: ${report.metadata.assessor}`,
    `Config Version: ${report.metadata.configVersion} | Report Version: ${report.metadata.reportVersion}`,
    `Generated At: ${report.metadata.generatedAt}`,
    '',
    '1. EXECUTIVE SUMMARY',
    report.executiveSummary,
    '',
    '2. OVERALL RISK SCORE & COVERAGE',
    report.scoreSummary.overall !== null
      ? `Overall Score: ${report.scoreSummary.overall}/100 (${report.scoreSummary.bandLabel} Risk)`
      : 'Overall Score: Not assessed',
    `Domain Weight Coverage: ${report.scoreSummary.coveragePercent}%`,
    '',
    '3. DOMAIN-LEVEL BREAKDOWN',
  ];

  for (const row of report.domainBreakdown) {
    if (row.status === 'assessed') {
      lines.push(
        `- ${row.label}: ${row.contribution}/${row.weight} pts (risk ${Math.round((row.risk ?? 0) * 100)}%, raw ${row.rawPoints}, findings ${row.findingCount})`,
      );
    } else {
      lines.push(`- ${row.label}: Not assessed (weight ${row.weight})`);
    }
  }

  lines.push('', '4. MODULE ASSESSMENT RESULTS');
  lines.push(
    `- M2 Data & Fairness: ${report.moduleResults.m2DataRisk.status} (DQ risk: ${report.moduleResults.m2DataRisk.dataQualityRisk ?? 'n/a'}, Fairness risk: ${report.moduleResults.m2DataRisk.fairnessRisk ?? 'n/a'})`,
    `- M3 Security: ${report.moduleResults.m3Security.status} (risk: ${report.moduleResults.m3Security.domainRisk ?? 'n/a'})`,
    `- M3 Explainability: ${report.moduleResults.m3Explainability.assessed ? `${report.moduleResults.m3Explainability.explainerType ?? 'SHAP'} (stability: ${report.moduleResults.m3Explainability.stabilityScore ?? 'n/a'})` : 'Not assessed'}`,
    `- M4 Governance: ${report.moduleResults.m4Governance.assessed ? `${report.moduleResults.m4Governance.controlsAssessed} controls assessed` : 'Not assessed'}`,
  );

  lines.push('', '5. PRIORITISED ACTIONS (UNRESOLVED)');
  if (report.prioritisedActions.length === 0) {
    lines.push('No unresolved priority actions.');
  } else {
    for (const action of report.prioritisedActions) {
      lines.push(
        `[${action.severity.toUpperCase()}] ${action.checkId} (${DOMAIN_LABELS[action.domain]} | ${action.status}) - ${action.title}`,
        `  Recommendation: ${action.recommendation}`,
      );
    }
  }

  lines.push('', '6. FINDINGS BY SEVERITY & EVIDENCE');
  if (report.findings.length === 0) {
    lines.push('No findings were recorded for this assessment.');
  } else {
    for (const severity of ['critical', 'high', 'medium', 'low'] as const) {
      const group = report.findingsBySeverity[severity];
      if (group.length === 0) continue;
      lines.push(`-- ${severity.toUpperCase()} (${group.length}) --`);
      for (const finding of group) {
        lines.push(
          `${finding.checkId} | ${finding.module} / ${DOMAIN_LABELS[finding.domain]} | Status: ${finding.status}`,
          `Title: ${finding.title}`,
          `Details: ${finding.description}`,
          `Evidence: ${finding.evidence.metric} = ${finding.evidence.value}`,
          `Recommendation: ${finding.recommendation}`,
          '',
        );
      }
    }
  }

  lines.push('', '7. GOVERNANCE CONTROL MAPPINGS');
  if (report.controlMappings.length === 0) {
    lines.push('Governance mapping (M4) has not been executed or no controls were mapped.');
  } else {
    for (const control of report.controlMappings) {
      lines.push(
        `- ${control.framework} ${control.controlId}: ${control.title} [${control.status}, ${control.remediationPriority}]`,
      );
    }
  }

  lines.push('', '8. SCORE HISTORY');
  if (report.scoreHistory.length === 0) {
    lines.push('No historical score snapshots recorded.');
  } else {
    for (const snap of report.scoreHistory) {
      lines.push(
        `- ${snap.createdAt}: ${snap.overall !== null ? `${snap.overall}/100 (${snap.band})` : 'Not assessed'} | ${snap.coveragePercent}% coverage`,
      );
    }
  }

  lines.push('', '9. LEGAL & COMPLIANCE DISCLAIMER', report.disclaimer);

  return lines.flatMap(wrapPdfLine);
}

async function loadReportInput(userId: string, id: string): Promise<ReportInput | null> {
  const assessment = await prisma.assessment.findFirst({
    where: demoAssessmentWhere(userId, id),
    include: {
      aiSystem: {
        select: {
          id: true,
          name: true,
          description: true,
          purpose: true,
          intendedUse: true,
          domainContext: true,
          modelType: true,
          riskTier: true,
          owner: true,
        },
      },
      findings: true,
      scores: { orderBy: { createdAt: 'desc' } },
      controlAssessments: {
        include: {
          control: {
            select: { framework: true, controlId: true, title: true },
          },
        },
      },
      analysisJobs: { orderBy: { createdAt: 'desc' }, take: 1 },
      securityScans: { orderBy: { createdAt: 'desc' }, take: 1 },
      explainabilityResult: true,
    },
  });

  if (!assessment) return null;

  return {
    id: assessment.id,
    status: assessment.status,
    runDataRisk: assessment.runDataRisk,
    runSecurity: assessment.runSecurity,
    runGovernance: assessment.runGovernance,
    createdAt: assessment.createdAt,
    updatedAt: assessment.updatedAt,
    aiSystem: assessment.aiSystem,
    findings: assessment.findings,
    scores: assessment.scores,
    controlAssessments: assessment.controlAssessments,
    analysisJobs: assessment.analysisJobs,
    securityScans: assessment.securityScans,
    explainabilityResult: assessment.explainabilityResult,
  };
}

function loadMemoryReportInput(userId: string, id: string): ReportInput | null {
  const assessment = dbStore.assessments.get(id);
  if (
    !assessment ||
    assessment.status !== 'completed' ||
    !isMemoryAssessmentInDemoWorkspace(userId, assessment.id)
  ) {
    return null;
  }
  const system = dbStore.systems.get(assessment.systemId);
  if (!system) return null;

  const snapshots = dbStore.scoreSnapshots.get(assessment.id) ?? [];
  const jobs = Array.from(dbStore.analysisJobs.values()).filter(
    (j) => j.assessmentId === assessment.id,
  );
  const scans = Array.from(dbStore.securityScans.values()).filter(
    (s) => s.assessmentId === assessment.id,
  );
  const explainability = dbStore.explainabilityResults.get(assessment.id) ?? null;

  return {
    id: assessment.id,
    status: assessment.status,
    runDataRisk: assessment.runDataRisk,
    runSecurity: assessment.runSecurity,
    runGovernance: assessment.runGovernance,
    createdAt: assessment.createdAt,
    updatedAt: assessment.updatedAt,
    aiSystem: {
      id: system.id,
      name: system.name,
      description: system.description,
      purpose: system.purpose,
      intendedUse: system.intendedUse,
      domainContext: system.domainContext,
      modelType: system.modelType,
      riskTier: system.riskTier ?? null,
      owner: system.owner,
    },
    findings: Array.from(dbStore.findings.values()).filter(
      (finding) => finding.assessmentId === assessment.id,
    ),
    scores: snapshots.map((s) => ({
      id: s.id,
      assessmentId: s.assessmentId,
      overall: s.overall ?? 0,
      domains: {
        overall: s.overall,
        band: s.band,
        coverage: s.coverage,
        coveragePercent: s.coveragePercent,
        assessedDomains: s.assessedDomains,
        notAssessedDomains: s.notAssessedDomains,
        domains: s.domains,
        topContributors: s.topContributors,
        configVersion: s.configVersion,
      },
      createdAt: s.createdAt,
    })),
    analysisJobs: jobs.map((j) => ({
      status: j.status,
      dataQualityRisk: j.metrics?.dataQualityRisk ?? null,
      fairnessRisk: j.metrics?.fairnessRisk ?? null,
    })),
    securityScans: scans.map((s) => ({
      status: s.status,
      domainRisk: s.domainRisk,
    })),
    explainabilityResult: explainability
      ? {
          explainerType: explainability.explainerType,
          stabilityScore: explainability.stabilityScore,
          domainRisk: explainability.domainRisk,
        }
      : null,
  };
}

async function resolveCompletedReport(userId: string, id: string) {
  let input: ReportInput | null;
  try {
    input = await loadReportInput(userId, id);
  } catch (error) {
    console.warn('Unable to load report from PostgreSQL; checking shared local records.', error);
    input = loadMemoryReportInput(userId, id);
  }

  if (!input) {
    return {
      error: NextResponse.json(
        { error: { message: 'Assessment report not found.' } },
        { status: 404 },
      ),
    };
  }

  if (input.status !== 'completed') {
    return {
      error: NextResponse.json(
        { error: { message: 'A report is available only after the assessment is completed.' } },
        { status: 409 },
      ),
    };
  }

  const report = await buildAuditReport(input);
  return { report };
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getDemoUser();
  const { id } = await params;

  if (!isValidId(id)) {
    return NextResponse.json(
      { error: { message: 'Invalid assessment ID.' } },
      { status: 400 },
    );
  }

  const resolved = await resolveCompletedReport(user.id, id);
  if (resolved.error || !resolved.report) {
    return resolved.error!;
  }

  const { report } = resolved;
  const format = request.nextUrl.searchParams.get('format') ?? 'json';
  const fileStem = safeFilename(report.aiSystem.name);

  if (format === 'json') {
    return new NextResponse(JSON.stringify(report, null, 2), {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="${fileStem}_audit_report.json"`,
      },
    });
  }
  if (format !== 'pdf') {
    return NextResponse.json({ error: { message: 'Format must be pdf or json.' } }, { status: 400 });
  }

  const pdf = createPdf(reportPdfLines(report));
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${fileStem}_audit_report.pdf"`,
    },
  });
}

export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getDemoUser();
  const { id } = await params;

  if (!isValidId(id)) {
    return NextResponse.json(
      { error: { message: 'Invalid assessment ID.' } },
      { status: 400 },
    );
  }

  const resolved = await resolveCompletedReport(user.id, id);
  if (resolved.error || !resolved.report) {
    return resolved.error!;
  }

  return NextResponse.json({ data: resolved.report });
}
