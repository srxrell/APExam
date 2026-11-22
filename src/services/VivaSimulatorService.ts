import { AssignmentBreakdown, VivaQuestionItem } from '../types/models';
import { StorageService } from './StorageService';
import { GROQ_DEFAULT_CASCADE, GroqClient } from './GroqClient';

export type { VivaQuestionItem };

export interface VivaAnswerEvaluation {
  scorePercent: number;
  gradeTier: 'Distinction (75%+)' | 'Credit (65-74%)' | 'Pass (50-64%)' | 'Needs Improvement (<50%)';
  lecturerReaction: string;
  keyStrengths: string[];
  missedPoints: string[];
  recommendedAnswer: string;
  isOfflineFallback?: boolean;
}

export interface VivaSessionSummary {
  moduleCode: string;
  moduleName: string;
  lecturer: string;
  totalQuestions: number;
  averageScore: number;
  overallTier: string;
  completedAt: string;
  readinessVerdict: string;
}

const GROQ_MODELS = GROQ_DEFAULT_CASCADE;

class VivaSimulatorServiceClass {
  /**
   * Generates 3 targeted, realistic Viva defense questions based on the assignment brief,
   * lecturer persona, rubric criteria, and deduction traps.
   */
  async generateVivaQuestionsDetailed(
    breakdown: AssignmentBreakdown,
    studentName: string = 'Student'
  ): Promise<{
    questions: VivaQuestionItem[];
    isAiGenerated: boolean;
    rateLimited: boolean;
  }> {
    const apiKey = StorageService.getApiKey();
    const lecturerName = breakdown.lecturer || 'Lecturer';
    const tasksSummary = (breakdown.checklist || [])
      .map((t, i) => `${i + 1}. [${t.phase}] ${t.title} (${t.hint || ''})`)
      .join('\n');

    const trapsSummary = (breakdown.rubricHack?.deductionTraps || []).join('; ');
    const secretsSummary = (breakdown.rubricHack?.distinctionSecrets || []).join('; ');

    const systemPrompt = `You are simulated APU Lecturer "${lecturerName}" conducting an official, rigorous oral Viva / defense examination for module ${breakdown.moduleCode} (${breakdown.moduleName}) at Asia Pacific University of Technology & Innovation (APU).
You are evaluating ${studentName}'s assignment.
Generate exactly 3 tough, realistic Viva questions that test if the student truly wrote the code/solution themselves, understand the boundary edge cases, input validation, data structures, and architectural decisions.
Return STRICTLY a valid JSON object matching this schema:
{
  "questions": [
    {
      "id": "q1",
      "questionNumber": 1,
      "totalQuestions": 3,
      "topic": "Concise topic, e.g. Input Validation & Error Handling",
      "question": "The exact question spoken in 1st person by ${lecturerName}, challenging the student's implementation.",
      "lecturerPersona": "${lecturerName}",
      "distinctionAnswerKey": "What a top Distinction student must mention (e.g. while True loop, exception handling, data isolation).",
      "trapWarning": "A common mistake or weak answer that causes students to lose marks."
    }
  ]
}`;

    const userPrompt = `MODULE: ${breakdown.moduleCode} — ${breakdown.moduleName}
LECTURER: ${lecturerName}
TASKS & STEPS:
${tasksSummary || 'Core implementation and report submission'}
KNOWN DEDUCTION TRAPS:
${trapsSummary || 'Unhandled input validation, monolithic functions'}
DISTINCTION CRITERIA:
${secretsSummary || 'Comprehensive test logs with normal, boundary, and erroneous cases'}`;

    let rateLimited = false;
    if (apiKey && apiKey.startsWith('gsk_')) {
      const cascadeRes = await GroqClient.chatJsonCascade<any>({
        apiKey,
        models: GROQ_MODELS,
        temperature: 0.3,
        allowProxy: !StorageService.hasCustomApiKey(),
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      });
      rateLimited = cascadeRes.rateLimited;

      if (cascadeRes.ok && cascadeRes.data) {
        const parsed = cascadeRes.data;
        const list = Array.isArray(parsed)
          ? parsed
          : parsed.questions || parsed.vivaQuestions || [];
        if (Array.isArray(list) && list.length >= 2) {
          return {
            isAiGenerated: true,
            rateLimited: false,
            questions: list.slice(0, 3).map((item: any, idx: number) => ({
              id: item.id || `q_${idx + 1}`,
              questionNumber: idx + 1,
              totalQuestions: 3,
              topic: item.topic || `Viva Question ${idx + 1}`,
              question:
                item.question ||
                `Explain your implementation for step ${idx + 1}.`,
              lecturerPersona: lecturerName,
              distinctionAnswerKey:
                item.distinctionAnswerKey ||
                'Demonstrate deep understanding of edge cases and modular logic.',
              trapWarning:
                item.trapWarning ||
                'Giving a vague surface-level answer without referring to specific lines of code.',
            })),
          };
        }
      }
    }

    return {
      questions: this.getCuratedFallbackQuestions(breakdown, lecturerName),
      isAiGenerated: false,
      rateLimited,
    };
  }

  async generateVivaQuestions(
    breakdown: AssignmentBreakdown,
    studentName: string = 'Student'
  ): Promise<VivaQuestionItem[]> {
    const res = await this.generateVivaQuestionsDetailed(breakdown, studentName);
    return res.questions;
  }

  /**
   * Evaluates the student's verbal/written answer to a Viva question.
   */
  async evaluateAnswer(
    question: VivaQuestionItem,
    studentAnswer: string,
    breakdown: AssignmentBreakdown
  ): Promise<VivaAnswerEvaluation> {
    const cleanAnswer = studentAnswer.trim();
    if (!cleanAnswer) {
      return {
        scorePercent: 20,
        gradeTier: 'Needs Improvement (<50%)',
        lecturerReaction: `${question.lecturerPersona} frowns: "You gave no response or said you don't know. In a live Viva, this immediately raises plagiarism suspicions."`,
        keyStrengths: [],
        missedPoints: ['No technical response was provided.'],
        recommendedAnswer: question.distinctionAnswerKey,
      };
    }

    const apiKey = StorageService.getApiKey();
    const systemPrompt = `You are APU Lecturer "${question.lecturerPersona}" grading a student's answer during their assignment Viva examination for module ${breakdown.moduleCode}.
Be realistic, constructive, and hold high academic standards matching APU Distinction (75%+), Credit (65-74%), Pass (50-64%), and Refer/Fail (<50%).
Evaluate if the student explained the HOW and WHY, addressed boundary edge cases, and showed authentic mastery of their work.
Return STRICTLY a JSON object matching this schema:
{
  "scorePercent": 85,
  "gradeTier": "Distinction (75%+)",
  "lecturerReaction": "1-2 sentences written from the first-person perspective of ${question.lecturerPersona} reacting directly to what the student said.",
  "keyStrengths": ["Strength 1 mentioned by student", "Strength 2 mentioned by student"],
  "missedPoints": ["Point 1 the student missed or could explain better"],
  "recommendedAnswer": "A concise, impressive model answer the student can say to earn full Distinction marks."
}`;

    const userPrompt = `EXAMINER PERSONA: ${question.lecturerPersona}
TOPIC: ${question.topic}
QUESTION ASKED: "${question.question}"
DISTINCTION ANSWER BENCHMARK: "${question.distinctionAnswerKey}"
POTENTIAL TRAP: "${question.trapWarning}"
STUDENT'S SPOKEN/TYPED ANSWER: "${cleanAnswer}"`;

    if (apiKey && apiKey.startsWith('gsk_')) {
      const cascadeRes = await GroqClient.chatJsonCascade<any>({
        apiKey,
        models: GROQ_MODELS,
        temperature: 0.2,
        allowProxy: !StorageService.hasCustomApiKey(),
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      });

      if (cascadeRes.ok && cascadeRes.data) {
        const parsed = cascadeRes.data;
        const score =
          typeof parsed.scorePercent === 'number' ? parsed.scorePercent : 75;
        let tier: VivaAnswerEvaluation['gradeTier'] = 'Distinction (75%+)';
        if (score < 50) tier = 'Needs Improvement (<50%)';
        else if (score < 65) tier = 'Pass (50-64%)';
        else if (score < 75) tier = 'Credit (65-74%)';

        return {
          scorePercent: score,
          gradeTier: tier,
          lecturerReaction:
            parsed.lecturerReaction ||
            `${question.lecturerPersona}: "Good explanation, covers the main rubric requirements."`,
          keyStrengths: Array.isArray(parsed.keyStrengths)
            ? parsed.keyStrengths
            : ['Demonstrated working knowledge of the core code.'],
          missedPoints: Array.isArray(parsed.missedPoints)
            ? parsed.missedPoints
            : [],
          recommendedAnswer:
            parsed.recommendedAnswer || question.distinctionAnswerKey,
          isOfflineFallback: false,
        };
      }
    }

    // Heuristic fallback evaluation
    return {
      ...this.evaluateAnswerHeuristically(question, cleanAnswer),
      isOfflineFallback: true,
    };
  }

  private evaluateAnswerHeuristically(
    question: VivaQuestionItem,
    answer: string
  ): VivaAnswerEvaluation {
    const lower = answer.toLowerCase();
    const words = answer.split(/\s+/).length;

    let score = 55;
    const strengths: string[] = [];
    const missed: string[] = [];

    if (words >= 25) {
      score += 15;
      strengths.push('Provided a detailed, comprehensive explanation.');
    } else {
      missed.push('Answer is somewhat brief; elaborate further to convince the examiner.');
    }

    if (
      lower.includes('validation') ||
      lower.includes('try') ||
      lower.includes('except') ||
      lower.includes('error') ||
      lower.includes('boundary') ||
      lower.includes('test')
    ) {
      score += 15;
      strengths.push('Specifically addressed error handling and boundary conditions.');
    } else {
      missed.push('Mention how you prevent crashes when invalid data is supplied.');
    }

    if (
      lower.includes('modular') ||
      lower.includes('function') ||
      lower.includes('file') ||
      lower.includes('loop') ||
      lower.includes('return')
    ) {
      score += 10;
      strengths.push('Referenced architectural code concepts.');
    }

    score = Math.min(score, 95);

    let tier: VivaAnswerEvaluation['gradeTier'] = 'Distinction (75%+)';
    if (score < 50) tier = 'Needs Improvement (<50%)';
    else if (score < 65) tier = 'Pass (50-64%)';
    else if (score < 75) tier = 'Credit (65-74%)';

    return {
      scorePercent: score,
      gradeTier: tier,
      lecturerReaction: `${question.lecturerPersona}: "${score >= 75 ? 'Satisfactory defense. You explained the logic clearly.' : 'Acceptable, but be ready to show the exact lines in your code where this happens.'}"`,
      keyStrengths: strengths.length > 0 ? strengths : ['Attempted the question with relevant terminology.'],
      missedPoints: missed.length > 0 ? missed : ['Could reference exact file names and data structures.'],
      recommendedAnswer: question.distinctionAnswerKey,
    };
  }

  private getCuratedFallbackQuestions(
    breakdown: AssignmentBreakdown,
    lecturer: string
  ): VivaQuestionItem[] {
    const code = breakdown.moduleCode.toUpperCase();
    if (code.includes('PYP') || code.includes('PYTHON') || code.includes('CT108')) {
      return [
        {
          id: 'q1',
          questionNumber: 1,
          totalQuestions: 3,
          topic: 'Input Validation & Exception Traps',
          question: `During the live Viva, what happens in your menu loop if I deliberately type "abc" or press empty Enter when prompted for a numeric choice? Walk me through your code.`,
          lecturerPersona: lecturer,
          distinctionAnswerKey: `Explain that numeric inputs are wrapped in a while True loop with try-except ValueError handling. It displays a polite error message and loops back without crashing the console.`,
          trapWarning: `Assuming int(input()) is enough without a try-except block causes an instant crash and heavy mark deduction.`,
        },
        {
          id: 'q2',
          questionNumber: 2,
          totalQuestions: 3,
          topic: 'Text File Persistence & Delimiters',
          question: `Why did you use pipe "|" delimiters instead of commas in your text files? How does your system handle user descriptions that contain spaces or special symbols?`,
          lecturerPersona: lecturer,
          distinctionAnswerKey: `Pipes prevent syntax breakage when student notes, addresses, or descriptions contain standard commas. The split("|") parser safely reconstructs fields into lists without column shifting.`,
          trapWarning: `Using commas without escaping, leading to IndexError when a record description has a comma.`,
        },
        {
          id: 'q3',
          questionNumber: 3,
          totalQuestions: 3,
          topic: 'Architecture & Testing Log',
          question: `Show me your Test Log table in the report. What was the exact Erroneous test case you executed, and what did your console display?`,
          lecturerPersona: lecturer,
          distinctionAnswerKey: `Direct the lecturer to the Erroneous test entry (e.g. invalid room ID 'R9999' or negative price '-50'), explaining the validation message and console screenshot proof.`,
          trapWarning: `Having only Happy Path / Normal tests without documented Boundary and Erroneous test runs.`,
        },
      ];
    }

    if (code.includes('IDB') || code.includes('DB') || code.includes('CT042')) {
      return [
        {
          id: 'q1',
          questionNumber: 1,
          totalQuestions: 3,
          topic: 'Table Normalization & 3NF Rationale',
          question: `Walk me through how you normalized your unnormalized form (UNF) to 3NF. Which transitive dependencies did you identify and remove in 2NF to reach 3NF?`,
          lecturerPersona: lecturer,
          distinctionAnswerKey: `Point out that 2NF removed partial dependencies on composite keys, while 3NF removed non-key transitive dependencies by creating dedicated lookup/bridge tables with foreign keys.`,
          trapWarning: `Jumping directly from UNF to 3NF without showing the intermediate 1NF repeating group removal.`,
        },
        {
          id: 'q2',
          questionNumber: 2,
          totalQuestions: 3,
          topic: 'Referential Integrity & DDL Order',
          question: `If I execute your SQL script from top to bottom on a clean database in SSMS, why won't it fail on Foreign Key constraints?`,
          lecturerPersona: lecturer,
          distinctionAnswerKey: `All parent/referenced tables (e.g. Students, Rooms) are defined strictly before child tables (Bookings, Payments) so FK references always exist at creation time.`,
          trapWarning: `Executing child tables first, causing 'Foreign key references invalid table' SQL errors.`,
        },
        {
          id: 'q3',
          questionNumber: 3,
          totalQuestions: 3,
          topic: 'Analytical Queries & Business Logic',
          question: `Explain your most complex analytical query. Why did you use a GROUP BY with HAVING instead of a WHERE clause?`,
          lecturerPersona: lecturer,
          distinctionAnswerKey: `WHERE filters rows before aggregation, while HAVING filters grouped results after SUM/COUNT calculations (e.g. showing only lecturers with more than 3 classes).`,
          trapWarning: `Putting aggregate functions inside the WHERE clause.`,
        },
      ];
    }

    // Generic APU coursework viva fallback
    return [
      {
        id: 'q1',
        questionNumber: 1,
        totalQuestions: 3,
        topic: 'Architectural Rationale',
        question: `Why did you choose this particular solution design over alternative approaches? What trade-offs did you consider?`,
        lecturerPersona: lecturer,
        distinctionAnswerKey: `Discuss maintainability, modularity, performance, and alignment with the official APU assignment marking rubric.`,
        trapWarning: `Saying 'because it was easier' rather than justifying it with technical rationale.`,
      },
      {
        id: 'q2',
        questionNumber: 2,
        totalQuestions: 3,
        topic: 'Boundary & Exception Testing',
        question: `What is the most vulnerable edge case in your submission, and how did you prevent failure?`,
        lecturerPersona: lecturer,
        distinctionAnswerKey: `Highlight specific defensive programming practices (input checks, constraints, boundary value tests).`,
        trapWarning: `Claiming your system has zero bugs without demonstrating boundary test cases.`,
      },
      {
        id: 'q3',
        questionNumber: 3,
        totalQuestions: 3,
        topic: 'Academic Integrity & Turnitin',
        question: `Can you explain this specific algorithm/section line by line to verify individual authenticity?`,
        lecturerPersona: lecturer,
        distinctionAnswerKey: `Confidently walk through the logic flow, data structures, and state mutations from start to finish.`,
        trapWarning: `Hesitating on basic flow questions, which leads examiners to suspect external assistance.`,
      },
    ];
  }
}

export const VivaSimulatorService = new VivaSimulatorServiceClass();
