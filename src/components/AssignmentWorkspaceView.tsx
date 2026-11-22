import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  Bell,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  CheckSquare,
  Clock,
  Code2,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  FileText,
  FileUp,
  FolderTree,
  Link2,
  MessageSquare,
  RotateCcw,
  Share2,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  User,
  UserCheck,
  Users,
} from 'lucide-react';
import {
  AssignmentBreakdown,
  ChecklistTask,
  GroupRoomState,
  StepExecutionGuide,
  StudentProfile,
} from '../types/models';
import { StorageService } from '../services/StorageService';
import { GroupRoomService } from '../services/GroupRoomService';
import { GeminiService } from '../services/GeminiService';
import { ParsedPdfDocument, PdfParserService } from '../services/PdfParserService';
import { REAL_APU1F2609IT_MODULES } from '../services/MoodleAuthService';
import { NotificationService } from '../services/NotificationService';
import { VivaSimulatorService } from '../services/VivaSimulatorService';
import { CrowdBriefService } from '../services/CrowdBriefService';
import {
  formatMalaysiaDateTime,
  getDeadlineCountdown,
  MoodleCalendarService,
} from '../services/MoodleCalendarService';
import { ReportTemplateService } from '../services/ReportTemplateService';

const PREFLIGHT_STORAGE_KEY = 'apexam_preflight_v1';

interface PreflightItem {
  id: string;
  label: string;
}

function getPreflightState(moduleCode: string): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(PREFLIGHT_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, Record<string, boolean>>;
    return parsed[moduleCode.toUpperCase()] || {};
  } catch {
    return {};
  }
}

function savePreflightState(
  moduleCode: string,
  state: Record<string, boolean>
): void {
  try {
    const raw = localStorage.getItem(PREFLIGHT_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, Record<string, boolean>>) : {};
    parsed[moduleCode.toUpperCase()] = state;
    localStorage.setItem(PREFLIGHT_STORAGE_KEY, JSON.stringify(parsed));
  } catch {
    // ignore
  }
}

function toMalaysiaDatetimeLocalValue(iso?: string): string {
  const baseDate =
    iso && !isNaN(new Date(iso).getTime())
      ? new Date(iso)
      : new Date(Date.now() + 14 * 86400000);
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kuala_Lumpur',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(baseDate);
    const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
    const y = get('year');
    const m = get('month');
    const d = get('day');
    const hhRaw = get('hour');
    const hh = hhRaw === '24' ? '00' : hhRaw;
    const min = iso ? get('minute') : '59';
    const hourVal = iso ? hh : '23';
    if (y && m && d) return `${y}-${m}-${d}T${hourVal}:${min}`;
  } catch {
    // fallback
  }
  return baseDate.toISOString().slice(0, 16);
}

interface Props {
  breakdown: AssignmentBreakdown;
  profile: StudentProfile;
  checkedMap: Record<string, boolean>;
  onToggleTask: (taskId: string) => void;
  onToggleLecturerApproved: (breakdownId: string) => void;
  onOpenRoom: (roomCode: string) => void;
  onOpenVivaSimulator: (breakdown: AssignmentBreakdown) => void;
  onBack: () => void;
  onNotify: (msg: string) => void;
  onBreakdownUpdated?: (updated: AssignmentBreakdown) => void;
}

export const AssignmentWorkspaceView: React.FC<Props> = ({
  breakdown: initialBreakdown,
  profile,
  checkedMap,
  onToggleTask,
  onToggleLecturerApproved,
  onOpenRoom,
  onOpenVivaSimulator,
  onBack,
  onNotify,
  onBreakdownUpdated,
}) => {
  const [breakdown, setBreakdown] =
    useState<AssignmentBreakdown>(initialBreakdown);
  useEffect(() => {
    setBreakdown(initialBreakdown);
  }, [initialBreakdown]);

  const [isProcessingBrief, setIsProcessingBrief] = useState<boolean>(false);
  const briefFileInputRef = useRef<HTMLInputElement | null>(null);
  const [showPasteBox, setShowPasteBox] = useState<boolean>(false);
  const [pastedBriefText, setPastedBriefText] = useState<string>('');
  const [editingDeadline, setEditingDeadline] = useState<boolean>(false);
  const [shareDateWithIntake, setShareDateWithIntake] = useState<boolean>(false);
  const [deadlineDraft, setDeadlineDraft] = useState<string>(() =>
    toMalaysiaDatetimeLocalValue(initialBreakdown.constraints?.deadlineIso)
  );
  const [preflightMap, setPreflightMap] = useState<Record<string, boolean>>(() =>
    getPreflightState(initialBreakdown.moduleCode)
  );

  useEffect(() => {
    setPreflightMap(getPreflightState(initialBreakdown.moduleCode));
    setDeadlineDraft(
      toMalaysiaDatetimeLocalValue(initialBreakdown.constraints?.deadlineIso)
    );
  }, [initialBreakdown.moduleCode, initialBreakdown.constraints?.deadlineIso]);

  const processParsedDocument = async (
    parsed: ParsedPdfDocument,
    originLabel: string = 'brief'
  ) => {
    onNotify('Analyzing assignment rubrics & tasks with AI...');
    const matchedMod = REAL_APU1F2609IT_MODULES.find(
      (m: any) => m.code === breakdown.moduleCode
    ) || {
      code: breakdown.moduleCode,
      fullModId: breakdown.moduleCode,
      name: breakdown.moduleName,
      intake: breakdown.intakeCode,
      grouping: 'G1' as const,
      lecturer: breakdown.lecturer,
      lecturerEmail: breakdown.lecturerEmail,
      room: breakdown.room,
      scheduleSummary: 'Weekly',
      deadlineText: breakdown.constraints?.deadline || 'Not set yet',
      deadlineIso: breakdown.constraints?.deadlineIso || '',
      sampleBriefText: parsed.text,
    };

    const deconstructed = await GeminiService.deconstructBrief({
      module: matchedMod,
      studentName: profile.name,
      tpNumber: profile.tpNumber,
      fileName: parsed.fileName,
      pageCount: parsed.pageCount,
      wordCount: parsed.wordCount,
      rawText: parsed.text,
      isSample: false,
      skipLocalCache: true,
    });

    const vivaRes = await VivaSimulatorService.generateVivaQuestionsDetailed(
      deconstructed,
      profile.name
    ).catch(() => ({ questions: [], isAiGenerated: false, rateLimited: false }));

    const enriched: AssignmentBreakdown = {
      ...deconstructed,
      roomCode: breakdown.roomCode,
      briefOrigin: 'custom_pdf',
      vivaQuestions: vivaRes.isAiGenerated
        ? vivaRes.questions
        : deconstructed.vivaQuestions,
    };

    StorageService.saveBreakdown(enriched);
    setBreakdown(enriched);
    if (onBreakdownUpdated) {
      onBreakdownUpdated(enriched);
    }

    const pubRes = await CrowdBriefService.publishModuleBrief({
      breakdown: enriched,
      vivaQuestions: enriched.vivaQuestions || [],
      uploaderTp: profile.tpNumber,
    });

    onNotify(
      pubRes.published
        ? `Brief parsed & shared with ${enriched.intakeCode} (${enriched.checklist.length} tasks).`
        : `${originLabel} parsed locally! ${enriched.checklist.length} tasks ready.`
    );
  };

  const handleProcessBriefFile = async (file: File) => {
    setIsProcessingBrief(true);
    onNotify('Extracting text from brief...');
    try {
      const parsed = await PdfParserService.extractTextFromPdfFile(file);
      if (
        parsed.wordCount < 15 ||
        parsed.text.includes('No selectable text layer found in PDF.')
      ) {
        onNotify(
          'No selectable text found. Try a .pdf, .docx, .txt file, or paste your brief text below.'
        );
        return;
      }
      await processParsedDocument(parsed, 'Custom brief');
    } catch (err: any) {
      onNotify(`Failed to process brief: ${err?.message || 'Error'}`);
    } finally {
      setIsProcessingBrief(false);
    }
  };

  const handleProcessPastedText = async () => {
    const clean = pastedBriefText.trim();
    if (!clean) {
      onNotify('Paste your assignment brief or Moodle instructions first.');
      return;
    }
    const parsed = PdfParserService.parsePastedBriefText(
      clean,
      breakdown.moduleCode
    );
    if (parsed.wordCount < 15) {
      onNotify('Please paste at least 15 words of assignment instructions.');
      return;
    }
    setIsProcessingBrief(true);
    try {
      await processParsedDocument(parsed, 'Pasted brief');
      setShowPasteBox(false);
      setPastedBriefText('');
    } catch (err: any) {
      onNotify(`Failed to process text: ${err?.message || 'Error'}`);
    } finally {
      setIsProcessingBrief(false);
    }
  };

  const handleSaveManualDeadline = (isoInput: string) => {
    const cleanIso = isoInput.trim();
    MoodleCalendarService.setCustomDeadline(
      breakdown.moduleCode,
      cleanIso,
      'manual'
    );
    const nextText = cleanIso
      ? formatMalaysiaDateTime(cleanIso)
      : 'Not set yet';
    const nextIso = cleanIso ? new Date(cleanIso).toISOString() : '';
    StorageService.setBreakdownDeadline(
      breakdown.moduleCode,
      nextText,
      nextIso
    );
    const updated: AssignmentBreakdown = {
      ...breakdown,
      constraints: {
        ...breakdown.constraints,
        deadline: nextText,
        deadlineIso: nextIso,
      },
    };
    setBreakdown(updated);
    setEditingDeadline(false);
    if (onBreakdownUpdated) {
      onBreakdownUpdated(updated);
    }
    if (nextIso && shareDateWithIntake) {
      CrowdBriefService.publishIntakeDeadlines({
        intakeCode: breakdown.intakeCode,
        deadlines: [
          {
            moduleCode: breakdown.moduleCode,
            deadlineIso: nextIso,
            deadlineText: nextText,
          },
        ],
      })
        .then((res) => {
          if (res.published) {
            onNotify(
              `Saved & shared ${breakdown.moduleCode} due date with ${breakdown.intakeCode}`
            );
          }
        })
        .catch(() => {});
    }
    onNotify(
      nextIso
        ? `Due date saved for ${breakdown.moduleCode}: ${nextText}`
        : `Cleared due date for ${breakdown.moduleCode}`
    );
  };

  const handleApplyDeadlineDatetimeLocal = () => {
    if (!deadlineDraft.trim()) return;
    const mytIso = new Date(`${deadlineDraft.trim()}:00+08:00`);
    if (isNaN(mytIso.getTime())) {
      onNotify('Invalid date format.');
      return;
    }
    handleSaveManualDeadline(mytIso.toISOString());
  };

  const handleDownloadWordOutline = () => {
    const fileName = ReportTemplateService.downloadWordReportTemplate(
      breakdown,
      profile
    );
    onNotify(`Downloaded ${fileName} (Editable Word outline)`);
  };

  const handleDownloadStudySchedule = () => {
    const fileName = MoodleCalendarService.downloadStudyScheduleIcs(
      breakdown,
      profile.tpNumber,
      checkedMap
    );
    onNotify(`Downloaded ${fileName} — open to add milestone alerts to Calendar`);
  };

  const handleTogglePreflight = (itemId: string) => {
    const next = { ...preflightMap, [itemId]: !preflightMap[itemId] };
    setPreflightMap(next);
    savePreflightState(breakdown.moduleCode, next);
  };

  const handleLoadSampleBriefInWorkspace = async () => {
    setIsProcessingBrief(true);
    onNotify('Analyzing practice sample brief...');
    try {
      const mod = REAL_APU1F2609IT_MODULES.find(
        (m: any) => m.code === breakdown.moduleCode
      );
      const sampleText =
        mod?.sampleBriefText ||
        `APU Assignment Brief for ${breakdown.moduleCode}: Complete all requirements and provide documentation.`;
      const matchedMod = mod || {
        code: breakdown.moduleCode,
        fullModId: breakdown.moduleCode,
        name: breakdown.moduleName,
        intake: breakdown.intakeCode,
        grouping: 'G1' as const,
        lecturer: breakdown.lecturer,
        lecturerEmail: breakdown.lecturerEmail,
        room: breakdown.room,
        scheduleSummary: 'Weekly',
        deadlineText: breakdown.constraints?.deadline || 'Practice Sample (TBA)',
        deadlineIso: breakdown.constraints?.deadlineIso || '',
        sampleBriefText: sampleText,
      };

      const deconstructed = await GeminiService.deconstructBrief({
        module: matchedMod,
        studentName: profile.name,
        tpNumber: profile.tpNumber,
        fileName: `${breakdown.moduleCode}_Sample_Brief.pdf`,
        pageCount: 12,
        wordCount: sampleText.split(/\s+/).length,
        rawText: sampleText,
        isSample: true,
      });

      deconstructed.roomCode = breakdown.roomCode;
      deconstructed.briefOrigin = 'sample';
      StorageService.saveBreakdown(deconstructed);
      setBreakdown(deconstructed);
      if (onBreakdownUpdated) {
        onBreakdownUpdated(deconstructed);
      }
      onNotify(
        `Sample brief loaded! ${deconstructed.checklist.length} tasks generated.`
      );
    } catch (err: any) {
      onNotify(`Failed to load sample brief: ${err?.message || 'Error'}`);
    } finally {
      setIsProcessingBrief(false);
    }
  };
  const [openSnippetId, setOpenSnippetId] = useState<string | null>(null);
  const [openGuideTaskId, setOpenGuideTaskId] = useState<string | null>(null);
  const [openNoteTaskId, setOpenNoteTaskId] = useState<string | null>(null);
  const [generatingGuideTaskId, setGeneratingGuideTaskId] = useState<
    string | null
  >(null);

  const [copiedWhatsApp, setCopiedWhatsApp] = useState<boolean>(false);
  const [copiedStructure, setCopiedStructure] = useState<boolean>(false);
  const [copiedGroupLink, setCopiedGroupLink] = useState<boolean>(false);
  const [copiedRoomCode, setCopiedRoomCode] = useState<boolean>(false);

  // Group Room State
  const initialRoomState = breakdown.roomCode
    ? StorageService.getRoomState(breakdown.roomCode)
    : null;
  const [roomState, setRoomState] = useState<GroupRoomState | null>(
    initialRoomState
  );
  const [creatingRoom, setCreatingRoom] = useState<boolean>(false);

  // Maps (local or synchronized room state)
  const [assignedMap, setAssignedMap] = useState<Record<string, string>>(() =>
    StorageService.getAssignedMap()
  );
  const [notesMap, setNotesMap] = useState<Record<string, string>>(() =>
    StorageService.getNotesMap()
  );
  const [guidesMap, setGuidesMap] = useState<
    Record<string, StepExecutionGuide>
  >(() => StorageService.getStepGuidesMap());

  // Note edit state
  const [editingNoteText, setEditingNoteText] = useState<string>('');

  // Subscribe to real-time room updates if roomCode exists
  useEffect(() => {
    if (!breakdown.roomCode) return;

    // Fetch cloud state initially
    GroupRoomService.fetchRoomHistory(breakdown.roomCode).then((res) => {
      if (res.state) {
        setRoomState(res.state);
        setAssignedMap({ ...res.state.assignedMap });
        setNotesMap({ ...res.state.notesMap });
        setGuidesMap({ ...StorageService.getStepGuidesMap() });
      }
    });

    const unsubscribe = GroupRoomService.subscribeToRoom(
      breakdown.roomCode,
      (updated) => {
        setRoomState(updated);
        setAssignedMap({ ...updated.assignedMap });
        setNotesMap({ ...updated.notesMap });
        setGuidesMap({ ...StorageService.getStepGuidesMap() });
      }
    );

    return () => {
      unsubscribe();
    };
  }, [breakdown.roomCode]);

  const progress = StorageService.getModuleProgress(breakdown, checkedMap);
  const shareLink = StorageService.encodeShareUrl(breakdown);

  const personalizedNaming = (
    breakdown.penaltyGuard?.namingRule ||
    `${profile.tpNumber}_${breakdown.moduleCode}.zip`
  ).replace(/TPxxxxxx|TP123456/gi, profile.tpNumber);

  const countdown = getDeadlineCountdown(breakdown.constraints?.deadlineIso);
  const milestonePlan = MoodleCalendarService.buildMilestonePlan(
    breakdown,
    checkedMap
  );
  const preflightItems: PreflightItem[] = [
    {
      id: 'zip_name',
      label: `Exact archive naming verified (${personalizedNaming})`,
    },
    {
      id: 'turnitin',
      label: 'Word report exported to .PDF & Turnitin similarity < 20%',
    },
    {
      id: 'screenshots',
      label: 'All Normal/Boundary/Erroneous test outputs screenshotted clearly',
    },
    {
      id: 'integrity',
      label: 'No prohibited libraries & APU Harvard references complete',
    },
  ];
  const preflightDoneCount = preflightItems.filter(
    (item) => preflightMap[item.id]
  ).length;

  const countdownStyle =
    countdown.tone === 'overdue' || countdown.tone === 'urgent'
      ? {
          color: '#dc2626',
          background: 'rgba(220, 38, 38, 0.1)',
          border: '1px solid rgba(220, 38, 38, 0.25)',
        }
      : countdown.tone === 'soon'
      ? {
          color: '#d97706',
          background: 'rgba(217, 119, 6, 0.1)',
          border: '1px solid rgba(217, 119, 6, 0.25)',
        }
      : countdown.tone === 'normal'
      ? {
          color: 'var(--ap-blue)',
          background: 'var(--ap-blue-soft)',
          border: '1px solid var(--ap-blue-border)',
        }
      : {
          color: 'var(--text-muted)',
          background: 'var(--bg-muted)',
          border: '1px solid var(--border-color)',
        };

  const [hasReminder, setHasReminder] = useState<boolean>(() => {
    return NotificationService.getRecordedReminders().some(
      (r) => r.moduleCode === breakdown.moduleCode
    );
  });

  const handleToggleModuleReminder = async () => {
    if (hasReminder) {
      await NotificationService.cancelForModule(breakdown.moduleCode);
      setHasReminder(false);
      onNotify(`Alerts cancelled for ${breakdown.moduleCode}`);
    } else {
      const targetIso = breakdown.constraints?.deadlineIso?.trim() || '';
      if (!targetIso) {
        setEditingDeadline(true);
        onNotify(
          'Set your real assignment due date or sync Moodle .ics first to schedule alerts.'
        );
        return;
      }
      const res =
        await NotificationService.scheduleAssignmentDeadlineAlerts(
          breakdown.moduleCode,
          breakdown.moduleName,
          targetIso,
          breakdown.lecturer
        );
      if (res.scheduled24h || res.scheduled3d) {
        setHasReminder(true);
        onNotify(`Deadline alerts scheduled for ${breakdown.moduleCode}!`);
      } else {
        const ok = await NotificationService.sendInstantNotification(
          `${breakdown.moduleCode} Reminder Active`,
          `Deadline: ${breakdown.constraints?.deadline || 'Not set yet'}. Check Turnitin & ZIP naming!`,
          breakdown.moduleCode
        );
        if (ok) {
          setHasReminder(true);
          onNotify(`Alert active for ${breakdown.moduleCode}!`);
        } else {
          onNotify('Could not schedule alert. Check notification permissions.');
        }
      }
    }
  };

  // Handle creating a live collaborative room
  const handleCreateGroupRoom = async () => {
    setCreatingRoom(true);
    try {
      const res = await GroupRoomService.createRoom(
        breakdown,
        profile.name,
        profile.tpNumber
      );
      const withRoom = { ...breakdown, roomCode: res.roomCode };
      setRoomState(res.state);
      setAssignedMap(res.state.assignedMap);
      setNotesMap(res.state.notesMap);
      setGuidesMap(res.state.stepGuidesMap);
      setBreakdown(withRoom);
      if (onBreakdownUpdated) {
        onBreakdownUpdated(withRoom);
      }
      onNotify(`Live Team Room ${res.roomCode} created!`);
      onOpenRoom(res.roomCode);
    } catch (err: any) {
      onNotify(`Failed to create room: ${err?.message || 'Error'}`);
    } finally {
      setCreatingRoom(false);
    }
  };

  // Handle task assignment (Claim / Assign to peer)
  const handleAssignTask = async (taskId: string, assigneeName: string) => {
    const updated = StorageService.setTaskAssignee(taskId, assigneeName);
    setAssignedMap(updated);

    if (roomState) {
      const nextRoom: GroupRoomState = {
        ...roomState,
        updatedAt: Date.now(),
        updatedBy: profile.name,
        assignedMap: updated,
      };
      setRoomState(nextRoom);
      await GroupRoomService.publishState(nextRoom);
    }
    onNotify(
      assigneeName
        ? `Step assigned to ${assigneeName}`
        : 'Step unassigned'
    );
  };

  // Handle save team note or document link
  const handleSaveNote = async (taskId: string) => {
    const updated = StorageService.setTaskNote(taskId, editingNoteText);
    setNotesMap(updated);
    setOpenNoteTaskId(null);

    if (roomState) {
      const nextRoom: GroupRoomState = {
        ...roomState,
        updatedAt: Date.now(),
        updatedBy: profile.name,
        notesMap: updated,
      };
      setRoomState(nextRoom);
      await GroupRoomService.publishState(nextRoom);
    }
    onNotify('Team note updated');
  };

  // Handle request AI Step Guide
  const handleGenerateStepGuide = async (task: ChecklistTask) => {
    if (openGuideTaskId === task.id) {
      setOpenGuideTaskId(null);
      return;
    }
    const existingGuide = guidesMap[task.id];
    if (existingGuide && existingGuide.source !== 'fallback') {
      setOpenGuideTaskId(task.id);
      return;
    }

    setGeneratingGuideTaskId(task.id);
    try {
      const guide = await GeminiService.generateStepExecutionGuide(
        breakdown,
        task
      );
      setGuidesMap((prev) => ({ ...prev, [task.id]: guide }));
      setOpenGuideTaskId(task.id);

      if (guide.source !== 'fallback') {
        if (roomState) {
          await GroupRoomService.publishGuide(
            roomState.roomCode,
            task.id,
            guide
          );
        }
        onNotify(`AI Step Guide ready for ${task.title.slice(0, 24)}...`);
      } else {
        onNotify('AI is busy — showing built-in study guide (tap again shortly for custom AI tips)');
      }
    } catch (err: any) {
      onNotify(`Failed to generate guide: ${err?.message || 'Error'}`);
    } finally {
      setGeneratingGuideTaskId(null);
    }
  };

  const handleCopyWhatsAppSummary = async () => {
    const techList =
      Array.isArray(breakdown.constraints?.techStack) &&
      breakdown.constraints.techStack.length > 0
        ? breakdown.constraints.techStack.join(', ')
        : breakdown.moduleCode;
    const summaryText = [
      `Assignment: ${breakdown.moduleName} (${breakdown.moduleCode})`,
      `Deadline: ${breakdown.constraints?.deadline || 'Not set yet'}`,
      `Tasks: ${progress.done}/${progress.total} completed (${breakdown.checklist?.length || 0} total)`,
      `Naming Rule: ${personalizedNaming}`,
      `Tech Stack: ${techList}`,
      `Room Code: ${breakdown.roomCode || 'Single-player mode'}`,
      `Rubric & Team Plan: ${shareLink}`,
    ].join('\n');

    try {
      await navigator.clipboard.writeText(summaryText);
      setCopiedWhatsApp(true);
      onNotify('Summary copied to clipboard');
      setTimeout(() => setCopiedWhatsApp(false), 2000);
    } catch {
      onNotify('Summary ready');
    }
  };

  const handleCopyShareLink = async () => {
    try {
      await navigator.clipboard.writeText(shareLink);
      setCopiedGroupLink(true);
      onNotify('Link copied to clipboard');
      setTimeout(() => setCopiedGroupLink(false), 2000);
    } catch {
      onNotify(shareLink);
    }
  };

  const handleCopyRoomCode = async () => {
    if (!breakdown.roomCode) return;
    try {
      await navigator.clipboard.writeText(breakdown.roomCode);
      setCopiedRoomCode(true);
      onNotify(`Room Code ${breakdown.roomCode} copied`);
      setTimeout(() => setCopiedRoomCode(false), 2000);
    } catch {
      onNotify(breakdown.roomCode);
    }
  };

  const handleCopyStarterStructure = async () => {
    const starter = breakdown.starterKit;
    if (!starter) return;
    const text = [
      `# Project Structure (${personalizedNaming})`,
      starter.folderTree.replace(/TPxxxxxx|TP123456/gi, profile.tpNumber),
      ``,
      `# ${starter.configFileName}`,
      starter.configFileContent,
    ].join('\n');

    try {
      await navigator.clipboard.writeText(text);
      setCopiedStructure(true);
      onNotify('Project folder structure and config copied');
      setTimeout(() => setCopiedStructure(false), 2000);
    } catch {
      onNotify('Copied to clipboard');
    }
  };

  const handleDownloadStarterKit = () => {
    const starter = breakdown.starterKit;
    if (!starter) return;
    const content = [
      `================================================================`,
      `APExam Starter Kit — ${breakdown.moduleCode}: ${breakdown.moduleName}`,
      `Student ID: ${profile.tpNumber} | Intake: ${breakdown.intakeCode}`,
      `Submission Archive Name: ${personalizedNaming}`,
      `Team Room: ${breakdown.roomCode || 'Solo'}`,
      `================================================================`,
      ``,
      `1. FOLDER ARCHITECTURE:`,
      starter.folderTree.replace(/TPxxxxxx|TP123456/gi, profile.tpNumber),
      ``,
      `2. ${starter.configFileName.toUpperCase()}:`,
      starter.configFileContent,
      ``,
      `3. README.md TEMPLATE:`,
      starter.starterReadme.replace(/TPxxxxxx|TP123456/gi, profile.tpNumber),
      ``,
    ].join('\n');

    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${profile.tpNumber}_${breakdown.moduleCode}_StarterKit.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onNotify(`Downloaded ${profile.tpNumber}_${breakdown.moduleCode} template`);
  };

  // Group members list
  const teamMembers = roomState?.members || [
    {
      name: profile.name,
      tpNumber: profile.tpNumber,
      joinedAt: new Date().toISOString(),
    },
  ];

  return (
    <div className="ap-fade">
      {/* Hidden PDF / DOCX / TXT file input */}
      <input
        ref={briefFileInputRef}
        type="file"
        accept=".pdf,.docx,.txt,.md"
        style={{ display: 'none' }}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handleProcessBriefFile(file);
          if (briefFileInputRef.current) briefFileInputRef.current.value = '';
        }}
      />

      {/* Top Bar Navigation */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 12,
          flexWrap: 'wrap',
          gap: 8,
        }}
      >
        <button type="button" className="ap-btn-outline" onClick={onBack}>
          <ArrowLeft size={16} />
          <span>Back</span>
        </button>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span
            style={{
              fontSize: '0.74rem',
              fontWeight: 800,
              padding: '4px 10px',
              borderRadius: 6,
              background: 'var(--ap-blue-soft)',
              color: 'var(--ap-blue)',
            }}
          >
            {breakdown.moduleCode}
          </span>
          <button
            type="button"
            className="ap-btn-outline"
            style={{
              padding: '6px 12px',
              fontSize: '0.76rem',
              color: '#dc2626',
              borderColor: 'rgba(220, 38, 38, 0.3)',
            }}
            onClick={() => {
              if (
                window.confirm(
                  `Delete assignment breakdown for ${breakdown.moduleCode}?`
                )
              ) {
                StorageService.deleteBreakdown(breakdown.id);
                onNotify(`Assignment ${breakdown.moduleCode} deleted`);
                onBack();
              }
            }}
            title="Delete Assignment"
          >
            <Trash2 size={14} color="#dc2626" />
            <span>Delete</span>
          </button>
        </div>
      </div>

      {/* Shared Crowd-Cached Intake Badge + Re-parse trigger */}
      {breakdown.briefOrigin === 'crowd_cache' &&
        breakdown.checklist &&
        breakdown.checklist.length > 0 && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 8,
              padding: '8px 12px',
              borderRadius: 10,
              background: 'rgba(22, 163, 74, 0.08)',
              border: '1px solid rgba(22, 163, 74, 0.25)',
              marginBottom: 12,
            }}
          >
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                fontSize: '0.77rem',
                fontWeight: 700,
                color: '#16a34a',
              }}
            >
              <CheckCircle2 size={14} color="#16a34a" />
              <span>Brief pre-loaded for your intake ({breakdown.intakeCode})</span>
            </div>

            <button
              type="button"
              onClick={() => {
                if (!isProcessingBrief) {
                  briefFileInputRef.current?.click();
                }
              }}
              disabled={isProcessingBrief}
              style={{
                background: 'transparent',
                border: '1px solid rgba(22, 163, 74, 0.35)',
                borderRadius: 7,
                padding: '4px 10px',
                fontSize: '0.72rem',
                fontWeight: 700,
                color: '#16a34a',
                cursor: isProcessingBrief ? 'wait' : 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
              }}
            >
              <FileUp size={12} color="#16a34a" />
              <span>
                {isProcessingBrief
                  ? 'Analyzing brief...'
                  : 'Re-parse / Upload Brief'}
              </span>
            </button>
          </div>
        )}

      {/* Responsive Action Grid (Spacious on mobile & web) */}
      <div className="ap-actions-grid">
        {/* 1. Practice Viva (Primary Action) */}
        <div
          className="ap-action-tile ap-action-tile-primary"
          onClick={() => onOpenVivaSimulator(breakdown)}
          role="button"
          tabIndex={0}
          title="Practice live oral viva defense with AI examiner"
        >
          <div className="ap-action-tile-title">
            <Award size={16} color="var(--ap-blue)" />
            <span>Practice Viva</span>
          </div>
          <div className="ap-action-tile-desc">
            AI Oral Defense Simulator
          </div>
        </div>

        {/* 2. Team Room */}
        <div
          className="ap-action-tile"
          onClick={() => {
            if (breakdown.roomCode) {
              onOpenRoom(breakdown.roomCode);
            } else {
              handleCreateGroupRoom();
            }
          }}
          role="button"
          tabIndex={0}
          title={breakdown.roomCode ? `Open Team Room (${breakdown.roomCode})` : 'Create private real-time team room'}
        >
          <div className="ap-action-tile-title">
            <Users size={16} color="var(--ap-blue)" />
            <span>{breakdown.roomCode ? 'Team Room' : 'Create Room'}</span>
          </div>
          <div className="ap-action-tile-desc">
            {breakdown.roomCode ? `Code: ${breakdown.roomCode}` : 'Live Realtime Sync'}
          </div>
        </div>

        {/* 3. Word Report Outline (.doc) */}
        <div
          className="ap-action-tile"
          onClick={handleDownloadWordOutline}
          role="button"
          tabIndex={0}
          title="Download editable Word report outline mapped to rubric sections"
        >
          <div className="ap-action-tile-title">
            <FileText size={16} color="var(--ap-blue)" />
            <span>Word Report (.doc)</span>
          </div>
          <div className="ap-action-tile-desc">
            Cover, TOC &amp; Test Log
          </div>
        </div>

        {/* 4. Study Plan (.ics) */}
        <div
          className="ap-action-tile"
          onClick={handleDownloadStudySchedule}
          role="button"
          tabIndex={0}
          title="Export milestone study reminders (.ics) to Apple / Google / Outlook Calendar"
        >
          <div className="ap-action-tile-title">
            <Calendar size={16} color="var(--ap-blue)" />
            <span>Study Plan (.ics)</span>
          </div>
          <div className="ap-action-tile-desc">
            Calendar Milestones
          </div>
        </div>

        {/* 5. Re-parse / Upload Brief */}
        <div
          className="ap-action-tile"
          onClick={() => {
            if (!isProcessingBrief) {
              briefFileInputRef.current?.click();
            }
          }}
          role="button"
          tabIndex={0}
          title="Upload or re-parse .pdf, .docx, or .txt brief"
        >
          <div className="ap-action-tile-title">
            <FileUp size={16} color="var(--ap-blue)" />
            <span>
              {isProcessingBrief
                ? 'Analyzing...'
                : breakdown.checklist?.length > 0
                ? 'Upload / Re-parse'
                : 'Upload Brief'}
            </span>
          </div>
          <div className="ap-action-tile-desc">
            PDF, DOCX or TXT Brief
          </div>
        </div>

        {/* 6. Paste Brief Text or Share Link */}
        <div
          className="ap-action-tile"
          onClick={() => setShowPasteBox((v) => !v)}
          role="button"
          tabIndex={0}
          title="Paste raw Moodle or brief text directly"
        >
          <div className="ap-action-tile-title">
            <Edit3 size={16} color="var(--ap-blue)" />
            <span>Paste Brief Text</span>
          </div>
          <div className="ap-action-tile-desc">
            No file needed on mobile
          </div>
        </div>
      </div>

      {/* Expandable Paste Brief Text Box */}
      {showPasteBox && (
        <div
          className="ap-card"
          style={{
            marginBottom: 14,
            border: '1.5px solid var(--ap-blue)',
            background: 'var(--bg-subtle)',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 8,
            }}
          >
            <span style={{ fontWeight: 800, fontSize: '0.86rem' }}>
              Paste Assignment Brief or Moodle Text
            </span>
            <button
              type="button"
              className="ap-btn-outline"
              style={{ padding: '4px 9px', fontSize: '0.72rem' }}
              onClick={() => setShowPasteBox(false)}
            >
              Close
            </button>
          </div>
          <textarea
            rows={5}
            className="ap-input"
            value={pastedBriefText}
            onChange={(e) => setPastedBriefText(e.target.value)}
            placeholder={`Paste full assignment text, deliverables, constraints, or marking rubric for ${breakdown.moduleCode}...`}
            style={{ marginBottom: 10, resize: 'vertical' }}
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button
              type="button"
              className="ap-btn-blue"
              style={{ width: 'auto', padding: '9px 16px', fontSize: '0.8rem' }}
              disabled={isProcessingBrief || !pastedBriefText.trim()}
              onClick={handleProcessPastedText}
            >
              <Sparkles size={15} />
              <span>
                {isProcessingBrief ? 'Analyzing Text...' : 'Analyze Pasted Brief'}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* =========================================================
          LIVE TEAM ROOM BANNER (If room exists OR button to create)
          ========================================================= */}
      {breakdown.roomCode ? (
        <div
          className="ap-card"
          style={{
            border: '1.5px solid var(--ap-blue)',
            background: 'var(--ap-blue-soft)',
            marginBottom: 14,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 10,
              marginBottom: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <div
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 8,
                  background: 'var(--ap-blue)',
                  color: '#ffffff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Users size={17} />
              </div>
              <div>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: '0.84rem',
                    fontWeight: 800,
                  }}
                >
                  <span>Live Team Room:</span>
                  <span
                    onClick={handleCopyRoomCode}
                    title="Click to copy room code"
                    style={{
                      background: 'var(--bg-surface)',
                      color: 'var(--ap-blue)',
                      padding: '2px 8px',
                      borderRadius: 6,
                      border: '1px solid var(--ap-blue)',
                      cursor: 'pointer',
                      fontFamily: 'monospace',
                      fontWeight: 800,
                    }}
                  >
                    {breakdown.roomCode}
                  </span>
                  {copiedRoomCode && (
                    <span
                      style={{
                        fontSize: '0.7rem',
                        color: 'var(--ap-blue)',
                        fontWeight: 700,
                      }}
                    >
                      Copied!
                    </span>
                  )}
                </div>
                <div
                  style={{
                    fontSize: '0.72rem',
                    color: 'var(--text-secondary)',
                  }}
                >
                  Realtime cloud sync • All members see checks, assignees & notes
                  instantly
                </div>
              </div>
            </div>

            <button
              type="button"
              className="ap-btn-outline"
              style={{
                fontSize: '0.74rem',
                padding: '6px 12px',
                background: 'var(--bg-surface)',
              }}
              onClick={handleCopyShareLink}
            >
              <Share2 size={13} color="var(--ap-blue)" />
              <span>Copy Invite Link</span>
            </button>
          </div>

          {/* Members & Individual Progress */}
          <div
            style={{
              borderTop: '1px solid rgba(0, 102, 235, 0.15)',
              paddingTop: 10,
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <div
              style={{
                fontSize: '0.73rem',
                fontWeight: 800,
                color: 'var(--text-secondary)',
                textTransform: 'uppercase',
                letterSpacing: '0.04em',
              }}
            >
              Team Members ({teamMembers.length})
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))',
                gap: 8,
              }}
            >
              {teamMembers.map((member, i) => {
                // Calculate personal tasks done for this member
                const myAssignedTasks = breakdown.checklist.filter(
                  (t) =>
                    (assignedMap[t.id] || '').toLowerCase() ===
                    member.name.toLowerCase()
                );
                const myDoneTasks = myAssignedTasks.filter(
                  (t) => checkedMap[t.id]
                );
                const myPercent =
                  myAssignedTasks.length > 0
                    ? Math.round(
                        (myDoneTasks.length / myAssignedTasks.length) * 100
                      )
                    : 0;

                const isMe =
                  member.name.toLowerCase() === profile.name.toLowerCase();

                return (
                  <div
                    key={i}
                    style={{
                      background: 'var(--bg-surface)',
                      border: isMe
                        ? '1.5px solid var(--ap-blue)'
                        : '1px solid var(--border-color)',
                      borderRadius: 10,
                      padding: '8px 10px',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 6,
                        marginBottom: 4,
                      }}
                    >
                      <span
                        style={{
                          fontWeight: 700,
                          fontSize: '0.78rem',
                          color: 'var(--text-primary)',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {member.name} {isMe ? '(You)' : ''}
                      </span>
                      <span
                        style={{
                          fontSize: '0.7rem',
                          fontWeight: 800,
                          color: 'var(--ap-blue)',
                        }}
                      >
                        {myAssignedTasks.length > 0
                          ? `${myDoneTasks.length}/${myAssignedTasks.length} (${myPercent}%)`
                          : '0 tasks'}
                      </span>
                    </div>

                    <div
                      style={{
                        height: 4,
                        borderRadius: 999,
                        background: 'var(--bg-muted)',
                        overflow: 'hidden',
                      }}
                    >
                      <div
                        style={{
                          width: `${myPercent}%`,
                          height: '100%',
                          background:
                            myPercent === 100 ? '#16a34a' : 'var(--ap-blue)',
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              className="ap-btn-blue"
              style={{
                width: '100%',
                marginTop: 10,
                padding: '10px 16px',
                fontSize: '0.82rem',
                justifyContent: 'center',
              }}
              onClick={() => onOpenRoom(breakdown.roomCode!)}
            >
              <Users size={16} />
              <span>Open Dedicated Team Room Screen</span>
            </button>
          </div>
        </div>
      ) : (
        /* Prompt to Create Group Room */
        <div
          className="ap-card"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 12,
            marginBottom: 14,
            background: 'var(--bg-subtle)',
          }}
        >
          <div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                fontWeight: 800,
                fontSize: '0.86rem',
                marginBottom: 2,
              }}
            >
              <Users size={16} color="var(--ap-blue)" />
              <span>Doing this assignment in a team?</span>
            </div>
            <div
              style={{
                fontSize: '0.75rem',
                color: 'var(--text-secondary)',
              }}
            >
              Create a private real-time team room, invite your groupmates, assign
              steps & track everyone&apos;s progress live.
            </div>
          </div>

          <button
            type="button"
            className="ap-btn-blue"
            style={{ width: 'auto', padding: '9px 18px', fontSize: '0.8rem' }}
            disabled={creatingRoom}
            onClick={handleCreateGroupRoom}
          >
            <Users size={15} />
            <span>{creatingRoom ? 'Creating Room...' : 'Create Team Room'}</span>
          </button>
        </div>
      )}

      <div className="ap-workspace-grid">
        {/* =======================================================
            LEFT / MAIN COLUMN: Overview, Interactive Checklist, Viva Approval
            ======================================================= */}
        <div className="ap-workspace-col-main">
          {/* Module Title & Reality Check */}
          <div className="ap-card">
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 8,
                marginBottom: 8,
              }}
            >
              <span className="ap-badge-blue">
                {breakdown.moduleCode} • {breakdown.intakeCode}
              </span>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 6,
                }}
              >
                <span
                  style={{
                    fontSize: '0.72rem',
                    fontWeight: 800,
                    padding: '3px 9px',
                    borderRadius: 999,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    ...countdownStyle,
                  }}
                >
                  <Clock size={12} />
                  <span>{countdown.label}</span>
                </span>

                <button
                  type="button"
                  className="ap-btn-outline"
                  onClick={() => {
                    setDeadlineDraft(
                      toMalaysiaDatetimeLocalValue(
                        breakdown.constraints?.deadlineIso
                      )
                    );
                    setEditingDeadline((v) => !v);
                  }}
                  style={{
                    padding: '3px 8px',
                    fontSize: '0.7rem',
                    height: 24,
                  }}
                  title="Set or update assignment due date"
                >
                  <Edit3 size={11} color="var(--ap-blue)" />
                  <span>
                    {breakdown.constraints?.deadlineIso
                      ? 'Edit Date'
                      : 'Set Due Date'}
                  </span>
                </button>

                <button
                  type="button"
                  className={
                    hasReminder ? 'ap-btn-outline ap-btn-inline' : 'ap-btn-blue ap-btn-inline'
                  }
                  onClick={handleToggleModuleReminder}
                  style={{
                    padding: '3px 9px',
                    fontSize: '0.7rem',
                    height: 24,
                    width: 'auto',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                  }}
                  title="Toggle assignment deadline alerts"
                >
                  <Bell size={11} />
                  <span>{hasReminder ? 'Alert Active' : 'Set Alert'}</span>
                </button>
              </div>
            </div>

            {editingDeadline && (
              <div
                style={{
                  background: 'var(--bg-subtle)',
                  border: '1px solid var(--ap-blue-border)',
                  borderRadius: 11,
                  padding: '10px 12px',
                  marginBottom: 10,
                }}
              >
                <div
                  style={{
                    fontSize: '0.73rem',
                    fontWeight: 800,
                    color: 'var(--text-secondary)',
                    marginBottom: 6,
                  }}
                >
                  Set Due Date (Malaysia Time UTC+8)
                </div>
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: 6,
                    alignItems: 'center',
                  }}
                >
                  <input
                    type="datetime-local"
                    className="ap-input"
                    value={deadlineDraft}
                    onChange={(e) => setDeadlineDraft(e.target.value)}
                    style={{
                      flex: 1,
                      minWidth: 190,
                      padding: '6px 10px',
                      fontSize: '0.78rem',
                    }}
                  />
                  <button
                    type="button"
                    className="ap-btn-blue"
                    style={{
                      width: 'auto',
                      padding: '7px 12px',
                      fontSize: '0.74rem',
                    }}
                    onClick={handleApplyDeadlineDatetimeLocal}
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    className="ap-btn-outline"
                    style={{ padding: '6px 9px', fontSize: '0.72rem' }}
                    onClick={() =>
                      handleSaveManualDeadline(
                        new Date(Date.now() + 7 * 86400000).toISOString()
                      )
                    }
                  >
                    +7d
                  </button>
                  <button
                    type="button"
                    className="ap-btn-outline"
                    style={{ padding: '6px 9px', fontSize: '0.72rem' }}
                    onClick={() =>
                      handleSaveManualDeadline(
                        new Date(Date.now() + 14 * 86400000).toISOString()
                      )
                    }
                  >
                    +14d
                  </button>
                  {breakdown.constraints?.deadlineIso && (
                    <button
                      type="button"
                      className="ap-btn-outline"
                      style={{
                        padding: '6px 9px',
                        fontSize: '0.72rem',
                        color: '#dc2626',
                      }}
                      onClick={() => handleSaveManualDeadline('')}
                    >
                      Clear
                    </button>
                  )}
                </div>
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 7,
                    marginTop: 8,
                    fontSize: '0.71rem',
                    color: 'var(--text-secondary)',
                    cursor: 'pointer',
                    userSelect: 'none',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={shareDateWithIntake}
                    onChange={(e) => setShareDateWithIntake(e.target.checked)}
                  />
                  <span>
                    Also share official due date anonymously with{' '}
                    <strong>{breakdown.intakeCode}</strong> classmates
                  </span>
                </label>
              </div>
            )}

            <h2
              style={{
                fontSize: '1.08rem',
                fontWeight: 800,
                margin: '0 0 4px 0',
              }}
            >
              {breakdown.moduleName}
            </h2>

            <div
              style={{
                fontSize: '0.77rem',
                color: 'var(--text-secondary)',
                marginBottom: 12,
              }}
            >
              Lecturer: {breakdown.lecturer} ({breakdown.room}) • Due:{' '}
              <strong>{breakdown.constraints?.deadline || 'Not set yet'}</strong>
            </div>

            {breakdown.realityCheck ? (
              <div
                style={{
                  background: 'var(--bg-subtle)',
                  borderLeft: '3px solid var(--ap-blue)',
                  borderRadius: 10,
                  padding: '11px 13px',
                  fontSize: '0.83rem',
                  lineHeight: 1.52,
                  marginBottom: 10,
                }}
              >
                {breakdown.realityCheck}
              </div>
            ) : null}

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                fontSize: '0.72rem',
                fontWeight: 700,
                color: '#16a34a',
                background: 'rgba(22, 163, 74, 0.08)',
                padding: '6px 10px',
                borderRadius: 8,
              }}
            >
              <CheckCircle2 size={14} />
              <span>
                APU Academic Integrity Safe • Rubric & Architecture Planner
                (Turnitin Compliant)
              </span>
            </div>
          </div>

          {/* TIME & MILESTONE STUDY PLANNER */}
          {breakdown.checklist && breakdown.checklist.length > 0 && (
            <div className="ap-card">
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 8,
                  marginBottom: 10,
                }}
              >
                <div>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      fontWeight: 800,
                      fontSize: '0.9rem',
                    }}
                  >
                    <Calendar size={16} color="var(--ap-blue)" />
                    <span>Time &amp; Milestone Organizer</span>
                  </div>
                  <div
                    style={{
                      fontSize: '0.72rem',
                      color: 'var(--text-secondary)',
                      marginTop: 2,
                    }}
                  >
                    {milestonePlan.hasRealDeadline
                      ? `Backwards-scheduled with 48h safety buffer before ${formatMalaysiaDateTime(
                          milestonePlan.targetDeadlineIso
                        )}`
                      : 'Suggested 14-day pace (tap Set Due Date above or sync Moodle .ics for exact dates)'}
                  </div>
                </div>

                <button
                  type="button"
                  className="ap-btn-outline"
                  style={{ padding: '6px 10px', fontSize: '0.73rem' }}
                  onClick={handleDownloadStudySchedule}
                >
                  <Download size={13} color="var(--ap-blue)" />
                  <span>Export .ics Plan</span>
                </button>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {milestonePlan.milestones.map((m) => {
                  const pct =
                    m.taskCount > 0
                      ? Math.round((m.doneCount / m.taskCount) * 100)
                      : 0;
                  return (
                    <div
                      key={m.phase}
                      style={{
                        background: 'var(--bg-subtle)',
                        border: '1px solid var(--border-color)',
                        borderRadius: 11,
                        padding: '9px 11px',
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                          marginBottom: 4,
                        }}
                      >
                        <span
                          style={{
                            fontWeight: 700,
                            fontSize: '0.78rem',
                            color: 'var(--text-primary)',
                          }}
                        >
                          {m.label}
                        </span>
                        <span
                          style={{
                            fontSize: '0.71rem',
                            fontWeight: 800,
                            color: pct === 100 ? '#16a34a' : 'var(--ap-blue)',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {m.doneCount}/{m.taskCount} tasks ({pct}%)
                        </span>
                      </div>

                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          fontSize: '0.71rem',
                          color: 'var(--text-secondary)',
                          marginBottom: 5,
                        }}
                      >
                        <span>Target: {m.targetDisplay}</span>
                        <span>{m.recommendedShare}</span>
                      </div>

                      <div
                        style={{
                          height: 4,
                          borderRadius: 999,
                          background: 'var(--bg-muted)',
                          overflow: 'hidden',
                        }}
                      >
                        <div
                          style={{
                            width: `${pct}%`,
                            height: '100%',
                            background:
                              pct === 100 ? '#16a34a' : 'var(--ap-blue)',
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* INTERACTIVE DISTINCTION CHECKLIST WITH TEAM SPLIT & AI STEP GUIDE */}
          <div className="ap-card">
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 8,
              }}
            >
              <span style={{ fontWeight: 800, fontSize: '0.9rem' }}>
                Distinction Action Checklist
              </span>
              <span
                style={{
                  fontSize: '0.76rem',
                  fontWeight: 800,
                  color: 'var(--ap-blue)',
                }}
              >
                {progress.done}/{progress.total} ({progress.percent}%)
              </span>
            </div>

            <div
              style={{
                height: 5,
                borderRadius: 999,
                background: 'var(--bg-muted)',
                overflow: 'hidden',
                marginBottom: 14,
              }}
            >
              <div
                style={{
                  width: `${progress.percent}%`,
                  height: '100%',
                  background: 'var(--ap-blue)',
                  transition: 'width 0.2s ease',
                }}
              />
            </div>

            {!breakdown.checklist || breakdown.checklist.length === 0 ? (
              <div
                style={{
                  textAlign: 'center',
                  padding: '36px 16px',
                  background: 'var(--bg-subtle)',
                  borderRadius: 12,
                  border: '1.5px dashed var(--border-color)',
                }}
              >
                <div
                  style={{
                    width: 52,
                    height: 52,
                    borderRadius: 14,
                    background: 'var(--ap-blue-soft)',
                    color: 'var(--ap-blue)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    margin: '0 auto 12px auto',
                  }}
                >
                  <FileUp size={26} />
                </div>
                <h4
                  style={{
                    margin: '0 0 6px 0',
                    fontSize: '0.98rem',
                    fontWeight: 800,
                  }}
                >
                  No Assignment Brief Uploaded Yet
                </h4>
                <p
                  style={{
                    margin: '0 auto 18px auto',
                    fontSize: '0.78rem',
                    color: 'var(--text-secondary)',
                    maxWidth: 360,
                    lineHeight: 1.45,
                  }}
                >
                  Upload your assignment brief (.pdf, .docx, or .txt) or paste
                  the text from Moodle for <strong>{breakdown.moduleCode}</strong>{' '}
                  to unlock checklist steps, rubrics, and Word outline generation.
                </p>

                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: 8,
                    justifyContent: 'center',
                  }}
                >
                  <button
                    type="button"
                    className="ap-btn-blue"
                    onClick={() => briefFileInputRef.current?.click()}
                    disabled={isProcessingBrief}
                    style={{
                      width: 'auto',
                      padding: '9px 16px',
                      fontSize: '0.82rem',
                    }}
                  >
                    <FileUp size={15} />
                    <span>
                      {isProcessingBrief
                        ? 'Analyzing Brief...'
                        : 'Upload Brief (.pdf / .docx)'}
                    </span>
                  </button>

                  <button
                    type="button"
                    className="ap-btn-outline"
                    onClick={() => setShowPasteBox(true)}
                    disabled={isProcessingBrief}
                    style={{ padding: '9px 14px', fontSize: '0.82rem' }}
                  >
                    <Edit3 size={15} color="var(--ap-blue)" />
                    <span>Paste Brief Text</span>
                  </button>

                  <button
                    type="button"
                    className="ap-btn-outline"
                    onClick={handleLoadSampleBriefInWorkspace}
                    disabled={isProcessingBrief}
                    style={{ padding: '9px 14px', fontSize: '0.82rem' }}
                  >
                    <FileText size={15} />
                    <span>Practice Sample (Demo)</span>
                  </button>
                </div>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {breakdown.checklist.map((task: ChecklistTask) => {
                const isDone = Boolean(checkedMap[task.id]);
                const snippetOpen = openSnippetId === task.id;
                const guideOpen = openGuideTaskId === task.id;
                const noteOpen = openNoteTaskId === task.id;
                const currentAssignee = assignedMap[task.id] || '';
                const currentNote = notesMap[task.id] || '';
                const taskGuide = guidesMap[task.id];
                const isGeneratingThisGuide =
                  generatingGuideTaskId === task.id;

                const isAssignedToMe =
                  currentAssignee.toLowerCase() === profile.name.toLowerCase();

                return (
                  <div
                    key={task.id}
                    style={{
                      background: 'var(--bg-subtle)',
                      border: isDone
                        ? '1px solid #16a34a'
                        : isAssignedToMe
                        ? '1.5px solid var(--ap-blue)'
                        : '1px solid var(--border-color)',
                      borderRadius: 14,
                      padding: '12px 14px',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    {/* Top row: Checkbox, Title, Badge */}
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: 10,
                      }}
                    >
                      <div
                        onClick={() => onToggleTask(task.id)}
                        style={{
                          marginTop: 2,
                          flexShrink: 0,
                          cursor: 'pointer',
                        }}
                      >
                        {isDone ? (
                          <CheckSquare size={19} color="#16a34a" />
                        ) : (
                          <Square size={19} color="var(--text-muted)" />
                        )}
                      </div>

                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 6,
                            marginBottom: 4,
                          }}
                        >
                          <span
                            onClick={() => onToggleTask(task.id)}
                            style={{
                              fontWeight: 700,
                              fontSize: '0.85rem',
                              lineHeight: 1.4,
                              cursor: 'pointer',
                              textDecoration: isDone ? 'line-through' : 'none',
                              color: isDone
                                ? 'var(--text-muted)'
                                : 'var(--text-primary)',
                            }}
                          >
                            {task.title}
                          </span>

                          {task.isDistinction && (
                            <span
                              style={{
                                background: 'var(--ap-blue)',
                                color: '#ffffff',
                                padding: '2px 7px',
                                borderRadius: 5,
                                fontSize: '0.67rem',
                                fontWeight: 800,
                                flexShrink: 0,
                              }}
                            >
                              A+ {task.weight || ''}
                            </span>
                          )}
                        </div>

                        <div
                          style={{
                            fontSize: '0.77rem',
                            color: 'var(--text-secondary)',
                            lineHeight: 1.45,
                            marginBottom: 8,
                          }}
                        >
                          {task.hint}
                        </div>

                        {/* Assignee pill + action controls */}
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            flexWrap: 'wrap',
                            gap: 6,
                          }}
                        >
                          {/* Assignee Selector */}
                          <div
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              background: currentAssignee
                                ? 'rgba(0, 102, 235, 0.08)'
                                : 'var(--bg-muted)',
                              border: currentAssignee
                                ? '1px solid rgba(0, 102, 235, 0.25)'
                                : '1px solid var(--border-color)',
                              padding: '2px 8px',
                              borderRadius: 8,
                            }}
                          >
                            {currentAssignee ? (
                              <UserCheck size={12} color="var(--ap-blue)" />
                            ) : (
                              <User size={12} color="var(--text-muted)" />
                            )}
                            <select
                              value={currentAssignee}
                              onChange={(e) =>
                                handleAssignTask(task.id, e.target.value)
                              }
                              style={{
                                border: 'none',
                                background: 'transparent',
                                fontSize: '0.72rem',
                                fontWeight: 700,
                                color: currentAssignee
                                  ? 'var(--ap-blue)'
                                  : 'var(--text-muted)',
                                cursor: 'pointer',
                                outline: 'none',
                              }}
                            >
                              <option value="">Unassigned</option>
                              <option value={profile.name}>
                                Assign to Me ({profile.name.split(' ')[0]})
                              </option>
                              {teamMembers
                                .filter(
                                  (m) =>
                                    m.name.toLowerCase() !==
                                    profile.name.toLowerCase()
                                )
                                .map((m, idx) => (
                                  <option key={idx} value={m.name}>
                                    Assign to {m.name}
                                  </option>
                                ))}
                            </select>
                          </div>

                          {/* How to complete this step (AI Guide Button) */}
                          <button
                            type="button"
                            onClick={() => handleGenerateStepGuide(task)}
                            disabled={isGeneratingThisGuide}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              background: taskGuide
                                ? 'rgba(16, 185, 129, 0.1)'
                                : 'rgba(0, 102, 235, 0.08)',
                              border: taskGuide
                                ? '1px solid rgba(16, 185, 129, 0.3)'
                                : '1px solid rgba(0, 102, 235, 0.25)',
                              color: taskGuide ? '#059669' : 'var(--ap-blue)',
                              padding: '3px 8px',
                              borderRadius: 8,
                              fontSize: '0.72rem',
                              fontWeight: 700,
                              cursor: 'pointer',
                            }}
                          >
                            <BookOpen size={12} />
                            <span>
                              {isGeneratingThisGuide
                                ? 'Analyzing step...'
                                : taskGuide
                                ? 'AI Step Guide'
                                : 'How to do this step'}
                            </span>
                          </button>

                          {/* Team Note / Link button */}
                          <button
                            type="button"
                            onClick={() => {
                              if (openNoteTaskId === task.id) {
                                setOpenNoteTaskId(null);
                              } else {
                                setEditingNoteText(currentNote);
                                setOpenNoteTaskId(task.id);
                              }
                            }}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              background: currentNote
                                ? 'rgba(234, 179, 8, 0.12)'
                                : 'var(--bg-muted)',
                              border: currentNote
                                ? '1px solid rgba(234, 179, 8, 0.4)'
                                : '1px solid var(--border-color)',
                              color: currentNote
                                ? '#b45309'
                                : 'var(--text-secondary)',
                              padding: '3px 8px',
                              borderRadius: 8,
                              fontSize: '0.72rem',
                              fontWeight: 700,
                              cursor: 'pointer',
                            }}
                          >
                            <MessageSquare size={12} />
                            <span>
                              {currentNote ? 'Team Note' : 'Add Note / Link'}
                            </span>
                          </button>

                          {/* Code Snippet Button if available */}
                          {task.codeSnippet && (
                            <button
                              type="button"
                              onClick={() =>
                                setOpenSnippetId(
                                  snippetOpen ? null : task.id
                                )
                              }
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 4,
                                background: 'transparent',
                                border: 'none',
                                color: 'var(--ap-blue)',
                                padding: '3px 6px',
                                fontSize: '0.72rem',
                                fontWeight: 700,
                                cursor: 'pointer',
                              }}
                            >
                              <Code2 size={12} />
                              <span>{snippetOpen ? 'Hide code' : 'Code'}</span>
                            </button>
                          )}
                        </div>

                        {/* Note preview if collapsed and has note */}
                        {currentNote && !noteOpen && (
                          <div
                            onClick={() => {
                              setEditingNoteText(currentNote);
                              setOpenNoteTaskId(task.id);
                            }}
                            style={{
                              marginTop: 6,
                              padding: '6px 10px',
                              borderRadius: 8,
                              background: 'rgba(234, 179, 8, 0.08)',
                              border: '1px solid rgba(234, 179, 8, 0.25)',
                              fontSize: '0.73rem',
                              color: 'var(--text-primary)',
                              cursor: 'pointer',
                              lineHeight: 1.4,
                              display: 'flex',
                              alignItems: 'center',
                              gap: 6,
                            }}
                          >
                            <Link2 size={12} color="#b45309" />
                            <span
                              style={{
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                              }}
                            >
                              {currentNote}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* EXPANDED: Team Note & Link Editor */}
                    {noteOpen && (
                      <div
                        style={{
                          marginTop: 10,
                          padding: '10px 12px',
                          borderRadius: 10,
                          background: 'var(--bg-surface)',
                          border: '1px solid var(--border-color)',
                        }}
                      >
                        <label
                          style={{
                            display: 'block',
                            fontSize: '0.72rem',
                            fontWeight: 800,
                            color: 'var(--text-secondary)',
                            marginBottom: 5,
                          }}
                        >
                          Shared Team Note or Deliverable Link (Google Docs,
                          GitHub, Canva):
                        </label>
                        <textarea
                          rows={2}
                          value={editingNoteText}
                          onChange={(e) => setEditingNoteText(e.target.value)}
                          placeholder="e.g. Done in Google Docs: https://docs.google.com/... or 'Marcus checked this part'"
                          style={{
                            width: '100%',
                            padding: '8px',
                            borderRadius: 8,
                            border: '1px solid var(--border-color)',
                            background: 'var(--bg-subtle)',
                            fontSize: '0.76rem',
                            color: 'var(--text-primary)',
                            marginBottom: 8,
                            resize: 'vertical',
                          }}
                        />
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'flex-end',
                            gap: 6,
                          }}
                        >
                          <button
                            type="button"
                            className="ap-btn-outline"
                            style={{ padding: '4px 10px', fontSize: '0.72rem' }}
                            onClick={() => setOpenNoteTaskId(null)}
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            className="ap-btn-blue"
                            style={{ padding: '4px 12px', fontSize: '0.72rem' }}
                            onClick={() => handleSaveNote(task.id)}
                          >
                            Save for Team
                          </button>
                        </div>
                      </div>
                    )}

                    {/* EXPANDED: AI Step Guide */}
                    {guideOpen && taskGuide && (
                      <div
                        style={{
                          marginTop: 10,
                          padding: '12px 14px',
                          borderRadius: 12,
                          background: 'var(--bg-surface)',
                          border: '1.5px solid var(--ap-blue)',
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 6,
                            color: 'var(--ap-blue)',
                            fontWeight: 800,
                            fontSize: '0.82rem',
                            marginBottom: 8,
                          }}
                        >
                          <Sparkles size={14} />
                          <span>AI Step Guide — How to Complete This Step</span>
                        </div>

                        <p
                          style={{
                            fontSize: '0.78rem',
                            lineHeight: 1.48,
                            color: 'var(--text-primary)',
                            margin: '0 0 10px 0',
                          }}
                        >
                          {taskGuide.overview}
                        </p>

                        <div style={{ marginBottom: 10 }}>
                          <div
                            style={{
                              fontSize: '0.74rem',
                              fontWeight: 800,
                              color: 'var(--text-secondary)',
                              marginBottom: 4,
                            }}
                          >
                            Step-by-Step Action Plan:
                          </div>
                          <ul
                            style={{
                              margin: 0,
                              paddingLeft: 18,
                              fontSize: '0.77rem',
                              lineHeight: 1.5,
                              color: 'var(--text-primary)',
                            }}
                          >
                            {taskGuide.actionSteps.map((step, idx) => (
                              <li key={idx} style={{ marginBottom: 3 }}>
                                {step}
                              </li>
                            ))}
                          </ul>
                        </div>

                        {taskGuide.templateContent && (
                          <div style={{ marginBottom: 10 }}>
                            <div
                              style={{
                                fontSize: '0.74rem',
                                fontWeight: 800,
                                color: 'var(--text-secondary)',
                                marginBottom: 4,
                              }}
                            >
                              {taskGuide.templateTitle}:
                            </div>
                            <pre
                              style={{
                                margin: 0,
                                padding: 10,
                                borderRadius: 8,
                                background: '#09090b',
                                color: '#f4f4f5',
                                fontSize: '0.72rem',
                                lineHeight: 1.45,
                                overflowX: 'auto',
                                whiteSpace: 'pre-wrap',
                              }}
                            >
                              {taskGuide.templateContent}
                            </pre>
                          </div>
                        )}

                        {/* Viva Defense Prep */}
                        <div
                          style={{
                            background: 'rgba(0, 102, 235, 0.06)',
                            borderLeft: '3px solid var(--ap-blue)',
                            borderRadius: 8,
                            padding: '8px 10px',
                            fontSize: '0.75rem',
                            lineHeight: 1.45,
                          }}
                        >
                          <div
                            style={{
                              fontWeight: 800,
                              color: 'var(--ap-blue)',
                              marginBottom: 2,
                            }}
                          >
                            Lecturer Viva Question on this part:
                          </div>
                          <div
                            style={{
                              fontStyle: 'italic',
                              marginBottom: 4,
                            }}
                          >
                            &ldquo;{taskGuide.vivaQuestion}&rdquo;
                          </div>
                          <div>
                            <strong>Distinction Answer Strategy:</strong>{' '}
                            {taskGuide.vivaAnswerKey}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* EXPANDED: Code snippet */}
                    {snippetOpen && task.codeSnippet && (
                      <pre
                        style={{
                          marginTop: 10,
                          marginBottom: 0,
                          padding: 10,
                          borderRadius: 10,
                          background: '#09090b',
                          color: '#f4f4f5',
                          fontSize: '0.72rem',
                          lineHeight: 1.45,
                          overflowX: 'auto',
                          whiteSpace: 'pre-wrap',
                        }}
                      >
                        {task.codeSnippet}
                      </pre>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          </div>

          {/* LECTURER APPROVAL CONFIRMATION */}
          <div
            className="ap-card"
            style={{
              border: breakdown.isCompletedApproved
                ? '1.5px solid #16a34a'
                : '1.5px solid var(--ap-blue)',
              background: breakdown.isCompletedApproved
                ? 'rgba(22, 163, 74, 0.06)'
                : 'var(--bg-surface)',
            }}
          >
            <div
              style={{
                fontWeight: 800,
                fontSize: '0.88rem',
                marginBottom: 4,
                color: breakdown.isCompletedApproved
                  ? '#16a34a'
                  : 'var(--text-primary)',
                display: 'flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              {breakdown.isCompletedApproved ? (
                <>
                  <CheckCircle2 size={16} color="#16a34a" />
                  <span>Approved by Lecturer (In Completed assignments)</span>
                </>
              ) : (
                <span>Lecturer Approval & Viva Status</span>
              )}
            </div>
            <p
              style={{
                margin: '0 0 12px 0',
                fontSize: '0.76rem',
                color: 'var(--text-secondary)',
                lineHeight: 1.45,
              }}
            >
              {breakdown.isCompletedApproved
                ? 'This assignment has been approved by your lecturer without any Resit or Redo required, and is listed under Completed assignments.'
                : 'Mark as Complete only after your lecturer has fully approved your submission (no Resit, Retake, or revision required).'}
            </p>

            {/* Practice Viva Simulation Button */}
            <button
              type="button"
              className="ap-btn-outline"
              style={{
                width: '100%',
                marginBottom: 10,
                padding: '9px 12px',
                fontSize: '0.8rem',
                justifyContent: 'center',
                borderColor: 'var(--ap-blue)',
                color: 'var(--ap-blue)',
                background: 'rgba(0, 102, 235, 0.04)',
              }}
              onClick={() => onOpenVivaSimulator(breakdown)}
            >
              <Award size={15} color="var(--ap-blue)" />
              <span>Practice Viva with AI ({breakdown.lecturer})</span>
            </button>

            {!breakdown.isCompletedApproved ? (
              <button
                type="button"
                className="ap-btn-blue"
                onClick={() => onToggleLecturerApproved(breakdown.id)}
              >
                <CheckCircle2 size={17} />
                <span>Approved by Lecturer — Move to Completed</span>
              </button>
            ) : (
              <button
                type="button"
                className="ap-btn-outline"
                style={{ width: '100%' }}
                onClick={() => onToggleLecturerApproved(breakdown.id)}
              >
                <RotateCcw size={15} />
                <span>Move Back to In Progress (Revisions Needed)</span>
              </button>
            )}
          </div>
        </div>

        {/* =======================================================
            RIGHT / STICKY SIDE COLUMN: Penalty Guard, Rubric, Starter Kit, Resources
            ======================================================= */}
        <div className="ap-workspace-col-side">
          {!breakdown.checklist || breakdown.checklist.length === 0 ? (
            <div
              className="ap-card"
              style={{
                textAlign: 'center',
                padding: '28px 16px',
                background: 'var(--bg-subtle)',
                border: '1.5px dashed var(--border-color)',
                borderRadius: 14,
              }}
            >
              <Sparkles
                size={26}
                color="var(--ap-blue)"
                style={{ margin: '0 auto 10px auto' }}
              />
              <div
                style={{
                  fontWeight: 800,
                  fontSize: '0.88rem',
                  marginBottom: 6,
                }}
              >
                Rubrics & Penalty Guard Locked
              </div>
              <p
                style={{
                  margin: 0,
                  fontSize: '0.76rem',
                  color: 'var(--text-secondary)',
                  lineHeight: 1.45,
                }}
              >
                Upload a .pdf or .docx brief (or paste brief text) to unlock A+
                marking criteria, Word report outlines, and Turnitin guards.
              </p>
            </div>
          ) : (
            <>
              {/* 1. FORMAT & PENALTY GUARD + PRE-FLIGHT CHECK */}
          {breakdown.penaltyGuard && (
            <div
              style={{
                background: 'rgba(220, 38, 38, 0.06)',
                border: '1px solid rgba(220, 38, 38, 0.28)',
                borderLeft: '4px solid #dc2626',
                borderRadius: 14,
                padding: '13px 15px',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 7,
                  color: '#dc2626',
                  fontWeight: 800,
                  fontSize: '0.78rem',
                  textTransform: 'uppercase',
                  letterSpacing: '0.03em',
                  marginBottom: 8,
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <AlertTriangle size={15} />
                  <span>Format & Penalty Guard</span>
                </span>
                <span
                  style={{
                    fontSize: '0.7rem',
                    background:
                      preflightDoneCount === preflightItems.length
                        ? 'rgba(22, 163, 74, 0.14)'
                        : 'rgba(220, 38, 38, 0.12)',
                    color:
                      preflightDoneCount === preflightItems.length
                        ? '#16a34a'
                        : '#dc2626',
                    padding: '2px 7px',
                    borderRadius: 999,
                    textTransform: 'none',
                  }}
                >
                  {preflightDoneCount}/{preflightItems.length} verified
                </span>
              </div>

              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 5,
                  fontSize: '0.79rem',
                  lineHeight: 1.45,
                  marginBottom: 10,
                }}
              >
                <div>
                  <strong>Archive:</strong>{' '}
                  {breakdown.penaltyGuard.archiveFormat}
                </div>
                <div>
                  <strong>File Name:</strong>{' '}
                  <code
                    style={{
                      background: 'rgba(220, 38, 38, 0.1)',
                      color: '#dc2626',
                      padding: '1px 6px',
                      borderRadius: 5,
                      fontWeight: 700,
                    }}
                  >
                    {personalizedNaming}
                  </code>
                </div>
                <div>
                  <strong>Limits:</strong>{' '}
                  {breakdown.penaltyGuard.wordAndTurnitinLimit}
                </div>
                <div>
                  <strong>Late Policy:</strong>{' '}
                  {breakdown.penaltyGuard.latePenalty}
                </div>
              </div>

              <div
                style={{
                  borderTop: '1px dashed rgba(220, 38, 38, 0.25)',
                  paddingTop: 9,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                <div
                  style={{
                    fontSize: '0.72rem',
                    fontWeight: 800,
                    color: 'var(--text-primary)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 5,
                  }}
                >
                  <ShieldCheck size={13} color="var(--ap-blue)" />
                  <span>Pre-Flight Submission Check</span>
                </div>
                {preflightItems.map((item) => {
                  const checked = Boolean(preflightMap[item.id]);
                  return (
                    <div
                      key={item.id}
                      onClick={() => handleTogglePreflight(item.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleTogglePreflight(item.id);
                        }
                      }}
                      role="checkbox"
                      aria-checked={checked}
                      tabIndex={0}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 7,
                        fontSize: '0.74rem',
                        cursor: 'pointer',
                        color: checked
                          ? 'var(--text-muted)'
                          : 'var(--text-primary)',
                        textDecoration: checked ? 'line-through' : 'none',
                      }}
                    >
                      {checked ? (
                        <CheckSquare size={15} color="#16a34a" />
                      ) : (
                        <Square size={15} color="#dc2626" />
                      )}
                      <span>{item.label}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 2. DISTINCTION RUBRIC GUIDE */}
          {breakdown.rubricHack && (
            <div className="ap-card">
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  fontWeight: 800,
                  fontSize: '0.88rem',
                  color: 'var(--ap-blue)',
                  marginBottom: 10,
                }}
              >
                <Sparkles size={16} />
                <span>Distinction Rubric Guide: Marking Criteria (A+)</span>
              </div>

              <div style={{ marginBottom: 10 }}>
                <div
                  style={{
                    fontSize: '0.74rem',
                    fontWeight: 800,
                    color: '#dc2626',
                    marginBottom: 5,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 5,
                  }}
                >
                  <AlertTriangle size={14} color="#dc2626" />
                  <span>Common Mark Deduction Traps:</span>
                </div>
                <ul
                  style={{
                    margin: 0,
                    paddingLeft: 18,
                    fontSize: '0.79rem',
                    color: 'var(--text-secondary)',
                    lineHeight: 1.5,
                  }}
                >
                  {breakdown.rubricHack.deductionTraps.map((trap, i) => (
                    <li key={i} style={{ marginBottom: 3 }}>
                      {trap}
                    </li>
                  ))}
                </ul>
              </div>

              <div>
                <div
                  style={{
                    fontSize: '0.74rem',
                    fontWeight: 800,
                    color: '#16a34a',
                    marginBottom: 5,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 5,
                  }}
                >
                  <CheckCircle2 size={14} color="#16a34a" />
                  <span>How to Secure Distinction (75%+):</span>
                </div>
                <ul
                  style={{
                    margin: 0,
                    paddingLeft: 18,
                    fontSize: '0.79rem',
                    color: 'var(--text-primary)',
                    lineHeight: 1.5,
                  }}
                >
                  {breakdown.rubricHack.distinctionSecrets.map((sec, i) => (
                    <li key={i} style={{ marginBottom: 3 }}>
                      {sec}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {/* 3. STARTER KIT IN 1 CLICK */}
          {breakdown.starterKit && (
            <div className="ap-card">
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  fontWeight: 800,
                  fontSize: '0.88rem',
                  marginBottom: 8,
                }}
              >
                <FolderTree size={16} color="var(--ap-blue)" />
                <span>Starter Kit (Project Folder & File Architecture)</span>
              </div>

              <pre
                style={{
                  margin: '0 0 10px 0',
                  padding: '10px 12px',
                  borderRadius: 10,
                  background: 'var(--bg-subtle)',
                  border: '1px solid var(--border-color)',
                  fontSize: '0.72rem',
                  lineHeight: 1.45,
                  overflowX: 'auto',
                }}
              >
                {breakdown.starterKit.folderTree.replace(
                  /TPxxxxxx|TP123456/gi,
                  profile.tpNumber
                )}
              </pre>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                <button
                  type="button"
                  className="ap-btn-outline"
                  style={{ flex: 1, minWidth: 120 }}
                  onClick={handleCopyStarterStructure}
                >
                  {copiedStructure ? (
                    <Check size={14} color="var(--ap-blue)" />
                  ) : (
                    <Copy size={14} />
                  )}
                  <span>Copy Structure</span>
                </button>

                <button
                  type="button"
                  className="ap-btn-outline"
                  style={{ flex: 1, minWidth: 120 }}
                  onClick={handleDownloadStarterKit}
                >
                  <Download size={14} color="var(--ap-blue)" />
                  <span>Starter Kit (.txt)</span>
                </button>

                <button
                  type="button"
                  className="ap-btn-blue"
                  style={{
                    width: '100%',
                    padding: '10px 14px',
                    fontSize: '0.8rem',
                    marginTop: 2,
                  }}
                  onClick={handleDownloadWordOutline}
                >
                  <FileText size={15} />
                  <span>Download Word Report Outline (.doc)</span>
                </button>
              </div>
            </div>
          )}

          {/* 4. CURATED RESOURCE KIT */}
          {breakdown.resources.length > 0 && (
            <div className="ap-card">
              <div
                style={{
                  fontWeight: 800,
                  fontSize: '0.86rem',
                  marginBottom: 8,
                }}
              >
                Curated Resource Kit
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                {breakdown.resources.map((res, idx) => (
                  <a
                    key={idx}
                    href={res.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{
                      textDecoration: 'none',
                      background: 'var(--bg-subtle)',
                      border: '1px solid var(--border-color)',
                      borderRadius: 11,
                      padding: '10px 12px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                    }}
                  >
                    <span
                      style={{
                        fontWeight: 600,
                        fontSize: '0.79rem',
                        color: 'var(--text-primary)',
                      }}
                    >
                      {res.title}
                    </span>
                    <ExternalLink
                      size={14}
                      color="var(--ap-blue)"
                      style={{ flexShrink: 0 }}
                    />
                  </a>
                ))}
              </div>
            </div>
          )}

          {/* Share Link & WhatsApp Summary Row */}
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="ap-btn-outline"
              style={{ flex: 1, padding: '11px' }}
              onClick={handleCopyShareLink}
            >
              {copiedGroupLink ? (
                <Check size={15} color="var(--ap-blue)" />
              ) : (
                <Share2 size={15} color="var(--ap-blue)" />
              )}
              <span>
                {copiedGroupLink ? 'Link Copied' : 'Share Link'}
              </span>
            </button>

            <button
              type="button"
              className="ap-btn-outline"
              style={{ flex: 1, padding: '11px' }}
              onClick={handleCopyWhatsAppSummary}
            >
              {copiedWhatsApp ? (
                <Check size={15} color="#16a34a" />
              ) : (
                <Copy size={15} color="var(--ap-blue)" />
              )}
              <span>
                {copiedWhatsApp ? 'Copied!' : 'Summary'}
              </span>
            </button>
          </div>
          </>
        )}
        </div>
      </div>
    </div>
  );
};
