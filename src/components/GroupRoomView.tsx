import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  BookOpen,
  Check,
  CheckCircle2,
  CheckSquare,
  Clock,
  Code2,
  Copy,
  Download,
  ExternalLink,
  FileText,
  FileUp,
  FolderTree,
  Image as ImageIcon,
  Link2,
  MessageSquare,
  Mic,
  MicOff,
  Pause,
  Play,
  RotateCcw,
  Send,
  Share2,
  Sparkles,
  Square,
  Trash2,
  User,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  AssignmentBreakdown,
  ChatMessage,
  ChecklistTask,
  GroupRoomState,
  StepExecutionGuide,
  StudentProfile,
} from '../types/models';
import { StorageService } from '../services/StorageService';
import { GroupRoomService } from '../services/GroupRoomService';
import { GeminiService } from '../services/GeminiService';
import { PdfParserService } from '../services/PdfParserService';
import { REAL_APU1F2609IT_MODULES } from '../services/MoodleAuthService';
import { VivaSimulatorService } from '../services/VivaSimulatorService';
import { CrowdBriefService } from '../services/CrowdBriefService';

interface Props {
  breakdown: AssignmentBreakdown;
  roomCode: string;
  profile: StudentProfile;
  checkedMap: Record<string, boolean>;
  onToggleTask: (taskId: string) => void;
  onToggleLecturerApproved: (breakdownId: string) => void;
  onOpenVivaSimulator: (breakdown: AssignmentBreakdown) => void;
  onBack: () => void;
  onNotify: (msg: string) => void;
}

export const GroupRoomView: React.FC<Props> = ({
  breakdown,
  roomCode,
  profile,
  checkedMap,
  onToggleTask,
  onToggleLecturerApproved,
  onOpenVivaSimulator,
  onBack,
  onNotify,
}) => {
  const normCode = GroupRoomService.normalizeRoomCode(roomCode);

  const [activeTab, setActiveTab] = useState<'tasks' | 'chat'>('tasks');

  const [roomState, setRoomState] = useState<GroupRoomState>(() => {
    const existing = StorageService.getRoomState(normCode);
    if (existing) return existing;
    return {
      roomCode: normCode,
      moduleCode: breakdown.moduleCode,
      moduleName: breakdown.moduleName,
      intakeCode: breakdown.intakeCode,
      updatedAt: Date.now(),
      updatedBy: profile.name,
      members: [
        {
          name: profile.name,
          tpNumber: profile.tpNumber,
          joinedAt: new Date().toISOString(),
        },
      ],
      checkedMap: { ...checkedMap },
      assignedMap: StorageService.getAssignedMap(),
      notesMap: StorageService.getNotesMap(),
      stepGuidesMap: StorageService.getStepGuidesMap(),
      messages: [],
      isCompletedApproved: Boolean(breakdown.isCompletedApproved),
    };
  });

  const [activeBd, setActiveBd] = useState<AssignmentBreakdown>(
    () => roomState.breakdown || breakdown
  );

  useEffect(() => {
    if (roomState.breakdown) {
      setActiveBd(roomState.breakdown);
    } else {
      setActiveBd(breakdown);
    }
  }, [roomState.breakdown, breakdown]);

  const briefFileInputRef = useRef<HTMLInputElement | null>(null);
  const [isProcessingBrief, setIsProcessingBrief] = useState<boolean>(false);

  const [assignedMap, setAssignedMap] = useState<Record<string, string>>(
    () => roomState.assignedMap || StorageService.getAssignedMap()
  );
  const [notesMap, setNotesMap] = useState<Record<string, string>>(
    () => roomState.notesMap || StorageService.getNotesMap()
  );
  const [guidesMap, setGuidesMap] = useState<Record<string, StepExecutionGuide>>(
    () => StorageService.getStepGuidesMap()
  );

  // Chat State
  const [messages, setMessages] = useState<ChatMessage[]>(
    () => roomState.messages || []
  );
  const [chatInputText, setChatInputText] = useState<string>('');
  const [selectedPhotoPreview, setSelectedPhotoPreview] = useState<string>('');
  const [fullPhotoModal, setFullPhotoModal] = useState<string | null>(null);

  // Voice recording state
  const [isRecordingVoice, setIsRecordingVoice] = useState<boolean>(false);
  const [recordingSeconds, setRecordingSeconds] = useState<number>(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<number | null>(null);

  // Audio Playback State
  const [playingAudioId, setPlayingAudioId] = useState<string | null>(null);
  const activeAudioElRef = useRef<HTMLAudioElement | null>(null);

  // Task guides & snippets
  const [openSnippetId, setOpenSnippetId] = useState<string | null>(null);
  const [openGuideTaskId, setOpenGuideTaskId] = useState<string | null>(null);
  const [openNoteTaskId, setOpenNoteTaskId] = useState<string | null>(null);
  const [editingNoteText, setEditingNoteText] = useState<string>('');
  const [generatingGuideTaskId, setGeneratingGuideTaskId] = useState<
    string | null
  >(null);

  const [copiedLink, setCopiedLink] = useState<boolean>(false);
  const [copiedCode, setCopiedCode] = useState<boolean>(false);
  const [copiedStructure, setCopiedStructure] = useState<boolean>(false);
  const [copiedSummary, setCopiedSummary] = useState<boolean>(false);

  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const chatScrollContainerRef = useRef<HTMLDivElement | null>(null);

  // Subscribe to real-time updates for state & chat
  useEffect(() => {
    // Initial fetch from cloud
    GroupRoomService.fetchRoomHistory(normCode).then((res) => {
      if (res.state) {
        setRoomState(res.state);
        if (res.state.breakdown) {
          setActiveBd(res.state.breakdown);
        }
        setAssignedMap({ ...res.state.assignedMap });
        setNotesMap({ ...res.state.notesMap });
        setGuidesMap({ ...StorageService.getStepGuidesMap() });
        if (res.state.messages) {
          setMessages([...res.state.messages]);
        }
      }
    });

    const unsubscribe = GroupRoomService.subscribeToRoom(
      normCode,
      (updated) => {
        setRoomState(updated);
        if (updated.breakdown) {
          setActiveBd(updated.breakdown);
        }
        setAssignedMap({ ...updated.assignedMap });
        setNotesMap({ ...updated.notesMap });
        setGuidesMap({ ...StorageService.getStepGuidesMap() });
        if (updated.messages) {
          setMessages([...updated.messages]);
        }
      },
      (newMsg) => {
        setMessages((prev) => {
          if (prev.some((m) => m.id === newMsg.id)) return prev;
          return [...prev, newMsg];
        });
      }
    );

    return () => {
      unsubscribe();
      if (activeAudioElRef.current) {
        activeAudioElRef.current.pause();
      }
    };
  }, [normCode]);

  // Auto-scroll chat to bottom on new messages
  useEffect(() => {
    if (chatScrollContainerRef.current) {
      chatScrollContainerRef.current.scrollTop =
        chatScrollContainerRef.current.scrollHeight;
    }
  }, [messages, activeTab]);

  const shareUrl = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(
    normCode
  )}`;

  const teamMembers =
    roomState.members && roomState.members.length > 0
      ? roomState.members
      : [
          {
            name: profile.name,
            tpNumber: profile.tpNumber,
            joinedAt: new Date().toISOString(),
          },
        ];

  const totalTasks = activeBd.checklist ? activeBd.checklist.length : 0;
  const completedTasks = activeBd.checklist
    ? activeBd.checklist.filter((t) => checkedMap[t.id]).length
    : 0;
  const teamPercent =
    totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

  const handleCopyInviteLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      onNotify('Invite link copied to clipboard');
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      onNotify(shareUrl);
    }
  };

  const handleCopyRoomCode = async () => {
    try {
      await navigator.clipboard.writeText(normCode);
      setCopiedCode(true);
      onNotify(`Room Code ${normCode} copied`);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      onNotify(normCode);
    }
  };

  const handleCopyTeamSummary = async () => {
    const lines = [
      `Assignment: ${activeBd.moduleName} (${activeBd.moduleCode})`,
      `Team Room Code: ${normCode}`,
      `Team Progress: ${completedTasks}/${totalTasks} tasks (${teamPercent}%)`,
      `Deadline: ${activeBd.constraints?.deadline || 'Not set yet'}`,
      `Join Live Team Room: ${shareUrl}`,
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedSummary(true);
      onNotify('Team summary copied');
      setTimeout(() => setCopiedSummary(false), 2000);
    } catch {
      onNotify(shareUrl);
    }
  };

  // Task assignment + auto system log to chat
  const handleAssignTask = async (taskId: string, memberName: string) => {
    const task = activeBd.checklist?.find((t) => t.id === taskId);
    const updated = StorageService.setTaskAssignee(taskId, memberName);
    setAssignedMap(updated);

    const nextRoom: GroupRoomState = {
      ...roomState,
      updatedAt: Date.now(),
      updatedBy: profile.name,
      assignedMap: updated,
    };
    setRoomState(nextRoom);
    await GroupRoomService.publishState(nextRoom);

    // Send system activity log to chat
    const sysMsg: ChatMessage = {
      id: `sys_assign_${Date.now()}`,
      senderName: 'System',
      senderTp: 'SYSTEM',
      text: memberName
        ? `${profile.name} assigned "${task?.title || 'a step'}" to ${memberName}.`
        : `${profile.name} unassigned "${task?.title || 'a step'}".`,
      timestamp: Date.now(),
      isSystem: true,
    };
    await GroupRoomService.sendChatMessage(normCode, sysMsg);

    onNotify(memberName ? `Assigned to ${memberName}` : 'Task unassigned');
  };

  // Task check toggle + auto system log to chat
  const handleTaskCheckbox = async (taskId: string) => {
    onToggleTask(taskId);
    const nextDone = !checkedMap[taskId];
    const task = activeBd.checklist?.find((t) => t.id === taskId);

    const sysMsg: ChatMessage = {
      id: `sys_check_${Date.now()}`,
      senderName: 'System',
      senderTp: 'SYSTEM',
      text: nextDone
        ? `${profile.name} completed "${task?.title || 'a step'}"!`
        : `${profile.name} reopened "${task?.title || 'a step'}".`,
      timestamp: Date.now(),
      isSystem: true,
    };
    await GroupRoomService.sendChatMessage(normCode, sysMsg);
  };

  const handleSaveNote = async (taskId: string) => {
    const updated = StorageService.setTaskNote(taskId, editingNoteText);
    setNotesMap(updated);
    setOpenNoteTaskId(null);

    const nextRoom: GroupRoomState = {
      ...roomState,
      updatedAt: Date.now(),
      updatedBy: profile.name,
      notesMap: updated,
    };
    setRoomState(nextRoom);
    await GroupRoomService.publishState(nextRoom);
    onNotify('Team note updated');
  };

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
        activeBd,
        task
      );
      setGuidesMap((prev) => ({ ...prev, [task.id]: guide }));
      setOpenGuideTaskId(task.id);
      if (guide.source !== 'fallback') {
        await GroupRoomService.publishGuide(normCode, task.id, guide);
        onNotify('Step Guide generated for team');
      } else {
        onNotify('AI is busy — showing built-in study guide');
      }
    } catch (err: any) {
      onNotify(`Error generating guide: ${err?.message || 'Error'}`);
    } finally {
      setGeneratingGuideTaskId(null);
    }
  };

  // Send Text / Photo Message
  const handleSendTextMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanText = chatInputText.trim();
    if (!cleanText && !selectedPhotoPreview) return;

    const newMsg: ChatMessage = {
      id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      senderName: profile.name,
      senderTp: profile.tpNumber,
      text: cleanText,
      timestamp: Date.now(),
      imageDataUrl: selectedPhotoPreview || undefined,
    };

    setChatInputText('');
    setSelectedPhotoPreview('');
    await GroupRoomService.sendChatMessage(normCode, newMsg);
  };

  // Image Upload / Attachment
  const handlePhotoSelect = async (file: File) => {
    try {
      onNotify('Compressing image...');
      const compressed = await GroupRoomService.compressImageFile(file);
      setSelectedPhotoPreview(compressed);
      onNotify('Photo ready to send');
    } catch {
      onNotify('Failed to process image');
    }
  };

  // Start Voice Recording
  const handleStartVoiceRecord = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      audioChunksRef.current = [];
      const mr = new MediaRecorder(stream);
      mediaRecorderRef.current = mr;

      mr.ondataavailable = (ev) => {
        if (ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      mr.onstop = async () => {
        const audioBlob = new Blob(audioChunksRef.current, {
          type: 'audio/webm',
        });
        stream.getTracks().forEach((track) => track.stop());

        const reader = new FileReader();
        reader.onloadend = async () => {
          const base64Audio = reader.result as string;
          const voiceMsg: ChatMessage = {
            id: `voice_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            senderName: profile.name,
            senderTp: profile.tpNumber,
            text: `Voice note (${recordingSeconds}s)`,
            timestamp: Date.now(),
            audioDataUrl: base64Audio,
          };
          await GroupRoomService.sendChatMessage(normCode, voiceMsg);
          onNotify('Voice note sent to team');
        };
        reader.readAsDataURL(audioBlob);
      };

      mr.start();
      setIsRecordingVoice(true);
      setRecordingSeconds(0);

      recordingTimerRef.current = window.setInterval(() => {
        setRecordingSeconds((prev) => prev + 1);
      }, 1000);
    } catch {
      onNotify('Microphone access denied or not supported');
    }
  };

  // Stop Voice Recording
  const handleStopVoiceRecord = () => {
    if (mediaRecorderRef.current && isRecordingVoice) {
      mediaRecorderRef.current.stop();
      setIsRecordingVoice(false);
      if (recordingTimerRef.current) {
        clearInterval(recordingTimerRef.current);
        recordingTimerRef.current = null;
      }
    }
  };

  // Cancel Voice Recording
  const handleCancelVoiceRecord = () => {
    if (mediaRecorderRef.current && isRecordingVoice) {
      mediaRecorderRef.current.ondataavailable = null;
      mediaRecorderRef.current.onstop = null;
      mediaRecorderRef.current.stop();
      setIsRecordingVoice(false);
      if (recordingTimerRef.current) {
        clearInterval(recordingTimerRef.current);
        recordingTimerRef.current = null;
      }
      onNotify('Voice note cancelled');
    }
  };

  // Play audio voice message
  const handleTogglePlayAudio = (id: string, audioUrl: string) => {
    if (playingAudioId === id) {
      if (activeAudioElRef.current) {
        activeAudioElRef.current.pause();
      }
      setPlayingAudioId(null);
      return;
    }

    if (activeAudioElRef.current) {
      activeAudioElRef.current.pause();
    }

    const audio = new Audio(audioUrl);
    activeAudioElRef.current = audio;
    setPlayingAudioId(id);

    audio.onended = () => {
      setPlayingAudioId(null);
    };

    audio.play().catch(() => {
      setPlayingAudioId(null);
    });
  };

  const handleDeleteMessage = async (msgId: string) => {
    setMessages((prev) => prev.filter((m) => m.id !== msgId));
    await GroupRoomService.deleteChatMessage(normCode, msgId);
    onNotify('Message deleted');
  };

  const handleClearAllChat = async () => {
    if (messages.length === 0) return;
    if (window.confirm('Clear all chat messages for this room?')) {
      setMessages([]);
      await GroupRoomService.clearChatMessages(normCode);
      onNotify('Chat history cleared');
    }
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
          'This file appears to have no selectable text. Try uploading a selectable PDF, a .docx brief, or pasting the text in the module workspace.'
        );
        return;
      }
      onNotify('Analyzing assignment rubrics & tasks with AI...');
      const matchedMod = REAL_APU1F2609IT_MODULES.find(
        (m) => m.code === activeBd.moduleCode
      ) || {
        code: activeBd.moduleCode,
        fullModId: activeBd.moduleCode,
        name: activeBd.moduleName,
        intake: activeBd.intakeCode,
        grouping: 'G1' as const,
        lecturer: activeBd.lecturer,
        lecturerEmail: activeBd.lecturerEmail,
        room: activeBd.room,
        scheduleSummary: 'Weekly',
        deadlineText: activeBd.constraints?.deadline || 'Not set yet',
        deadlineIso: activeBd.constraints?.deadlineIso || '',
        sampleBriefText: parsed.text,
      };
      const deconstructed = await GeminiService.deconstructBrief({
        module: matchedMod,
        studentName: profile.name,
        tpNumber: profile.tpNumber,
        fileName: file.name,
        pageCount: parsed.pageCount,
        wordCount: parsed.wordCount,
        rawText: parsed.text,
        isSample: false,
        skipLocalCache: true,
      });

      const vivaQs = await VivaSimulatorService.generateVivaQuestions(
        deconstructed,
        profile.name
      ).catch(() => []);

      const enriched: AssignmentBreakdown = {
        ...deconstructed,
        roomCode: normCode,
        briefOrigin: 'custom_pdf',
        vivaQuestions: vivaQs.length > 0 ? vivaQs : deconstructed.vivaQuestions,
      };

      StorageService.saveBreakdown(enriched);
      setActiveBd(enriched);

      const nextRoom: GroupRoomState = {
        ...roomState,
        updatedAt: Date.now(),
        updatedBy: profile.name,
        breakdown: enriched,
      };
      setRoomState(nextRoom);
      StorageService.saveRoomState(nextRoom);
      await GroupRoomService.publishState(nextRoom);

      const pubRes = await CrowdBriefService.publishModuleBrief({
        breakdown: enriched,
        vivaQuestions: enriched.vivaQuestions || [],
        uploaderTp: profile.tpNumber,
      });

      onNotify(
        pubRes.published
          ? `Brief parsed & shared with ${enriched.intakeCode} (${enriched.checklist.length} tasks).`
          : `Assignment brief parsed! ${enriched.checklist.length} tasks ready for your team.`
      );
    } catch (err: any) {
      onNotify(`Failed to process brief: ${err?.message || 'Error'}`);
    } finally {
      setIsProcessingBrief(false);
    }
  };

  const handleLoadSampleBriefInRoom = async () => {
    setIsProcessingBrief(true);
    onNotify('Analyzing sample brief with AI...');
    try {
      const mod = REAL_APU1F2609IT_MODULES.find(
        (m) => m.code === activeBd.moduleCode
      );
      const sampleText =
        mod?.sampleBriefText ||
        `APU Assignment Brief for ${activeBd.moduleCode}: Complete all requirements and provide documentation.`;
      const matchedMod = mod || {
        code: activeBd.moduleCode,
        fullModId: activeBd.moduleCode,
        name: activeBd.moduleName,
        intake: activeBd.intakeCode,
        grouping: 'G1' as const,
        lecturer: activeBd.lecturer,
        lecturerEmail: activeBd.lecturerEmail,
        room: activeBd.room,
        scheduleSummary: 'Weekly',
        deadlineText: activeBd.constraints?.deadline || 'Practice Sample (TBA)',
        deadlineIso: activeBd.constraints?.deadlineIso || '',
        sampleBriefText: sampleText,
      };
      const deconstructed = await GeminiService.deconstructBrief({
        module: matchedMod,
        studentName: profile.name,
        tpNumber: profile.tpNumber,
        fileName: `${activeBd.moduleCode}_Sample_Brief.pdf`,
        pageCount: 12,
        wordCount: sampleText.split(/\s+/).length,
        rawText: sampleText,
        isSample: true,
      });

      deconstructed.roomCode = normCode;
      deconstructed.briefOrigin = 'sample';
      StorageService.saveBreakdown(deconstructed);
      setActiveBd(deconstructed);

      const nextRoom: GroupRoomState = {
        ...roomState,
        updatedAt: Date.now(),
        updatedBy: profile.name,
        breakdown: deconstructed,
      };
      setRoomState(nextRoom);
      StorageService.saveRoomState(nextRoom);
      await GroupRoomService.publishState(nextRoom);

      onNotify(
        `Sample brief loaded! ${deconstructed.checklist.length} tasks generated.`
      );
    } catch (err: any) {
      onNotify(`Error: ${err?.message || 'Error'}`);
    } finally {
      setIsProcessingBrief(false);
    }
  };

  const handleDeleteThisRoom = () => {
    if (window.confirm(`Delete and remove Team Room ${normCode}?`)) {
      StorageService.deleteRoom(normCode, true);
      if (
        activeBd &&
        (!activeBd.fileName ||
          activeBd.checklist.length === 0 ||
          activeBd.fileName.includes('Hostel_Assignment') ||
          activeBd.fileName.includes('Database_Spec'))
      ) {
        StorageService.deleteBreakdown(activeBd.id);
      }
      onNotify(`Team Room ${normCode} removed`);
      onBack();
    }
  };

  const formatTimestamp = (ts: number): string => {
    const d = new Date(ts);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  const personalizedNaming = (
    activeBd.penaltyGuard?.namingRule ||
    `${profile.tpNumber}_${activeBd.moduleCode}.zip`
  ).replace(/TPxxxxxx|TP123456/gi, profile.tpNumber);

  return (
    <div className="ap-fade">
      {/* Top Header Navigation Bar */}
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
          <span>Dashboard</span>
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
            Room {roomCode}
          </span>
          <button
            type="button"
            className="ap-btn-outline"
            title="Delete this room"
            style={{
              padding: '6px 12px',
              fontSize: '0.76rem',
              color: '#dc2626',
              borderColor: 'rgba(220, 38, 38, 0.3)',
            }}
            onClick={handleDeleteThisRoom}
          >
            <Trash2 size={14} color="#dc2626" />
            <span>Delete Room</span>
          </button>
        </div>
      </div>

      {/* Hidden File Input for Brief */}
      <input
        type="file"
        ref={briefFileInputRef}
        style={{ display: 'none' }}
        accept=".pdf,.docx,.txt,.md"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handleProcessBriefFile(file);
          e.target.value = '';
        }}
      />

      {activeBd.briefOrigin === 'crowd_cache' &&
        activeBd.checklist &&
        activeBd.checklist.length > 0 && (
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
              <span>Brief pre-loaded for your intake ({activeBd.intakeCode})</span>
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
        {/* 1. Practice Viva (Primary Call to Action) */}
        <div
          className="ap-action-tile ap-action-tile-primary"
          onClick={() => onOpenVivaSimulator(activeBd)}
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

        {/* 2. Re-parse / Upload custom Brief */}
        <div
          className="ap-action-tile"
          onClick={() => {
            if (!isProcessingBrief) {
              briefFileInputRef.current?.click();
            }
          }}
          role="button"
          tabIndex={0}
          title="Re-parse or upload a custom assignment brief (.pdf, .docx, .txt)"
        >
          <div className="ap-action-tile-title">
            <FileUp size={16} color="var(--ap-blue)" />
            <span>
              {isProcessingBrief
                ? 'Processing...'
                : activeBd.checklist?.length > 0
                ? 'Re-parse Brief'
                : 'Upload Brief'}
            </span>
          </div>
          <div className="ap-action-tile-desc">
            {activeBd.checklist?.length > 0
              ? 'PDF, DOCX or TXT override'
              : 'PDF / DOCX Rubrics'}
          </div>
        </div>

        {/* 3. Share Invite Link */}
        <div
          className="ap-action-tile"
          onClick={handleCopyInviteLink}
          role="button"
          tabIndex={0}
          title="Copy web link & room invite code"
        >
          <div className="ap-action-tile-title">
            {copiedLink ? (
              <Check size={16} color="#16a34a" />
            ) : (
              <Share2 size={16} color="var(--ap-blue)" />
            )}
            <span>{copiedLink ? 'Link Copied' : 'Share Invite Link'}</span>
          </div>
          <div className="ap-action-tile-desc">
            Invite URL & room code
          </div>
        </div>

        {/* 4. Team Summary */}
        <div
          className="ap-action-tile"
          onClick={handleCopyTeamSummary}
          role="button"
          tabIndex={0}
          title="Copy formatted markdown team progress summary"
        >
          <div className="ap-action-tile-title">
            {copiedSummary ? (
              <Check size={16} color="#16a34a" />
            ) : (
              <Copy size={16} color="var(--ap-blue)" />
            )}
            <span>{copiedSummary ? 'Copied!' : 'Team Summary'}</span>
          </div>
          <div className="ap-action-tile-desc">
            WhatsApp format text
          </div>
        </div>
      </div>

      {/* Hero Room Header Card */}
      <div
        className="ap-card"
        style={{
          border: '1.5px solid var(--ap-blue)',
          background: 'var(--ap-blue-soft)',
          marginBottom: 16,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 12,
            marginBottom: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                width: 44,
                height: 44,
                borderRadius: 12,
                background: 'var(--ap-blue)',
                color: '#ffffff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Users size={22} />
            </div>

            <div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  marginBottom: 2,
                }}
              >
                <span
                  style={{
                    fontSize: '1.05rem',
                    fontWeight: 800,
                    color: 'var(--text-primary)',
                  }}
                >
                  {activeBd.moduleCode} Team Room
                </span>
                <span
                  onClick={handleCopyRoomCode}
                  title="Click to copy code"
                  style={{
                    background: '#ffffff',
                    border: '1px solid var(--ap-blue)',
                    color: 'var(--ap-blue)',
                    padding: '2px 9px',
                    borderRadius: 7,
                    fontFamily: 'monospace',
                    fontWeight: 800,
                    fontSize: '0.8rem',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                  }}
                >
                  <span>{normCode}</span>
                  {copiedCode ? <Check size={12} /> : <Copy size={12} />}
                </span>
              </div>
              <div
                style={{
                  fontSize: '0.76rem',
                  color: 'var(--text-secondary)',
                }}
              >
                {activeBd.moduleName} • Lecturer: {activeBd.lecturer}
              </div>
            </div>
          </div>

          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              background: 'var(--bg-surface)',
              padding: '6px 12px',
              borderRadius: 999,
              border: '1px solid rgba(0, 102, 235, 0.25)',
              fontSize: '0.74rem',
              fontWeight: 800,
              color: 'var(--ap-blue)',
            }}
          >
            <Clock size={13} />
            <span>Due: {activeBd.constraints?.deadline || 'Not set yet'}</span>
          </div>
        </div>

        {/* Team Members List with Individual Progress Cards */}
        <div
          style={{
            borderTop: '1px solid rgba(0, 102, 235, 0.15)',
            paddingTop: 12,
          }}
        >
          <div
            style={{
              fontSize: '0.74rem',
              fontWeight: 800,
              color: 'var(--text-secondary)',
              textTransform: 'uppercase',
              letterSpacing: '0.04em',
              marginBottom: 8,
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
            {teamMembers.map((member, idx) => {
              const myTasks = activeBd.checklist
                ? activeBd.checklist.filter(
                    (t) =>
                      (assignedMap[t.id] || '').toLowerCase() ===
                      member.name.toLowerCase()
                  )
                : [];
              const myDone = myTasks.filter((t) => checkedMap[t.id]);
              const myPercent =
                myTasks.length > 0
                  ? Math.round((myDone.length / myTasks.length) * 100)
                  : 0;
              const isCurrentUser =
                member.name.toLowerCase() === profile.name.toLowerCase();

              return (
                <div
                  key={idx}
                  style={{
                    background: '#ffffff',
                    border: isCurrentUser
                      ? '1.5px solid var(--ap-blue)'
                      : '1px solid var(--border-color)',
                    borderRadius: 11,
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
                        fontWeight: 800,
                        fontSize: '0.8rem',
                        color: 'var(--text-primary)',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {member.name} {isCurrentUser ? '(You)' : ''}
                    </span>

                    <span
                      style={{
                        fontSize: '0.7rem',
                        fontWeight: 800,
                        color: myPercent === 100 ? '#16a34a' : 'var(--ap-blue)',
                      }}
                    >
                      {myTasks.length > 0
                        ? `${myDone.length}/${myTasks.length} (${myPercent}%)`
                        : '0 steps'}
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
        </div>
      </div>

      {/* View Switcher Tabs: Tasks & Rubric vs Team Chat */}
      <div
        style={{
          display: 'flex',
          background: 'var(--bg-muted)',
          padding: 4,
          borderRadius: 12,
          gap: 4,
          marginBottom: 16,
        }}
      >
        <button
          type="button"
          onClick={() => setActiveTab('tasks')}
          style={{
            flex: 1,
            border: 'none',
            borderRadius: 9,
            padding: '10px 14px',
            fontSize: '0.84rem',
            fontWeight: 800,
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 7,
            background:
              activeTab === 'tasks' ? 'var(--bg-surface)' : 'transparent',
            color:
              activeTab === 'tasks'
                ? 'var(--text-primary)'
                : 'var(--text-secondary)',
            boxShadow:
              activeTab === 'tasks' ? '0 1px 3px rgba(0,0,0,0.06)' : 'none',
          }}
        >
          <CheckSquare size={16} color="var(--ap-blue)" />
          <span>
            Tasks & Rubric ({completedTasks}/{totalTasks})
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('chat')}
          style={{
            flex: 1,
            border: 'none',
            borderRadius: 9,
            padding: '10px 14px',
            fontSize: '0.84rem',
            fontWeight: 800,
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 7,
            background:
              activeTab === 'chat' ? 'var(--bg-surface)' : 'transparent',
            color:
              activeTab === 'chat'
                ? 'var(--text-primary)'
                : 'var(--text-secondary)',
            boxShadow:
              activeTab === 'chat' ? '0 1px 3px rgba(0,0,0,0.06)' : 'none',
          }}
        >
          <MessageSquare size={16} color="var(--ap-blue)" />
          <span>Team Chat ({messages.length})</span>
          {messages.length > 0 && (
            <span
              style={{
                width: 7,
                height: 7,
                borderRadius: '50%',
                background: '#16a34a',
              }}
            />
          )}
        </button>
      </div>

      {/* =========================================================
          TAB 1: TASKS & CHECKLIST WITH ASSIGNEES & AI GUIDES
          ========================================================= */}
      {activeTab === 'tasks' && (
        <div className="ap-fade">
          <div className="ap-card" style={{ marginBottom: 16 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 12,
              }}
            >
              <div>
                <h3
                  style={{
                    margin: 0,
                    fontWeight: 800,
                    fontSize: '0.94rem',
                  }}
                >
                  Team Task Distribution & Action Checklist
                </h3>
                <div
                  style={{
                    fontSize: '0.73rem',
                    color: 'var(--text-secondary)',
                    marginTop: 2,
                  }}
                >
                  Assign each step to a teammate. Checks and notes sync to
                  everyone live.
                </div>
              </div>
            </div>

            {!activeBd.checklist || activeBd.checklist.length === 0 ? (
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
                    maxWidth: 340,
                    lineHeight: 1.45,
                  }}
                >
                  Upload the official assignment brief (.pdf, .docx, or .txt) for{' '}
                  <strong>{activeBd.moduleCode}</strong> to generate your team
                  checklist, marking rubrics, and penalty rules.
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
                    style={{ padding: '9px 16px', fontSize: '0.82rem' }}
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
                    onClick={handleLoadSampleBriefInRoom}
                    disabled={isProcessingBrief}
                    style={{ padding: '9px 14px', fontSize: '0.82rem' }}
                  >
                    <FileText size={15} />
                    <span>Load Sample Brief</span>
                  </button>
                </div>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {activeBd.checklist.map((task: ChecklistTask) => {
                const isDone = Boolean(checkedMap[task.id]);
                const snippetOpen = openSnippetId === task.id;
                const guideOpen = openGuideTaskId === task.id;
                const noteOpen = openNoteTaskId === task.id;
                const currentAssignee = assignedMap[task.id] || '';
                const currentNote = notesMap[task.id] || '';
                const taskGuide = guidesMap[task.id];
                const isGenerating = generatingGuideTaskId === task.id;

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
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: 10,
                      }}
                    >
                      <div
                        onClick={() => handleTaskCheckbox(task.id)}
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
                            onClick={() => handleTaskCheckbox(task.id)}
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

                        {/* Controls: Assignee Dropdown, AI Guide, Notes, Code */}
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
                                ? '1px solid rgba(0, 102, 235, 0.3)'
                                : '1px solid var(--border-color)',
                              padding: '3px 8px',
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
                                .map((m, i) => (
                                  <option key={i} value={m.name}>
                                    Assign to {m.name}
                                  </option>
                                ))}
                            </select>
                          </div>

                          {/* How to complete this step (AI Guide) */}
                          <button
                            type="button"
                            onClick={() => handleGenerateStepGuide(task)}
                            disabled={isGenerating}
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
                              {isGenerating
                                ? 'Analyzing step...'
                                : taskGuide
                                ? 'AI Step Guide'
                                : 'How to do this step'}
                            </span>
                          </button>

                          {/* Team Note Button */}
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

                          {/* Code Snippet Button */}
                          {task.codeSnippet && (
                            <button
                              type="button"
                              onClick={() =>
                                setOpenSnippetId(snippetOpen ? null : task.id)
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

                        {/* Note Preview if collapsed */}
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
                          Shared Team Note / Deliverable Link (Google Docs,
                          Figma, GitHub):
                        </label>
                        <textarea
                          rows={2}
                          value={editingNoteText}
                          onChange={(e) => setEditingNoteText(e.target.value)}
                          placeholder="e.g. Completed in Google Docs: https://docs.google.com/... or 'Marcus reviewing now'"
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
                            style={{
                              width: 'auto',
                              padding: '4px 12px',
                              fontSize: '0.72rem',
                            }}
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
                            {taskGuide.actionSteps.map((step, i) => (
                              <li key={i} style={{ marginBottom: 3 }}>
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
                          <div style={{ fontStyle: 'italic', marginBottom: 4 }}>
                            &ldquo;{taskGuide.vivaQuestion}&rdquo;
                          </div>
                          <div>
                            <strong>Distinction Answer Strategy:</strong>{' '}
                            {taskGuide.vivaAnswerKey}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* EXPANDED: Code Snippet */}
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

          {/* LECTURER APPROVAL STATUS */}
          <div
            className="ap-card"
            style={{
              border: activeBd.isCompletedApproved
                ? '1.5px solid #16a34a'
                : '1.5px solid var(--ap-blue)',
              background: activeBd.isCompletedApproved
                ? 'rgba(22, 163, 74, 0.06)'
                : 'var(--bg-surface)',
            }}
          >
            <div
              style={{
                fontWeight: 800,
                fontSize: '0.88rem',
                marginBottom: 4,
                color: activeBd.isCompletedApproved
                  ? '#16a34a'
                  : 'var(--text-primary)',
                display: 'flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              {activeBd.isCompletedApproved ? (
                <>
                  <CheckCircle2 size={16} color="#16a34a" />
                  <span>Approved by Lecturer (In Completed assignments)</span>
                </>
              ) : (
                <span>Team Viva & Lecturer Approval</span>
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
              {activeBd.isCompletedApproved
                ? 'Your entire team submission was approved by the lecturer and moved to Completed assignments.'
                : 'Mark as Complete only after your team conducts Viva / presentation and your lecturer approves the submission.'}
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
              onClick={() => onOpenVivaSimulator(activeBd)}
            >
              <Award size={15} color="var(--ap-blue)" />
              <span>Practice Viva with AI ({activeBd.lecturer})</span>
            </button>

            {!activeBd.isCompletedApproved ? (
              <button
                type="button"
                className="ap-btn-blue"
                onClick={() => onToggleLecturerApproved(activeBd.id)}
              >
                <CheckCircle2 size={17} />
                <span>Approved by Lecturer — Move to Completed</span>
              </button>
            ) : (
              <button
                type="button"
                className="ap-btn-outline"
                style={{ width: '100%' }}
                onClick={() => onToggleLecturerApproved(activeBd.id)}
              >
                <RotateCcw size={15} />
                <span>Move Back to In Progress (Revisions Needed)</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* =========================================================
          TAB 2: REAL-TIME TEAM CHAT (TEXT, PHOTOS, VOICE NOTES)
          ========================================================= */}
      {activeTab === 'chat' && (
        <div className="ap-fade ap-card" style={{ padding: '16px' }}>
          {/* Chat Header info */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              borderBottom: '1px solid var(--border-color)',
              paddingBottom: 10,
              marginBottom: 12,
            }}
          >
            <div>
              <div style={{ fontWeight: 800, fontSize: '0.92rem' }}>
                {activeBd.moduleCode} Team Chat
              </div>
              <div
                style={{
                  fontSize: '0.73rem',
                  color: 'var(--text-secondary)',
                }}
              >
                Instant messaging, photo sharing & voice notes • 100% Free
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearAllChat}
                  title="Clear all chat history"
                  style={{
                    background: 'transparent',
                    border: 'none',
                    padding: '3px 6px',
                    fontSize: '0.72rem',
                    color: 'var(--text-muted)',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                  }}
                >
                  <Trash2 size={12} />
                  <span>Clear</span>
                </button>
              )}

              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  fontSize: '0.72rem',
                  fontWeight: 700,
                  color: '#16a34a',
                  background: 'rgba(22, 163, 74, 0.08)',
                  padding: '3px 8px',
                  borderRadius: 999,
                }}
              >
                <span
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: '50%',
                    background: '#16a34a',
                  }}
                />
                <span>Live Sync</span>
              </div>
            </div>
          </div>

          {/* Messages Container */}
          <div
            ref={chatScrollContainerRef}
            style={{
              height: 380,
              overflowY: 'auto',
              padding: '8px 4px',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
              marginBottom: 12,
            }}
          >
            {messages.length === 0 ? (
              <div
                style={{
                  textAlign: 'center',
                  padding: '40px 10px',
                  color: 'var(--text-muted)',
                  fontSize: '0.8rem',
                }}
              >
                <MessageSquare
                  size={32}
                  color="var(--text-muted)"
                  style={{ margin: '0 auto 8px' }}
                />
                <div style={{ fontWeight: 700, marginBottom: 4 }}>
                  No messages yet
                </div>
                <div>Send a text, photo, or voice note to coordinate with your team!</div>
              </div>
            ) : (
              messages.map((msg) => {
                if (msg.isSystem) {
                  return (
                    <div
                      key={msg.id}
                      style={{
                        textAlign: 'center',
                        margin: '4px 0',
                      }}
                    >
                      <span
                        style={{
                          background: 'var(--bg-muted)',
                          color: 'var(--text-secondary)',
                          fontSize: '0.7rem',
                          fontWeight: 600,
                          padding: '3px 10px',
                          borderRadius: 999,
                          display: 'inline-block',
                          maxWidth: '90%',
                          lineHeight: 1.4,
                        }}
                      >
                        {msg.text}
                      </span>
                    </div>
                  );
                }

                const isMe =
                  msg.senderName.toLowerCase() === profile.name.toLowerCase();

                return (
                  <div
                    key={msg.id}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: isMe ? 'flex-end' : 'flex-start',
                      maxWidth: '85%',
                      alignSelf: isMe ? 'flex-end' : 'flex-start',
                    }}
                  >
                    {!isMe && (
                      <div
                        style={{
                          fontSize: '0.7rem',
                          fontWeight: 700,
                          color: 'var(--text-secondary)',
                          marginBottom: 2,
                          marginLeft: 4,
                        }}
                      >
                        {msg.senderName} ({msg.senderTp})
                      </div>
                    )}

                    <div
                      style={{
                        background: isMe
                          ? 'var(--ap-blue)'
                          : 'var(--bg-subtle)',
                        color: isMe ? '#ffffff' : 'var(--text-primary)',
                        border: isMe
                          ? 'none'
                          : '1px solid var(--border-color)',
                        borderRadius: 14,
                        borderBottomRightRadius: isMe ? 3 : 14,
                        borderBottomLeftRadius: !isMe ? 3 : 14,
                        padding: '9px 12px',
                        fontSize: '0.82rem',
                        lineHeight: 1.45,
                        wordBreak: 'break-word',
                      }}
                    >
                      {/* Photo Attachment if present */}
                      {msg.imageDataUrl && (
                        <div
                          style={{
                            marginBottom: msg.text ? 6 : 0,
                            cursor: 'pointer',
                            borderRadius: 8,
                            overflow: 'hidden',
                          }}
                          onClick={() => setFullPhotoModal(msg.imageDataUrl!)}
                        >
                          <img
                            src={msg.imageDataUrl}
                            alt="Attached"
                            style={{
                              maxWidth: 220,
                              maxHeight: 180,
                              borderRadius: 8,
                              display: 'block',
                              objectFit: 'cover',
                            }}
                          />
                        </div>
                      )}

                      {/* Voice Note Player if present */}
                      {msg.audioDataUrl && (
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 8,
                            marginBottom: msg.text ? 4 : 0,
                          }}
                        >
                          <button
                            type="button"
                            onClick={() =>
                              handleTogglePlayAudio(msg.id, msg.audioDataUrl!)
                            }
                            style={{
                              width: 32,
                              height: 32,
                              borderRadius: '50%',
                              border: 'none',
                              background: isMe
                                ? 'rgba(255, 255, 255, 0.25)'
                                : 'var(--ap-blue)',
                              color: '#ffffff',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              cursor: 'pointer',
                              flexShrink: 0,
                            }}
                          >
                            {playingAudioId === msg.id ? (
                              <Pause size={14} />
                            ) : (
                              <Play size={14} style={{ marginLeft: 2 }} />
                            )}
                          </button>
                          <div style={{ fontSize: '0.76rem', fontWeight: 700 }}>
                            {playingAudioId === msg.id
                              ? 'Playing...'
                              : msg.text || 'Voice message'}
                          </div>
                        </div>
                      )}

                      {/* Text content if present */}
                      {msg.text && !msg.audioDataUrl && (
                        <div>{msg.text}</div>
                      )}
                    </div>

                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        marginTop: 2,
                        marginRight: isMe ? 4 : 0,
                        marginLeft: !isMe ? 4 : 0,
                      }}
                    >
                      <span
                        style={{
                          fontSize: '0.67rem',
                          color: 'var(--text-muted)',
                        }}
                      >
                        {formatTimestamp(msg.timestamp)}
                      </span>

                      {/* Delete Single Message Button */}
                      <button
                        type="button"
                        title="Delete message"
                        onClick={() => handleDeleteMessage(msg.id)}
                        style={{
                          background: 'transparent',
                          border: 'none',
                          padding: '1px 3px',
                          color: 'var(--text-muted)',
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          opacity: 0.55,
                        }}
                      >
                        <Trash2 size={11} />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Pending Photo Preview */}
          {selectedPhotoPreview && (
            <div
              style={{
                position: 'relative',
                display: 'inline-block',
                marginBottom: 8,
                borderRadius: 8,
                overflow: 'hidden',
                border: '1.5px solid var(--ap-blue)',
              }}
            >
              <img
                src={selectedPhotoPreview}
                alt="Upload preview"
                style={{ width: 80, height: 80, objectFit: 'cover' }}
              />
              <button
                type="button"
                onClick={() => setSelectedPhotoPreview('')}
                style={{
                  position: 'absolute',
                  top: 2,
                  right: 2,
                  background: 'rgba(0,0,0,0.7)',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: '50%',
                  width: 20,
                  height: 20,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                }}
              >
                <X size={12} />
              </button>
            </div>
          )}

          {/* Voice Recording Active Bar */}
          {isRecordingVoice ? (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '10px 14px',
                borderRadius: 12,
                background: 'rgba(220, 38, 38, 0.08)',
                border: '1.5px solid #dc2626',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: '50%',
                    background: '#dc2626',
                    animation: 'pulse 1s infinite',
                  }}
                />
                <span
                  style={{
                    color: '#dc2626',
                    fontWeight: 800,
                    fontSize: '0.84rem',
                  }}
                >
                  Recording voice note... ({recordingSeconds}s)
                </span>
              </div>

              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  className="ap-btn-outline"
                  style={{
                    padding: '5px 10px',
                    fontSize: '0.74rem',
                    color: '#dc2626',
                  }}
                  onClick={handleCancelVoiceRecord}
                >
                  <Trash2 size={13} />
                  <span>Cancel</span>
                </button>

                <button
                  type="button"
                  className="ap-btn-blue"
                  style={{
                    width: 'auto',
                    padding: '5px 14px',
                    fontSize: '0.74rem',
                  }}
                  onClick={handleStopVoiceRecord}
                >
                  <Send size={13} />
                  <span>Send</span>
                </button>
              </div>
            </div>
          ) : (
            /* Standard Input Bar */
            <form onSubmit={handleSendTextMessage}>
              <input
                ref={imageInputRef}
                type="file"
                accept="image/*"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handlePhotoSelect(f);
                  if (imageInputRef.current) imageInputRef.current.value = '';
                }}
              />

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                {/* Photo Attach Button */}
                <button
                  type="button"
                  className="ap-btn-outline"
                  title="Attach Photo or Screenshot"
                  style={{ padding: '10px 11px', flexShrink: 0 }}
                  onClick={() => imageInputRef.current?.click()}
                >
                  <ImageIcon size={17} color="var(--ap-blue)" />
                </button>

                {/* Voice Note Button */}
                <button
                  type="button"
                  className="ap-btn-outline"
                  title="Record Voice Note"
                  style={{ padding: '10px 11px', flexShrink: 0 }}
                  onClick={handleStartVoiceRecord}
                >
                  <Mic size={17} color="var(--ap-blue)" />
                </button>

                {/* Text Input */}
                <input
                  type="text"
                  className="ap-input"
                  style={{ flex: 1, padding: '10px 12px', fontSize: '0.82rem' }}
                  value={chatInputText}
                  onChange={(e) => setChatInputText(e.target.value)}
                  placeholder="Message your team..."
                />

                {/* Send Button */}
                <button
                  type="submit"
                  className="ap-btn-blue"
                  style={{
                    width: 'auto',
                    padding: '10px 14px',
                    flexShrink: 0,
                  }}
                  disabled={!chatInputText.trim() && !selectedPhotoPreview}
                >
                  <Send size={16} />
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* Lightbox Modal for Full-Size Photo View */}
      {fullPhotoModal && (
        <div
          onClick={() => setFullPhotoModal(null)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0, 0, 0, 0.85)',
            zIndex: 9999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
            cursor: 'zoom-out',
          }}
        >
          <img
            src={fullPhotoModal}
            alt="Full size preview"
            style={{
              maxWidth: '95vw',
              maxHeight: '90vh',
              borderRadius: 12,
              objectFit: 'contain',
            }}
          />
        </div>
      )}
    </div>
  );
};
