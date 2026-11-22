import {
  ApuModuleItem,
  AssignmentBreakdown,
  ChecklistPhase,
  ChecklistTask,
  StepExecutionGuide,
} from '../types/models';
import {
  INITIAL_MODULE_BREAKDOWNS,
  SAMPLE_MODULE_BREAKDOWNS,
  StorageService,
} from './StorageService';
import {
  extractJsonString,
  GROQ_DEFAULT_CASCADE,
  GroqClient,
} from './GroqClient';
import {
  formatMalaysiaDateTime,
  MoodleCalendarService,
} from './MoodleCalendarService';

const GEMINI_ENDPOINT =
  'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent';

const GROQ_MODEL_CASCADE = GROQ_DEFAULT_CASCADE;

const PDF_CACHE_KEY = 'apexam_pdf_fingerprint_cache_v10';

class GeminiServiceClass {
  private computeFingerprint(moduleCode: string, rawText: string): string {
    const sample = `${moduleCode.toUpperCase()}::${rawText
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 5000)}`;
    let hash = 2166136261;
    for (let i = 0; i < sample.length; i++) {
      hash ^= sample.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return `fp_${moduleCode.toUpperCase()}_${(hash >>> 0).toString(16)}`;
  }

  private getCachedByFingerprint(fp: string): AssignmentBreakdown | null {
    try {
      const raw = localStorage.getItem(PDF_CACHE_KEY);
      if (!raw) return null;
      const map = JSON.parse(raw) as Record<string, AssignmentBreakdown>;
      return map[fp] || null;
    } catch {
      return null;
    }
  }

  private saveCachedByFingerprint(
    fp: string,
    breakdown: AssignmentBreakdown
  ): void {
    try {
      const raw = localStorage.getItem(PDF_CACHE_KEY);
      const map: Record<string, AssignmentBreakdown> = raw
        ? JSON.parse(raw)
        : {};
      map[fp] = breakdown;
      localStorage.setItem(PDF_CACHE_KEY, JSON.stringify(map));
    } catch {
      // ignore storage quota errors
    }
  }

  private extractJsonString(raw: string): string {
    return extractJsonString(raw);
  }

  async deconstructBrief(params: {
    module: ApuModuleItem;
    studentName: string;
    tpNumber: string;
    fileName: string;
    pageCount: number;
    wordCount: number;
    rawText: string;
    isSample?: boolean;
    skipLocalCache?: boolean;
  }): Promise<AssignmentBreakdown> {
    const bdId = `bd_${params.module.intake}_${params.module.code}`;
    const shortSlug = params.module.code
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-');
    const briefOrigin: AssignmentBreakdown['briefOrigin'] = params.isSample
      ? 'sample'
      : 'custom_pdf';

    // 1. Check Smart PDF Fingerprint Cache (0 API tokens if already deconstructed!)
    const fingerprint = this.computeFingerprint(
      params.module.code,
      params.rawText
    );
    const cachedFp = params.skipLocalCache
      ? null
      : this.getCachedByFingerprint(fingerprint);
    if (cachedFp) {
      const existingBd = StorageService.getBreakdownForModule(
        params.module.intake,
        params.module.code
      );
      const personalized: AssignmentBreakdown = {
        ...cachedFp,
        id: bdId,
        intakeCode: params.module.intake,
        briefOrigin,
        isCompletedApproved: false,
        roomCode: existingBd?.roomCode,
      };
      StorageService.saveBreakdown(personalized);
      return personalized;
    }

    // 2. Compress PDF text to save tokens (Token Diet: max 12,000 chars of clean text)
    const compactBriefText = params.rawText
      .replace(/\r\n/g, '\n')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
      .slice(0, 12000);

    const apiKey = StorageService.getApiKey();

    const systemPrompt = `You are the APExam Academic Deconstructor for Asia Pacific University (APU) students.
Analyze the provided Assignment Brief PDF text and Grading Criteria / Marking Rubric, and return STRICTLY a valid JSON object in English.
Never write a finished essay or complete assignment solution for the student (APU Academic Integrity & Turnitin Safe) — strictly provide a requirement breakdown, submission penalty detector, project folder architecture, and a rubric-aligned action checklist.

Required JSON schema:
{
  "realityCheck": "2–3 concise sentences summarizing what lecturer ${params.module.lecturer} actually expects for Distinction.",
  "penaltyGuard": {
    "archiveFormat": "archive requirement (e.g. Strictly .ZIP archive only, no .rar or Google Drive links)",
    "namingRule": "Strictly ${params.tpNumber}_${params.module.code}.zip",
    "wordAndTurnitinLimit": "Max 2,500 words • Turnitin similarity strictly below 20%",
    "latePenalty": "5% deduction per day late"
  },
  "rubricHack": {
    "deductionTraps": ["common mark deduction trap 1", "deduction trap 2", "deduction trap 3"],
    "distinctionSecrets": ["what to include for Distinction A+ (75%+), item 1", "item 2", "item 3"]
  },
  "starterKit": {
    "folderTree": "${params.tpNumber}_${params.module.code}/\\n├── src/\\n│   └── main.py\\n├── docs/\\n│   └── ${params.tpNumber}_Report.pdf\\n├── tests/\\n│   └── test_log.md\\n└── README.md",
    "configFileName": "requirements.txt",
    "configFileContent": "# Dependencies / Configuration",
    "starterReadme": "# ${params.module.code} — ${params.module.name}"
  },
  "constraints": {
    "deadline": "Exact due date stated in the brief text (e.g. '24 Nov 2026, 23:59'), or 'Not specified in brief' if not stated",
    "deadlineIso": "ISO-8601 timestamp with +08:00 timezone ONLY if an explicit submission date is stated in the brief text (e.g. '2026-11-24T23:59:00+08:00'), otherwise empty string ''",
    "wordLimit": "Max 2,500 words (PDF Turnitin)",
    "submissionFormat": ".PDF Report + .ZIP Source Code",
    "folderStructure": "${params.tpNumber}_${params.module.code}.zip",
    "techStack": ["technology 1", "technology 2", "technology 3"]
  },
  "checklist": [
    {
      "phase": "Architecture & Data",
      "title": "concrete actionable step 1",
      "hint": "practical marking rubric tip",
      "codeSnippet": "short boilerplate pattern (e.g. try-except validation or CREATE TABLE)",
      "isDistinction": true,
      "weight": "20%"
    }
  ],
  "resources": [
    {
      "title": "official documentation or guide title",
      "url": "https://...",
      "category": "Docs",
      "description": "short description"
    }
  ]
}
The "checklist" array must contain 5–6 steps grouped across phases ("Architecture & Data", "Core Implementation", "Testing & Report").`;

    const userPrompt = `MODULE: ${params.module.code} — ${params.module.name}
LECTURER: ${params.module.lecturer}
INTAKE: ${params.module.intake}
STUDENT TP: ${params.tpNumber}
FILE: ${params.fileName}

ASSIGNMENT BRIEF TEXT:
${compactBriefText}`;

    // 3A. If key is a Groq API Key (gsk_...) or default builtin proxy, run the 3-Model Cascade with 429 retry
    if (apiKey && apiKey.startsWith('gsk_')) {
      const cascadeRes = await GroqClient.chatJsonCascade<any>({
        apiKey,
        models: GROQ_MODEL_CASCADE,
        temperature: 0.2,
        allowProxy: !StorageService.hasCustomApiKey(),
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      });

      if (cascadeRes.ok && cascadeRes.data) {
        const result = this.buildResultFromParsedJson(
          cascadeRes.data,
          params,
          bdId,
          shortSlug
        );
        this.saveCachedByFingerprint(fingerprint, result);
        StorageService.saveBreakdown(result);
        return result;
      }
    }

    // 3B. If key is a Google AI Studio key (AIzaSy...)
    if (apiKey && apiKey.startsWith('AIza')) {
      try {
        const res = await fetch(
          `${GEMINI_ENDPOINT}?key=${encodeURIComponent(apiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: systemPrompt }] },
              contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
              generationConfig: {
                temperature: 0.2,
                responseMimeType: 'application/json',
              },
            }),
          }
        );

        if (res.ok) {
          const data = await res.json();
          const rawJson = data?.candidates?.[0]?.content?.parts?.[0]?.text;
          if (rawJson) {
            const parsed = JSON.parse(this.extractJsonString(rawJson));
            const result = this.buildResultFromParsedJson(
              parsed,
              params,
              bdId,
              shortSlug
            );
            this.saveCachedByFingerprint(fingerprint, result);
            StorageService.saveBreakdown(result);
            return result;
          }
        }
      } catch (err) {
        console.warn('Gemini call fallback to local deconstructor:', err);
      }
    }

    // 4. Seamless Local Deconstructor Fallback (0% Error Guarantee)
    const existingBdFallback = StorageService.getBreakdownForModule(
      params.module.intake,
      params.module.code
    );
    const curatedTemplate = SAMPLE_MODULE_BREAKDOWNS.find(
      (b) => b.moduleCode.toUpperCase() === params.module.code.toUpperCase()
    );
    if (
      curatedTemplate &&
      (params.isSample === true ||
        params.fileName?.toLowerCase().includes('sample'))
    ) {
      const fromTemplate: AssignmentBreakdown = {
        ...curatedTemplate,
        id: bdId,
        intakeCode: params.module.intake,
        roomCode: existingBdFallback?.roomCode,
        fileName: params.fileName || curatedTemplate.fileName,
        briefOrigin: 'sample',
        isCompletedApproved: false,
      };
      StorageService.saveBreakdown(fromTemplate);
      return fromTemplate;
    }

    const built: AssignmentBreakdown = {
      id: bdId,
      shortSlug,
      intakeCode: params.module.intake,
      roomCode: existingBdFallback?.roomCode,
      moduleCode: params.module.code,
      moduleName: params.module.name,
      lecturer: params.module.lecturer,
      lecturerEmail: params.module.lecturerEmail,
      room: params.module.room,
      createdAt: new Date().toISOString(),
      fileName: params.fileName,
      pageCount: params.pageCount,
      wordCount: params.wordCount,
      aiEngine: 'local-deconstructor',
      briefOrigin: params.isSample ? 'sample' : 'local',
      isCompletedApproved: false,
      realityCheck: `Lecturer ${params.module.lecturer} evaluates strict adherence to the ${params.module.code} specification, complete practical implementation, and confident code walkthrough during the live Viva session.`,
      penaltyGuard: {
        archiveFormat:
          'Strictly .ZIP archive only (no .rar or Google Drive links)',
        namingRule: `Strictly ${params.tpNumber}_${params.module.code}.zip`,
        wordAndTurnitinLimit: 'Max 2,500 words • Turnitin strictly below 20%',
        latePenalty: '5% deduction per day late',
      },
      rubricHack: {
        deductionTraps: [
          'Missing input validation for erroneous test cases',
          'Mismatched architecture diagrams in the PDF report vs. final source code',
        ],
        distinctionSecrets: [
          'Include an analytical or automated innovation feature beyond the baseline brief (Innovation 15%)',
          'Document a complete Normal, Boundary, and Erroneous test log table with screenshots',
        ],
      },
      starterKit: {
        folderTree: `${params.tpNumber}_${params.module.code}/
├── src/
│   └── main.py
├── docs/
│   └── ${params.tpNumber}_Report.pdf
├── tests/
│   └── test_log.md
├── requirements.txt
└── README.md`,
        configFileName: 'requirements.txt',
        configFileContent: `# ${params.module.code} Starter Dependencies\n# Python >= 3.10`,
        starterReadme: `# ${params.module.code} — ${params.module.name}\nStudent: ${params.studentName} (${params.tpNumber})\nIntake: ${params.module.intake}`,
      },
      constraints: {
        deadline:
          MoodleCalendarService.getEffectiveDeadlineForModule(
            params.module.code
          )?.deadlineText ||
          params.module.deadlineText ||
          'Not set yet',
        deadlineIso:
          MoodleCalendarService.getEffectiveDeadlineForModule(
            params.module.code
          )?.deadlineIso ||
          params.module.deadlineIso ||
          '',
        wordLimit: 'Max 2,500 words (PDF Turnitin)',
        submissionFormat: '.PDF Report + .ZIP Archive',
        folderStructure: `${params.tpNumber}_${params.module.code}.zip`,
        techStack: [
          params.module.code,
          'Structured Architecture',
          'Validation & Testing',
          'Harvard Referencing',
        ],
      },
      checklist: [
        {
          id: `${shortSlug}_1`,
          phase: 'Architecture & Data',
          title:
            'Design the system/data architecture strictly aligned with the Marking Rubric',
          hint: 'Use the Marking Rubric criteria headings as your report section titles.',
          isDistinction: true,
          weight: '30%',
        },
        {
          id: `${shortSlug}_2`,
          phase: 'Core Implementation',
          title: 'Implement core modules and wrap all user inputs in validation handlers',
          hint: 'Comment key functions clearly so you can navigate to them immediately during Viva.',
          isDistinction: true,
          weight: '40%',
        },
        {
          id: `${shortSlug}_3`,
          phase: 'Testing & Report',
          title:
            'Complete the Test Log with screenshots and verify archive naming before upload',
          hint: 'Ensure the .ZIP archive matches your TP number naming convention.',
          isDistinction: true,
          weight: '30%',
        },
      ],
      resources: [
        {
          title: 'APU Library — Harvard Referencing Style Guide',
          url: 'https://libguides.apu.edu.my/referencing',
          category: 'Docs',
          description:
            'Official APU standard for academic citations and Turnitin compliance.',
        },
      ],
    };

    StorageService.saveBreakdown(built);
    return built;
  }

  getOrCreateBreakdownForModule(
    module: ApuModuleItem,
    studentName: string,
    tpNumber: string
  ): AssignmentBreakdown {
    const existing = StorageService.getBreakdownForModule(
      module.intake,
      module.code
    );
    if (existing) return existing;

    const bdId = `bd_${module.intake}_${module.code}`;
    const shortSlug = module.code.toLowerCase().replace(/[^a-z0-9]+/g, '-');

    // For any module that has NOT had an assignment brief uploaded yet:
    // Create an EMPTY shell with 0 tasks and NO fake rubrics.
    const emptyShell: AssignmentBreakdown = {
      id: bdId,
      shortSlug,
      intakeCode: module.intake,
      moduleCode: module.code,
      moduleName: module.name,
      lecturer: module.lecturer,
      lecturerEmail: module.lecturerEmail,
      room: module.room,
      createdAt: new Date().toISOString(),
      fileName: '',
      pageCount: 0,
      wordCount: 0,
      aiEngine: 'local-deconstructor',
      isCompletedApproved: false,
      realityCheck: '',
      penaltyGuard: {
        archiveFormat: '',
        namingRule: '',
        wordAndTurnitinLimit: '',
        latePenalty: '',
      },
      rubricHack: {
        deductionTraps: [],
        distinctionSecrets: [],
      },
      starterKit: {
        folderTree: '',
        configFileName: '',
        configFileContent: '',
        starterReadme: '',
      },
      constraints: {
        deadline:
          MoodleCalendarService.getEffectiveDeadlineForModule(module.code)
            ?.deadlineText ||
          module.deadlineText ||
          'Not set yet',
        deadlineIso:
          MoodleCalendarService.getEffectiveDeadlineForModule(module.code)
            ?.deadlineIso ||
          module.deadlineIso ||
          '',
        wordLimit: '',
        submissionFormat: '',
        folderStructure: '',
        techStack: [],
      },
      checklist: [],
      resources: [],
    };

    return emptyShell;
  }

  private buildResultFromParsedJson(
    parsed: any,
    params: {
      module: ApuModuleItem;
      studentName: string;
      tpNumber: string;
      fileName: string;
      pageCount: number;
      wordCount: number;
      isSample?: boolean;
    },
    bdId: string,
    shortSlug: string
  ): AssignmentBreakdown {
    const existingBd = StorageService.getBreakdownForModule(
      params.module.intake,
      params.module.code
    );
    const rawAiIso = String(parsed?.constraints?.deadlineIso || '').trim();
    const parsedAiDate = rawAiIso ? new Date(rawAiIso) : null;
    const validAiIso =
      parsedAiDate && !isNaN(parsedAiDate.getTime())
        ? parsedAiDate.toISOString()
        : '';
    const rawAiDeadlineText = String(
      parsed?.constraints?.deadline || ''
    ).trim();
    const cleanedAiText =
      rawAiDeadlineText && !/^not specified/i.test(rawAiDeadlineText)
        ? rawAiDeadlineText
        : validAiIso
        ? formatMalaysiaDateTime(validAiIso)
        : '';

    if (!params.isSample && validAiIso) {
      MoodleCalendarService.saveBriefExtractedDeadline(
        params.module.code,
        validAiIso,
        cleanedAiText || undefined
      );
    }

    const effectiveDeadline =
      MoodleCalendarService.getEffectiveDeadlineForModule(params.module.code);
    const resolvedDeadlineIso =
      effectiveDeadline?.deadlineIso ||
      validAiIso ||
      params.module.deadlineIso ||
      '';
    const resolvedDeadlineText =
      effectiveDeadline?.deadlineText ||
      cleanedAiText ||
      params.module.deadlineText ||
      'Not set yet';

    return {
      id: bdId,
      shortSlug,
      intakeCode: params.module.intake,
      moduleCode: params.module.code,
      moduleName: params.module.name,
      roomCode: existingBd?.roomCode,
      lecturer: params.module.lecturer,
      lecturerEmail: params.module.lecturerEmail,
      room: params.module.room,
      createdAt: new Date().toISOString(),
      fileName: params.fileName,
      pageCount: params.pageCount,
      wordCount: params.wordCount,
      aiEngine: 'gemini-2.5-flash',
      briefOrigin: params.isSample ? 'sample' : 'custom_pdf',
      isCompletedApproved: false,
      realityCheck:
        parsed.realityCheck ||
        `Requirement breakdown for module ${params.module.code} (${params.module.lecturer}).`,
      penaltyGuard: {
        archiveFormat:
          parsed.penaltyGuard?.archiveFormat ||
          'Strictly .ZIP archive only (no .rar or Google Drive links)',
        namingRule:
          parsed.penaltyGuard?.namingRule ||
          `Strictly ${params.tpNumber}_${params.module.code}.zip`,
        wordAndTurnitinLimit:
          parsed.penaltyGuard?.wordAndTurnitinLimit ||
          'Max 2,500 words • Turnitin strictly below 20%',
        latePenalty:
          parsed.penaltyGuard?.latePenalty ||
          '5% deduction per day late',
      },
      rubricHack: {
        deductionTraps: Array.isArray(parsed.rubricHack?.deductionTraps)
          ? parsed.rubricHack.deductionTraps
          : ['Unhandled input validation errors during live Viva'],
        distinctionSecrets: Array.isArray(parsed.rubricHack?.distinctionSecrets)
          ? parsed.rubricHack.distinctionSecrets
          : ['Complete Normal, Boundary, and Erroneous test log table'],
      },
      starterKit: {
        folderTree:
          parsed.starterKit?.folderTree ||
          `${params.tpNumber}_${params.module.code}/\n├── src/\n├── docs/\n└── README.md`,
        configFileName: parsed.starterKit?.configFileName || 'requirements.txt',
        configFileContent:
          parsed.starterKit?.configFileContent ||
          `# ${params.module.code} Configuration`,
        starterReadme:
          parsed.starterKit?.starterReadme ||
          `# ${params.module.code} — ${params.module.name}`,
      },
      constraints: {
        deadline: resolvedDeadlineText,
        deadlineIso: resolvedDeadlineIso,
        wordLimit:
          parsed.constraints?.wordLimit || 'Max 2,500 words (PDF Turnitin)',
        submissionFormat:
          parsed.constraints?.submissionFormat ||
          '.PDF Report + .ZIP Source Code',
        folderStructure:
          parsed.constraints?.folderStructure ||
          `${params.tpNumber}_${params.module.code}.zip`,
        techStack: Array.isArray(parsed.constraints?.techStack)
          ? parsed.constraints.techStack
          : [params.module.code],
      },
      checklist: (Array.isArray(parsed.checklist) ? parsed.checklist : []).map(
        (t: any, idx: number) => ({
          id: `${params.module.code.toLowerCase()}_chk_${idx + 1}`,
          phase: (t.phase as ChecklistPhase) || 'Core Implementation',
          title: t.title || `Step ${idx + 1}`,
          hint: t.hint || '',
          codeSnippet: t.codeSnippet || undefined,
          isDistinction: Boolean(t.isDistinction),
          weight: t.weight || '15%',
        })
      ),
      resources: Array.isArray(parsed.resources) ? parsed.resources : [],
    };
  }

  async generateStepExecutionGuide(
    breakdown: AssignmentBreakdown,
    task: ChecklistTask
  ): Promise<StepExecutionGuide> {
    const existing = StorageService.getStepGuidesMap()[task.id];
    if (existing && existing.source !== 'fallback') {
      return existing;
    }

    const apiKey = StorageService.getApiKey();
    const systemPrompt = `You are the APExam Academic Step Tutor for Asia Pacific University (APU).
Your goal is to explain HOW a student or team should complete a specific assignment checklist step to earn Distinction (75%+) marks, while staying 100% Turnitin & Academic Integrity compliant (provide structural templates, architecture/code patterns, and Viva Q&A prep rather than writing a plagiarizable essay).
Return STRICTLY a valid JSON object in English matching this schema:
{
  "overview": "1-2 clear sentences explaining the exact objective and deliverable of this step.",
  "actionSteps": [
    "Sub-step 1: concrete action to take first",
    "Sub-step 2: how to structure or implement the core requirement",
    "Sub-step 3: how to verify and document this section in the report"
  ],
  "templateTitle": "Starter Template / Report & Code Structure",
  "templateContent": "Clean boilerplate code, SQL pattern, or report section outline for this step",
  "vivaQuestion": "Exact question lecturer ${breakdown.lecturer} is likely to ask about this step during Viva/Presentation",
  "vivaAnswerKey": "Key points to mention in your answer to demonstrate full mastery"
}`;

    const userPrompt = `MODULE: ${breakdown.moduleCode} — ${breakdown.moduleName}
LECTURER: ${breakdown.lecturer}
PHASE: ${task.phase}
STEP TITLE: ${task.title}
RUBRIC HINT: ${task.hint}
WEIGHT: ${task.weight || '15%'}`;

    if (apiKey && apiKey.startsWith('gsk_')) {
      const cascadeRes = await GroqClient.chatJsonCascade<any>({
        apiKey,
        models: GROQ_MODEL_CASCADE,
        temperature: 0.25,
        allowProxy: !StorageService.hasCustomApiKey(),
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      });

      if (cascadeRes.ok && cascadeRes.data) {
        const parsed = cascadeRes.data;
        const guide: StepExecutionGuide = {
          taskId: task.id,
          source: 'ai',
          overview:
            parsed.overview ||
            `Complete "${task.title}" aligned with ${breakdown.moduleCode} marking criteria.`,
          actionSteps:
            Array.isArray(parsed.actionSteps) &&
            parsed.actionSteps.length > 0
              ? parsed.actionSteps
              : [
                  `Review the ${task.phase} rubric criteria (${task.weight || '15%'}).`,
                  task.hint || 'Implement and validate all edge cases.',
                  'Document screenshots and rationale in your PDF report.',
                ],
          templateTitle:
            parsed.templateTitle || 'Recommended Structure & Template',
          templateContent:
            parsed.templateContent ||
            task.codeSnippet ||
            `# ${task.title}\n# 1. Input / Data Setup\n# 2. Core Logic & Validation\n# 3. Output & Verification`,
          vivaQuestion:
            parsed.vivaQuestion ||
            `Why did you structure "${task.title}" this way, and how does it handle invalid inputs?`,
          vivaAnswerKey:
            parsed.vivaAnswerKey ||
            'Explain your modular design, validation checks, and how it directly satisfies the Distinction rubric criteria.',
        };
        StorageService.setStepGuide(task.id, guide);
        return guide;
      }
    }

    const fallbackGuide: StepExecutionGuide = {
      taskId: task.id,
      source: 'fallback',
      overview: `To score full marks (${task.weight || '15%'}) on "${task.title}", structure your work around modular design, input validation, and clear documentation for Lecturer ${breakdown.lecturer}.`,
      actionSteps: [
        `Break "${task.title}" into isolated components before writing the final implementation.`,
        task.hint ||
          'Apply strict validation and verify consistency between diagrams and implementation.',
        'Capture clear evidence (screenshots / tables) and write a 2-sentence justification in the report.',
      ],
      templateTitle: 'Execution Outline & Starter Pattern',
      templateContent:
        task.codeSnippet ||
        `/* ${breakdown.moduleCode} — ${task.phase} */\n1. Objective: ${task.title}\n2. Key Rubric Requirement: ${task.hint}\n3. Verification: Test with Normal, Boundary, and Erroneous cases`,
      vivaQuestion: `Walk me through how your team implemented "${task.title}" and what happens if invalid data is entered.`,
      vivaAnswerKey: `Show the exact module/section, demonstrate the validation guard, and reference the test case in your report.`,
    };
    return fallbackGuide;
  }
}

export const GeminiService = new GeminiServiceClass();
