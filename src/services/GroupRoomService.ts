import {
  AssignmentBreakdown,
  ChatMessage,
  GroupRoomMember,
  GroupRoomState,
  StepExecutionGuide,
} from '../types/models';
import { StorageService } from './StorageService';
import { NotificationService } from './NotificationService';

const NTFY_BASE = 'https://ntfy.sh';

interface RoomInitPacket {
  type: 'init';
  roomCode: string;
  breakdown: AssignmentBreakdown;
}

interface RoomStatePacket {
  type: 'state';
  state: GroupRoomState;
}

interface RoomGuidePacket {
  type: 'guide';
  roomCode: string;
  taskId: string;
  guide: StepExecutionGuide;
}

interface RoomChatPacket {
  type: 'chat';
  roomCode: string;
  message: ChatMessage;
}

interface RoomDeleteChatPacket {
  type: 'delete_chat';
  roomCode: string;
  messageId: string;
}

interface RoomClearChatPacket {
  type: 'clear_chat';
  roomCode: string;
}

type RoomPacket =
  | RoomInitPacket
  | RoomStatePacket
  | RoomGuidePacket
  | RoomChatPacket
  | RoomDeleteChatPacket
  | RoomClearChatPacket;

class GroupRoomServiceClass {
  private bc: BroadcastChannel | null = null;
  private attachmentPacketCache = new Map<string, RoomPacket>();

  constructor() {
    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      try {
        this.bc = new BroadcastChannel('apexam_live_room_v2');
      } catch {
        this.bc = null;
      }
    }
  }

  normalizeRoomCode(raw: string): string {
    const cleaned = raw
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');
    if (!cleaned) return '';
    if (cleaned.startsWith('APU') && cleaned.length > 3) {
      return `APU-${cleaned.slice(3)}`;
    }
    return `APU-${cleaned}`;
  }

  generateRoomCode(moduleCode: string): string {
    const prefix =
      moduleCode
        .replace(/[^A-Z0-9]/gi, '')
        .toUpperCase()
        .slice(0, 3) || 'APU';
    const digits = Math.floor(1000 + Math.random() * 9000);
    return `APU-${prefix}${digits}`;
  }

  private getTopicName(roomCode: string): string {
    const safe = this.normalizeRoomCode(roomCode).replace(/[^A-Z0-9]/g, '_');
    return `apexam_v2_room_${safe}`;
  }

  compressImageFile(file: File, maxDim = 640, quality = 0.58): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          let { width, height } = img;
          if (width > maxDim || height > maxDim) {
            if (width > height) {
              height = Math.round((height * maxDim) / width);
              width = maxDim;
            } else {
              width = Math.round((width * maxDim) / height);
              height = maxDim;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(e.target?.result as string);
            return;
          }
          ctx.drawImage(img, 0, 0, width, height);
          const dataUrl = canvas.toDataURL('image/jpeg', quality);
          resolve(dataUrl);
        };
        img.onerror = reject;
        img.src = e.target?.result as string;
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  private compactBreakdownForCloud(
    bd: AssignmentBreakdown,
    roomCode: string
  ): AssignmentBreakdown {
    return {
      ...bd,
      roomCode,
      // Omit vivaQuestions from ntfy push payload to keep packet under ntfy 4KB inline limit
      vivaQuestions: undefined,
      realityCheck: (bd.realityCheck || '').slice(0, 320),
      starterKit: {
        folderTree: (bd.starterKit?.folderTree || '').slice(0, 360),
        configFileName: bd.starterKit?.configFileName || 'requirements.txt',
        configFileContent: (bd.starterKit?.configFileContent || '').slice(
          0,
          240
        ),
        starterReadme: (bd.starterKit?.starterReadme || '').slice(0, 200),
      },
      checklist: bd.checklist.map((t) => ({
        ...t,
        title: t.title.slice(0, 140),
        hint: (t.hint || '').slice(0, 180),
        codeSnippet: t.codeSnippet ? t.codeSnippet.slice(0, 260) : undefined,
      })),
      resources: (bd.resources || []).slice(0, 3),
    };
  }

  private async resolveEnvelopeToPacket(
    envelope: any
  ): Promise<RoomPacket | null> {
    if (!envelope) return null;
    try {
      // ntfy.sh converts any message > 4096 bytes into attachment.json
      if (envelope.attachment?.url) {
        const attUrl = String(envelope.attachment.url);
        const cached = this.attachmentPacketCache.get(attUrl);
        if (cached) {
          return cached;
        }
        const fileRes = await fetch(attUrl, {
          cache: 'no-store',
        });
        if (fileRes.ok) {
          const text = await fileRes.text();
          const parsed = JSON.parse(text) as RoomPacket;
          if (parsed && (parsed as any).type) {
            if (this.attachmentPacketCache.size > 200) {
              const firstKey = this.attachmentPacketCache.keys().next().value;
              if (firstKey) this.attachmentPacketCache.delete(firstKey);
            }
            this.attachmentPacketCache.set(attUrl, parsed);
            return parsed;
          }
        }
      }
      if (
        envelope.event === 'message' &&
        typeof envelope.message === 'string' &&
        envelope.message.trim().startsWith('{')
      ) {
        const parsed = JSON.parse(envelope.message) as RoomPacket;
        if (parsed && (parsed as any).type) {
          return parsed;
        }
      }
      if ((envelope as any).type) {
        return envelope as RoomPacket;
      }
    } catch {
      // ignore malformed packet / attachment
    }
    return null;
  }

  private async postPacket(roomCode: string, packet: RoomPacket): Promise<void> {
    const topic = this.getTopicName(roomCode);
    const body = JSON.stringify(packet);

    if (this.bc) {
      try {
        this.bc.postMessage(packet);
      } catch {
        // ignore broadcast channel errors
      }
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (packet.type === 'chat' && packet.message) {
      // HTTP headers strictly require ISO-8859-1 ASCII; strip non-ASCII (e.g. Cyrillic/Emoji) so fetch() never throws
      const safeName = (packet.message.senderName || 'Student')
        .replace(/[^\x20-\x7E]/g, '')
        .trim() || 'Teammate';
      const safeRoom = roomCode.replace(/[^\x20-\x7E]/g, '');
      headers['Title'] = `Team Room ${safeRoom}: ${safeName}`;
      headers['Priority'] = 'high';
      headers['Click'] = `https://apexam.theravellofficial.workers.dev/?room=${encodeURIComponent(roomCode)}`;
    }

    try {
      await fetch(`${NTFY_BASE}/${topic}`, {
        method: 'POST',
        headers,
        body,
      });
    } catch (err) {
      console.warn('Cloud room sync warning:', err);
    }
  }

  async fetchRoomHistory(roomCode: string): Promise<{
    breakdown: AssignmentBreakdown | null;
    state: GroupRoomState | null;
  }> {
    const normCode = this.normalizeRoomCode(roomCode);
    const topic = this.getTopicName(normCode);

    let breakdown: AssignmentBreakdown | null = null;
    let latestState: GroupRoomState | null =
      StorageService.getRoomState(normCode);
    const guidesAccum: Record<string, StepExecutionGuide> = {
      ...StorageService.getStepGuidesMap(),
    };
    const messagesAccum: ChatMessage[] = [...(latestState?.messages || [])];

    try {
      const res = await fetch(
        `${NTFY_BASE}/${topic}/json?poll=1&since=all`,
        {
          cache: 'no-store',
        }
      );
      if (res.ok) {
        const text = await res.text();
        const lines = text
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean);

        for (const line of lines) {
          try {
            const envelope = JSON.parse(line);
            const packet = await this.resolveEnvelopeToPacket(envelope);
            if (packet) {
              if (packet.type === 'init' && packet.breakdown) {
                breakdown = {
                  ...packet.breakdown,
                  roomCode: normCode,
                };
              } else if (packet.type === 'state' && packet.state) {
                if (
                  !latestState ||
                  packet.state.updatedAt >= latestState.updatedAt
                ) {
                  latestState = packet.state;
                }
              } else if (
                packet.type === 'guide' &&
                packet.taskId &&
                packet.guide
              ) {
                guidesAccum[packet.taskId] = packet.guide;
              } else if (packet.type === 'chat' && packet.message) {
                if (!messagesAccum.some((m) => m.id === packet.message.id)) {
                  messagesAccum.push(packet.message);
                }
              } else if (packet.type === 'delete_chat' && packet.messageId) {
                const delIdx = messagesAccum.findIndex(
                  (m) => m.id === packet.messageId
                );
                if (delIdx !== -1) {
                  messagesAccum.splice(delIdx, 1);
                }
              } else if (packet.type === 'clear_chat') {
                messagesAccum.length = 0;
              }
            }
          } catch {
            // ignore malformed line
          }
        }
      }
    } catch (err) {
      console.warn('Failed to fetch cloud room history:', err);
    }

    if (latestState) {
      messagesAccum.sort((a, b) => a.timestamp - b.timestamp);
      latestState = {
        ...latestState,
        stepGuidesMap: {
          ...(latestState.stepGuidesMap || {}),
          ...guidesAccum,
        },
        messages: messagesAccum,
      };
      StorageService.saveRoomState(latestState);
    }

    if (!breakdown && latestState) {
      const localBd = StorageService.getBreakdownForModule(
        latestState.intakeCode,
        latestState.moduleCode
      );
      if (localBd) {
        breakdown = { ...localBd, roomCode: normCode };
      } else {
        breakdown = {
          id: `bd_${latestState.intakeCode}_${latestState.moduleCode}`,
          shortSlug: latestState.moduleCode
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-'),
          intakeCode: latestState.intakeCode,
          moduleCode: latestState.moduleCode,
          moduleName: latestState.moduleName,
          lecturer: 'Lecturer',
          lecturerEmail: '',
          room: 'APU Campus',
          createdAt: new Date().toISOString(),
          fileName: '',
          pageCount: 0,
          wordCount: 0,
          aiEngine: 'local-deconstructor',
          isCompletedApproved: false,
          realityCheck: '',
          starterKit: {
            folderTree: '',
            configFileName: '',
            configFileContent: '',
            starterReadme: '',
          },
          constraints: {
            deadline: 'Pending Brief Upload',
            deadlineIso: new Date().toISOString(),
            wordLimit: 'Pending',
            submissionFormat: 'Moodle PDF',
            folderStructure: '',
            techStack: [],
          },
          checklist: [],
          resources: [],
          penaltyGuard: {
            archiveFormat: 'Pending brief upload',
            namingRule: `TPxxxxxx_${latestState.moduleCode}.zip`,
            wordAndTurnitinLimit: 'Turnitin < 20%',
            latePenalty: '5% per day late',
          },
          rubricHack: {
            deductionTraps: [],
            distinctionSecrets: [],
          },
          roomCode: normCode,
        };
      }
    }

    if (breakdown) {
      const existingLocal = StorageService.getBreakdownForModule(
        breakdown.intakeCode,
        breakdown.moduleCode
      );
      if (existingLocal) {
        if (!breakdown.vivaQuestions && existingLocal.vivaQuestions) {
          breakdown.vivaQuestions = existingLocal.vivaQuestions;
        }
        if (!breakdown.briefOrigin && existingLocal.briefOrigin) {
          breakdown.briefOrigin = existingLocal.briefOrigin;
        }
      }
      StorageService.saveBreakdown(breakdown);
    }

    return { breakdown, state: latestState };
  }

  async createRoom(
    breakdown: AssignmentBreakdown,
    memberName: string,
    memberTp: string
  ): Promise<{ roomCode: string; state: GroupRoomState }> {
    const roomCode = this.generateRoomCode(breakdown.moduleCode);
    const cleanName = memberName.trim() || 'Student';
    const cleanTp = memberTp.trim() || 'TP123456';

    const checkedMap = StorageService.getCheckedMap();
    const assignedMap = StorageService.getAssignedMap();
    const notesMap = StorageService.getNotesMap();
    const stepGuidesMap = StorageService.getStepGuidesMap();

    const taskIds = new Set(breakdown.checklist.map((t) => t.id));
    const roomChecked: Record<string, boolean> = {};
    const roomAssigned: Record<string, string> = {};
    const roomNotes: Record<string, string> = {};
    const roomGuides: Record<string, StepExecutionGuide> = {};

    taskIds.forEach((id) => {
      if (checkedMap[id]) roomChecked[id] = true;
      if (assignedMap[id]) roomAssigned[id] = assignedMap[id];
      if (notesMap[id]) roomNotes[id] = notesMap[id];
      if (stepGuidesMap[id]) roomGuides[id] = stepGuidesMap[id];
    });

    const initialWelcomeMsg: ChatMessage = {
      id: `sys_init_${Date.now()}`,
      senderName: 'System',
      senderTp: 'SYSTEM',
      text: `${cleanName} started the assignment team room for ${breakdown.moduleCode}. Share the room link to invite groupmates!`,
      timestamp: Date.now(),
      isSystem: true,
    };

    const initialState: GroupRoomState = {
      roomCode,
      moduleCode: breakdown.moduleCode,
      moduleName: breakdown.moduleName,
      intakeCode: breakdown.intakeCode,
      updatedAt: Date.now(),
      updatedBy: cleanName,
      members: [
        {
          name: cleanName,
          tpNumber: cleanTp,
          joinedAt: new Date().toISOString(),
        },
      ],
      checkedMap: roomChecked,
      assignedMap: roomAssigned,
      notesMap: roomNotes,
      stepGuidesMap: roomGuides,
      messages: [initialWelcomeMsg],
      isCompletedApproved: Boolean(breakdown.isCompletedApproved),
    };

    const updatedBreakdown: AssignmentBreakdown = {
      ...breakdown,
      roomCode,
    };

    StorageService.saveBreakdown(updatedBreakdown);
    StorageService.saveRoomState(initialState);

    const compactBd = this.compactBreakdownForCloud(updatedBreakdown, roomCode);
    await this.postPacket(roomCode, {
      type: 'init',
      roomCode,
      breakdown: compactBd,
    });
    await this.postPacket(roomCode, {
      type: 'state',
      state: {
        ...initialState,
        stepGuidesMap: {},
      },
    });

    return { roomCode, state: initialState };
  }

  async joinRoom(
    rawRoomCode: string,
    memberName: string,
    memberTp: string,
    fallbackBreakdown?: AssignmentBreakdown | null
  ): Promise<{
    roomCode: string;
    breakdown: AssignmentBreakdown | null;
    state: GroupRoomState;
  } | null> {
    const roomCode = this.normalizeRoomCode(rawRoomCode);
    if (!roomCode) return null;

    const cleanName = memberName.trim() || 'Teammate';
    const cleanTp = memberTp.trim() || 'TP123456';

    const { breakdown: cloudBd, state: cloudState } =
      await this.fetchRoomHistory(roomCode);

    const targetBreakdown = cloudBd || fallbackBreakdown || null;
    if (!targetBreakdown && !cloudState) {
      return null;
    }

    const baseState: GroupRoomState = cloudState || {
      roomCode,
      moduleCode: targetBreakdown!.moduleCode,
      moduleName: targetBreakdown!.moduleName,
      intakeCode: targetBreakdown!.intakeCode,
      updatedAt: Date.now(),
      updatedBy: cleanName,
      members: [],
      checkedMap: {},
      assignedMap: {},
      notesMap: {},
      stepGuidesMap: {},
      messages: [],
      isCompletedApproved: false,
    };

    const exists = baseState.members.some(
      (m) => m.name.toLowerCase() === cleanName.toLowerCase()
    );
    const updatedMembers: GroupRoomMember[] = exists
      ? baseState.members
      : [
          ...baseState.members,
          {
            name: cleanName,
            tpNumber: cleanTp,
            joinedAt: new Date().toISOString(),
          },
        ];

    const joinSystemMsg: ChatMessage = {
      id: `sys_join_${cleanName}_${Date.now()}`,
      senderName: 'System',
      senderTp: 'SYSTEM',
      text: `${cleanName} joined the team room.`,
      timestamp: Date.now(),
      isSystem: true,
    };

    const nextMessages = exists
      ? baseState.messages || []
      : [...(baseState.messages || []), joinSystemMsg];

    const nextState: GroupRoomState = {
      ...baseState,
      updatedAt: Date.now(),
      updatedBy: cleanName,
      members: updatedMembers,
      messages: nextMessages,
    };

    this.applyRoomStateToLocalStorage(nextState);

    let savedBd = targetBreakdown;
    if (savedBd) {
      savedBd = { ...savedBd, roomCode };
      StorageService.saveBreakdown(savedBd);
    }

    if (!cloudBd && savedBd) {
      const compactBd = this.compactBreakdownForCloud(savedBd, roomCode);
      await this.postPacket(roomCode, {
        type: 'init',
        roomCode,
        breakdown: compactBd,
      });
    }

    await this.publishState(nextState);

    if (!exists) {
      await this.postPacket(roomCode, {
        type: 'chat',
        roomCode,
        message: joinSystemMsg,
      });
    }

    return {
      roomCode,
      breakdown: savedBd,
      state: nextState,
    };
  }

  applyRoomStateToLocalStorage(state: GroupRoomState): void {
    StorageService.saveRoomState(state);

    const nextChecked = {
      ...StorageService.getCheckedMap(),
      ...state.checkedMap,
    };
    StorageService.saveCheckedMap(nextChecked);

    const nextAssigned = {
      ...StorageService.getAssignedMap(),
      ...state.assignedMap,
    };
    StorageService.saveAssignedMap(nextAssigned);

    const nextNotes = {
      ...StorageService.getNotesMap(),
      ...state.notesMap,
    };
    StorageService.saveNotesMap(nextNotes);

    if (state.stepGuidesMap && Object.keys(state.stepGuidesMap).length > 0) {
      const nextGuides = {
        ...StorageService.getStepGuidesMap(),
        ...state.stepGuidesMap,
      };
      StorageService.saveStepGuidesMap(nextGuides);
    }
  }

  async publishState(state: GroupRoomState): Promise<void> {
    this.applyRoomStateToLocalStorage(state);
    await this.postPacket(state.roomCode, {
      type: 'state',
      state: {
        ...state,
        stepGuidesMap: {},
      },
    });
  }

  async sendChatMessage(
    roomCode: string,
    message: ChatMessage
  ): Promise<void> {
    const normCode = this.normalizeRoomCode(roomCode);
    const current = StorageService.getRoomState(normCode);
    const existingMessages = current?.messages || [];
    const updatedMessages = [...existingMessages, message];

    if (current) {
      const nextState: GroupRoomState = {
        ...current,
        messages: updatedMessages,
      };
      StorageService.saveRoomState(nextState);
    }

    await this.postPacket(normCode, {
      type: 'chat',
      roomCode: normCode,
      message,
    });
  }

  async deleteChatMessage(
    roomCode: string,
    messageId: string
  ): Promise<void> {
    const normCode = this.normalizeRoomCode(roomCode);
    const current = StorageService.getRoomState(normCode);
    if (current && current.messages) {
      const filtered = current.messages.filter((m) => m.id !== messageId);
      const nextState: GroupRoomState = {
        ...current,
        messages: filtered,
      };
      StorageService.saveRoomState(nextState);
    }

    await this.postPacket(normCode, {
      type: 'delete_chat',
      roomCode: normCode,
      messageId,
    });
  }

  async clearChatMessages(roomCode: string): Promise<void> {
    const normCode = this.normalizeRoomCode(roomCode);
    const current = StorageService.getRoomState(normCode);
    if (current) {
      const nextState: GroupRoomState = {
        ...current,
        messages: [],
      };
      StorageService.saveRoomState(nextState);
    }

    await this.postPacket(normCode, {
      type: 'clear_chat',
      roomCode: normCode,
    });
  }

  async publishGuide(
    roomCode: string,
    taskId: string,
    guide: StepExecutionGuide
  ): Promise<void> {
    const normCode = this.normalizeRoomCode(roomCode);
    StorageService.setStepGuide(taskId, guide);
    const currentRoom = StorageService.getRoomState(normCode);
    if (currentRoom) {
      StorageService.saveRoomState({
        ...currentRoom,
        stepGuidesMap: {
          ...(currentRoom.stepGuidesMap || {}),
          [taskId]: guide,
        },
      });
    }
    await this.postPacket(normCode, {
      type: 'guide',
      roomCode: normCode,
      taskId,
      guide,
    });
  }

  subscribeToRoom(
    roomCode: string,
    onStateUpdate: (state: GroupRoomState) => void,
    onChatMessage?: (msg: ChatMessage) => void
  ): () => void {
    const normCode = this.normalizeRoomCode(roomCode);
    const topic = this.getTopicName(normCode);
    let active = true;
    let es: EventSource | null = null;

    const handleIncomingPacket = (packet: RoomPacket) => {
      if (!active) return;
      if (packet.type === 'state' && packet.state) {
        const current = StorageService.getRoomState(normCode);
        if (!current || packet.state.updatedAt >= current.updatedAt) {
          const merged: GroupRoomState = {
            ...packet.state,
            stepGuidesMap: {
              ...(current?.stepGuidesMap || {}),
              ...(packet.state.stepGuidesMap || {}),
            },
            messages: packet.state.messages || current?.messages || [],
          };
          this.applyRoomStateToLocalStorage(merged);
          onStateUpdate(merged);
        }
      } else if (
        packet.type === 'guide' &&
        packet.taskId &&
        packet.guide
      ) {
        StorageService.setStepGuide(packet.taskId, packet.guide);
        const current = StorageService.getRoomState(normCode);
        if (current) {
          const merged: GroupRoomState = {
            ...current,
            stepGuidesMap: {
              ...(current.stepGuidesMap || {}),
              [packet.taskId]: packet.guide,
            },
          };
          this.applyRoomStateToLocalStorage(merged);
          onStateUpdate(merged);
        }
      } else if (packet.type === 'chat' && packet.message) {
        const current = StorageService.getRoomState(normCode);
        if (current) {
          const list = current.messages || [];
          if (!list.some((m) => m.id === packet.message.id)) {
            const nextList = [...list, packet.message];
            const nextState: GroupRoomState = {
              ...current,
              messages: nextList,
            };
            this.applyRoomStateToLocalStorage(nextState);
            onStateUpdate(nextState);

            // Trigger instant notification for incoming messages from teammates
            const myProfile = StorageService.getProfile();
            if (
              packet.message.senderTp &&
              packet.message.senderTp !== myProfile.tpNumber
            ) {
              NotificationService.sendChatNotification(
                normCode,
                packet.message.senderName || 'Teammate',
                packet.message.text
              );
            }
          }
        }
        if (onChatMessage) {
          onChatMessage(packet.message);
        }
      } else if (packet.type === 'delete_chat' && packet.messageId) {
        const current = StorageService.getRoomState(normCode);
        if (current && current.messages) {
          const filtered = current.messages.filter(
            (m) => m.id !== packet.messageId
          );
          const nextState: GroupRoomState = {
            ...current,
            messages: filtered,
          };
          this.applyRoomStateToLocalStorage(nextState);
          onStateUpdate(nextState);
        }
      } else if (packet.type === 'clear_chat') {
        const current = StorageService.getRoomState(normCode);
        if (current) {
          const nextState: GroupRoomState = {
            ...current,
            messages: [],
          };
          this.applyRoomStateToLocalStorage(nextState);
          onStateUpdate(nextState);
        }
      }
    };

    if (typeof EventSource !== 'undefined') {
      try {
        es = new EventSource(`${NTFY_BASE}/${topic}/sse`);
        es.onmessage = async (ev) => {
          try {
            const rawObj = JSON.parse(ev.data);
            const packet = await this.resolveEnvelopeToPacket(rawObj);
            if (packet && (packet as any).type) {
              handleIncomingPacket(packet);
            }
          } catch {
            // ignore parse error or keepalive ping
          }
        };
      } catch {
        es = null;
      }
    }

    const bcHandler = (ev: MessageEvent) => {
      const packet = ev.data as RoomPacket;
      if (packet && packet.type) {
        handleIncomingPacket(packet);
      }
    };
    if (this.bc) {
      this.bc.addEventListener('message', bcHandler);
    }

    const pollInterval = window.setInterval(async () => {
      if (!active) return;
      const { state } = await this.fetchRoomHistory(normCode);
      if (state && active) {
        this.applyRoomStateToLocalStorage(state);
        onStateUpdate(state);
      }
    }, 4500);

    return () => {
      active = false;
      if (es) {
        es.close();
      }
      if (this.bc) {
        this.bc.removeEventListener('message', bcHandler);
      }
      window.clearInterval(pollInterval);
    };
  }
}

export const GroupRoomService = new GroupRoomServiceClass();
