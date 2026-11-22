export type ChecklistPhase =
  | 'Architecture & Data'
  | 'Core Implementation'
  | 'Testing & Report';

export interface ChecklistTask {
  id: string;
  phase: ChecklistPhase;
  title: string;
  hint: string;
  codeSnippet?: string;
  isDistinction: boolean;
  weight?: string;
}

export interface StepExecutionGuide {
  taskId: string;
  overview: string;
  actionSteps: string[];
  templateTitle: string;
  templateContent: string;
  vivaQuestion: string;
  vivaAnswerKey: string;
  source?: 'ai' | 'fallback';
}

export interface GroupRoomMember {
  name: string;
  tpNumber: string;
  joinedAt: string;
}

export interface ChatMessage {
  id: string;
  senderName: string;
  senderTp: string;
  text: string;
  timestamp: number;
  isSystem?: boolean;
  imageDataUrl?: string;
  audioDataUrl?: string;
}

export interface GroupRoomState {
  roomCode: string;
  moduleCode: string;
  moduleName: string;
  intakeCode: string;
  updatedAt: number;
  updatedBy: string;
  members: GroupRoomMember[];
  checkedMap: Record<string, boolean>;
  assignedMap: Record<string, string>;
  notesMap: Record<string, string>;
  stepGuidesMap: Record<string, StepExecutionGuide>;
  messages?: ChatMessage[];
  breakdown?: AssignmentBreakdown;
  isCompletedApproved: boolean;
}

export interface ResourceLink {
  title: string;
  url: string;
  category: 'Docs' | 'Tutorial' | 'Tool' | 'Template';
  description: string;
}

export interface PenaltyGuardInfo {
  archiveFormat: string;
  namingRule: string;
  wordAndTurnitinLimit: string;
  latePenalty: string;
}

export interface RubricHackInfo {
  deductionTraps: string[];
  distinctionSecrets: string[];
}

export interface StarterKitInfo {
  folderTree: string;
  configFileName: string;
  configFileContent: string;
  starterReadme: string;
}

export interface VivaQuestionItem {
  id: string;
  questionNumber: number;
  totalQuestions: number;
  topic: string;
  question: string;
  lecturerPersona: string;
  distinctionAnswerKey: string;
  trapWarning: string;
}

export interface AssignmentBreakdown {
  id: string;
  shortSlug: string;
  roomCode?: string;
  intakeCode: string;
  moduleCode: string;
  moduleName: string;
  lecturer: string;
  lecturerEmail: string;
  room: string;
  createdAt: string;
  fileName: string;
  pageCount: number;
  wordCount: number;
  aiEngine: 'gemini-2.5-flash' | 'local-deconstructor';
  /**
   * Origin of this breakdown so UI can display crowd-cached vs custom PDF state
   */
  briefOrigin?: 'crowd_cache' | 'custom_pdf' | 'sample' | 'local';
  crowdUpdatedAt?: string;
  /**
   * True ONLY when the student explicitly confirms that the lecturer approved the assignment
   * (no Resit / Retake / Revision needed).
   */
  isCompletedApproved: boolean;
  approvedAt?: string;
  realityCheck: string;
  penaltyGuard: PenaltyGuardInfo;
  rubricHack: RubricHackInfo;
  starterKit: StarterKitInfo;
  constraints: {
    deadline: string;
    deadlineIso: string;
    wordLimit: string;
    submissionFormat: string;
    folderStructure: string;
    techStack: string[];
  };
  checklist: ChecklistTask[];
  resources: ResourceLink[];
  vivaQuestions?: VivaQuestionItem[];
}

export interface GlobalModuleBriefDoc {
  intakeCode: string;
  moduleCode: string;
  moduleName: string;
  lecturer: string;
  lecturerEmail?: string;
  room?: string;
  fileName?: string;
  pageCount?: number;
  wordCount?: number;
  realityCheck?: string;
  penaltyGuard?: PenaltyGuardInfo;
  rubricHack?: RubricHackInfo;
  starterKit?: StarterKitInfo;
  constraints?: {
    deadline: string;
    deadlineIso: string;
    wordLimit: string;
    submissionFormat: string;
    folderStructure: string;
    techStack: string[];
  };
  parsedChecklist: ChecklistTask[];
  resources?: ResourceLink[];
  vivaQuestions: VivaQuestionItem[];
  lastUpdated?: any;
  lastUpdatedIso?: string;
  isOfficialReady: boolean;
}

export interface TimetableSlot {
  day: 'MON' | 'TUE' | 'WED' | 'THU' | 'FRI';
  timeFrom: string;
  timeTo: string;
  moduleCode: string;
  moduleName: string;
  classType: 'Lecture' | 'Lab' | 'Tutorial';
  room: string;
  lecturer: string;
  grouping: 'G1' | 'G2' | 'All';
  dateLabel?: string;
  dateIso?: string;
  modId?: string;
}

export interface MoodleCalendarEvent {
  uid: string;
  summary: string;
  description: string;
  categories: string[];
  startIso: string;
  endIso?: string;
  displayDate: string;
  matchedModuleCode?: string;
  matchedModuleName?: string;
  url?: string;
  eventKind?: 'assignment' | 'quiz' | 'attendance' | 'other';
}

export interface CustomModuleDeadline {
  moduleCode: string;
  deadlineText: string;
  deadlineIso: string;
  source: 'manual' | 'moodle_ics' | 'brief_pdf' | 'crowd_sync' | 'cohort_sync';
  updatedAt: string;
  summary?: string;
  eventKind?: 'assignment' | 'quiz' | 'attendance' | 'other';
}

export interface GlobalIntakeDeadlineItem {
  moduleCode: string;
  deadlineIso: string;
  deadlineText: string;
  summary?: string;
}

export interface GlobalIntakeDeadlinesDoc {
  intakeCode: string;
  deadlines: GlobalIntakeDeadlineItem[];
  lastUpdated?: any;
  lastUpdatedIso?: string;
}

export interface ApuModuleItem {
  code: string;
  fullModId: string;
  name: string;
  lecturer: string;
  lecturerEmail: string;
  intake: string;
  grouping: 'G1' | 'G2' | 'All';
  room: string;
  scheduleSummary: string;
  deadlineText: string;
  deadlineIso: string;
  deadlineSummary?: string;
  deadlineKind?: 'assignment' | 'quiz' | 'attendance' | 'other';
  sampleBriefText: string;
}

export interface StudentProfile {
  name: string;
  tpNumber: string;
  email: string;
  intake: string;
  grouping: 'G1' | 'G2';
  studentType: 'international_fs' | 'malaysian_ls';
  programme: string;
  avatarDataUrl: string;
  studentPassStatus?: string;
  mentorName?: string;
}

export interface AppPreferences {
  darkMode: boolean;
}
