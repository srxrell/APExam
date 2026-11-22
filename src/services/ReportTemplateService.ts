import { AssignmentBreakdown, ChecklistPhase, StudentProfile } from '../types/models';

const PHASES: ChecklistPhase[] = [
  'Architecture & Data',
  'Core Implementation',
  'Testing & Report',
];

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

class ReportTemplateServiceClass {
  buildWordReportHtml(
    breakdown: AssignmentBreakdown,
    profile: StudentProfile
  ): string {
    const cleanTp = (profile.tpNumber || 'TPxxxxxx').trim().toUpperCase();
    const namingRule = (
      breakdown.penaltyGuard?.namingRule ||
      `${cleanTp}_${breakdown.moduleCode}.zip`
    ).replace(/TPxxxxxx|TP123456/gi, cleanTp);

    const deadlineDisplay =
      breakdown.constraints?.deadline && breakdown.constraints.deadline !== 'Not set yet'
        ? breakdown.constraints.deadline
        : 'Confirm from Moodle / Lecturer';

    const techStackText =
      Array.isArray(breakdown.constraints?.techStack) &&
      breakdown.constraints.techStack.length > 0
        ? breakdown.constraints.techStack.join(', ')
        : breakdown.moduleCode;

    const tasks = Array.isArray(breakdown.checklist) ? breakdown.checklist : [];

    const phaseSectionsHtml = PHASES.map((phase, phaseIdx) => {
      const phaseTasks = tasks.filter((t) => t.phase === phase);
      const sectionNum = phaseIdx + 2;

      const subsections =
        phaseTasks.length > 0
          ? phaseTasks
              .map((task, idx) => {
                const subNum = `${sectionNum}.${idx + 1}`;
                const weightTag = task.weight ? ` (${escapeHtml(task.weight)})` : '';
                const distinctionTag = task.isDistinction
                  ? ' [Distinction Criterion]'
                  : '';
                const hintLine = task.hint
                  ? `<p class="hint"><strong>Rubric Focus:</strong> ${escapeHtml(task.hint)}</p>`
                  : '';
                const codePrompt = task.codeSnippet
                  ? `<p class="placeholder">[Insert annotated screenshot or key snippet explaining your implementation for ${subNum}]</p>`
                  : `<p class="placeholder">[Write your technical explanation in your own words (Turnitin &lt; 20%) and insert labelled diagram / output screenshot here.]</p>`;

                return `
                  <h3>${subNum} ${escapeHtml(task.title)}${weightTag}${distinctionTag}</h3>
                  ${hintLine}
                  ${codePrompt}
                `;
              })
              .join('\n')
          : `<p class="placeholder">[Document your ${escapeHtml(phase)} deliverables aligned with the marking rubric for ${escapeHtml(breakdown.moduleCode)}.]</p>`;

      return `
        <h2>${sectionNum}.0 ${escapeHtml(phase)}</h2>
        ${subsections}
      `;
    }).join('\n');

    const rubricSecrets =
      breakdown.rubricHack?.distinctionSecrets &&
      breakdown.rubricHack.distinctionSecrets.length > 0
        ? breakdown.rubricHack.distinctionSecrets
            .map((s) => `<li>${escapeHtml(s)}</li>`)
            .join('')
        : '<li>Align every section heading with the marking rubric criteria.</li>';

    const deductionTraps =
      breakdown.rubricHack?.deductionTraps &&
      breakdown.rubricHack.deductionTraps.length > 0
        ? breakdown.rubricHack.deductionTraps
            .map((t) => `<li>${escapeHtml(t)}</li>`)
            .join('')
        : '<li>Do not exceed word count limits or ignore validation test cases.</li>';

    return `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:w="urn:schemas-microsoft-com:office:word"
      xmlns="http://www.w3.org/TR/REC-html40">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(cleanTp)}_${escapeHtml(breakdown.moduleCode)}_Report_Outline</title>
  <style>
    @page {
      size: A4;
      margin: 2.54cm 2.54cm 2.54cm 2.54cm;
    }
    body {
      font-family: Calibri, Arial, sans-serif;
      font-size: 11pt;
      line-height: 1.5;
      color: #111827;
    }
    .uni-header {
      text-align: center;
      border-bottom: 3px solid #0052cc;
      padding-bottom: 12px;
      margin-bottom: 24px;
    }
    .uni-name {
      font-size: 15pt;
      font-weight: bold;
      color: #0052cc;
      letter-spacing: 0.4px;
    }
    .doc-title {
      font-size: 20pt;
      font-weight: bold;
      color: #0f172a;
      margin: 18px 0 6px 0;
      text-align: center;
    }
    .doc-subtitle {
      font-size: 12pt;
      color: #4b5563;
      text-align: center;
      margin-bottom: 24px;
    }
    h1, h2 {
      color: #0052cc;
      border-bottom: 1px solid #d1d5db;
      padding-bottom: 4px;
      margin-top: 20px;
      page-break-after: avoid;
    }
    h3 {
      color: #1f2937;
      margin-top: 14px;
      page-break-after: avoid;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin: 14px 0;
      font-size: 10.5pt;
    }
    th, td {
      border: 1px solid #cbd5e1;
      padding: 8px 10px;
      text-align: left;
      vertical-align: top;
    }
    th {
      background-color: #eff6ff;
      color: #1e3a8a;
      font-weight: bold;
    }
    .callout {
      border-left: 4px solid #0052cc;
      background-color: #f8fafc;
      padding: 10px 14px;
      margin: 14px 0;
    }
    .callout-warn {
      border-left: 4px solid #dc2626;
      background-color: #fef2f2;
      padding: 10px 14px;
      margin: 14px 0;
    }
    .hint {
      color: #1e40af;
      font-size: 10pt;
      margin: 4px 0;
    }
    .placeholder {
      color: #6b7280;
      font-style: italic;
      background-color: #f9fafb;
      border: 1px dashed #d1d5db;
      padding: 8px 10px;
      margin: 6px 0 12px 0;
    }
    .page-break {
      page-break-before: always;
    }
  </style>
</head>
<body>
  <div class="uni-header">
    <div class="uni-name">ASIA PACIFIC UNIVERSITY OF TECHNOLOGY &amp; INNOVATION (APU)</div>
    <div>School of Computing &amp; Technology — Coursework Report Template</div>
  </div>

  <div class="doc-title">${escapeHtml(breakdown.moduleName)}</div>
  <div class="doc-subtitle">${escapeHtml(breakdown.moduleCode)} &bull; Individual / Group Assignment Documentation</div>

  <table>
    <tr>
      <th style="width: 32%;">Student Name</th>
      <td>${escapeHtml(profile.name)}</td>
    </tr>
    <tr>
      <th>Student TP Number</th>
      <td>${escapeHtml(cleanTp)}</td>
    </tr>
    <tr>
      <th>Programme &amp; Intake</th>
      <td>${escapeHtml(profile.programme)} (${escapeHtml(breakdown.intakeCode)} &bull; ${escapeHtml(profile.grouping)})</td>
    </tr>
    <tr>
      <th>Module Code &amp; Name</th>
      <td>${escapeHtml(breakdown.moduleCode)} — ${escapeHtml(breakdown.moduleName)}</td>
    </tr>
    <tr>
      <th>Lecturer</th>
      <td>${escapeHtml(breakdown.lecturer)}</td>
    </tr>
    <tr>
      <th>Submission Deadline</th>
      <td>${escapeHtml(deadlineDisplay)}</td>
    </tr>
    <tr>
      <th>Required Archive Name</th>
      <td>${escapeHtml(namingRule)}</td>
    </tr>
    <tr>
      <th>Word Limit &amp; Similarity</th>
      <td>${escapeHtml(breakdown.constraints?.wordLimit || 'Check official brief')} &bull; ${escapeHtml(breakdown.penaltyGuard?.wordAndTurnitinLimit || 'Turnitin strictly below 20%')}</td>
    </tr>
    <tr>
      <th>Technology Scope</th>
      <td>${escapeHtml(techStackText)}</td>
    </tr>
  </table>

  <div class="callout">
    <strong>Academic Integrity Notice:</strong> This is an editable structural Word outline generated from your rubric checklist so you never lose marks on formatting, missing sections, or archive rules. Replace every bracketed placeholder with your original explanation, code screenshots, and citations before exporting to PDF for Turnitin.
  </div>

  <div class="page-break"></div>

  <h2>Table of Contents (Update Field in Word: Right Click &rarr; Update Field)</h2>
  <ol>
    <li>1.0 Introduction, Scope &amp; Objectives</li>
    <li>2.0 Architecture &amp; Data Design</li>
    <li>3.0 Core Implementation &amp; Validation</li>
    <li>4.0 Testing Log, Results &amp; Evaluation</li>
    <li>5.0 Conclusion &amp; Future Enhancements</li>
    <li>6.0 References (APU Harvard Style)</li>
  </ol>

  <h2>1.0 Introduction, Scope &amp; Objectives</h2>
  <p class="placeholder">[Summarize the problem statement, target users, system objectives (3–4 bullet points), and key scope boundaries for ${escapeHtml(breakdown.moduleCode)}.]</p>

  ${phaseSectionsHtml}

  <div class="page-break"></div>

  <h2>5.0 System Testing &amp; Verification Log</h2>
  <p>Document Normal, Boundary, and Erroneous test cases showing expected vs. actual output with screenshots to prove defensive handling during your Viva defense.</p>
  <table>
    <thead>
      <tr>
        <th style="width: 10%;">ID</th>
        <th style="width: 14%;">Type</th>
        <th style="width: 24%;">Test Case &amp; Input</th>
        <th style="width: 24%;">Expected Output</th>
        <th style="width: 28%;">Actual Output / Status</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td>TC-01</td>
        <td>Normal</td>
        <td>[Valid typical input]</td>
        <td>[Operation succeeds cleanly]</td>
        <td>[Pass — Attach Figure 5.1]</td>
      </tr>
      <tr>
        <td>TC-02</td>
        <td>Normal</td>
        <td>[Valid secondary workflow]</td>
        <td>[Record persisted accurately]</td>
        <td>[Pass — Attach Figure 5.2]</td>
      </tr>
      <tr>
        <td>TC-03</td>
        <td>Boundary</td>
        <td>[Minimum/maximum edge value]</td>
        <td>[Handled without off-by-one error]</td>
        <td>[Pass — Attach Figure 5.3]</td>
      </tr>
      <tr>
        <td>TC-04</td>
        <td>Boundary</td>
        <td>[Empty file / zero items edge]</td>
        <td>[Graceful message, no crash]</td>
        <td>[Pass — Attach Figure 5.4]</td>
      </tr>
      <tr>
        <td>TC-05</td>
        <td>Erroneous</td>
        <td>[Non-numeric input e.g. "abc"]</td>
        <td>[Validation error prompt shown]</td>
        <td>[Pass — Attach Figure 5.5]</td>
      </tr>
      <tr>
        <td>TC-06</td>
        <td>Erroneous</td>
        <td>[Missing/duplicate ID or invalid date]</td>
        <td>[Rejected safely, loop continues]</td>
        <td>[Pass — Attach Figure 5.6]</td>
      </tr>
    </tbody>
  </table>

  <h2>6.0 Conclusion &amp; Future Enhancements</h2>
  <p class="placeholder">[Evaluate what was achieved against your objectives, mention known limitations honestly, and suggest 2 practical future enhancements.]</p>

  <h2>7.0 References (APU Harvard Style)</h2>
  <p class="hint">Format guide: https://libguides.apu.edu.my/referencing</p>
  <p class="placeholder">[1] Author/Organization (Year) <em>Title of resource</em>. Available at: URL (Accessed: Date).</p>

  <div class="callout">
    <strong>Distinction Secrets Check (Delete box before submitting):</strong>
    <ul>${rubricSecrets}</ul>
  </div>

  <div class="callout-warn">
    <strong>Penalty &amp; Trap Check (Delete box before submitting):</strong>
    <ul>${deductionTraps}</ul>
    <p><strong>Pre-Submission Archive:</strong> Export this document as <code>${escapeHtml(cleanTp)}_${escapeHtml(breakdown.moduleCode)}_Report.pdf</code>, check Turnitin &lt; 20%, and package inside <code>${escapeHtml(namingRule)}</code>.</p>
  </div>
</body>
</html>`;
  }

  downloadWordReportTemplate(
    breakdown: AssignmentBreakdown,
    profile: StudentProfile
  ): string {
    const html = this.buildWordReportHtml(breakdown, profile);
    const cleanTp = (profile.tpNumber || 'TPxxxxxx').trim().toUpperCase();
    const fileName = `${cleanTp}_${breakdown.moduleCode}_Report_Outline.doc`;
    const blob = new Blob(['\ufeff', html], {
      type: 'application/msword;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    return fileName;
  }
}

export const ReportTemplateService = new ReportTemplateServiceClass();
