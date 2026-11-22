import React, { useEffect, useRef, useState } from 'react';
import { IonApp, IonToast, setupIonicReact } from '@ionic/react';
import {
  ArrowLeft,
  Bell,
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Edit3,
  ExternalLink,
  FileText,
  FileUp,
  Home,
  LogOut,
  MapPin,
  MessageSquarePlus,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Share2,
  Trash2,
  User,
  Users,
  X,
} from 'lucide-react';
import {
  AppPreferences,
  ApuModuleItem,
  AssignmentBreakdown,
  StudentProfile,
  TimetableSlot,
} from './types/models';
import {
  buildApSpaceStudentPhotoDataUrl,
  MoodleAuthService,
  POPULAR_APU_INTAKES,
  REAL_APU1F2609IT_MODULES,
} from './services/MoodleAuthService';
import {
  getDeadlineCountdown,
  MoodleCalendarService,
  MoodleCalendarSyncState,
  SavedMoodleFeedConfig,
} from './services/MoodleCalendarService';
import { StorageService } from './services/StorageService';
import { PdfParserService } from './services/PdfParserService';
import { GeminiService } from './services/GeminiService';
import { GroupRoomService } from './services/GroupRoomService';
import { CrowdBriefService } from './services/CrowdBriefService';
import { VivaSimulatorService } from './services/VivaSimulatorService';
import { FirebaseWebService } from './services/FirebaseWebService';
import { Capacitor } from '@capacitor/core';
import {
  NotificationService,
  ScheduledReminderItem,
} from './services/NotificationService';
import { PushNotificationService } from './services/PushNotificationService';
import { AssignmentWorkspaceView } from './components/AssignmentWorkspaceView';
import { GroupRoomView } from './components/GroupRoomView';
import { VivaSimulatorView } from './components/VivaSimulatorView';
import { ReportFeedbackView } from './components/ReportFeedbackView';
import { IosInstallPrompt } from './components/IosInstallPrompt';
import { SplashScreen } from './components/SplashScreen';
import { OnboardingView } from './components/OnboardingView';

import './theme/global.css';

setupIonicReact({ mode: 'ios' });

type ScreenType =
  | 'dashboard'
  | 'view_all'
  | 'settings'
  | 'submit_help'
  | 'workspace'
  | 'join_room'
  | 'create_room'
  | 'group_room'
  | 'viva_simulator'
  | 'report';

export const App: React.FC = () => {
  // Fresh install starts logged out (Sign-In screen) until the user signs in!
  const [isLoggedIn, setIsLoggedIn] = useState<boolean>(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('b') || params.get('mod') || params.get('room')) {
      return true;
    }
    return StorageService.hasActiveSession();
  });

  // Active Screen State
  const [screen, setScreen] = useState<ScreenType>('dashboard');
  const [selectedModuleCode, setSelectedModuleCode] =
    useState<string>('CT108-3-1-PYP');

  // Join Room State
  const [joinRoomInput, setJoinRoomInput] = useState<string>('');
  const [joiningRoom, setJoiningRoom] = useState<boolean>(false);
  const [activeRoomCode, setActiveRoomCode] = useState<string>('');
  const [roomsVersion, setRoomsVersion] = useState<number>(0);

  // Dedicated AI Viva Defense Simulator Screen State
  const [vivaBreakdown, setVivaBreakdown] =
    useState<AssignmentBreakdown | null>(null);
  const [vivaPreviousScreen, setVivaPreviousScreen] =
    useState<ScreenType>('workspace');

  const handleOpenVivaSimulator = (
    bd: AssignmentBreakdown,
    from: ScreenType = screen
  ) => {
    setVivaBreakdown(bd);
    setVivaPreviousScreen(from);
    setScreen('viva_simulator');
  };

  // Splash Screen & First-Launch Onboarding (shown strictly once on clean start; skipped for deep invite links)
  const [showSplash, setShowSplash] = useState<boolean>(true);
  const [showOnboarding, setShowOnboarding] = useState<boolean>(() => {
    const params = new URLSearchParams(window.location.search);
    if (
      params.get('intake') ||
      params.get('b') ||
      params.get('mod') ||
      params.get('room')
    ) {
      StorageService.setCompletedOnboarding(true);
      return false;
    }
    return !StorageService.hasCompletedOnboarding();
  });

  const contentScrollRef = useRef<HTMLElement | null>(null);

  // Preferences & Profile
  const [prefs, setPrefs] = useState<AppPreferences>(() =>
    StorageService.getPreferences()
  );
  const [profile, setProfile] = useState<StudentProfile>(() =>
    StorageService.getProfile()
  );
  const [modules, setModules] = useState<ApuModuleItem[]>(
    REAL_APU1F2609IT_MODULES
  );
  const [availableIntakes, setAvailableIntakes] =
    useState<string[]>(POPULAR_APU_INTAKES);

  // Breakdowns & Checkboxes
  const [breakdowns, setBreakdowns] = useState<AssignmentBreakdown[]>(() =>
    StorageService.getAllBreakdowns()
  );
  const [checkedMap, setCheckedMap] = useState<Record<string, boolean>>(() =>
    StorageService.getCheckedMap()
  );

  // Header Search
  const [searchOpen, setSearchOpen] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Submit assignment to get help state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const [loadedPdf, setLoadedPdf] = useState<{
    fileName: string;
    pageCount: number;
    wordCount: number;
    rawText: string;
    isSample?: boolean;
  } | null>(null);
  const [extractingPdf, setExtractingPdf] = useState<boolean>(false);
  const [deconstructing, setDeconstructing] = useState<boolean>(false);
  const [checkingCrowdModuleCode, setCheckingCrowdModuleCode] = useState<
    string | null
  >(null);
  const [crowdReadyModules, setCrowdReadyModules] = useState<string[]>([]);
  const [helpStep, setHelpStep] = useState<'select_module' | 'upload_pdf'>(
    'select_module'
  );
  const [pastedHelpBriefText, setPastedHelpBriefText] = useState<string>('');

  // Live Timetable & Moodle Calendar (.ics) State
  const [dashboardHubTab, setDashboardHubTab] = useState<
    'schedule' | 'deadlines'
  >('schedule');
  const [timetableData, setTimetableData] = useState<{
    weekLabel: string;
    isLive: boolean;
    slots: TimetableSlot[];
  }>({ weekLabel: 'Loading schedule...', isLive: false, slots: [] });
  const [loadingTimetable, setLoadingTimetable] = useState<boolean>(false);

  const [icsSyncState, setIcsSyncState] =
    useState<MoodleCalendarSyncState | null>(() =>
      MoodleCalendarService.getCalendarSyncState()
    );
  const [savedFeedCfg, setSavedFeedCfg] =
    useState<SavedMoodleFeedConfig | null>(() =>
      MoodleCalendarService.getSavedFeedConfig()
    );
  const [rememberFeedUrl, setRememberFeedUrl] = useState<boolean>(true);
  const [icsDropActive, setIcsDropActive] = useState<boolean>(false);
  const [showIcsModal, setShowIcsModal] = useState<boolean>(false);
  const [icsUrlInput, setIcsUrlInput] = useState<string>('');
  const [icsPasteText, setIcsPasteText] = useState<string>('');
  const [syncingIcs, setSyncingIcs] = useState<boolean>(false);
  const [shareIcsWithIntake, setShareIcsWithIntake] = useState<boolean>(true);
  const icsFileInputRef = useRef<HTMLInputElement | null>(null);

  // Settings Profile & Classmate Invite State
  const [editingProfile, setEditingProfile] = useState<boolean>(false);
  const [profileNameDraft, setProfileNameDraft] = useState<string>('');
  const [profileTpDraft, setProfileTpDraft] = useState<string>('');
  const [isCustomSettingsIntake, setIsCustomSettingsIntake] =
    useState<boolean>(false);
  const [customSettingsIntakeDraft, setCustomSettingsIntakeDraft] =
    useState<string>('');
  const [settingsIntakeSearch, setSettingsIntakeSearch] = useState<string>('');
  const [settingsSearchQuery, setSettingsSearchQuery] = useState<string>('');
  const [settingsExpandIntake, setSettingsExpandIntake] = useState<boolean>(false);
  const [settingsExpandAlerts, setSettingsExpandAlerts] = useState<boolean>(false);
  const [showSharePromptAfterSync, setShowSharePromptAfterSync] =
    useState<boolean>(false);

  // Clean 100% Green-Zone Sign-In state (auto-prefills ?intake=...&g=... invite links if provided)
  const [msEmail, setMsEmail] = useState<string>('');
  const [loginName, setLoginName] = useState<string>('');
  const [loginIntakeSearch, setLoginIntakeSearch] = useState<string>('');
  const [loginIntake, setLoginIntake] = useState<string>(() => {
    const p = new URLSearchParams(window.location.search).get('intake');
    return p && p.trim().length >= 3 ? p.trim().toUpperCase() : 'APU1F2609IT';
  });
  const [isCustomLoginIntake, setIsCustomLoginIntake] = useState<boolean>(false);
  const [loginGroup, setLoginGroup] = useState<'G1' | 'G2'>(() => {
    const g = new URLSearchParams(window.location.search).get('g');
    return g && g.trim().toUpperCase() === 'G2' ? 'G2' : 'G1';
  });
  const [loginCustomAvatar, setLoginCustomAvatar] = useState<string>('');
  const [showOptionalSignIn, setShowOptionalSignIn] = useState<boolean>(false);
  const [signingIn, setSigningIn] = useState<boolean>(false);
  const [syncingIntakeApi, setSyncingIntakeApi] = useState<boolean>(false);
  const [toastMsg, setToastMsg] = useState<string>('');

  // Local Notifications State
  const [notifPermissionGranted, setNotifPermissionGranted] =
    useState<boolean>(false);
  const [scheduledReminders, setScheduledReminders] = useState<
    ScheduledReminderItem[]
  >(() => NotificationService.getRecordedReminders());

  useEffect(() => {
    NotificationService.init();
    NotificationService.checkPermission().then((granted) => {
      setNotifPermissionGranted(granted);
    });
    NotificationService.onNotificationTapped((data) => {
      if (data.roomCode) {
        setActiveRoomCode(data.roomCode);
        setScreen('group_room');
        setToastMsg(`Opened Team Room ${data.roomCode} from notification`);
      } else if (data.moduleCode) {
        setSelectedModuleCode(data.moduleCode);
        setScreen('workspace');
        setToastMsg(`Opened ${data.moduleCode} from notification alert`);
      }
    });

    PushNotificationService.init()
      .then((token) => {
        if (token) {
          console.log('Firebase Cloud Messaging FCM token registered:', token);
        }
      })
      .catch((err) => {
        console.warn('PushNotificationService init error:', err);
      });

    PushNotificationService.onPushNotificationTapped((data) => {
      if (data.roomCode) {
        setActiveRoomCode(data.roomCode);
        setScreen('group_room');
        setToastMsg(`Opened Room ${data.roomCode} from push notification`);
      } else if (data.moduleCode) {
        setSelectedModuleCode(data.moduleCode);
        setScreen('workspace');
        setToastMsg(`Opened ${data.moduleCode} from push alert`);
      }
    });
  }, []);

  const handleRequestNotifPermission = async () => {
    const granted = await NotificationService.requestPermission();
    if (!Capacitor.isNativePlatform()) {
      await PushNotificationService.requestWebPushPermission();
    }
    setNotifPermissionGranted(granted);
    setToastMsg(
      granted
        ? 'Notifications enabled successfully!'
        : 'Permission denied or not supported in this browser'
    );
  };

  const handleScheduleAllModuleAlerts = async () => {
    let count = 0;
    for (const mod of modules) {
      if (!mod.deadlineIso) continue;
      const res = await NotificationService.scheduleAssignmentDeadlineAlerts(
        mod.code,
        mod.name,
        mod.deadlineIso,
        mod.lecturer
      );
      if (res.scheduled24h || res.scheduled3d) count++;
    }
    setScheduledReminders(NotificationService.getRecordedReminders());
    setToastMsg(
      count > 0
        ? `Scheduled alerts for ${count} upcoming module deadlines!`
        : 'No upcoming module deadlines synced yet — import Moodle .ics or set a due date inside a module.'
    );
  };

  const handleCancelReminder = async (modCode: string) => {
    await NotificationService.cancelForModule(modCode);
    setScheduledReminders(NotificationService.getRecordedReminders());
    setToastMsg(`Cancelled reminders for ${modCode}`);
  };

  useEffect(() => {
    if (contentScrollRef.current) {
      contentScrollRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [screen, isLoggedIn]);

  // Load public APU intake list from official open-ws/weektimetable
  useEffect(() => {
    let mounted = true;
    MoodleAuthService.getAvailableIntakes().then((list) => {
      if (mounted && list.length > 0) {
        setAvailableIntakes(list);
      }
    });
    return () => {
      mounted = false;
    };
  }, []);

  // Check URL for Share Link (?b=python-ct108, ?mod=CT108-3-1-PYP, or ?room=APU-PYP1234)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const magicSlug = params.get('b');
    const sharedMod = params.get('mod');
    const roomParam = params.get('room');

    if (roomParam) {
      GroupRoomService.joinRoom(
        roomParam,
        profile.name,
        profile.tpNumber
      ).then((res) => {
        if (res && res.breakdown) {
          setSelectedModuleCode(res.breakdown.moduleCode);
          setActiveRoomCode(res.roomCode);
          setBreakdowns(StorageService.getAllBreakdowns());
          setCheckedMap(StorageService.getCheckedMap());
          setScreen('group_room');
          setToastMsg(`Joined Team Room ${res.roomCode}!`);
        }
      });
    } else if (magicSlug || sharedMod) {
      const cleanSlug = (magicSlug || '').trim().toLowerCase();
      const found = cleanSlug
        ? StorageService.getBreakdownBySlug(cleanSlug)
        : StorageService.getBreakdownForModule(
            profile.intake,
            sharedMod!.toUpperCase()
          );

      if (found) {
        setSelectedModuleCode(found.moduleCode);
        setScreen('workspace');
      } else {
        const legacyMap: Record<string, string> = {
          'python-ct108': 'CT108-3-1-PYP',
          'db-ct042': 'CT042-3-1-IDB',
        };
        const matchedMod = sharedMod
          ? REAL_APU1F2609IT_MODULES.find(
              (m) => m.code.toUpperCase() === sharedMod.toUpperCase()
            )
          : REAL_APU1F2609IT_MODULES.find(
              (m) =>
                m.code.toLowerCase().replace(/[^a-z0-9]+/g, '-') === cleanSlug ||
                m.code.toUpperCase() === legacyMap[cleanSlug]
            );
        const targetCode = (
          sharedMod ||
          matchedMod?.code ||
          legacyMap[cleanSlug] ||
          cleanSlug
        ).toUpperCase();

        if (targetCode) {
          setSelectedModuleCode(targetCode);
          setScreen('workspace');
          CrowdBriefService.getModuleBrief(profile.intake, targetCode, {
            module: matchedMod,
            tpNumber: profile.tpNumber,
            studentName: profile.name,
          }).then((hit) => {
            if (hit?.isOfficialReady && hit.breakdown) {
              StorageService.saveBreakdown(hit.breakdown);
              setBreakdowns(StorageService.getAllBreakdowns());
              setToastMsg(`Brief loaded for ${targetCode}`);
            }
          });
        }
      }
    }
  }, []);

  // Load real APU modules & timetable when intake or group (G1 / G2) changes
  useEffect(() => {
    let mounted = true;
    setLoadingTimetable(true);
    Promise.all([
      MoodleAuthService.getModulesForIntake(profile.intake, profile.grouping),
      MoodleAuthService.getTimetableForIntake(profile.intake, profile.grouping),
    ])
      .then(([list, tt]) => {
        if (!mounted) return;
        if (list.length > 0) {
          setModules(list);
          if (!list.some((m) => m.code === selectedModuleCode)) {
            setSelectedModuleCode(list[0].code);
          }
        }
        setTimetableData(tt);
      })
      .finally(() => {
        if (mounted) setLoadingTimetable(false);
      });
    return () => {
      mounted = false;
    };
  }, [profile.intake, profile.grouping]);

  const applyDeadlinesToApp = async () => {
    setIcsSyncState(MoodleCalendarService.getCalendarSyncState());
    setSavedFeedCfg(MoodleCalendarService.getSavedFeedConfig());
    const allBds = StorageService.getAllBreakdowns();
    for (const bd of allBds) {
      const eff = MoodleCalendarService.getEffectiveDeadlineForModule(
        bd.moduleCode
      );
      StorageService.setBreakdownDeadline(
        bd.moduleCode,
        eff ? eff.deadlineText : 'Not set yet',
        eff ? eff.deadlineIso : ''
      );
    }
    setBreakdowns(StorageService.getAllBreakdowns());
    const freshMods = await MoodleAuthService.getModulesForIntake(
      profile.intake,
      profile.grouping
    );
    if (freshMods.length > 0) {
      setModules(freshMods);
    }
  };

  const maybeShareImportedDeadlines = async () => {
    if (!shareIcsWithIntake) return;
    const snap = MoodleCalendarService.getMatchedModuleDeadlinesSnapshot();
    if (snap.length === 0) return;
    const pub = await CrowdBriefService.publishIntakeDeadlines({
      intakeCode: profile.intake,
      deadlines: snap,
      pruneStalePastDue: true,
    });
    if (pub.published) {
      setShowSharePromptAfterSync(true);
      setToastMsg(
        `Synced & shared ${pub.count} intake deadline(s) for ${profile.intake}!`
      );
    }
  };

  const handleImportIcsFile = async (file: File) => {
    setSyncingIcs(true);
    try {
      const res = await MoodleCalendarService.importFromIcsFile(file, modules);
      setToastMsg(res.message);
      if (res.ok) {
        await applyDeadlinesToApp();
        await maybeShareImportedDeadlines();
        setShowIcsModal(false);
        setDashboardHubTab('deadlines');
      }
    } catch {
      setToastMsg('Failed to read .ics calendar file.');
    } finally {
      setSyncingIcs(false);
    }
  };

  const handleImportIcsUrl = async () => {
    setSyncingIcs(true);
    try {
      const res = await MoodleCalendarService.importFromIcsUrl(
        icsUrlInput,
        modules,
        { saveFeedUrl: rememberFeedUrl, autoRefresh: rememberFeedUrl }
      );
      setToastMsg(res.message);
      if (res.ok) {
        setIcsUrlInput('');
        await applyDeadlinesToApp();
        await maybeShareImportedDeadlines();
        setShowIcsModal(false);
        setDashboardHubTab('deadlines');
      }
    } finally {
      setSyncingIcs(false);
    }
  };

  const handleForceRefreshSavedFeed = async () => {
    setSyncingIcs(true);
    try {
      const res = await MoodleCalendarService.autoRefreshSavedFeedIfDue(
        modules,
        true
      );
      if (res.refreshed) {
        await applyDeadlinesToApp();
        await maybeShareImportedDeadlines();
        setToastMsg(
          res.message || `Auto-synced ${res.eventsCount} events from saved Moodle URL`
        );
      } else {
        setToastMsg(
          res.message || 'Could not reach saved Moodle URL. Open Sync Moodle .ics to update.'
        );
      }
    } finally {
      setSyncingIcs(false);
    }
  };

  const handleImportIcsPaste = async () => {
    const clean = icsPasteText.trim();
    if (!clean) {
      setToastMsg('Paste Moodle Timeline text or raw .ics calendar content first.');
      return;
    }
    setSyncingIcs(true);
    try {
      const res = MoodleCalendarService.importFromPastedText(clean, modules);
      setToastMsg(res.message);
      if (res.ok) {
        setIcsPasteText('');
        await applyDeadlinesToApp();
        await maybeShareImportedDeadlines();
        setShowIcsModal(false);
        setDashboardHubTab('deadlines');
      }
    } finally {
      setSyncingIcs(false);
    }
  };

  const handleClearIcsSync = async () => {
    MoodleCalendarService.clearCalendarSync();
    await applyDeadlinesToApp();
    setToastMsg('Cleared synced Moodle .ics deadlines');
  };

  const handleSaveProfileDetails = () => {
    const cleanName = profileNameDraft.trim();
    const cleanDigits = profileTpDraft.trim().replace(/\D/g, '');
    const cleanTp = cleanDigits
      ? `TP${cleanDigits}`
      : profileTpDraft.trim().toUpperCase().startsWith('TP')
      ? profileTpDraft.trim().toUpperCase()
      : profile.tpNumber;

    const finalName = cleanName || profile.name;
    const finalTp = cleanTp || profile.tpNumber;
    const isGeneratedSvg =
      !profile.avatarDataUrl ||
      profile.avatarDataUrl.startsWith('data:image/svg+xml');

    const updated: StudentProfile = {
      ...profile,
      name: finalName,
      tpNumber: finalTp,
      email: `${finalTp.toLowerCase()}@mail.apu.edu.my`,
      avatarDataUrl: isGeneratedSvg
        ? buildApSpaceStudentPhotoDataUrl(finalTp, finalName)
        : profile.avatarDataUrl,
    };
    StorageService.saveProfile(updated);
    setProfile(updated);
    setEditingProfile(false);
    setToastMsg(`Profile updated: ${updated.name} (${updated.tpNumber})`);
  };

  const handleCopyClassmateInviteLink = () => {
    const url = `${window.location.origin}/?intake=${encodeURIComponent(
      profile.intake
    )}&g=${encodeURIComponent(profile.grouping)}`;
    navigator.clipboard
      ?.writeText(url)
      .then(() =>
        setToastMsg(
          `Copied ${profile.intake} (${profile.grouping}) invite link for class chat!`
        )
      )
      .catch(() => setToastMsg(url));
  };

  const modulesKey = modules.map((m) => m.code).join(',');

  // Prefetch ready shared briefs (including sibling intakes) AND crowd-synced deadlines
  useEffect(() => {
    if (!isLoggedIn || !profile.intake) return;
    if (
      screen !== 'submit_help' &&
      screen !== 'create_room' &&
      screen !== 'dashboard'
    ) {
      return;
    }
    let active = true;
    let notifiedDeadlines = false;
    const modCodes = modules.map((m) => m.code);
    CrowdBriefService.getReadyModulesAndSyncDeadlines(
      profile.intake,
      modCodes,
      async () => {
        if (!active) return;
        notifiedDeadlines = true;
        await applyDeadlinesToApp();
      }
    ).then(async ({ readyModules, syncedDeadlinesCount }) => {
      if (!active) return;
      setCrowdReadyModules(Array.from(readyModules));
      if (syncedDeadlinesCount > 0 && !notifiedDeadlines) {
        await applyDeadlinesToApp();
      }
    });
    return () => {
      active = false;
    };
  }, [isLoggedIn, profile.intake, screen, modulesKey]);

  // Background auto-refresh of saved Moodle .ics subscription URL (runs at most once per 4 hours)
  useEffect(() => {
    if (!isLoggedIn || modules.length === 0) return;
    let active = true;
    MoodleCalendarService.autoRefreshSavedFeedIfDue(modules, false).then(
      async (res) => {
        if (!active || !res.refreshed) return;
        await applyDeadlinesToApp();
        if (shareIcsWithIntake) {
          const snap = MoodleCalendarService.getMatchedModuleDeadlinesSnapshot();
          if (snap.length > 0) {
            CrowdBriefService.publishIntakeDeadlines({
              intakeCode: profile.intake,
              deadlines: snap,
            }).catch(() => {});
          }
        }
      }
    );
    return () => {
      active = false;
    };
  }, [isLoggedIn, profile.intake, modulesKey]);

  const updatePrefs = (patch: Partial<AppPreferences>) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    StorageService.savePreferences(next);
  };

  const handleGroupChange = (newGroup: 'G1' | 'G2') => {
    const updated: StudentProfile = { ...profile, grouping: newGroup };
    StorageService.saveProfile(updated);
    setProfile(updated);
    setToastMsg(`Switched to tutorial group ${newGroup} (${profile.intake})`);
  };

  const handleToggleTask = (taskId: string) => {
    const next = StorageService.toggleTaskChecked(taskId);
    setCheckedMap(next);

    const targetRoomCode =
      screen === 'group_room' && activeRoomCode
        ? activeRoomCode
        : activeBreakdown?.roomCode;
    if (targetRoomCode) {
      const room = StorageService.getRoomState(targetRoomCode);
      if (room) {
        const nextRoom = {
          ...room,
          updatedAt: Date.now(),
          updatedBy: profile.name,
          checkedMap: next,
        };
        StorageService.saveRoomState(nextRoom);
        GroupRoomService.publishState(nextRoom);
      }
    }
  };

  const handleDeleteRoom = (roomCode: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const clean = roomCode.trim().toUpperCase();
    if (window.confirm(`Delete and remove Team Room ${clean}?`)) {
      StorageService.deleteRoom(clean);
      if (activeRoomCode === clean) {
        setActiveRoomCode('');
      }
      setBreakdowns(StorageService.getAllBreakdowns());
      setRoomsVersion((v) => v + 1);
      setToastMsg(`Team Room ${clean} deleted`);
    }
  };

  const handleJoinRoomSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = joinRoomInput.trim();
    if (!cleanCode) return;
    setJoiningRoom(true);
    try {
      const res = await GroupRoomService.joinRoom(
        cleanCode,
        profile.name,
        profile.tpNumber
      );
      if (res && res.breakdown) {
        setSelectedModuleCode(res.breakdown.moduleCode);
        setActiveRoomCode(res.roomCode);
        setBreakdowns(StorageService.getAllBreakdowns());
        setCheckedMap(StorageService.getCheckedMap());
        setRoomsVersion((v) => v + 1);
        setJoinRoomInput('');
        setScreen('group_room');
        setToastMsg(`Joined Team Room ${res.roomCode}!`);
      } else {
        setToastMsg(`Room ${cleanCode} not found. Check the code or link.`);
      }
    } catch (err: any) {
      setToastMsg(`Failed to join room: ${err?.message || 'Error'}`);
    } finally {
      setJoiningRoom(false);
    }
  };

  const handleCreateRoomForModule = async (module: ApuModuleItem) => {
    try {
      let targetBd = StorageService.getBreakdownForModule(
        module.intake,
        module.code
      );
      if (!targetBd) {
        const hit = await CrowdBriefService.getModuleBrief(
          module.intake,
          module.code,
          {
            module,
            tpNumber: profile.tpNumber,
            studentName: profile.name,
          }
        );
        if (hit?.isOfficialReady && hit.breakdown) {
          StorageService.saveBreakdown(hit.breakdown);
          targetBd = hit.breakdown;
        }
      }
      if (!targetBd) {
        targetBd = GeminiService.getOrCreateBreakdownForModule(
          module,
          profile.name,
          profile.tpNumber
        );
      }
      const res = await GroupRoomService.createRoom(
        targetBd,
        profile.name,
        profile.tpNumber
      );
      setSelectedModuleCode(module.code);
      setActiveRoomCode(res.roomCode);
      setBreakdowns(StorageService.getAllBreakdowns());
      setCheckedMap(StorageService.getCheckedMap());
      setRoomsVersion((v) => v + 1);
      setScreen('group_room');
      setToastMsg(`Team Room ${res.roomCode} created for ${module.code}!`);
    } catch (err: any) {
      setToastMsg(`Failed to create room: ${err?.message || 'Error'}`);
    }
  };

  const handleToggleLecturerApproved = (breakdownId: string) => {
    const updatedList = StorageService.toggleLecturerApproved(breakdownId);
    setBreakdowns(updatedList);
    const target = updatedList.find((b) => b.id === breakdownId);
    if (target?.isCompletedApproved) {
      setToastMsg(
        `${target.moduleCode} approved by lecturer and moved to Completed assignments!`
      );
      setScreen('view_all');
    } else {
      setToastMsg(
        `${target?.moduleCode || 'Assignment'} moved back to In Progress`
      );
    }
  };

  const handleIntakeChange = (newIntake: string) => {
    const clean = newIntake.trim().toUpperCase();
    if (!clean) return;
    if (clean !== profile.intake) {
      MoodleCalendarService.clearCrowdSyncedDeadlines();
    }
    setIsCustomSettingsIntake(false);
    setCustomSettingsIntakeDraft('');
    const updated: StudentProfile = {
      ...profile,
      intake: clean,
      programme: MoodleAuthService.decodeProgramme(clean),
    };
    StorageService.saveProfile(updated);
    setProfile(updated);
    setToastMsg(`Intake updated: ${clean} (${profile.grouping})`);
  };

  const handleAvatarUpload = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      if (!isLoggedIn) {
        setLoginCustomAvatar(dataUrl);
        setToastMsg('Profile photo selected');
        return;
      }
      const updated: StudentProfile = { ...profile, avatarDataUrl: dataUrl };
      StorageService.saveProfile(updated);
      setProfile(updated);
      setToastMsg('Profile photo updated');
    };
    reader.readAsDataURL(file);
  };

  const handleAutoDetectResync = async () => {
    setSyncingIntakeApi(true);
    setLoadingTimetable(true);
    try {
      const [liveMods, tt] = await Promise.all([
        MoodleAuthService.getModulesForIntake(profile.intake, profile.grouping),
        MoodleAuthService.getTimetableForIntake(profile.intake, profile.grouping),
      ]);
      setModules(liveMods);
      setTimetableData(tt);
      setToastMsg(`Timetable synced: ${profile.intake} (${profile.grouping})`);
    } finally {
      setSyncingIntakeApi(false);
      setLoadingTimetable(false);
    }
  };

  const handleMicrosoftSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setSigningIn(true);
    try {
      const targetIntake =
        isCustomLoginIntake && (!loginIntake || loginIntake === '__custom__')
          ? 'APU1F2609IT'
          : loginIntake || 'APU1F2609IT';
      const rawEmail = msEmail.trim();
      const rawName = loginName.trim();
      const detected = await MoodleAuthService.autoDetectStudentByEmail(
        rawEmail || 'TP000000',
        {
          customName: rawName || (rawEmail ? '' : 'APU Student'),
          customIntake: targetIntake,
          customGrouping: loginGroup,
          customAvatarDataUrl: loginCustomAvatar,
        }
      );
      StorageService.saveProfile(detected);
      StorageService.setActiveSession(true);
      setProfile(detected);
      setIsLoggedIn(true);
      setScreen('dashboard');
      setToastMsg(
        `Welcome, ${detected.name} (${detected.intake} • ${detected.grouping})`
      );
    } finally {
      setSigningIn(false);
    }
  };

  const handleGuestPreviewSignIn = async () => {
    setSigningIn(true);
    try {
      const guestIntake =
        isCustomLoginIntake && loginIntake === '__custom__'
          ? 'APU1F2609IT'
          : loginIntake || 'APU1F2609IT';
      const detected = await MoodleAuthService.autoDetectStudentByEmail(
        msEmail.trim() || 'TP000000',
        {
          customName: loginName.trim() || 'APU Guest',
          customIntake: guestIntake,
          customGrouping: loginGroup,
          customAvatarDataUrl: loginCustomAvatar,
        }
      );
      StorageService.saveProfile(detected);
      StorageService.setActiveSession(true);
      setProfile(detected);
      setIsLoggedIn(true);
      setScreen('dashboard');
      setToastMsg(
        `Previewing ${detected.intake} (${detected.grouping}) — update TP anytime in Settings`
      );
    } finally {
      setSigningIn(false);
    }
  };

  const handleMicrosoftSignOut = () => {
    StorageService.setActiveSession(false);
    setMsEmail('');
    setLoginName('');
    setIsLoggedIn(false);
    setToastMsg('Signed out of profile');
  };

  const handleClearAssignmentData = () => {
    StorageService.clearAssignmentData();
    setBreakdowns([]);
    setCheckedMap({});
    setLoadedPdf(null);
    setToastMsg('All assignment data cleared');
  };

  const handlePdfUpload = async (file: File) => {
    setExtractingPdf(true);
    try {
      const parsed = await PdfParserService.extractTextFromPdfFile(file);
      if (
        parsed.wordCount < 15 ||
        parsed.text.includes('No selectable text layer found in PDF.')
      ) {
        setLoadedPdf(null);
        setToastMsg(
          'No selectable text found. Try a selectable .pdf, a .docx file, or paste your brief text below.'
        );
        return;
      }
      setLoadedPdf({
        fileName: parsed.fileName,
        pageCount: parsed.pageCount,
        wordCount: parsed.wordCount,
        rawText: parsed.text,
        isSample: false,
      });
      setToastMsg(`Brief loaded (${parsed.pageCount} pages, ${parsed.wordCount} words)`);
    } catch (err: any) {
      setLoadedPdf(null);
      setToastMsg(`Brief Error: ${err?.message || 'Unknown'}`);
    } finally {
      setExtractingPdf(false);
    }
  };

  const handleUsePastedHelpBrief = () => {
    const clean = pastedHelpBriefText.trim();
    if (!clean) {
      setToastMsg('Paste assignment instructions or rubric text first.');
      return;
    }
    const parsed = PdfParserService.parsePastedBriefText(
      clean,
      selectedModuleObj.code
    );
    if (parsed.wordCount < 15) {
      setToastMsg('Please paste at least 15 words of assignment instructions.');
      return;
    }
    setLoadedPdf({
      fileName: parsed.fileName,
      pageCount: parsed.pageCount,
      wordCount: parsed.wordCount,
      rawText: parsed.text,
      isSample: false,
    });
    setToastMsg(`Pasted brief ready (${parsed.wordCount} words)`);
  };

  const selectedModuleFromSlot = timetableData.slots.find(
    (s) => s.moduleCode.toUpperCase() === selectedModuleCode.toUpperCase()
  );
  const selectedModuleObj: ApuModuleItem =
    modules.find(
      (m) => m.code.toUpperCase() === selectedModuleCode.toUpperCase()
    ) ||
    (selectedModuleFromSlot
      ? {
          code: selectedModuleFromSlot.moduleCode,
          fullModId: selectedModuleFromSlot.moduleCode,
          name: selectedModuleFromSlot.moduleName,
          lecturer: selectedModuleFromSlot.lecturer,
          lecturerEmail: '',
          intake: profile.intake,
          grouping: profile.grouping,
          room: selectedModuleFromSlot.room,
          scheduleSummary: `${selectedModuleFromSlot.day} ${selectedModuleFromSlot.timeFrom}–${selectedModuleFromSlot.timeTo}`,
          deadlineText: 'Not set yet',
          deadlineIso: '',
          sampleBriefText: `ASIA PACIFIC UNIVERSITY (APU)\nMODULE: ${selectedModuleFromSlot.moduleCode} — ${selectedModuleFromSlot.moduleName.toUpperCase()}\nLECTURER: ${selectedModuleFromSlot.lecturer}\nINTAKE: ${profile.intake} (${profile.grouping})\n\n1. COURSEWORK SPECIFICATION\nDesign, implement, and document a complete academic project for ${selectedModuleFromSlot.moduleName} (${selectedModuleFromSlot.moduleCode}) following APU Distinction criteria (75%-100%).`,
        }
      : modules[0]);

  const getModuleForSlot = (slot: TimetableSlot): ApuModuleItem => {
    const matched = modules.find(
      (m) => m.code.toUpperCase() === slot.moduleCode.toUpperCase()
    );
    if (matched) return matched;
    return {
      code: slot.moduleCode,
      fullModId: slot.moduleCode,
      name: slot.moduleName,
      lecturer: slot.lecturer,
      lecturerEmail: '',
      intake: profile.intake,
      grouping: profile.grouping,
      room: slot.room,
      scheduleSummary: `${slot.day} ${slot.timeFrom}–${slot.timeTo}`,
      deadlineText: 'Not set yet',
      deadlineIso: '',
      sampleBriefText: `ASIA PACIFIC UNIVERSITY (APU)\nMODULE: ${slot.moduleCode} — ${slot.moduleName.toUpperCase()}\nLECTURER: ${slot.lecturer}\nINTAKE: ${profile.intake} (${profile.grouping})\n\n1. COURSEWORK SPECIFICATION\nDesign, implement, and document a complete academic project for ${slot.moduleName} (${slot.moduleCode}) following APU Distinction criteria (75%-100%).`,
    };
  };

  const openBriefUploaderForModule = (mod: ApuModuleItem) => {
    setSelectedModuleCode(mod.code);
    setLoadedPdf(null);
    setPastedHelpBriefText('');
    setHelpStep('upload_pdf');
    setScreen('submit_help');
  };

  const activeBreakdown =
    StorageService.getBreakdownForModule(
      profile.intake,
      selectedModuleCode || selectedModuleObj.code
    ) ||
    StorageService.getBreakdownForModule(
      profile.intake,
      selectedModuleObj.code
    ) ||
    GeminiService.getOrCreateBreakdownForModule(
      selectedModuleObj,
      profile.name,
      profile.tpNumber
    );

  const handleLoadSampleBrief = () => {
    const words = selectedModuleObj.sampleBriefText.split(/\s+/).length;
    setLoadedPdf({
      fileName: `${selectedModuleObj.code}_Brief_${profile.intake}.pdf`,
      pageCount: 12,
      wordCount: words,
      rawText: selectedModuleObj.sampleBriefText,
      isSample: true,
    });
    setToastMsg(`Loaded ${selectedModuleObj.code} brief`);
  };

  const handleSelectModuleOnHelp = async (mod: ApuModuleItem) => {
    if (checkingCrowdModuleCode) return;
    setSelectedModuleCode(mod.code);
    setLoadedPdf(null);
    setPastedHelpBriefText('');

    // 1. If already initialized locally with checklist tasks (and not an untouched sample), open workspace directly
    const localExisting = StorageService.getBreakdownForModule(
      profile.intake,
      mod.code
    );
    const isUntouchedSample = Boolean(
      localExisting &&
        localExisting.briefOrigin === 'sample' &&
        StorageService.getModuleProgress(localExisting, checkedMap).done === 0
    );
    if (
      localExisting &&
      localExisting.checklist &&
      localExisting.checklist.length > 0 &&
      !isUntouchedSample
    ) {
      setScreen('workspace');
      return;
    }

    // 2. Fast GET check in Firestore `global_module_briefs`
    setCheckingCrowdModuleCode(mod.code);
    try {
      const hit = await CrowdBriefService.getModuleBrief(
        profile.intake,
        mod.code,
        {
          module: mod,
          tpNumber: profile.tpNumber,
          studentName: profile.name,
        }
      );

      if (hit && hit.isOfficialReady && hit.breakdown) {
        StorageService.saveBreakdown(hit.breakdown);
        setBreakdowns(StorageService.getAllBreakdowns());
        const upperCode = mod.code.trim().toUpperCase();
        setCrowdReadyModules((prev) =>
          prev.includes(upperCode) ? prev : [...prev, upperCode]
        );
        FirebaseWebService.logCustomEvent('crowd_brief_hit', {
          intake: profile.intake,
          moduleCode: mod.code,
        });
        setScreen('workspace');
        setToastMsg(`Brief pre-loaded for your intake (${profile.intake})`);
        return;
      }
    } finally {
      setCheckingCrowdModuleCode(null);
    }

    // If user already had an untouched sample and Firestore has no official brief yet, open sample workspace
    if (
      localExisting &&
      localExisting.checklist &&
      localExisting.checklist.length > 0
    ) {
      setScreen('workspace');
      return;
    }

    // 3. Fallback: open PDF upload / paste step directly for this module
    setHelpStep('upload_pdf');
    setScreen('submit_help');
  };

  const handleDeconstructSubmit = async () => {
    const cleanPasted = pastedHelpBriefText.trim();
    const pastedParsed =
      !loadedPdf && cleanPasted
        ? PdfParserService.parsePastedBriefText(cleanPasted, selectedModuleObj.code)
        : null;
    const validPasted =
      pastedParsed && pastedParsed.wordCount >= 15 ? pastedParsed : null;

    const isSampleSubmission = loadedPdf
      ? Boolean(loadedPdf.isSample)
      : !validPasted;
    const sourcePdf =
      loadedPdf ||
      (validPasted
        ? {
            fileName: validPasted.fileName,
            pageCount: validPasted.pageCount,
            wordCount: validPasted.wordCount,
            rawText: validPasted.text,
            isSample: false,
          }
        : {
            fileName: `${selectedModuleObj.code}_Brief_${profile.intake}.pdf`,
            pageCount: 12,
            wordCount: selectedModuleObj.sampleBriefText.split(/\s+/).length,
            rawText: selectedModuleObj.sampleBriefText,
            isSample: true,
          });

    setDeconstructing(true);
    try {
      const result = await GeminiService.deconstructBrief({
        module: selectedModuleObj,
        studentName: profile.name,
        tpNumber: profile.tpNumber,
        fileName: sourcePdf.fileName,
        pageCount: sourcePdf.pageCount,
        wordCount: sourcePdf.wordCount,
        rawText: sourcePdf.rawText,
        isSample: isSampleSubmission,
      });

      let finalBreakdown = result;

      // Auto-publish first real AI-parsed brief + Viva questions to Firestore `global_module_briefs`
      if (
        !isSampleSubmission &&
        result.aiEngine !== 'local-deconstructor' &&
        result.checklist &&
        result.checklist.length > 0
      ) {
        const vivaRes = await VivaSimulatorService.generateVivaQuestionsDetailed(
          result,
          profile.name
        ).catch(() => ({
          questions: [],
          isAiGenerated: false,
          rateLimited: false,
        }));

        const validVivaQs = vivaRes.isAiGenerated ? vivaRes.questions : [];
        if (validVivaQs.length > 0) {
          finalBreakdown = {
            ...result,
            vivaQuestions: validVivaQs,
            briefOrigin: 'custom_pdf',
          };
          StorageService.saveBreakdown(finalBreakdown);
        }

        const pubRes = await CrowdBriefService.publishModuleBrief({
          breakdown: finalBreakdown,
          vivaQuestions: validVivaQs,
          uploaderTp: profile.tpNumber,
        });

        if (pubRes.published) {
          const upperCode = selectedModuleObj.code.trim().toUpperCase();
          setCrowdReadyModules((prev) =>
            prev.includes(upperCode) ? prev : [...prev, upperCode]
          );
          setBreakdowns(StorageService.getAllBreakdowns());
          setScreen('workspace');
          setToastMsg(
            `${selectedModuleObj.code} brief parsed & pre-loaded for ${profile.intake} intake!`
          );
          return;
        }
      }

      setBreakdowns(StorageService.getAllBreakdowns());
      // Opens the breakdown in 'workspace' (In Progress — NOT automatically Completed!)
      setScreen('workspace');
      setToastMsg(
        result.aiEngine === 'local-deconstructor'
          ? 'AI service is busy right now — created starter plan locally (try re-parsing in a minute).'
          : `${selectedModuleObj.code} brief analyzed. Mark as Complete once approved by your lecturer.`
      );
    } catch (err: any) {
      setToastMsg(`Error: ${err?.message || 'Unknown'}`);
    } finally {
      setDeconstructing(false);
    }
  };

  const filteredModules = modules.filter((m) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      m.code.toLowerCase().includes(q) ||
      m.name.toLowerCase().includes(q) ||
      m.lecturer.toLowerCase().includes(q)
    );
  });

  // In Progress assignments: ONLY those where the student uploaded a PDF brief and has NOT yet marked it Completed!
  const inProgressList = breakdowns.filter((b) => {
    if (b.isCompletedApproved) return false;
    // Hide empty shell breakdowns that have 0 checklist items and no uploaded brief
    if (!b.checklist || b.checklist.length === 0) return false;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      b.moduleCode.toLowerCase().includes(q) ||
      b.moduleName.toLowerCase().includes(q) ||
      b.lecturer.toLowerCase().includes(q)
    );
  });

  // Completed assignments: STRICTLY ONLY those approved by the lecturer!
  const completedApprovedList = breakdowns.filter((b) => {
    if (!b.isCompletedApproved) return false;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      b.moduleCode.toLowerCase().includes(q) ||
      b.moduleName.toLowerCase().includes(q)
    );
  });

  const activeNavTab: 'view_all' | 'dashboard' | 'settings' =
    screen === 'view_all'
      ? 'view_all'
      : screen === 'settings' || screen === 'report'
      ? 'settings'
      : 'dashboard';

  const avatarFallback = buildApSpaceStudentPhotoDataUrl(
    profile.tpNumber,
    profile.name
  );

  return (
    <IonApp>
      {showSplash && (
        <SplashScreen minDuration={420} onFinish={() => setShowSplash(false)} />
      )}
      <div className={`ap-stage ${prefs.darkMode ? 'theme-dark' : ''}`}>
        {showOnboarding && (
          <OnboardingView onComplete={() => setShowOnboarding(false)} />
        )}
        <div className="ap-sheet">
          {/* =========================================================
              TOP HEADER BAR (Shows "Settings" on Settings screen, "APExam" elsewhere)
              ========================================================= */}
          <header className="ap-header">
            {isLoggedIn && screen === 'settings' ? (
              <div
                style={{
                  fontSize: '1.22rem',
                  fontWeight: 800,
                  letterSpacing: '-0.02em',
                  color: 'var(--text-primary)',
                  userSelect: 'none',
                }}
              >
                Settings
              </div>
            ) : (
              <div
                className="ap-logo"
                onClick={() => {
                  if (isLoggedIn) setScreen('dashboard');
                  setSearchOpen(false);
                }}
              >
                <span className="ap-logo-blue">AP</span>
                <span className="ap-logo-black">Exam</span>
              </div>
            )}

            <button
              type="button"
              className="ap-icon-btn"
              onClick={() => {
                setSearchOpen((prev) => {
                  if (prev) {
                    setSearchQuery('');
                    setSettingsSearchQuery('');
                  }
                  return !prev;
                });
              }}
              aria-label="Search"
            >
              {searchOpen ? (
                <X size={21} />
              ) : (
                <Search size={22} strokeWidth={2.2} />
              )}
            </button>
          </header>

          {/* Search Bar */}
          {searchOpen && isLoggedIn && (
            <div
              style={{
                padding: '10px 22px 12px 22px',
                background: 'var(--bg-surface)',
                borderBottom: '1px solid var(--border-color)',
                flexShrink: 0,
              }}
            >
              <input
                type="text"
                autoFocus
                className="ap-input"
                value={screen === 'settings' ? settingsSearchQuery : searchQuery}
                onChange={(e) =>
                  screen === 'settings'
                    ? setSettingsSearchQuery(e.target.value)
                    : setSearchQuery(e.target.value)
                }
                placeholder={
                  screen === 'settings'
                    ? 'Search settings (e.g. Profile, Dark Mode, Intake, Moodle)...'
                    : 'Search module (e.g. CT108, Python, Database)...'
                }
              />
            </div>
          )}

          {/* Hidden File Input for Avatar Upload */}
          <input
            ref={avatarInputRef}
            type="file"
            accept="image/*"
            style={{ display: 'none' }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleAvatarUpload(f);
              if (avatarInputRef.current) avatarInputRef.current.value = '';
            }}
          />

          {/* =========================================================
              BODY LAYOUT: DESKTOP SIDEBAR (>= 900px) + MAIN AREA
              ========================================================= */}
          <div className="ap-body-layout">
            {isLoggedIn && (
              <aside className="ap-desktop-sidebar" aria-label="Desktop Navigation">
                {/* Student Compact Profile Card */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 11,
                    padding: '12px',
                    borderRadius: 14,
                    background: 'var(--bg-subtle)',
                    border: '1px solid var(--border-color)',
                  }}
                >
                  <div
                    onClick={() => avatarInputRef.current?.click()}
                    title="Tap to change photo"
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: '50%',
                      border: '2px solid var(--ap-blue)',
                      overflow: 'hidden',
                      cursor: 'pointer',
                      flexShrink: 0,
                    }}
                  >
                    <img
                      src={profile.avatarDataUrl || avatarFallback}
                      onError={(e) => {
                        (e.currentTarget as HTMLImageElement).src =
                          avatarFallback;
                      }}
                      alt={profile.name}
                      style={{
                        width: '100%',
                        height: '100%',
                        objectFit: 'cover',
                      }}
                    />
                  </div>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div
                      style={{
                        fontWeight: 800,
                        fontSize: '0.84rem',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {profile.name}
                    </div>
                    <div
                      style={{
                        fontSize: '0.72rem',
                        color: 'var(--text-secondary)',
                        fontWeight: 600,
                      }}
                    >
                      {profile.tpNumber} • {profile.intake} ({profile.grouping})
                    </div>
                  </div>
                </div>

                {/* Primary Navigation */}
                <div>
                  <div className="ap-sidebar-section-label">Workspace</div>
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 3,
                    }}
                  >
                    <button
                      type="button"
                      className={`ap-sidebar-nav-btn ${
                        screen === 'dashboard' ? 'active' : ''
                      }`}
                      onClick={() => setScreen('dashboard')}
                    >
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 9,
                        }}
                      >
                        <Home size={17} />
                        <span>Dashboard</span>
                      </span>
                    </button>

                    <button
                      type="button"
                      className={`ap-sidebar-nav-btn ${
                        screen === 'create_room' ? 'active' : ''
                      }`}
                      onClick={() => setScreen('create_room')}
                    >
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 9,
                        }}
                      >
                        <Plus size={17} />
                        <span>Create Team Room</span>
                      </span>
                    </button>

                    <button
                      type="button"
                      className={`ap-sidebar-nav-btn ${
                        screen === 'join_room' ? 'active' : ''
                      }`}
                      onClick={() => setScreen('join_room')}
                    >
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 9,
                        }}
                      >
                        <Users size={17} />
                        <span>Join Team Room</span>
                      </span>
                    </button>

                    <button
                      type="button"
                      className={`ap-sidebar-nav-btn ${
                        screen === 'view_all' ? 'active' : ''
                      }`}
                      onClick={() => setScreen('view_all')}
                    >
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 9,
                        }}
                      >
                        <CheckCircle2 size={17} />
                        <span>Completed</span>
                      </span>
                      <span className="ap-badge-blue">
                        {completedApprovedList.length}
                      </span>
                    </button>

                    <button
                      type="button"
                      className={`ap-sidebar-nav-btn ${
                        screen === 'settings' || screen === 'report' ? 'active' : ''
                      }`}
                      onClick={() => setScreen('settings')}
                    >
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 9,
                        }}
                      >
                        <Settings size={17} />
                        <span>Settings</span>
                      </span>
                    </button>
                  </div>
                </div>

                {/* In Progress Switcher in Sidebar (ONLY shows modules currently In Progress!) */}
                <div style={{ flex: 1 }}>
                  <div className="ap-sidebar-section-label">
                    In Progress ({inProgressList.length})
                  </div>
                  {inProgressList.length === 0 ? (
                    <div
                      style={{
                        padding: '8px 10px',
                        fontSize: '0.75rem',
                        color: 'var(--text-muted)',
                        lineHeight: 1.45,
                      }}
                    >
                      No active assignments yet. Tap + Brief on any Class Schedule subject to start.
                    </div>
                  ) : (
                    <div
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 3,
                      }}
                    >
                      {inProgressList.map((bd) => {
                        const prog = StorageService.getModuleProgress(
                          bd,
                          checkedMap
                        );
                        const isCurrent =
                          screen === 'workspace' &&
                          selectedModuleCode === bd.moduleCode;

                        return (
                          <button
                            key={bd.id}
                            type="button"
                            className={`ap-sidebar-nav-btn ${
                              isCurrent ? 'active' : ''
                            }`}
                            onClick={() => {
                              setSelectedModuleCode(bd.moduleCode);
                              setScreen('workspace');
                            }}
                          >
                            <div style={{ minWidth: 0, flex: 1 }}>
                              <div
                                style={{
                                  fontSize: '0.78rem',
                                  fontWeight: 700,
                                  whiteSpace: 'nowrap',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                }}
                              >
                                {bd.moduleCode}
                              </div>
                              <div
                                style={{
                                  fontSize: '0.69rem',
                                  color: 'var(--text-muted)',
                                  whiteSpace: 'nowrap',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                }}
                              >
                                {bd.moduleName}
                              </div>
                            </div>
                            <span
                              style={{
                                fontSize: '0.68rem',
                                fontWeight: 800,
                                color: 'var(--ap-blue)',
                              }}
                            >
                              {prog.percent}%
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </aside>
            )}

            <div className="ap-main-area">
              <main
                ref={contentScrollRef}
                className={`ap-content ${
                  isLoggedIn && screen === 'settings' ? 'ap-settings-content' : ''
                }`}
              >
                <div className="ap-desktop-container">
                  {!isLoggedIn ? (
                    /* -------------------------------------------------------
                       MINIMALIST MOBILE-FIRST STUDENT SETUP & SIGN-IN SCREEN
                       (Starts blank on fresh install! Synced with public APU Timetable API)
                       ------------------------------------------------------- */
                    <div
                      className="ap-fade ap-signin-card"
                      data-testid="signin-view"
                    >
                      <h1
                        className="ap-screen-title"
                        style={{ marginBottom: 4, fontSize: '1.32rem' }}
                      >
                        Select your intake
                      </h1>
                      <p
                        style={{
                          margin: '0 0 16px 0',
                          fontSize: '0.8rem',
                          color: 'var(--text-secondary)',
                          lineHeight: 1.4,
                        }}
                      >
                        Loads your live APU timetable &amp; deadlines automatically.
                      </p>

                      {new URLSearchParams(window.location.search).get('intake') && (
                        <div
                          style={{
                            padding: '12px 13px',
                            borderRadius: 14,
                            background: 'var(--ap-blue-soft)',
                            border: '1px solid var(--ap-blue-border)',
                            marginBottom: 14,
                          }}
                        >
                          <div
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 6,
                              color: 'var(--ap-blue)',
                              fontSize: '0.76rem',
                              fontWeight: 800,
                              marginBottom: 8,
                            }}
                          >
                            <Users size={13} />
                            <span>
                              Classmate Invite Prefilled: {loginIntake} • {loginGroup}
                            </span>
                          </div>
                          <button
                            type="button"
                            className="ap-btn-blue"
                            disabled={signingIn}
                            onClick={handleGuestPreviewSignIn}
                          >
                            <span>
                              {signingIn
                                ? 'Opening...'
                                : 'Browse Schedule as Guest'}
                            </span>
                          </button>
                        </div>
                      )}

                      <form onSubmit={handleMicrosoftSignIn}>
                        {(() => {
                          const allLoginIntakes = Array.from(
                            new Set([
                              ...POPULAR_APU_INTAKES,
                              ...availableIntakes,
                              ...(loginIntake && loginIntake !== '__custom__'
                                ? [loginIntake]
                                : []),
                            ])
                          ).filter((c) => Boolean(c) && c !== '__custom__');
                          const q = loginIntakeSearch.trim().toUpperCase();
                          const filteredLoginIntakes = q
                            ? allLoginIntakes.filter((c) =>
                                c.toUpperCase().includes(q)
                              )
                            : allLoginIntakes;

                          return (
                            <div className="ap-signin-group">
                              <div>
                                <div
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    marginBottom: 6,
                                  }}
                                >
                                  <span
                                    style={{
                                      fontSize: '0.76rem',
                                      fontWeight: 700,
                                      color: 'var(--text-primary)',
                                    }}
                                  >
                                    Intake Code
                                  </span>
                                  <span
                                    style={{
                                      fontSize: '0.7rem',
                                      color: q ? 'var(--ap-blue)' : 'var(--text-muted)',
                                      fontWeight: 700,
                                    }}
                                  >
                                    {filteredLoginIntakes.length} found
                                  </span>
                                </div>

                                <input
                                  type="text"
                                  className="ap-input"
                                  aria-label="Search intake code"
                                  style={{
                                    marginBottom: 8,
                                    background: 'var(--bg-surface)',
                                  }}
                                  value={loginIntakeSearch}
                                  onChange={(e) => {
                                    const raw = e.target.value;
                                    setLoginIntakeSearch(raw);
                                    const up = raw.trim().toUpperCase();
                                    if (!up) {
                                      setIsCustomLoginIntake(false);
                                      return;
                                    }
                                    const matches = allLoginIntakes.filter((c) =>
                                      c.toUpperCase().includes(up)
                                    );
                                    if (matches.length > 0) {
                                      if (!matches.includes(loginIntake)) {
                                        setLoginIntake(matches[0]);
                                      }
                                      setIsCustomLoginIntake(false);
                                    } else if (up.length >= 3) {
                                      setIsCustomLoginIntake(true);
                                      setLoginIntake(up);
                                    }
                                  }}
                                  placeholder="Search intake (e.g. 2609IT, CS)..."
                                />

                                <select
                                  required
                                  aria-label="Select Intake Code"
                                  className="ap-input"
                                  style={{
                                    fontWeight: 700,
                                    cursor: 'pointer',
                                    width: '100%',
                                    background: 'var(--bg-surface)',
                                  }}
                                  value={
                                    isCustomLoginIntake ? '__custom__' : loginIntake
                                  }
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    if (val === '__custom__') {
                                      setIsCustomLoginIntake(true);
                                    } else {
                                      setIsCustomLoginIntake(false);
                                      setLoginIntake(val);
                                    }
                                  }}
                                >
                                  {filteredLoginIntakes.map((code) => (
                                    <option key={code} value={code}>
                                      {code}
                                    </option>
                                  ))}
                                  <option value="__custom__">
                                    + Other intake...
                                  </option>
                                </select>

                                {isCustomLoginIntake && (
                                  <input
                                    type="text"
                                    className="ap-input"
                                    style={{
                                      marginTop: 8,
                                      background: 'var(--bg-surface)',
                                    }}
                                    placeholder="e.g. APU1F2505IT"
                                    value={
                                      loginIntake === '__custom__' ? '' : loginIntake
                                    }
                                    onChange={(e) =>
                                      setLoginIntake(e.target.value.toUpperCase())
                                    }
                                    required
                                  />
                                )}
                              </div>

                              <div className="ap-signin-divider" />

                              <div
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: 10,
                                }}
                              >
                                <span
                                  style={{
                                    fontSize: '0.78rem',
                                    fontWeight: 700,
                                    color: 'var(--text-primary)',
                                  }}
                                >
                                  Tutorial Group
                                </span>
                                <div
                                  style={{
                                    display: 'inline-flex',
                                    background: 'var(--bg-muted)',
                                    padding: 3,
                                    borderRadius: 11,
                                    gap: 2,
                                    height: 38,
                                    alignItems: 'center',
                                  }}
                                >
                                  {(['G1', 'G2'] as const).map((grp) => (
                                    <button
                                      key={grp}
                                      type="button"
                                      onClick={() => setLoginGroup(grp)}
                                      style={{
                                        border: 'none',
                                        borderRadius: 8,
                                        padding: '6px 18px',
                                        fontSize: '0.78rem',
                                        fontWeight: 800,
                                        cursor: 'pointer',
                                        background:
                                          loginGroup === grp
                                            ? 'var(--ap-blue)'
                                            : 'transparent',
                                        color:
                                          loginGroup === grp
                                            ? '#ffffff'
                                            : 'var(--text-secondary)',
                                      }}
                                    >
                                      {grp}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            </div>
                          );
                        })()}

                        {/* Collapsible Optional Profile Info (keeps mobile Setup effortless) */}
                        <button
                          type="button"
                          className="ap-signin-optional-btn"
                          aria-expanded={showOptionalSignIn}
                          onClick={() => setShowOptionalSignIn((prev) => !prev)}
                        >
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 8,
                              minWidth: 0,
                            }}
                          >
                            <User size={15} color="var(--ap-blue)" />
                            <span>Name, TP &amp; photo (Optional)</span>
                          </span>
                          <ChevronDown
                            size={16}
                            style={{
                              flexShrink: 0,
                              transform: showOptionalSignIn
                                ? 'rotate(180deg)'
                                : 'rotate(0deg)',
                              transition: 'transform 0.16s ease',
                            }}
                          />
                        </button>

                        {showOptionalSignIn && (
                          <div className="ap-signin-optional-box ap-fade">
                            <div
                              style={{
                                display: 'grid',
                                gridTemplateColumns:
                                  'repeat(auto-fit, minmax(140px, 1fr))',
                                gap: 8,
                              }}
                            >
                              <div>
                                <label
                                  style={{
                                    display: 'block',
                                    fontSize: '0.72rem',
                                    fontWeight: 700,
                                    color: 'var(--text-secondary)',
                                    marginBottom: 4,
                                  }}
                                >
                                  TP Number
                                </label>
                                <input
                                  type="text"
                                  className="ap-input"
                                  style={{ background: 'var(--bg-surface)' }}
                                  value={msEmail}
                                  onChange={(e) => setMsEmail(e.target.value)}
                                  placeholder="TP123456"
                                />
                              </div>

                              <div>
                                <label
                                  style={{
                                    display: 'block',
                                    fontSize: '0.72rem',
                                    fontWeight: 700,
                                    color: 'var(--text-secondary)',
                                    marginBottom: 4,
                                  }}
                                >
                                  Full Name
                                </label>
                                <input
                                  type="text"
                                  className="ap-input"
                                  style={{ background: 'var(--bg-surface)' }}
                                  value={loginName}
                                  onChange={(e) => setLoginName(e.target.value)}
                                  placeholder="APU Student"
                                />
                              </div>
                            </div>

                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 10,
                                paddingTop: 4,
                              }}
                            >
                              <div
                                onClick={() => avatarInputRef.current?.click()}
                                style={{
                                  width: 38,
                                  height: 38,
                                  borderRadius: '50%',
                                  border: '2px solid var(--ap-blue)',
                                  overflow: 'hidden',
                                  cursor: 'pointer',
                                  flexShrink: 0,
                                }}
                              >
                                <img
                                  src={
                                    loginCustomAvatar ||
                                    buildApSpaceStudentPhotoDataUrl(
                                      msEmail.replace(/\D/g, '')
                                        ? `TP${msEmail.replace(/\D/g, '')}`
                                        : 'TP',
                                      loginName || 'Student'
                                    )
                                  }
                                  alt="Student Avatar"
                                  style={{
                                    width: '100%',
                                    height: '100%',
                                    objectFit: 'cover',
                                  }}
                                />
                              </div>
                              <span
                                style={{
                                  flex: 1,
                                  fontSize: '0.74rem',
                                  color: 'var(--text-secondary)',
                                  fontWeight: 600,
                                }}
                              >
                                Profile Photo
                              </span>
                              <button
                                type="button"
                                className="ap-btn-outline ap-btn-inline"
                                style={{
                                  padding: '6px 10px',
                                  fontSize: '0.72rem',
                                }}
                                onClick={() => avatarInputRef.current?.click()}
                              >
                                <Camera size={13} color="var(--ap-blue)" />
                                <span>Choose</span>
                              </button>
                            </div>
                          </div>
                        )}

                        <button
                          type="submit"
                          className="ap-btn-blue"
                          disabled={signingIn}
                        >
                          <span>
                            {signingIn ? 'Loading modules...' : 'Continue to APExam'}
                          </span>
                        </button>
                      </form>
                    </div>
                  ) : (
              <>
                {/* -------------------------------------------------------
                    SCREEN 1: DASHBOARD (Exact match to Frame 1 + G1/G2)
                    ------------------------------------------------------- */}
                {screen === 'dashboard' && (
                  <div className="ap-fade">
                    <div className="ap-dashboard-hero">
                      {/* APSpace Student Profile Hero with parsed Student Photo */}
                      <div className="ap-profile-box">
                        <div
                          className="ap-avatar"
                          onClick={() => avatarInputRef.current?.click()}
                          title="Tap to change student photo"
                        >
                          <img
                            src={profile.avatarDataUrl || avatarFallback}
                            onError={(e) => {
                              (e.currentTarget as HTMLImageElement).src =
                                avatarFallback;
                            }}
                            alt={profile.name}
                          />
                        </div>

                        <div style={{ minWidth: 0, flex: 1 }}>
                          <h1 className="ap-profile-name">{profile.name}</h1>
                          <p className="ap-profile-meta">
                            {profile.tpNumber} | INTAKE: {profile.intake}
                          </p>
                        </div>
                      </div>

                      {/* Action Buttons: Completed and Team Room */}
                      <div
                        className="ap-dashboard-actions"
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 10,
                          marginBottom: 18,
                        }}
                      >
                        <button
                          type="button"
                          className="ap-btn-blue"
                          onClick={() => setScreen('view_all')}
                        >
                          <span>
                            Completed assignments (
                            {completedApprovedList.length})
                          </span>
                        </button>

                        <div
                          style={{
                            display: 'grid',
                            gridTemplateColumns: '1fr 1fr',
                            gap: 10,
                          }}
                        >
                          <button
                            type="button"
                            className="ap-btn-blue"
                            style={{
                              padding: '12px 10px',
                              fontSize: '0.82rem',
                              justifyContent: 'center',
                            }}
                            onClick={() => setScreen('create_room')}
                          >
                            <Plus size={16} />
                            <span>Create Room</span>
                          </button>

                          <button
                            type="button"
                            className="ap-btn-outline"
                            style={{
                              padding: '12px 10px',
                              fontSize: '0.82rem',
                              justifyContent: 'center',
                              fontWeight: 700,
                            }}
                            onClick={() => setScreen('join_room')}
                          >
                            <Users size={16} color="var(--ap-blue)" />
                            <span>Join Room</span>
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Active Team Rooms (if any exist) */}
                    {Object.keys(StorageService.getRoomsMap()).length > 0 && (
                      <div style={{ marginBottom: 20 }}>
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            marginBottom: 8,
                          }}
                        >
                          <span
                            style={{
                              fontSize: '0.78rem',
                              fontWeight: 800,
                              color: 'var(--text-muted)',
                            }}
                          >
                            Team Rooms (
                            {Object.keys(StorageService.getRoomsMap()).length})
                          </span>
                        </div>

                        <div
                          style={{
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 8,
                          }}
                        >
                          {Object.values(StorageService.getRoomsMap()).map(
                            (room) => (
                              <div
                                key={room.roomCode}
                                className="ap-card ap-card-clickable"
                                onClick={() => {
                                  setSelectedModuleCode(room.moduleCode);
                                  setActiveRoomCode(room.roomCode);
                                  setScreen('group_room');
                                }}
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  padding: '12px 14px',
                                  borderLeft: '4px solid var(--ap-blue)',
                                }}
                              >
                                <div>
                                  <div
                                    style={{
                                      display: 'flex',
                                      alignItems: 'center',
                                      gap: 6,
                                      marginBottom: 2,
                                    }}
                                  >
                                    <span className="ap-badge-blue">
                                      {room.roomCode}
                                    </span>
                                    <span
                                      style={{
                                        fontSize: '0.72rem',
                                        color: 'var(--text-secondary)',
                                      }}
                                    >
                                      {room.moduleCode}
                                    </span>
                                  </div>
                                  <div
                                    style={{
                                      fontWeight: 800,
                                      fontSize: '0.88rem',
                                    }}
                                  >
                                    {room.moduleName}
                                  </div>
                                  <div
                                    style={{
                                      fontSize: '0.72rem',
                                      color: 'var(--text-muted)',
                                      marginTop: 2,
                                    }}
                                  >
                                    {room.members?.length || 1} team members •
                                    Live sync active
                                  </div>
                                </div>

                                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                  <button
                                    type="button"
                                    title="Delete Team Room"
                                    aria-label="Delete Team Room"
                                    onClick={(e) => handleDeleteRoom(room.roomCode, e)}
                                    style={{
                                      background: 'transparent',
                                      border: 'none',
                                      color: '#dc2626',
                                      cursor: 'pointer',
                                      padding: '6px',
                                      borderRadius: '6px',
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      transition: 'background 0.15s ease',
                                    }}
                                    onMouseEnter={(e) => (e.currentTarget.style.background = 'rgba(220, 38, 38, 0.1)')}
                                    onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                                  >
                                    <Trash2 size={16} color="#dc2626" />
                                  </button>
                                  <ChevronRight size={18} color="var(--ap-blue)" />
                                </div>
                              </div>
                            )
                          )}
                        </div>
                      </div>
                    )}

                    {/* Live Timetable & Moodle Deadlines Hub (Daily Value) */}
                    {(() => {
                      const deadlineModules = [...modules].sort((a, b) => {
                        const aMs = a.deadlineIso
                          ? new Date(a.deadlineIso).getTime()
                          : Number.MAX_SAFE_INTEGER;
                        const bMs = b.deadlineIso
                          ? new Date(b.deadlineIso).getTime()
                          : Number.MAX_SAFE_INTEGER;
                        return aMs - bMs;
                      });
                      const matchedCount = deadlineModules.filter((m) =>
                        Boolean(m.deadlineIso)
                      ).length;
                      const unmatchedIcs = (icsSyncState?.events || []).filter(
                        (ev) => !ev.matchedModuleCode
                      );

                      const getToneColors = (
                        tone: 'none' | 'normal' | 'soon' | 'urgent' | 'overdue'
                      ) => {
                        if (tone === 'overdue' || tone === 'urgent') {
                          return {
                            bg: 'rgba(220, 38, 38, 0.12)',
                            color: '#dc2626',
                          };
                        }
                        if (tone === 'soon') {
                          return {
                            bg: 'rgba(217, 119, 6, 0.14)',
                            color: '#b45309',
                          };
                        }
                        if (tone === 'normal') {
                          return {
                            bg: 'rgba(0, 102, 235, 0.1)',
                            color: 'var(--ap-blue)',
                          };
                        }
                        return {
                          bg: 'var(--bg-subtle)',
                          color: 'var(--text-muted)',
                        };
                      };

                      return (
                        <div className="ap-card" style={{ marginBottom: 22 }}>
                          {/* Hub Segmented Switcher */}
                          <div
                            style={{
                              display: 'grid',
                              gridTemplateColumns: '1fr 1fr',
                              gap: 4,
                              padding: 4,
                              borderRadius: 11,
                              background: 'var(--bg-subtle)',
                              marginBottom: 14,
                            }}
                          >
                            <button
                              type="button"
                              onClick={() => setDashboardHubTab('schedule')}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                gap: 5,
                                padding: '8px 6px',
                                borderRadius: 8,
                                border: 'none',
                                cursor: 'pointer',
                                fontSize: '0.73rem',
                                fontWeight: 800,
                                whiteSpace: 'nowrap',
                                minWidth: 0,
                                background:
                                  dashboardHubTab === 'schedule'
                                    ? 'var(--bg-surface)'
                                    : 'transparent',
                                color:
                                  dashboardHubTab === 'schedule'
                                    ? 'var(--ap-blue)'
                                    : 'var(--text-secondary)',
                                boxShadow:
                                  dashboardHubTab === 'schedule'
                                    ? '0 1px 4px rgba(15, 23, 42, 0.08)'
                                    : 'none',
                              }}
                            >
                              <Calendar size={13} style={{ flexShrink: 0 }} />
                              <span>
                                Class Schedule ({timetableData.slots.length})
                              </span>
                            </button>

                            <button
                              type="button"
                              onClick={() => setDashboardHubTab('deadlines')}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                gap: 5,
                                padding: '8px 6px',
                                borderRadius: 8,
                                border: 'none',
                                cursor: 'pointer',
                                fontSize: '0.73rem',
                                fontWeight: 800,
                                whiteSpace: 'nowrap',
                                minWidth: 0,
                                background:
                                  dashboardHubTab === 'deadlines'
                                    ? 'var(--bg-surface)'
                                    : 'transparent',
                                color:
                                  dashboardHubTab === 'deadlines'
                                    ? 'var(--ap-blue)'
                                    : 'var(--text-secondary)',
                                boxShadow:
                                  dashboardHubTab === 'deadlines'
                                    ? '0 1px 4px rgba(15, 23, 42, 0.08)'
                                    : 'none',
                              }}
                            >
                              <Clock size={13} style={{ flexShrink: 0 }} />
                              <span>
                                Moodle Deadlines
                                {matchedCount > 0 ? ` (${matchedCount})` : ''}
                              </span>
                            </button>
                          </div>

                          {dashboardHubTab === 'schedule' ? (
                            <div>
                              <div
                                style={{
                                  display: 'flex',
                                  flexWrap: 'wrap',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: 8,
                                  marginBottom: 10,
                                }}
                              >
                                <div
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: 6,
                                    flexWrap: 'wrap',
                                  }}
                                >
                                  <span
                                    style={{
                                      fontSize: '0.74rem',
                                      fontWeight: 700,
                                      color: 'var(--text-secondary)',
                                    }}
                                  >
                                    {timetableData.weekLabel}
                                  </span>
                                  <span
                                    style={{
                                      fontSize: '0.66rem',
                                      fontWeight: 800,
                                      padding: '2px 7px',
                                      borderRadius: 999,
                                      background: timetableData.isLive
                                        ? 'rgba(22, 163, 74, 0.12)'
                                        : 'var(--bg-subtle)',
                                      color: timetableData.isLive
                                        ? '#16a34a'
                                        : 'var(--text-muted)',
                                    }}
                                  >
                                    {timetableData.isLive
                                      ? 'Live APU Feed'
                                      : 'Cached Snapshot'}
                                  </span>
                                </div>

                                <div
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: 6,
                                  }}
                                >
                                  {(['G1', 'G2'] as const).map((grp) => (
                                    <button
                                      key={grp}
                                      type="button"
                                      onClick={() => handleGroupChange(grp)}
                                      style={{
                                        padding: '4px 9px',
                                        borderRadius: 7,
                                        border:
                                          profile.grouping === grp
                                            ? '1px solid var(--ap-blue)'
                                            : '1px solid var(--border-color)',
                                        background:
                                          profile.grouping === grp
                                            ? 'var(--ap-blue-soft)'
                                            : 'transparent',
                                        color:
                                          profile.grouping === grp
                                            ? 'var(--ap-blue)'
                                            : 'var(--text-muted)',
                                        fontSize: '0.7rem',
                                        fontWeight: 800,
                                        cursor: 'pointer',
                                      }}
                                    >
                                      {grp}
                                    </button>
                                  ))}
                                  <button
                                    type="button"
                                    onClick={handleAutoDetectResync}
                                    disabled={
                                      loadingTimetable || syncingIntakeApi
                                    }
                                    title="Refresh APU timetable"
                                    aria-label="Refresh APU timetable"
                                    style={{
                                      padding: '4px 8px',
                                      borderRadius: 7,
                                      border: '1px solid var(--border-color)',
                                      background: 'transparent',
                                      color: 'var(--ap-blue)',
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: 4,
                                      fontSize: '0.7rem',
                                      fontWeight: 700,
                                      cursor: 'pointer',
                                    }}
                                  >
                                    <RefreshCw size={12} />
                                    <span>Refresh</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={handleCopyClassmateInviteLink}
                                    title="Copy intake invite link for class chat"
                                    aria-label="Invite classmates"
                                    style={{
                                      padding: '4px 8px',
                                      borderRadius: 7,
                                      border: '1px solid var(--ap-blue-border)',
                                      background: 'var(--ap-blue-soft)',
                                      color: 'var(--ap-blue)',
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: 4,
                                      fontSize: '0.7rem',
                                      fontWeight: 800,
                                      cursor: 'pointer',
                                    }}
                                  >
                                    <Share2 size={12} />
                                    <span>Invite</span>
                                  </button>
                                </div>
                              </div>

                              {loadingTimetable &&
                              timetableData.slots.length === 0 ? (
                                <div
                                  style={{
                                    fontSize: '0.78rem',
                                    color: 'var(--text-muted)',
                                    padding: '12px 0',
                                  }}
                                >
                                  Loading {profile.intake} class schedule...
                                </div>
                              ) : timetableData.slots.length === 0 ? (
                                <div
                                  style={{
                                    fontSize: '0.78rem',
                                    color: 'var(--text-secondary)',
                                    padding: '10px 12px',
                                    borderRadius: 10,
                                    background: 'var(--bg-subtle)',
                                    lineHeight: 1.45,
                                  }}
                                >
                                  No upcoming classes found for {profile.intake}{' '}
                                  ({profile.grouping}). Check your intake code
                                  or grouping in Settings.
                                </div>
                              ) : (
                                <div
                                  style={{
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: 8,
                                  }}
                                >
                                  {timetableData.slots.map((slot, sIdx) => {
                                    const slotMod = getModuleForSlot(slot);
                                    const codeUpper = slot.moduleCode
                                      .trim()
                                      .toUpperCase();
                                    const existingBd =
                                      breakdowns.find(
                                        (b) =>
                                          b.moduleCode.trim().toUpperCase() ===
                                            codeUpper &&
                                          b.intakeCode === profile.intake
                                      ) ||
                                      StorageService.getBreakdownForModule(
                                        profile.intake,
                                        slot.moduleCode
                                      );
                                    const isCrowdReady =
                                      crowdReadyModules.includes(codeUpper);
                                    const isUntouchedSample = Boolean(
                                      existingBd &&
                                        existingBd.briefOrigin === 'sample' &&
                                        StorageService.getModuleProgress(
                                          existingBd,
                                          checkedMap
                                        ).done === 0
                                    );
                                    const hasActiveBrief = Boolean(
                                      existingBd &&
                                        existingBd.checklist &&
                                        existingBd.checklist.length > 0 &&
                                        !(isUntouchedSample && isCrowdReady)
                                    );
                                    const prog =
                                      hasActiveBrief && existingBd
                                        ? StorageService.getModuleProgress(
                                            existingBd,
                                            checkedMap
                                          )
                                        : null;
                                    const isCheckingThis =
                                      checkingCrowdModuleCode === slot.moduleCode;

                                    return (
                                      <div
                                        key={`${slot.dateIso || slot.day}-${slot.timeFrom}-${slot.moduleCode}-${sIdx}`}
                                        onClick={() =>
                                          handleSelectModuleOnHelp(slotMod)
                                        }
                                        style={{
                                          padding: '10px 12px',
                                          borderRadius: 10,
                                          background: 'var(--bg-subtle)',
                                          border: '1px solid var(--border-color)',
                                          cursor: checkingCrowdModuleCode
                                            ? 'wait'
                                            : 'pointer',
                                        }}
                                      >
                                        <div
                                          style={{
                                            display: 'flex',
                                            flexWrap: 'wrap',
                                            alignItems: 'center',
                                            justifyContent: 'space-between',
                                            gap: 6,
                                            marginBottom: 4,
                                          }}
                                        >
                                          <span
                                            style={{
                                              fontSize: '0.71rem',
                                              fontWeight: 800,
                                              color: 'var(--ap-blue)',
                                            }}
                                          >
                                            {slot.day}
                                            {slot.dateLabel
                                              ? ` • ${slot.dateLabel}`
                                              : ''}{' '}
                                            | {slot.timeFrom} - {slot.timeTo}
                                          </span>
                                          <span
                                            style={{
                                              fontSize: '0.66rem',
                                              fontWeight: 800,
                                              padding: '2px 7px',
                                              borderRadius: 999,
                                              background: 'var(--bg-surface)',
                                              border:
                                                '1px solid var(--border-color)',
                                              color: 'var(--text-secondary)',
                                            }}
                                          >
                                            {slot.moduleCode} • {slot.classType}
                                          </span>
                                        </div>

                                        <div
                                          style={{
                                            fontWeight: 800,
                                            fontSize: '0.84rem',
                                            marginBottom: 4,
                                          }}
                                        >
                                          {slot.moduleName}
                                        </div>

                                        <div
                                          style={{
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'space-between',
                                            gap: 8,
                                          }}
                                        >
                                          <div
                                            style={{
                                              display: 'flex',
                                              flexWrap: 'wrap',
                                              alignItems: 'center',
                                              gap: '4px 10px',
                                              fontSize: '0.72rem',
                                              color: 'var(--text-secondary)',
                                              minWidth: 0,
                                              flex: 1,
                                            }}
                                          >
                                            <span
                                              style={{
                                                display: 'inline-flex',
                                                alignItems: 'center',
                                                gap: 4,
                                              }}
                                            >
                                              <MapPin
                                                size={12}
                                                color="var(--ap-blue)"
                                              />
                                              <span>{slot.room}</span>
                                            </span>
                                            <span>{slot.lecturer}</span>
                                          </div>

                                          {isCheckingThis ? (
                                            <span className="ap-schedule-chip ap-schedule-chip-muted">
                                              Loading...
                                            </span>
                                          ) : prog &&
                                            existingBd?.isCompletedApproved ? (
                                            <span className="ap-schedule-chip ap-schedule-chip-ready">
                                              <CheckCircle2 size={11} />
                                              <span>Done</span>
                                            </span>
                                          ) : prog ? (
                                            <span className="ap-schedule-chip">
                                              <span>
                                                {prog.done}/{prog.total} tasks
                                              </span>
                                            </span>
                                          ) : isCrowdReady ? (
                                            <span className="ap-schedule-chip ap-schedule-chip-ready">
                                              <CheckCircle2 size={11} />
                                              <span>Get Brief</span>
                                            </span>
                                          ) : (
                                            <button
                                              type="button"
                                              className="ap-schedule-chip"
                                              aria-label={`Add assignment brief for ${slot.moduleCode}`}
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                openBriefUploaderForModule(
                                                  slotMod
                                                );
                                              }}
                                            >
                                              <FileUp size={11} />
                                              <span>+ Brief</span>
                                            </button>
                                          )}
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          ) : (
                            <div>
                              <div
                                style={{
                                  display: 'flex',
                                  flexWrap: 'wrap',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: 8,
                                  marginBottom: 10,
                                }}
                              >
                                <div
                                  style={{
                                    fontSize: '0.73rem',
                                    color: 'var(--text-secondary)',
                                    fontWeight: 600,
                                  }}
                                >
                                  {icsSyncState
                                    ? `Synced: ${icsSyncState.sourceLabel} (${icsSyncState.events.length} events)`
                                    : matchedCount > 0
                                    ? `${matchedCount} intake or manual due date(s) active — import .ics to personalize.`
                                    : 'Zero fake dates — syncs from classmates or your Moodle .ics.'}
                                </div>

                                <div
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    flexWrap: 'wrap',
                                    gap: 6,
                                  }}
                                >
                                  {savedFeedCfg && (
                                    <button
                                      type="button"
                                      className="ap-btn-outline ap-btn-inline"
                                      disabled={syncingIcs}
                                      onClick={handleForceRefreshSavedFeed}
                                      title="Refresh saved Moodle calendar link"
                                      style={{
                                        padding: '6px 9px',
                                        fontSize: '0.72rem',
                                        fontWeight: 700,
                                      }}
                                    >
                                      <RefreshCw size={12} color="var(--ap-blue)" />
                                      <span>Refresh Feed</span>
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    className="ap-btn-blue ap-btn-inline"
                                    style={{
                                      padding: '6px 11px',
                                      fontSize: '0.73rem',
                                      fontWeight: 700,
                                    }}
                                    onClick={() => setShowIcsModal(true)}
                                  >
                                    <Calendar size={13} />
                                    <span>Sync Moodle .ics</span>
                                  </button>
                                </div>
                              </div>

                              {showSharePromptAfterSync && (
                                <div
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    flexWrap: 'wrap',
                                    gap: 8,
                                    padding: '9px 12px',
                                    borderRadius: 11,
                                    background: 'rgba(22, 163, 74, 0.1)',
                                    border:
                                      '1px solid rgba(22, 163, 74, 0.28)',
                                    marginBottom: 10,
                                  }}
                                >
                                  <span
                                    style={{
                                      fontSize: '0.74rem',
                                      fontWeight: 700,
                                      color: '#15803d',
                                      flex: 1,
                                      minWidth: 165,
                                    }}
                                  >
                                    Synced for {profile.intake}! Share your
                                    class link so classmates get these dates in
                                    1 tap:
                                  </span>
                                  <div
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: 6,
                                    }}
                                  >
                                    <button
                                      type="button"
                                      className="ap-btn-blue ap-btn-inline"
                                      style={{
                                        padding: '6px 10px',
                                        fontSize: '0.72rem',
                                      }}
                                      onClick={() => {
                                        handleCopyClassmateInviteLink();
                                        setShowSharePromptAfterSync(false);
                                      }}
                                    >
                                      <Share2 size={12} />
                                      <span>Copy Class Chat Link</span>
                                    </button>
                                    <button
                                      type="button"
                                      aria-label="Dismiss share prompt"
                                      onClick={() =>
                                        setShowSharePromptAfterSync(false)
                                      }
                                      style={{
                                        background: 'transparent',
                                        border: 'none',
                                        color: '#15803d',
                                        padding: 4,
                                        cursor: 'pointer',
                                        display: 'inline-flex',
                                      }}
                                    >
                                      <X size={14} />
                                    </button>
                                  </div>
                                </div>
                              )}

                              {!icsSyncState && matchedCount === 0 && (
                                <div
                                  style={{
                                    padding: '11px 12px',
                                    borderRadius: 11,
                                    background: 'var(--ap-blue-soft)',
                                    border: '1px solid var(--ap-blue-border)',
                                    marginBottom: 10,
                                  }}
                                >
                                  <div
                                    style={{
                                      fontWeight: 800,
                                      fontSize: '0.78rem',
                                      color: 'var(--ap-blue)',
                                      marginBottom: 4,
                                    }}
                                  >
                                    No coursework deadlines shared for {profile.intake} yet
                                  </div>
                                    <div
                                      style={{
                                        fontSize: '0.72rem',
                                        color: 'var(--text-primary)',
                                        lineHeight: 1.42,
                                        marginBottom: 8,
                                      }}
                                    >
                                      Copy your <strong>Moodle Timeline (lms2.apiit.edu.my)</strong> for all 2027 due dates (takes 10s), or export your 60-day <code>.ics</code> file.
                                    </div>
                                      <div
                                        style={{
                                          display: 'flex',
                                          flexWrap: 'wrap',
                                          gap: 8,
                                        }}
                                      >
                                        <button
                                          type="button"
                                          className="ap-btn-blue ap-btn-inline"
                                          style={{
                                            padding: '6px 11px',
                                            fontSize: '0.72rem',
                                          }}
                                          onClick={() =>
                                            window.open(
                                              'https://lms2.apiit.edu.my/my/',
                                              '_blank',
                                              'noopener,noreferrer'
                                            )
                                          }
                                        >
                                          <ExternalLink size={12} />
                                          <span>Open Moodle Timeline</span>
                                        </button>
                                        <button
                                          type="button"
                                          className="ap-btn-outline ap-btn-inline"
                                          style={{
                                            padding: '6px 11px',
                                            fontSize: '0.72rem',
                                          }}
                                          onClick={() =>
                                            window.open(
                                              'https://lms2.apiit.edu.my/calendar/export.php',
                                              '_blank',
                                              'noopener,noreferrer'
                                            )
                                          }
                                        >
                                          <ExternalLink size={12} />
                                          <span>Open Moodle Export</span>
                                        </button>
                                        <button
                                          type="button"
                                          className="ap-btn-outline ap-btn-inline"
                                          style={{
                                            padding: '6px 11px',
                                            fontSize: '0.72rem',
                                          }}
                                          onClick={() => setShowIcsModal(true)}
                                        >
                                          <span>Paste Timeline / .ics</span>
                                        </button>
                                      </div>
                                </div>
                              )}

                              <div
                                style={{
                                  display: 'flex',
                                  flexDirection: 'column',
                                  gap: 8,
                                }}
                              >
                                {deadlineModules.map((mod) => {
                                  const cd = getDeadlineCountdown(
                                    mod.deadlineIso
                                  );
                                  const toneStyle = getToneColors(cd.tone);
                                  const dlSource = mod.deadlineIso
                                    ? MoodleCalendarService.getDeadlineSourceForModule(
                                        mod.code
                                      )
                                    : null;
                                  const isTimelineSource = Boolean(
                                    icsSyncState?.sourceLabel
                                      ?.toLowerCase()
                                      .includes('timeline')
                                  );
                                  const sourceTagLabel =
                                    dlSource === 'crowd_sync'
                                      ? 'Shared by Intake'
                                      : dlSource === 'cohort_sync'
                                      ? 'Sibling Intake'
                                      : dlSource === 'moodle_ics'
                                      ? isTimelineSource
                                        ? 'Moodle Timeline'
                                        : 'My .ics'
                                      : dlSource === 'brief_pdf'
                                      ? 'From Brief'
                                      : dlSource === 'manual'
                                      ? 'Manual'
                                      : '';
                                  const codeUpper = mod.code
                                    .trim()
                                    .toUpperCase();
                                  const existingBd =
                                    breakdowns.find(
                                      (b) =>
                                        b.moduleCode.trim().toUpperCase() ===
                                          codeUpper &&
                                        b.intakeCode === profile.intake
                                    ) ||
                                    StorageService.getBreakdownForModule(
                                      profile.intake,
                                      mod.code
                                    );
                                  const isCrowdReady =
                                    crowdReadyModules.includes(codeUpper);
                                  const isUntouchedSample = Boolean(
                                    existingBd &&
                                      existingBd.briefOrigin === 'sample' &&
                                      StorageService.getModuleProgress(
                                        existingBd,
                                        checkedMap
                                      ).done === 0
                                  );
                                  const hasActiveBrief = Boolean(
                                    existingBd &&
                                      existingBd.checklist &&
                                      existingBd.checklist.length > 0 &&
                                      !(isUntouchedSample && isCrowdReady)
                                  );
                                  const prog =
                                    hasActiveBrief && existingBd
                                      ? StorageService.getModuleProgress(
                                          existingBd,
                                          checkedMap
                                        )
                                      : null;
                                  return (
                                    <div
                                      key={mod.code}
                                      onClick={() => {
                                        setSelectedModuleCode(mod.code);
                                        setScreen('workspace');
                                      }}
                                      style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'space-between',
                                        gap: 10,
                                        padding: '10px 12px',
                                        borderRadius: 10,
                                        background: 'var(--bg-subtle)',
                                        border: '1px solid var(--border-color)',
                                        cursor: 'pointer',
                                      }}
                                    >
                                      <div style={{ minWidth: 0, flex: 1 }}>
                                        <div
                                          style={{
                                            fontWeight: 800,
                                            fontSize: '0.83rem',
                                          }}
                                        >
                                          {mod.code} • {mod.name}
                                        </div>
                                        <div
                                          style={{
                                            fontSize: '0.72rem',
                                            color: 'var(--text-secondary)',
                                            marginTop: 2,
                                            display: 'flex',
                                            flexWrap: 'wrap',
                                            alignItems: 'center',
                                            gap: 6,
                                          }}
                                        >
                                          <span>
                                            {mod.deadlineIso
                                              ? `Due: ${mod.deadlineText} MYT`
                                              : `Not set yet • ${mod.scheduleSummary}`}
                                          </span>
                                          {sourceTagLabel && (
                                            <span
                                              style={{
                                                padding: '1px 6px',
                                                borderRadius: 999,
                                                fontSize: '0.64rem',
                                                fontWeight: 800,
                                                background:
                                                  dlSource === 'crowd_sync'
                                                    ? 'var(--ap-blue-soft)'
                                                    : 'var(--bg-surface)',
                                                border:
                                                  '1px solid var(--border-color)',
                                                color:
                                                  dlSource === 'crowd_sync'
                                                    ? 'var(--ap-blue)'
                                                    : 'var(--text-muted)',
                                              }}
                                            >
                                              {sourceTagLabel}
                                            </span>
                                          )}
                                          {mod.deadlineIso &&
                                            mod.deadlineKind === 'quiz' && (
                                              <span
                                                style={{
                                                  padding: '1px 6px',
                                                  borderRadius: 999,
                                                  fontSize: '0.64rem',
                                                  fontWeight: 800,
                                                  background:
                                                    'rgba(217, 119, 6, 0.12)',
                                                  color: '#b45309',
                                                }}
                                              >
                                                Quiz / Test
                                              </span>
                                            )}
                                        </div>
                                        {mod.deadlineIso && mod.deadlineSummary && (
                                          <div
                                            title={mod.deadlineSummary}
                                            style={{
                                              fontSize: '0.69rem',
                                              color: 'var(--text-muted)',
                                              marginTop: 2,
                                              whiteSpace: 'nowrap',
                                              overflow: 'hidden',
                                              textOverflow: 'ellipsis',
                                              maxWidth: '100%',
                                            }}
                                          >
                                            {mod.deadlineSummary}
                                          </div>
                                        )}
                                      </div>

                                      <div
                                        style={{
                                          display: 'flex',
                                          flexDirection: 'column',
                                          alignItems: 'flex-end',
                                          gap: 5,
                                          flexShrink: 0,
                                        }}
                                      >
                                        <div
                                          style={{
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: 5,
                                          }}
                                        >
                                          <span
                                            style={{
                                              padding: '3px 8px',
                                              borderRadius: 999,
                                              fontSize: '0.69rem',
                                              fontWeight: 800,
                                              background: toneStyle.bg,
                                              color: toneStyle.color,
                                            }}
                                          >
                                            {mod.deadlineIso
                                              ? cd.label
                                              : 'Set date'}
                                          </span>
                                          <Edit3
                                            size={13}
                                            color="var(--text-muted)"
                                          />
                                        </div>

                                        {prog ? (
                                          <span className="ap-schedule-chip">
                                            {prog.done}/{prog.total} tasks
                                          </span>
                                        ) : isCrowdReady ? (
                                          <button
                                            type="button"
                                            className="ap-schedule-chip ap-schedule-chip-ready"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              handleSelectModuleOnHelp(mod);
                                            }}
                                          >
                                            <CheckCircle2 size={11} />
                                            <span>Get Brief</span>
                                          </button>
                                        ) : (
                                          <button
                                            type="button"
                                            className="ap-schedule-chip"
                                            aria-label={`Add assignment brief for ${mod.code}`}
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              openBriefUploaderForModule(mod);
                                            }}
                                          >
                                            <FileUp size={11} />
                                            <span>+ Brief</span>
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>

                              {unmatchedIcs.length > 0 && (
                                <div
                                  style={{
                                    marginTop: 12,
                                    padding: '10px 12px',
                                    borderRadius: 10,
                                    background: 'var(--bg-subtle)',
                                  }}
                                >
                                  <div
                                    style={{
                                      fontSize: '0.72rem',
                                      fontWeight: 800,
                                      color: 'var(--text-secondary)',
                                      marginBottom: 6,
                                    }}
                                  >
                                    Other Moodle Calendar Events (
                                    {unmatchedIcs.length})
                                  </div>
                                  {unmatchedIcs.slice(0, 6).map((ev) => (
                                    <div
                                      key={ev.uid}
                                      style={{
                                        fontSize: '0.72rem',
                                        color: 'var(--text-secondary)',
                                        padding: '4px 0',
                                        borderTop:
                                          '1px solid var(--border-color)',
                                      }}
                                    >
                                      <strong>{ev.summary}</strong> —{' '}
                                      {ev.displayDate}
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    {/* Dashboard strictly displays ONLY In Progress assignments! */}
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        marginBottom: 12,
                      }}
                    >
                      <span
                        style={{
                          fontSize: '0.78rem',
                          fontWeight: 800,
                          color: 'var(--text-muted)',
                        }}
                      >
                        In Progress ({inProgressList.length})
                      </span>
                    </div>

                    {inProgressList.length === 0 ? (
                      <div
                        className="ap-card"
                        style={{
                          textAlign: 'center',
                          padding: '26px 18px',
                        }}
                      >
                        <FileText
                          size={32}
                          color="var(--text-muted)"
                          style={{ margin: '0 auto 10px' }}
                        />
                        <div
                          style={{
                            fontWeight: 800,
                            fontSize: '0.92rem',
                            marginBottom: 5,
                          }}
                        >
                          No assignments in progress yet
                        </div>
                        <p
                          style={{
                            margin: 0,
                            fontSize: '0.78rem',
                            color: 'var(--text-secondary)',
                            lineHeight: 1.48,
                          }}
                        >
                          Tap <strong>+ Brief</strong> on any subject in Class
                          Schedule or Moodle Deadlines above to upload a brief or
                          paste instructions.
                        </p>
                      </div>
                    ) : (
                      <div className="ap-modules-grid">
                        {inProgressList.map((bd) => {
                          const prog = StorageService.getModuleProgress(
                            bd,
                            checkedMap
                          );

                          return (
                            <div
                              key={bd.id}
                              className="ap-card ap-card-clickable"
                              onClick={() => {
                                setSelectedModuleCode(bd.moduleCode);
                                setScreen('workspace');
                              }}
                            >
                              <div
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: 6,
                                  marginBottom: 5,
                                }}
                              >
                                <span className="ap-badge-blue">
                                  {bd.moduleCode} • {profile.grouping}
                                </span>

                                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                  <span
                                    style={{
                                      fontSize: '0.73rem',
                                      fontWeight: 700,
                                      color: 'var(--ap-blue)',
                                    }}
                                  >
                                    In Progress ({prog.done}/{prog.total})
                                  </span>

                                  <button
                                    type="button"
                                    title="Delete assignment"
                                    aria-label="Delete assignment"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      if (
                                        window.confirm(
                                          `Delete assignment breakdown for ${bd.moduleCode}?`
                                        )
                                      ) {
                                        StorageService.deleteBreakdown(bd.id);
                                        setBreakdowns(StorageService.getAllBreakdowns());
                                        setRoomsVersion((v) => v + 1);
                                        setToastMsg(
                                          `Assignment ${bd.moduleCode} deleted`
                                        );
                                      }
                                    }}
                                    style={{
                                      background: 'transparent',
                                      border: 'none',
                                      color: '#dc2626',
                                      cursor: 'pointer',
                                      padding: '3px 6px',
                                      borderRadius: '5px',
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                    }}
                                  >
                                    <Trash2 size={14} color="#dc2626" />
                                  </button>
                                </div>
                              </div>

                              <div
                                style={{
                                  fontWeight: 800,
                                  fontSize: '0.92rem',
                                  marginBottom: 3,
                                }}
                              >
                                {bd.moduleName}
                              </div>

                              <div
                                style={{
                                  fontSize: '0.75rem',
                                  color: 'var(--text-secondary)',
                                  marginBottom: 8,
                                }}
                              >
                                {bd.room} •{' '}
                                {bd.constraints?.deadlineIso
                                  ? `Due: ${bd.constraints.deadline.split(',')[0]} (${getDeadlineCountdown(bd.constraints.deadlineIso).label})`
                                  : 'No deadline set'}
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
                                    width: `${prog.percent}%`,
                                    height: '100%',
                                    background: 'var(--ap-blue)',
                                  }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* -------------------------------------------------------
                    SCREEN 2: COMPLETED ASSIGNMENTS
                    (Empty by default! Only shows assignments approved by lecturer)
                    ------------------------------------------------------- */}
                {screen === 'view_all' && (
                  <div className="ap-fade">
                    <h1 className="ap-screen-title">Completed assignments</h1>

                    {completedApprovedList.length === 0 ? (
                      <div
                        className="ap-card"
                        style={{
                          textAlign: 'center',
                          padding: '28px 18px',
                        }}
                      >
                        <CheckCircle2
                          size={34}
                          color="var(--text-muted)"
                          style={{ margin: '0 auto 10px' }}
                        />
                        <div
                          style={{
                            fontWeight: 800,
                            fontSize: '0.94rem',
                            marginBottom: 6,
                          }}
                        >
                          No completed assignments yet
                        </div>
                        <p
                          style={{
                            margin: '0 0 16px 0',
                            fontSize: '0.79rem',
                            color: 'var(--text-secondary)',
                            lineHeight: 1.5,
                          }}
                        >
                          Uploading a PDF brief opens your working action plan.
                          An assignment moves here once your lecturer approves
                          your submission without any Resit or Redo required.
                        </p>
                        <button
                          type="button"
                          className="ap-btn-blue"
                          onClick={() => setScreen('dashboard')}
                        >
                          <span>Go to Active Modules</span>
                        </button>
                      </div>
                    ) : (
                      <div className="ap-modules-grid">
                        {completedApprovedList.map((bd) => (
                          <div
                            key={bd.id}
                            className="ap-card ap-card-clickable"
                            onClick={() => {
                              setSelectedModuleCode(bd.moduleCode);
                              setScreen('workspace');
                            }}
                          >
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                marginBottom: 6,
                              }}
                            >
                              <span className="ap-badge-blue">
                                {bd.moduleCode}
                              </span>
                              <span
                                style={{
                                  background: 'rgba(22, 163, 74, 0.12)',
                                  color: '#16a34a',
                                  padding: '2px 8px',
                                  borderRadius: 999,
                                  fontSize: '0.7rem',
                                  fontWeight: 800,
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 4,
                                }}
                              >
                                <CheckCircle2 size={12} color="#16a34a" />
                                <span>Lecturer Approved</span>
                              </span>
                            </div>

                            <div
                              style={{
                                fontWeight: 800,
                                fontSize: '0.94rem',
                                marginBottom: 4,
                              }}
                            >
                              {bd.moduleName}
                            </div>

                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                fontSize: '0.76rem',
                                color: 'var(--text-secondary)',
                              }}
                            >
                              <span>Lecturer: {bd.lecturer}</span>
                              <ChevronRight size={16} color="var(--ap-blue)" />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* -------------------------------------------------------
                    SCREEN 3: MINIMALIST GROUPED SETTINGS (General / Miscellaneous)
                    ------------------------------------------------------- */}
                {screen === 'settings' && (() => {
                  const sq = settingsSearchQuery.trim().toLowerCase();
                  const matchesSetting = (keywords: string) =>
                    !sq || keywords.toLowerCase().includes(sq);

                  const showProfileRow = matchesSetting(
                    `profile name tp number photo avatar programme ${profile.name} ${profile.tpNumber} ${profile.email} ${profile.programme}`
                  );
                  const showIntakeRow = matchesSetting(
                    `intake code group tutorial timetable sync g1 g2 ${profile.intake} ${profile.grouping}`
                  );
                  const showMoodleRow = matchesSetting(
                    'moodle calendar ics sync deadlines import timeline'
                  );
                  const showDarkRow = matchesSetting(
                    'dark mode theme appearance light'
                  );
                  const showClearRow = matchesSetting(
                    'assignment data clear reset delete briefs checklists'
                  );
                  const showGeneralCard =
                    showProfileRow ||
                    showIntakeRow ||
                    showMoodleRow ||
                    showDarkRow ||
                    showClearRow;

                  const showAlertsRow = matchesSetting(
                    'deadline viva alerts notifications permission auto-schedule reminders'
                  );
                  const showInviteRow = matchesSetting(
                    `classmate invite link share copy pre-fills ${profile.intake}`
                  );
                  const showReportRow = matchesSetting(
                    'report feedback support bug idea'
                  );
                  const showSignOutRow = matchesSetting(
                    `sign out logout account session ${profile.email}`
                  );
                  const showMiscCard =
                    showAlertsRow ||
                    showInviteRow ||
                    showReportRow ||
                    showSignOutRow;

                  const allSettingsIntakes = Array.from(
                    new Set([
                      profile.intake,
                      ...POPULAR_APU_INTAKES,
                      ...availableIntakes,
                    ])
                  ).filter((c) => Boolean(c) && c !== '__custom__');
                  const iq = settingsIntakeSearch.trim().toUpperCase();
                  const filteredSettingsIntakes = iq
                    ? allSettingsIntakes.filter(
                        (c) =>
                          c === profile.intake ||
                          c.toUpperCase().includes(iq)
                      )
                    : allSettingsIntakes;

                  return (
                    <div className="ap-fade" data-testid="settings-view">
                      {!showGeneralCard && !showMiscCard && (
                        <div
                          className="ap-settings-card"
                          style={{ textAlign: 'center', padding: '28px 18px' }}
                        >
                          <div
                            style={{
                              fontWeight: 700,
                              fontSize: '0.9rem',
                              marginBottom: 4,
                            }}
                          >
                            No matching settings
                          </div>
                          <div
                            style={{
                              fontSize: '0.76rem',
                              color: 'var(--text-muted)',
                            }}
                          >
                            Try searching for Profile, Intake, Moodle, Dark Mode, or Alerts.
                          </div>
                        </div>
                      )}

                      {/* 1. GENERAL GROUP */}
                      {showGeneralCard && (
                        <section
                          className="ap-settings-card"
                          aria-label="General Settings"
                        >
                          <h2 className="ap-settings-section-title">General</h2>

                          <div className="ap-settings-stack">
                            {/* Row 1: Student Profile + Blue Pill CTA */}
                            {showProfileRow && (
                              <div className="ap-settings-row">
                                <div className="ap-settings-row-head">
                                  <div
                                    style={{
                                      display: 'flex',
                                      alignItems: 'center',
                                      gap: 11,
                                      minWidth: 0,
                                      flex: 1,
                                    }}
                                  >
                                    <button
                                      type="button"
                                      onClick={() => avatarInputRef.current?.click()}
                                      title="Tap to change profile photo"
                                      aria-label="Change Profile Photo"
                                      style={{
                                        width: 38,
                                        height: 38,
                                        borderRadius: '50%',
                                        padding: 0,
                                        border: '1.5px solid var(--ap-blue-border)',
                                        background: '#d4d4d8',
                                        overflow: 'hidden',
                                        cursor: 'pointer',
                                        flexShrink: 0,
                                      }}
                                    >
                                      <img
                                        src={profile.avatarDataUrl || avatarFallback}
                                        onError={(e) => {
                                          (e.currentTarget as HTMLImageElement).src =
                                            avatarFallback;
                                        }}
                                        alt={profile.name}
                                        style={{
                                          width: '100%',
                                          height: '100%',
                                          objectFit: 'cover',
                                          display: 'block',
                                        }}
                                      />
                                    </button>
                                    <div className="ap-settings-row-meta">
                                      <div className="ap-settings-row-title">
                                        {profile.name}
                                      </div>
                                      <div className="ap-settings-row-sub">
                                        {profile.tpNumber} • {profile.intake}
                                      </div>
                                    </div>
                                  </div>

                                  <button
                                    type="button"
                                    className="ap-settings-pill ap-settings-pill-blue"
                                    aria-label="Edit Name / TP"
                                    aria-expanded={editingProfile}
                                    onClick={() => {
                                      setProfileNameDraft(profile.name);
                                      setProfileTpDraft(profile.tpNumber);
                                      setEditingProfile((prev) => !prev);
                                    }}
                                  >
                                    {editingProfile ? (
                                      <span>Done</span>
                                    ) : (
                                      <>
                                        <Edit3 size={12} />
                                        <span>Edit</span>
                                      </>
                                    )}
                                  </button>
                                </div>

                                {editingProfile && (
                                  <div
                                    style={{
                                      paddingTop: 10,
                                      borderTop: '1px solid var(--border-color)',
                                      display: 'flex',
                                      flexDirection: 'column',
                                      gap: 10,
                                    }}
                                  >
                                    <div
                                      style={{
                                        display: 'grid',
                                        gridTemplateColumns:
                                          'minmax(0, 1fr) 110px',
                                        gap: 8,
                                      }}
                                    >
                                      <div>
                                        <label
                                          style={{
                                            display: 'block',
                                            fontSize: '0.7rem',
                                            fontWeight: 700,
                                            color: 'var(--text-muted)',
                                            marginBottom: 3,
                                          }}
                                        >
                                          Student Full Name
                                        </label>
                                        <input
                                          type="text"
                                          className="ap-input"
                                          aria-label="Edit student full name"
                                          value={profileNameDraft}
                                          onChange={(e) =>
                                            setProfileNameDraft(e.target.value)
                                          }
                                          placeholder="Full Name"
                                        />
                                      </div>
                                      <div>
                                        <label
                                          style={{
                                            display: 'block',
                                            fontSize: '0.7rem',
                                            fontWeight: 700,
                                            color: 'var(--text-muted)',
                                            marginBottom: 3,
                                          }}
                                        >
                                          TP Number
                                        </label>
                                        <input
                                          type="text"
                                          className="ap-input"
                                          aria-label="Edit TP number"
                                          value={profileTpDraft}
                                          onChange={(e) =>
                                            setProfileTpDraft(
                                              e.target.value.toUpperCase()
                                            )
                                          }
                                          placeholder="TP123456"
                                        />
                                      </div>
                                    </div>

                                    <div
                                      style={{
                                        display: 'flex',
                                        flexWrap: 'wrap',
                                        alignItems: 'center',
                                        justifyContent: 'space-between',
                                        gap: 8,
                                        fontSize: '0.75rem',
                                        color: 'var(--text-secondary)',
                                      }}
                                    >
                                      <span>{profile.programme}</span>
                                      <button
                                        type="button"
                                        className="ap-btn-outline"
                                        style={{
                                          padding: '5px 10px',
                                          fontSize: '0.73rem',
                                        }}
                                        onClick={() =>
                                          avatarInputRef.current?.click()
                                        }
                                      >
                                        <Camera size={13} color="var(--ap-blue)" />
                                        <span>Change Photo</span>
                                      </button>
                                    </div>

                                    <div
                                      style={{
                                        display: 'flex',
                                        gap: 8,
                                        justifyContent: 'flex-end',
                                      }}
                                    >
                                      <button
                                        type="button"
                                        className="ap-btn-outline ap-btn-inline"
                                        style={{
                                          padding: '6px 12px',
                                          fontSize: '0.74rem',
                                        }}
                                        onClick={() => setEditingProfile(false)}
                                      >
                                        Cancel
                                      </button>
                                      <button
                                        type="button"
                                        className="ap-btn-blue ap-btn-inline"
                                        style={{
                                          padding: '6px 14px',
                                          fontSize: '0.74rem',
                                        }}
                                        onClick={handleSaveProfileDetails}
                                      >
                                        <Check size={13} />
                                        <span>Save</span>
                                      </button>
                                    </div>
                                  </div>
                                )}
                              </div>
                            )}

                            {/* Row 2: Neutral Expandable Intake Code & Group */}
                            {showIntakeRow && (
                              <div
                                className="ap-settings-row ap-settings-row-clickable"
                                onClick={() =>
                                  setSettingsExpandIntake((prev) => !prev)
                                }
                              >
                                <div className="ap-settings-row-head">
                                  <div className="ap-settings-row-meta">
                                    <div className="ap-settings-row-title">
                                      Intake &amp; Group
                                    </div>
                                    <div className="ap-settings-row-sub">
                                      {profile.intake} • {profile.grouping}
                                    </div>
                                  </div>

                                  <ChevronDown
                                    size={18}
                                    color="var(--text-muted)"
                                    style={{
                                      flexShrink: 0,
                                      transform: settingsExpandIntake
                                        ? 'rotate(180deg)'
                                        : 'rotate(0deg)',
                                      transition: 'transform 0.18s ease',
                                    }}
                                  />
                                </div>

                                {settingsExpandIntake && (
                                  <div
                                    onClick={(e) => e.stopPropagation()}
                                    style={{
                                      paddingTop: 10,
                                      borderTop: '1px solid var(--border-color)',
                                      display: 'flex',
                                      flexDirection: 'column',
                                      gap: 9,
                                    }}
                                  >
                                    <div
                                      style={{
                                        display: 'flex',
                                        flexWrap: 'wrap',
                                        alignItems: 'center',
                                        gap: 6,
                                      }}
                                    >
                                      <input
                                        type="text"
                                        className="ap-input"
                                        aria-label="Filter settings intake code"
                                        style={{
                                          flex: '1 1 130px',
                                          minWidth: 120,
                                          padding: '7px 10px',
                                        }}
                                        placeholder="Search intake..."
                                        value={settingsIntakeSearch}
                                        onChange={(e) =>
                                          setSettingsIntakeSearch(e.target.value)
                                        }
                                      />
                                      <select
                                        className="ap-input"
                                        aria-label="Settings intake selector"
                                        style={{
                                          flex: '1 1 150px',
                                          minWidth: 140,
                                          padding: '7px 10px',
                                          fontWeight: 700,
                                        }}
                                        value={
                                          isCustomSettingsIntake
                                            ? '__custom__'
                                            : profile.intake
                                        }
                                        onChange={(e) => {
                                          const val = e.target.value;
                                          if (val === '__custom__') {
                                            setIsCustomSettingsIntake(true);
                                            setCustomSettingsIntakeDraft(
                                              profile.intake
                                            );
                                          } else {
                                            handleIntakeChange(val);
                                            setSettingsIntakeSearch('');
                                          }
                                        }}
                                      >
                                        {filteredSettingsIntakes.map((code) => (
                                          <option key={code} value={code}>
                                            {code}
                                          </option>
                                        ))}
                                        <option value="__custom__">
                                          + Other intake (Type manually)...
                                        </option>
                                      </select>
                                    </div>

                                    {isCustomSettingsIntake && (
                                      <div
                                        style={{
                                          display: 'flex',
                                          alignItems: 'center',
                                          gap: 6,
                                        }}
                                      >
                                        <input
                                          type="text"
                                          className="ap-input"
                                          style={{
                                            flex: 1,
                                            minWidth: 0,
                                            padding: '7px 10px',
                                          }}
                                          placeholder="e.g. APU1F2505IT"
                                          value={customSettingsIntakeDraft}
                                          onChange={(e) =>
                                            setCustomSettingsIntakeDraft(
                                              e.target.value.toUpperCase()
                                            )
                                          }
                                        />
                                        <button
                                          type="button"
                                          className="ap-btn-blue ap-btn-inline"
                                          style={{
                                            padding: '7px 12px',
                                            fontSize: '0.74rem',
                                          }}
                                          onClick={() => {
                                            handleIntakeChange(
                                              customSettingsIntakeDraft
                                            );
                                            setSettingsIntakeSearch('');
                                          }}
                                        >
                                          Apply
                                        </button>
                                      </div>
                                    )}

                                    <div
                                      style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'space-between',
                                        gap: 8,
                                      }}
                                    >
                                      <div
                                        style={{
                                          display: 'inline-flex',
                                          background: 'var(--bg-muted)',
                                          padding: 2,
                                          borderRadius: 9,
                                          gap: 2,
                                        }}
                                      >
                                        {(['G1', 'G2'] as const).map((grp) => (
                                          <button
                                            key={grp}
                                            type="button"
                                            onClick={() => handleGroupChange(grp)}
                                            style={{
                                              border: 'none',
                                              borderRadius: 7,
                                              padding: '5px 14px',
                                              fontSize: '0.75rem',
                                              fontWeight: 800,
                                              cursor: 'pointer',
                                              background:
                                                profile.grouping === grp
                                                  ? 'var(--ap-blue)'
                                                  : 'transparent',
                                              color:
                                                profile.grouping === grp
                                                  ? '#ffffff'
                                                  : 'var(--text-secondary)',
                                            }}
                                          >
                                            {grp}
                                          </button>
                                        ))}
                                      </div>

                                      <button
                                        type="button"
                                        onClick={handleAutoDetectResync}
                                        style={{
                                          background: 'transparent',
                                          border: 'none',
                                          padding: '4px 6px',
                                          color: 'var(--ap-blue)',
                                          fontWeight: 700,
                                          fontSize: '0.75rem',
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: 5,
                                          cursor: 'pointer',
                                        }}
                                      >
                                        <RefreshCw size={13} />
                                        <span>
                                          {syncingIntakeApi
                                            ? 'Syncing...'
                                            : 'Resync Timetable'}
                                        </span>
                                      </button>
                                    </div>
                                  </div>
                                )}
                              </div>
                            )}

                            {/* Row 3: Neutral Action Row — Moodle Calendar (.ics) */}
                            {showMoodleRow && (
                              <button
                                type="button"
                                className="ap-settings-row ap-settings-row-clickable"
                                onClick={() => setShowIcsModal(true)}
                                style={{
                                  width: '100%',
                                  textAlign: 'left',
                                  fontFamily: 'inherit',
                                }}
                              >
                                <div className="ap-settings-row-head">
                                  <div className="ap-settings-row-meta">
                                    <div className="ap-settings-row-title">
                                      Moodle Calendar (.ics)
                                    </div>
                                    <div className="ap-settings-row-sub">
                                      {icsSyncState
                                        ? `${icsSyncState.events.length} events synced`
                                        : 'Import .ics deadlines'}
                                    </div>
                                  </div>
                                  <ChevronRight
                                    size={18}
                                    color="var(--text-muted)"
                                    style={{ flexShrink: 0 }}
                                  />
                                </div>
                              </button>
                            )}

                            {/* Row 4: Dark Mode Toggle Switch (Gray Pill -> Blue Pill) */}
                            {showDarkRow && (
                              <div className="ap-settings-row">
                                <div className="ap-settings-row-head">
                                  <div className="ap-settings-row-meta">
                                    <div className="ap-settings-row-title">
                                      Dark Mode
                                    </div>
                                    <div className="ap-settings-row-sub">
                                      {prefs.darkMode
                                        ? 'Dark theme active'
                                        : 'Light theme active'}
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    className={`ap-switch ${
                                      prefs.darkMode ? 'on' : ''
                                    }`}
                                    onClick={() =>
                                      updatePrefs({ darkMode: !prefs.darkMode })
                                    }
                                    aria-label="Toggle Dark Mode"
                                  >
                                    <div className="ap-switch-thumb" />
                                  </button>
                                </div>
                              </div>
                            )}

                            {/* Row 5: Assignment Data + Crimson Red Pill CTA */}
                            {showClearRow && (
                              <div className="ap-settings-row">
                                <div className="ap-settings-row-head">
                                  <div className="ap-settings-row-meta">
                                    <div className="ap-settings-row-title">
                                      Assignment Data
                                    </div>
                                    <div className="ap-settings-row-sub">
                                      Reset briefs &amp; tasks
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    className="ap-settings-pill ap-settings-pill-danger"
                                    aria-label="Clear Assignment Data"
                                    onClick={handleClearAssignmentData}
                                  >
                                    <Trash2 size={12} />
                                    <span>Clear Data</span>
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        </section>
                      )}

                      {/* 2. MISCELLANEOUS GROUP */}
                      {showMiscCard && (
                        <section
                          className="ap-settings-card"
                          aria-label="Miscellaneous Settings"
                        >
                          <h2 className="ap-settings-section-title">
                            Miscellaneous
                          </h2>

                          <div className="ap-settings-stack">
                            {/* Alerts & Permission Row */}
                            {showAlertsRow && (
                              <div
                                className="ap-settings-row ap-settings-row-clickable"
                                onClick={() =>
                                  setSettingsExpandAlerts((prev) => !prev)
                                }
                              >
                                <div className="ap-settings-row-head">
                                  <div className="ap-settings-row-meta">
                                    <div className="ap-settings-row-title">
                                      Deadline Alerts
                                    </div>
                                    <div className="ap-settings-row-sub">
                                      {notifPermissionGranted
                                        ? scheduledReminders.length > 0
                                          ? `${scheduledReminders.length} scheduled`
                                          : 'Active on device'
                                        : '24h & 3d reminders'}
                                    </div>
                                  </div>

                                  <div
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: 8,
                                      flexShrink: 0,
                                    }}
                                  >
                                    <button
                                      type="button"
                                      className={`ap-settings-pill ${
                                        notifPermissionGranted
                                          ? 'ap-settings-pill-muted'
                                          : 'ap-settings-pill-blue'
                                      }`}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleRequestNotifPermission();
                                      }}
                                    >
                                      {notifPermissionGranted
                                        ? 'Active'
                                        : 'Enable'}
                                    </button>
                                    <ChevronDown
                                      size={16}
                                      color="var(--text-muted)"
                                      style={{
                                        transform: settingsExpandAlerts
                                          ? 'rotate(180deg)'
                                          : 'rotate(0deg)',
                                        transition: 'transform 0.18s ease',
                                      }}
                                    />
                                  </div>
                                </div>

                                {(settingsExpandAlerts ||
                                  scheduledReminders.length > 0) && (
                                  <div
                                    onClick={(e) => e.stopPropagation()}
                                    style={{
                                      paddingTop: 10,
                                      borderTop: '1px solid var(--border-color)',
                                      display: 'flex',
                                      flexDirection: 'column',
                                      gap: 8,
                                    }}
                                  >
                                    <button
                                      type="button"
                                      className="ap-btn-outline"
                                      style={{
                                        width: '100%',
                                        padding: '9px 12px',
                                        fontSize: '0.78rem',
                                        justifyContent: 'center',
                                        background: 'var(--bg-surface)',
                                      }}
                                      onClick={handleScheduleAllModuleAlerts}
                                    >
                                      <Calendar
                                        size={14}
                                        color="var(--ap-blue)"
                                      />
                                      <span>
                                        Auto-Schedule 24h &amp; 3-Day Alerts for All Modules
                                      </span>
                                    </button>

                                    {scheduledReminders.length > 0 && (
                                      <div
                                        style={{
                                          display: 'flex',
                                          flexDirection: 'column',
                                          gap: 6,
                                        }}
                                      >
                                        <div
                                          style={{
                                            fontSize: '0.72rem',
                                            fontWeight: 700,
                                            color: 'var(--text-secondary)',
                                          }}
                                        >
                                          Active Scheduled Alerts (
                                          {scheduledReminders.length})
                                        </div>
                                        {scheduledReminders.map((rem) => (
                                          <div
                                            key={rem.id}
                                            style={{
                                              display: 'flex',
                                              alignItems: 'center',
                                              justifyContent: 'space-between',
                                              fontSize: '0.73rem',
                                              padding: '6px 9px',
                                              background: 'var(--bg-surface)',
                                              borderRadius: 9,
                                              border:
                                                '1px solid var(--border-color)',
                                            }}
                                          >
                                            <div style={{ minWidth: 0 }}>
                                              <strong>{rem.moduleCode}:</strong>{' '}
                                              {rem.title}
                                              <div
                                                style={{
                                                  fontSize: '0.67rem',
                                                  color: 'var(--text-muted)',
                                                }}
                                              >
                                                {new Date(
                                                  rem.triggerTime
                                                ).toLocaleString([], {
                                                  month: 'short',
                                                  day: 'numeric',
                                                  hour: '2-digit',
                                                  minute: '2-digit',
                                                })}
                                              </div>
                                            </div>
                                            <button
                                              type="button"
                                              className="ap-btn-outline ap-btn-inline"
                                              style={{
                                                padding: '3px 8px',
                                                fontSize: '0.68rem',
                                                color: '#dc2626',
                                              }}
                                              onClick={() =>
                                                handleCancelReminder(
                                                  rem.moduleCode
                                                )
                                              }
                                            >
                                              Cancel
                                            </button>
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            )}

                            {/* Classmate Invite Link Row */}
                            {showInviteRow && (
                              <div className="ap-settings-row">
                                <div className="ap-settings-row-head">
                                  <div className="ap-settings-row-meta">
                                    <div className="ap-settings-row-title">
                                      Classmate Invite Link
                                    </div>
                                    <div className="ap-settings-row-sub">
                                      Share {profile.intake} ({profile.grouping})
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    className="ap-settings-pill ap-settings-pill-muted"
                                    onClick={handleCopyClassmateInviteLink}
                                  >
                                    <Share2 size={12} color="var(--ap-blue)" />
                                    <span>Copy Link</span>
                                  </button>
                                </div>
                              </div>
                            )}

                            {/* Report & Feedback Row */}
                            {showReportRow && (
                              <div className="ap-settings-row">
                                <div className="ap-settings-row-head">
                                  <div className="ap-settings-row-meta">
                                    <div className="ap-settings-row-title">
                                      Report &amp; Feedback
                                    </div>
                                    <div className="ap-settings-row-sub">
                                      Ideas &amp; bug reports
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    className="ap-settings-pill ap-settings-pill-muted"
                                    onClick={() => setScreen('report')}
                                  >
                                    <MessageSquarePlus
                                      size={12}
                                      color="var(--ap-blue)"
                                    />
                                    <span>Report</span>
                                  </button>
                                </div>
                              </div>
                            )}

                            {/* Sign Out Row */}
                            {showSignOutRow && (
                              <div className="ap-settings-row">
                                <div className="ap-settings-row-head">
                                  <div className="ap-settings-row-meta">
                                    <div className="ap-settings-row-title">
                                      Account Session
                                    </div>
                                    <div className="ap-settings-row-sub">
                                      {profile.email}
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    className="ap-settings-pill ap-settings-pill-muted"
                                    onClick={handleMicrosoftSignOut}
                                  >
                                    <LogOut size={12} />
                                    <span>Sign out</span>
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        </section>
                      )}
                    </div>
                  );
                })()}

                {/* -------------------------------------------------------
                    SCREEN 4: HELP WITH ASSIGNMENT (2-STEP FLOW:
                    Step 1: Select Module -> Step 2: Upload PDF Brief)
                    ------------------------------------------------------- */}
                {screen === 'submit_help' && (
                  <div className="ap-fade">
                    {helpStep === 'select_module' ? (
                      <>
                        {/* STEP 1: INTERMEDIATE SCREEN — SELECT MODULE */}
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 10,
                            marginBottom: 16,
                          }}
                        >
                          <button
                            type="button"
                            className="ap-btn-outline"
                            style={{ padding: '7px 11px' }}
                            onClick={() => setScreen('dashboard')}
                          >
                            <ArrowLeft size={15} />
                          </button>
                          <h1 className="ap-screen-title" style={{ margin: 0 }}>
                            Select module
                          </h1>
                        </div>

                        <div className="ap-modules-grid">
                          {filteredModules.map((mod) => {
                            const existingBd =
                              StorageService.getBreakdownForModule(
                                profile.intake,
                                mod.code
                              );
                            const isCrowdReady = crowdReadyModules.includes(
                              mod.code.trim().toUpperCase()
                            );
                            const isUntouchedSample = Boolean(
                              existingBd &&
                                existingBd.briefOrigin === 'sample' &&
                                StorageService.getModuleProgress(
                                  existingBd,
                                  checkedMap
                                ).done === 0
                            );
                            const isPublished = Boolean(
                              existingBd &&
                                existingBd.checklist &&
                                existingBd.checklist.length > 0 &&
                                !(isUntouchedSample && isCrowdReady)
                            );
                            const isCheckingThis =
                              checkingCrowdModuleCode === mod.code;

                            return (
                              <div
                                key={mod.code}
                                className="ap-card ap-card-clickable"
                                style={{
                                  opacity:
                                    checkingCrowdModuleCode && !isCheckingThis
                                      ? 0.65
                                      : 1,
                                  pointerEvents: checkingCrowdModuleCode
                                    ? 'none'
                                    : 'auto',
                                }}
                                onClick={() => handleSelectModuleOnHelp(mod)}
                              >
                                <div
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    gap: 6,
                                    marginBottom: 6,
                                  }}
                                >
                                  <span className="ap-badge-blue">
                                    {mod.code} • {profile.grouping}
                                  </span>

                                  {isCheckingThis ? (
                                    <span
                                      style={{
                                        fontSize: '0.7rem',
                                        fontWeight: 700,
                                        color: 'var(--ap-blue)',
                                      }}
                                    >
                                      Loading brief...
                                    </span>
                                  ) : isPublished &&
                                    existingBd?.isCompletedApproved ? (
                                    <span
                                      style={{
                                        fontSize: '0.72rem',
                                        fontWeight: 800,
                                        color: '#16a34a',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: 4,
                                      }}
                                    >
                                      <CheckCircle2 size={13} color="#16a34a" />
                                      <span>Completed</span>
                                    </span>
                                  ) : isPublished ? (
                                    <span
                                      style={{
                                        fontSize: '0.72rem',
                                        fontWeight: 700,
                                        color: 'var(--ap-blue)',
                                      }}
                                    >
                                      In Progress
                                    </span>
                                  ) : isCrowdReady ? (
                                    <span
                                      style={{
                                        fontSize: '0.68rem',
                                        fontWeight: 800,
                                        color: '#15803d',
                                        background: 'rgba(22, 163, 74, 0.1)',
                                        padding: '2px 7px',
                                        borderRadius: 6,
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: 4,
                                      }}
                                    >
                                      <CheckCircle2 size={12} color="#16a34a" />
                                      <span>Pre-loaded</span>
                                    </span>
                                  ) : (
                                    <ChevronRight
                                      size={16}
                                      color="var(--ap-blue)"
                                    />
                                  )}
                                </div>

                                <div
                                  style={{
                                    fontWeight: 800,
                                    fontSize: '0.93rem',
                                    marginBottom: 3,
                                  }}
                                >
                                  {mod.name}
                                </div>

                                <div
                                  style={{
                                    fontSize: '0.75rem',
                                    color: 'var(--text-secondary)',
                                    marginBottom: 3,
                                  }}
                                >
                                  Lecturer: {mod.lecturer}
                                </div>

                                <div
                                  style={{
                                    fontSize: '0.74rem',
                                    color: 'var(--text-muted)',
                                  }}
                                >
                                  {mod.room} •{' '}
                                  {mod.deadlineIso
                                    ? `Due: ${mod.deadlineText.split(',')[0]} (${getDeadlineCountdown(mod.deadlineIso).label})`
                                    : mod.scheduleSummary}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </>
                    ) : (
                      <>
                        {/* STEP 2: UPLOAD PDF BRIEF FOR SELECTED MODULE */}
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 10,
                            marginBottom: 16,
                          }}
                        >
                          <button
                            type="button"
                            className="ap-btn-outline"
                            style={{ padding: '7px 11px' }}
                            onClick={() => setScreen('dashboard')}
                          >
                            <ArrowLeft size={15} />
                          </button>
                          <h1 className="ap-screen-title" style={{ margin: 0 }}>
                            Upload assignment brief
                          </h1>
                        </div>

                        {/* Selected Module Summary Card */}
                        <div
                          className="ap-card"
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 12,
                            marginBottom: 14,
                          }}
                        >
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <span
                              className="ap-badge-blue"
                              style={{
                                display: 'inline-block',
                                marginBottom: 5,
                              }}
                            >
                              {selectedModuleObj.code} • {profile.intake} (
                              {profile.grouping})
                            </span>
                            <div
                              style={{
                                fontWeight: 800,
                                fontSize: '0.94rem',
                                marginBottom: 2,
                              }}
                            >
                              {selectedModuleObj.name}
                            </div>
                            <div
                              style={{
                                fontSize: '0.76rem',
                                color: 'var(--text-secondary)',
                              }}
                            >
                              Lecturer: {selectedModuleObj.lecturer} •{' '}
                              {selectedModuleObj.room}
                            </div>
                          </div>
                        </div>

                        <div className="ap-card" style={{ marginBottom: 14 }}>
                          <input
                            ref={fileInputRef}
                            type="file"
                            accept=".pdf,.docx,.txt,.md"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) handlePdfUpload(f);
                              if (fileInputRef.current)
                                fileInputRef.current.value = '';
                            }}
                            style={{ display: 'none' }}
                          />

                          <div
                            onClick={() => fileInputRef.current?.click()}
                            style={{
                              border: '1.5px dashed var(--ap-blue)',
                              background: 'var(--ap-blue-soft)',
                              borderRadius: 14,
                              padding: '26px 16px',
                              textAlign: 'center',
                              cursor: 'pointer',
                            }}
                          >
                            {!loadedPdf ? (
                              <>
                                <FileUp
                                  size={26}
                                  color="var(--ap-blue)"
                                  style={{ margin: '0 auto 8px' }}
                                />
                                <div
                                  style={{
                                    fontWeight: 700,
                                    fontSize: '0.88rem',
                                    color: 'var(--ap-blue)',
                                    marginBottom: 10,
                                  }}
                                >
                                  {extractingPdf
                                    ? 'Reading brief file...'
                                    : 'Tap to upload PDF, DOCX, or TXT brief'}
                                </div>
                                <button
                                  type="button"
                                  className="ap-btn-outline"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleLoadSampleBrief();
                                  }}
                                >
                                  <FileText size={14} color="var(--ap-blue)" />
                                  <span>
                                    Practice with {selectedModuleObj.code}{' '}
                                    sample brief (Demo)
                                  </span>
                                </button>
                              </>
                            ) : (
                              <div
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  textAlign: 'left',
                                  gap: 10,
                                }}
                              >
                                <div>
                                  <div
                                    style={{
                                      fontWeight: 800,
                                      fontSize: '0.85rem',
                                    }}
                                  >
                                    {loadedPdf.fileName}
                                  </div>
                                  <div
                                    style={{
                                      fontSize: '0.74rem',
                                      color: 'var(--text-secondary)',
                                    }}
                                  >
                                    {loadedPdf.pageCount} pages •{' '}
                                    {loadedPdf.wordCount} words
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  className="ap-btn-outline"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setLoadedPdf(null);
                                  }}
                                >
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Alternative: Direct Paste Assignment Brief / Moodle Text */}
                        <div className="ap-card" style={{ marginBottom: 14 }}>
                          <div
                            style={{
                              fontWeight: 800,
                              fontSize: '0.84rem',
                              marginBottom: 4,
                            }}
                          >
                            Or paste assignment brief / Moodle text
                          </div>
                          <div
                            style={{
                              fontSize: '0.72rem',
                              color: 'var(--text-muted)',
                              marginBottom: 8,
                              lineHeight: 1.4,
                            }}
                          >
                            Useful if your lecturer posted instructions inside a
                            Moodle page, screenshot text, or protected Word
                            document.
                          </div>
                          <textarea
                            className="ap-input"
                            rows={4}
                            value={pastedHelpBriefText}
                            onChange={(e) =>
                              setPastedHelpBriefText(e.target.value)
                            }
                            placeholder={`Paste requirements, deliverables, word limit, or grading rubric for ${selectedModuleObj.code}...`}
                            style={{
                              resize: 'vertical',
                              minHeight: 86,
                              marginBottom: 8,
                              fontFamily: 'inherit',
                            }}
                          />
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: 8,
                            }}
                          >
                            <span
                              style={{
                                fontSize: '0.71rem',
                                color: 'var(--text-muted)',
                              }}
                            >
                              {pastedHelpBriefText.trim()
                                ? `${pastedHelpBriefText.trim().split(/\s+/).length} words entered`
                                : 'Min 15 words'}
                            </span>
                            <button
                              type="button"
                              className="ap-btn-outline"
                              style={{
                                padding: '6px 12px',
                                fontSize: '0.74rem',
                                fontWeight: 700,
                              }}
                              onClick={handleUsePastedHelpBrief}
                            >
                              <span>Use Pasted Brief</span>
                            </button>
                          </div>
                        </div>

                        <button
                          type="button"
                          className="ap-btn-blue"
                          disabled={deconstructing || extractingPdf}
                          onClick={handleDeconstructSubmit}
                        >
                          <span>
                            {deconstructing
                              ? 'Analyzing assignment brief...'
                              : 'Analyze & Build Checklist'}
                          </span>
                        </button>
                      </>
                    )}
                  </div>
                )}

                {/* -------------------------------------------------------
                    SCREEN 5: DEDICATED JOIN TEAM ROOM SCREEN
                    ------------------------------------------------------- */}
                {screen === 'join_room' && (
                  <div className="ap-fade">
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        marginBottom: 16,
                      }}
                    >
                      <button
                        type="button"
                        className="ap-btn-outline"
                        style={{ padding: '7px 11px' }}
                        onClick={() => setScreen('dashboard')}
                      >
                        <ArrowLeft size={15} />
                      </button>
                      <h1 className="ap-screen-title" style={{ margin: 0 }}>
                        Join Team Room
                      </h1>
                    </div>

                    {/* Dedicated Join Card */}
                    <div className="ap-card" style={{ marginBottom: 18 }}>
                      <div
                        style={{
                          width: 48,
                          height: 48,
                          borderRadius: 14,
                          background: 'var(--ap-blue-soft)',
                          color: 'var(--ap-blue)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          marginBottom: 12,
                        }}
                      >
                        <Users size={24} />
                      </div>

                      <h2
                        style={{
                          fontSize: '1.05rem',
                          fontWeight: 800,
                          margin: '0 0 6px 0',
                        }}
                      >
                        Enter 6-digit Room Code
                      </h2>
                      <p
                        style={{
                          margin: '0 0 16px 0',
                          fontSize: '0.8rem',
                          color: 'var(--text-secondary)',
                          lineHeight: 1.48,
                        }}
                      >
                        Enter the room code shared by your groupmate (e.g.{' '}
                        <code
                          style={{
                            background: 'var(--bg-muted)',
                            padding: '2px 6px',
                            borderRadius: 4,
                            fontWeight: 700,
                            color: 'var(--ap-blue)',
                          }}
                        >
                          APU-PYP1234
                        </code>
                        ) to collaborate on this assignment in real time.
                      </p>

                      <form onSubmit={handleJoinRoomSubmit}>
                        <div style={{ marginBottom: 14 }}>
                          <label
                            style={{
                              display: 'block',
                              fontSize: '0.74rem',
                              fontWeight: 700,
                              color: 'var(--text-secondary)',
                              marginBottom: 6,
                            }}
                          >
                            Team Room Code
                          </label>

                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              position: 'relative',
                            }}
                          >
                            <input
                              type="text"
                              autoFocus
                              required
                              className="ap-input"
                              value={joinRoomInput}
                              onChange={(e) =>
                                setJoinRoomInput(e.target.value.toUpperCase())
                              }
                              placeholder="e.g. APU-PYP7412"
                              style={{
                                fontSize: '1rem',
                                fontWeight: 800,
                                letterSpacing: '0.04em',
                                textTransform: 'uppercase',
                                paddingRight: 75,
                              }}
                            />
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  const text =
                                    await navigator.clipboard.readText();
                                  if (text)
                                    setJoinRoomInput(
                                      text.trim().toUpperCase()
                                    );
                                } catch {
                                  // ignore clipboard error
                                }
                              }}
                              style={{
                                position: 'absolute',
                                right: 8,
                                background: 'var(--bg-muted)',
                                border: '1px solid var(--border-color)',
                                borderRadius: 7,
                                padding: '5px 10px',
                                fontSize: '0.72rem',
                                fontWeight: 700,
                                color: 'var(--ap-blue)',
                                cursor: 'pointer',
                              }}
                            >
                              Paste
                            </button>
                          </div>
                        </div>

                        <button
                          type="submit"
                          className="ap-btn-blue"
                          disabled={joiningRoom || !joinRoomInput.trim()}
                        >
                          <Users size={16} />
                          <span>
                            {joiningRoom
                              ? 'Connecting to Team Room...'
                              : 'Join Team Room'}
                          </span>
                        </button>
                      </form>

                      <div
                        style={{
                          marginTop: 14,
                          paddingTop: 12,
                          borderTop: '1px solid var(--border-color)',
                          textAlign: 'center',
                          fontSize: '0.78rem',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        Want to start a new room for your team instead?{' '}
                        <button
                          type="button"
                          onClick={() => setScreen('create_room')}
                          style={{
                            background: 'transparent',
                            border: 'none',
                            color: 'var(--ap-blue)',
                            fontWeight: 800,
                            cursor: 'pointer',
                            padding: 0,
                          }}
                        >
                          Create Team Room
                        </button>
                      </div>
                    </div>

                    {/* Active / Recent Team Rooms */}
                    {Object.keys(StorageService.getRoomsMap()).length > 0 && (
                      <div>
                        <div
                          style={{
                            fontSize: '0.76rem',
                            fontWeight: 800,
                            color: 'var(--text-muted)',
                            textTransform: 'uppercase',
                            letterSpacing: '0.04em',
                            marginBottom: 10,
                          }}
                        >
                          Your Active Team Rooms
                        </div>

                        <div
                          style={{
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 8,
                          }}
                        >
                          {Object.values(StorageService.getRoomsMap()).map(
                            (room) => (
                              <div
                                key={room.roomCode}
                                className="ap-card ap-card-clickable"
                                onClick={() => {
                                  setSelectedModuleCode(room.moduleCode);
                                  setActiveRoomCode(room.roomCode);
                                  setScreen('group_room');
                                }}
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  padding: '12px 14px',
                                }}
                              >
                                <div>
                                  <div
                                    style={{
                                      display: 'flex',
                                      alignItems: 'center',
                                      gap: 6,
                                      marginBottom: 2,
                                    }}
                                  >
                                    <span className="ap-badge-blue">
                                      {room.roomCode}
                                    </span>
                                    <span
                                      style={{
                                        fontSize: '0.72rem',
                                        color: 'var(--text-secondary)',
                                      }}
                                    >
                                      {room.intakeCode}
                                    </span>
                                  </div>
                                  <div
                                    style={{
                                      fontWeight: 800,
                                      fontSize: '0.88rem',
                                    }}
                                  >
                                    {room.moduleCode} — {room.moduleName}
                                  </div>
                                  <div
                                    style={{
                                      fontSize: '0.72rem',
                                      color: 'var(--text-muted)',
                                      marginTop: 2,
                                    }}
                                  >
                                    {room.members?.length || 1} team members
                                    connected
                                  </div>
                                </div>

                                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                  <button
                                    type="button"
                                    title="Delete Team Room"
                                    aria-label="Delete Team Room"
                                    onClick={(e) => handleDeleteRoom(room.roomCode, e)}
                                    style={{
                                      background: 'transparent',
                                      border: 'none',
                                      color: '#dc2626',
                                      cursor: 'pointer',
                                      padding: '6px',
                                      borderRadius: '6px',
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      transition: 'background 0.15s ease',
                                    }}
                                    onMouseEnter={(e) => (e.currentTarget.style.background = 'rgba(220, 38, 38, 0.1)')}
                                    onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                                  >
                                    <Trash2 size={16} color="#dc2626" />
                                  </button>
                                  <ChevronRight size={18} color="var(--ap-blue)" />
                                </div>
                              </div>
                            )
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* -------------------------------------------------------
                    SCREEN 5B: DEDICATED CREATE TEAM ROOM SCREEN
                    ------------------------------------------------------- */}
                {screen === 'create_room' && (
                  <div className="ap-fade">
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        marginBottom: 16,
                      }}
                    >
                      <button
                        type="button"
                        className="ap-btn-outline"
                        style={{ padding: '7px 11px' }}
                        onClick={() => setScreen('dashboard')}
                      >
                        <ArrowLeft size={15} />
                      </button>
                      <h1 className="ap-screen-title" style={{ margin: 0 }}>
                        Create Team Room
                      </h1>
                    </div>

                    {/* Hero Card */}
                    <div className="ap-card" style={{ marginBottom: 18 }}>
                      <div
                        style={{
                          width: 48,
                          height: 48,
                          borderRadius: 14,
                          background: 'var(--ap-blue-soft)',
                          color: 'var(--ap-blue)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          marginBottom: 12,
                        }}
                      >
                        <Plus size={24} />
                      </div>

                      <h2
                        style={{
                          fontSize: '1.05rem',
                          fontWeight: 800,
                          margin: '0 0 6px 0',
                        }}
                      >
                        Select Module for Your Team
                      </h2>
                      <p
                        style={{
                          margin: '0 0 14px 0',
                          fontSize: '0.8rem',
                          color: 'var(--text-secondary)',
                          lineHeight: 1.48,
                        }}
                      >
                        Choose any intake module (
                        <strong>
                          {profile.intake} • {profile.grouping}
                        </strong>
                        ) to instantly launch a live private room with real-time
                        sync, task assignment, and AI step-by-step guidance.
                      </p>

                      <div
                        style={{
                          fontSize: '0.76rem',
                          color: 'var(--text-secondary)',
                          background: 'var(--bg-subtle)',
                          padding: '8px 12px',
                          borderRadius: 9,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                        }}
                      >
                        <span>Already have a 6-digit room code?</span>
                        <button
                          type="button"
                          onClick={() => setScreen('join_room')}
                          style={{
                            background: 'transparent',
                            border: 'none',
                            color: 'var(--ap-blue)',
                            fontWeight: 800,
                            cursor: 'pointer',
                            padding: 0,
                          }}
                        >
                          Join Room instead
                        </button>
                      </div>
                    </div>

                    {/* Modules List to Create Room */}
                    <div
                      style={{
                        fontSize: '0.76rem',
                        fontWeight: 800,
                        color: 'var(--text-muted)',
                        textTransform: 'uppercase',
                        letterSpacing: '0.04em',
                        marginBottom: 10,
                      }}
                    >
                      Available Intake Modules ({filteredModules.length})
                    </div>

                    <div className="ap-modules-grid">
                      {filteredModules.map((mod) => {
                        const existingBd = breakdowns.find(
                          (b) =>
                            b.moduleCode === mod.code &&
                            b.intakeCode === mod.intake
                        );
                        const hasBrief = Boolean(
                          existingBd &&
                            existingBd.checklist &&
                            existingBd.checklist.length > 0
                        );
                        const isCrowdReady = crowdReadyModules.includes(
                          mod.code.trim().toUpperCase()
                        );

                        return (
                          <div
                            key={mod.code}
                            className="ap-card ap-card-clickable"
                            onClick={() => handleCreateRoomForModule(mod)}
                            style={{
                              display: 'flex',
                              flexDirection: 'column',
                              justifyContent: 'space-between',
                              gap: 10,
                            }}
                          >
                            <div>
                              <div
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifySelf: 'stretch',
                                  justifyContent: 'space-between',
                                  marginBottom: 6,
                                }}
                              >
                                <span className="ap-badge-blue">
                                  {mod.code} • {profile.grouping}
                                </span>
                                {hasBrief ? (
                                  <span
                                    style={{
                                      fontSize: '0.68rem',
                                      fontWeight: 800,
                                      color: '#16a34a',
                                      background: 'rgba(22, 163, 74, 0.1)',
                                      padding: '2px 7px',
                                      borderRadius: 6,
                                    }}
                                  >
                                    Brief Ready • {existingBd!.checklist.length} Tasks
                                  </span>
                                ) : isCrowdReady ? (
                                  <span
                                    style={{
                                      fontSize: '0.68rem',
                                      fontWeight: 800,
                                      color: '#15803d',
                                      background: 'rgba(22, 163, 74, 0.1)',
                                      padding: '2px 7px',
                                      borderRadius: 6,
                                    }}
                                  >
                                    Intake Brief Ready
                                  </span>
                                ) : (
                                  <span
                                    style={{
                                      fontSize: '0.68rem',
                                      fontWeight: 700,
                                      color: 'var(--text-muted)',
                                      background: 'var(--bg-subtle)',
                                      padding: '2px 7px',
                                      borderRadius: 6,
                                    }}
                                  >
                                    No Brief Uploaded
                                  </span>
                                )}
                              </div>

                              <div
                                style={{
                                  fontWeight: 800,
                                  fontSize: '0.94rem',
                                  marginBottom: 4,
                                }}
                              >
                                {mod.name}
                              </div>

                              <div
                                style={{
                                  fontSize: '0.75rem',
                                  color: 'var(--text-secondary)',
                                  marginBottom: 2,
                                }}
                              >
                                Lecturer: {mod.lecturer}
                              </div>

                              <div
                                style={{
                                  fontSize: '0.73rem',
                                  color: 'var(--text-muted)',
                                }}
                              >
                                {mod.room} •{' '}
                                {mod.deadlineIso
                                  ? `Due: ${mod.deadlineText.split(',')[0]} (${getDeadlineCountdown(mod.deadlineIso).label})`
                                  : mod.scheduleSummary}
                              </div>
                            </div>

                            <button
                              type="button"
                              className="ap-btn-blue"
                              style={{
                                padding: '9px 12px',
                                fontSize: '0.78rem',
                                justifyContent: 'center',
                              }}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleCreateRoomForModule(mod);
                              }}
                            >
                              <Plus size={14} />
                              <span>
                                {hasBrief || isCrowdReady
                                  ? 'Launch Team Room'
                                  : 'Launch Room (Upload in Room)'}
                              </span>
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* -------------------------------------------------------
                    SCREEN 6: DEDICATED TEAM ROOM SCREEN (LIVE REALTIME)
                    ------------------------------------------------------- */}
                {screen === 'group_room' && activeBreakdown && (
                  <GroupRoomView
                    breakdown={activeBreakdown}
                    roomCode={
                      activeRoomCode || activeBreakdown.roomCode || 'APU-TEAM'
                    }
                    profile={profile}
                    checkedMap={checkedMap}
                    onToggleTask={handleToggleTask}
                    onToggleLecturerApproved={handleToggleLecturerApproved}
                    onOpenVivaSimulator={(bd) =>
                      handleOpenVivaSimulator(bd, 'group_room')
                    }
                    onBack={() => {
                      setBreakdowns(StorageService.getAllBreakdowns());
                      setRoomsVersion((v) => v + 1);
                      setScreen('dashboard');
                    }}
                    onNotify={(msg) => setToastMsg(msg)}
                  />
                )}

                {/* -------------------------------------------------------
                    WORKSPACE DETAIL (SOLO ASSIGNMENT WORKSPACE)
                    ------------------------------------------------------- */}
                {screen === 'workspace' && activeBreakdown && (
                  <AssignmentWorkspaceView
                    breakdown={activeBreakdown}
                    profile={profile}
                    checkedMap={checkedMap}
                    onToggleTask={handleToggleTask}
                    onToggleLecturerApproved={handleToggleLecturerApproved}
                    onOpenRoom={(code) => {
                      setActiveRoomCode(code);
                      setScreen('group_room');
                    }}
                    onOpenVivaSimulator={(bd) =>
                      handleOpenVivaSimulator(bd, 'workspace')
                    }
                    onBack={() => {
                      setBreakdowns(StorageService.getAllBreakdowns());
                      setRoomsVersion((v) => v + 1);
                      setScreen('dashboard');
                    }}
                    onNotify={(msg) => setToastMsg(msg)}
                    onBreakdownUpdated={() => {
                      applyDeadlinesToApp();
                    }}
                  />
                )}

                {/* -------------------------------------------------------
                    SCREEN 7: DEDICATED AI VIVA DEFENSE SIMULATOR SCREEN
                    ------------------------------------------------------- */}
                {screen === 'viva_simulator' && (vivaBreakdown || activeBreakdown) && (
                  <VivaSimulatorView
                    breakdown={(vivaBreakdown || activeBreakdown)!}
                    profile={profile}
                    onBack={() => {
                      setBreakdowns(StorageService.getAllBreakdowns());
                      setVivaBreakdown(null);
                      setScreen(vivaPreviousScreen || 'workspace');
                    }}
                    onNotify={(msg) => setToastMsg(msg)}
                  />
                )}

                {/* -------------------------------------------------------
                    SCREEN 8: DEDICATED REPORT & FEEDBACK SCREEN
                    ------------------------------------------------------- */}
                {screen === 'report' && (
                  <ReportFeedbackView
                    profile={profile}
                    onBack={() => setScreen('settings')}
                    onShowToast={(msg) => setToastMsg(msg)}
                  />
                )}
                  </>
                )}
                </div>
              </main>
            </div>
          </div>

          {/* =========================================================
              BOTTOM NAVIGATION BAR WITH DISTINCT ICONS
              (View all: CheckCircle2 | Dashboard: Home | Settings: Settings)
              ========================================================= */}
          {isLoggedIn && (
            <nav className="ap-bottom-nav-fixed" aria-label="Bottom Navigation">
              <button
                type="button"
                className={`ap-tab-item ${
                  activeNavTab === 'view_all' ? 'active' : ''
                }`}
                onClick={() => setScreen('view_all')}
              >
                <CheckCircle2
                  size={21}
                  strokeWidth={activeNavTab === 'view_all' ? 2.4 : 1.8}
                  color={
                    activeNavTab === 'view_all'
                      ? 'var(--ap-blue)'
                      : 'var(--text-muted)'
                  }
                />
                <span>View all</span>
              </button>

              <button
                type="button"
                className={`ap-tab-item ${
                  activeNavTab === 'dashboard' ? 'active' : ''
                }`}
                onClick={() => setScreen('dashboard')}
              >
                <Home
                  size={21}
                  strokeWidth={activeNavTab === 'dashboard' ? 2.4 : 1.8}
                  color={
                    activeNavTab === 'dashboard'
                      ? 'var(--ap-blue)'
                      : 'var(--text-muted)'
                  }
                />
                <span>Dashboard</span>
              </button>

              <button
                type="button"
                className={`ap-tab-item ${
                  activeNavTab === 'settings' ? 'active' : ''
                }`}
                onClick={() => setScreen('settings')}
              >
                <Settings
                  size={21}
                  strokeWidth={activeNavTab === 'settings' ? 2.4 : 1.8}
                  color={
                    activeNavTab === 'settings'
                      ? 'var(--ap-blue)'
                      : 'var(--text-muted)'
                  }
                />
                <span>Settings</span>
              </button>
            </nav>
          )}
        </div>

        <input
          ref={icsFileInputRef}
          type="file"
          accept=".ics,.txt,text/calendar,text/plain"
          style={{ display: 'none' }}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handleImportIcsFile(f);
            if (icsFileInputRef.current) icsFileInputRef.current.value = '';
          }}
        />

        {showIcsModal && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Sync Moodle Calendar (.ics)"
            onClick={() => setShowIcsModal(false)}
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 9999,
              background: 'rgba(15, 23, 42, 0.58)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 16,
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              style={{
                width: '100%',
                maxWidth: 460,
                maxHeight: '88vh',
                overflowY: 'auto',
                background: 'var(--bg-surface)',
                color: 'var(--text-primary)',
                border: '1px solid var(--border-color)',
                borderRadius: 18,
                padding: '18px 18px 20px',
                boxShadow: '0 20px 50px rgba(15, 23, 42, 0.25)',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  marginBottom: 12,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Calendar size={18} color="var(--ap-blue)" />
                  <span style={{ fontWeight: 800, fontSize: '0.96rem' }}>
                    Sync Moodle Calendar (.ics)
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowIcsModal(false)}
                  aria-label="Close Moodle Calendar Sync"
                  style={{
                    background: 'var(--bg-subtle)',
                    border: '1px solid var(--border-color)',
                    color: 'var(--text-primary)',
                    borderRadius: 8,
                    padding: 6,
                    cursor: 'pointer',
                    display: 'inline-flex',
                  }}
                >
                  <X size={16} />
                </button>
              </div>

              {/* 3-Step Passwordless Guide + Direct Moodle Timeline / Export Shortcuts */}
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: 12,
                  background: 'var(--ap-blue-soft)',
                  border: '1px solid var(--ap-blue-border)',
                  fontSize: '0.75rem',
                  color: 'var(--text-primary)',
                  lineHeight: 1.48,
                  marginBottom: 12,
                }}
              >
                <div style={{ fontWeight: 800, marginBottom: 4 }}>
                  Passwordless Sync (100% Private)
                </div>
                <div>
                  <strong>For ALL 2027 Deadlines (&gt;60 days):</strong> Open{' '}
                  <strong>Moodle Timeline</strong> (filter <strong>All</strong>),
                  select all &amp; copy (<code>Ctrl+A</code> then <code>Copy</code>{' '}
                  — APExam auto-ignores nav/footer noise), and paste it in{' '}
                  <strong>Option 3</strong> below.
                </div>
                <div style={{ marginTop: 4 }}>
                  <strong>Or use .ics Calendar:</strong> Moodle{' '}
                  <code>.ics</code> export only includes the next 60 days
                  (<code>Recent and next 60 days</code>) and stops around Jan 10.
                  APExam never asks for your Microsoft password.
                </div>
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: 8,
                    marginTop: 8,
                  }}
                >
                  <button
                    type="button"
                    className="ap-btn-blue"
                    onClick={() =>
                      window.open(
                        'https://lms2.apiit.edu.my/my/',
                        '_blank',
                        'noopener,noreferrer'
                      )
                    }
                    style={{
                      padding: '7px 12px',
                      fontSize: '0.74rem',
                      width: 'auto',
                    }}
                  >
                    <ExternalLink size={13} />
                    <span>Open Moodle Timeline (All 2027 Dates)</span>
                  </button>
                  <button
                    type="button"
                    className="ap-btn-outline"
                    onClick={() =>
                      window.open(
                        'https://lms2.apiit.edu.my/calendar/export.php',
                        '_blank',
                        'noopener,noreferrer'
                      )
                    }
                    style={{
                      padding: '7px 12px',
                      fontSize: '0.74rem',
                    }}
                  >
                    <ExternalLink size={13} />
                    <span>Open APU Moodle Calendar Export</span>
                  </button>
                </div>
              </div>

              <label
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 8,
                  padding: '9px 11px',
                  borderRadius: 10,
                  background: 'var(--bg-subtle)',
                  border: '1px solid var(--border-color)',
                  fontSize: '0.74rem',
                  color: 'var(--text-primary)',
                  lineHeight: 1.4,
                  marginBottom: 14,
                  cursor: 'pointer',
                  userSelect: 'none',
                }}
              >
                <input
                  type="checkbox"
                  checked={shareIcsWithIntake}
                  onChange={(e) => setShareIcsWithIntake(e.target.checked)}
                  style={{ marginTop: 2 }}
                />
                <span>
                  Share matched module due dates anonymously with{' '}
                  <strong>{profile.intake}</strong> classmates (no TP or name)
                </span>
              </label>

              {/* Option 1: Upload or Drop .ics File */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIcsDropActive(true);
                }}
                onDragLeave={() => setIcsDropActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIcsDropActive(false);
                  const dropped = e.dataTransfer?.files?.[0];
                  if (dropped) {
                    handleImportIcsFile(dropped);
                  }
                }}
                style={{
                  marginBottom: 14,
                  padding: 10,
                  borderRadius: 12,
                  border: icsDropActive
                    ? '2px dashed var(--ap-blue)'
                    : '1px dashed var(--border-color)',
                  background: icsDropActive
                    ? 'var(--ap-blue-soft)'
                    : 'transparent',
                }}
              >
                <div
                  style={{
                    fontSize: '0.76rem',
                    fontWeight: 800,
                    marginBottom: 6,
                    color: 'var(--text-secondary)',
                  }}
                >
                  Option 1: Upload or Drag &amp; Drop .ics File (Recommended)
                </div>
                <button
                  type="button"
                  className="ap-btn-blue"
                  disabled={syncingIcs}
                  onClick={() => icsFileInputRef.current?.click()}
                >
                  <FileUp size={15} />
                  <span>
                    {syncingIcs
                      ? 'Importing...'
                      : 'Choose or Drop .ics Calendar File'}
                  </span>
                </button>
              </div>

              {/* Option 2: Moodle Calendar URL (with Auto-Refresh) */}
              <div style={{ marginBottom: 14 }}>
                <div
                  style={{
                    fontSize: '0.76rem',
                    fontWeight: 800,
                    marginBottom: 6,
                    color: 'var(--text-secondary)',
                  }}
                >
                  Option 2: Moodle Export URL (https:// or webcal://)
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    type="url"
                    className="ap-input"
                    value={icsUrlInput}
                    onChange={(e) => setIcsUrlInput(e.target.value)}
                    placeholder="https://lms2.apiit.edu.my/calendar/export_execute.php?..."
                    style={{ flex: 1, margin: 0 }}
                  />
                  <button
                    type="button"
                    className="ap-btn-outline"
                    disabled={syncingIcs}
                    onClick={handleImportIcsUrl}
                    style={{
                      padding: '8px 12px',
                      fontSize: '0.75rem',
                      fontWeight: 700,
                      whiteSpace: 'nowrap',
                    }}
                  >
                    <span>Fetch URL</span>
                  </button>
                </div>
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    marginTop: 6,
                    fontSize: '0.71rem',
                    color: 'var(--text-secondary)',
                    cursor: 'pointer',
                    userSelect: 'none',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={rememberFeedUrl}
                    onChange={(e) => setRememberFeedUrl(e.target.checked)}
                  />
                  <span>
                    Remember URL on this device &amp; auto-refresh dates on launch
                  </span>
                </label>
                {savedFeedCfg && (
                  <div
                    style={{
                      marginTop: 6,
                      padding: '6px 9px',
                      borderRadius: 8,
                      background: 'var(--bg-subtle)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      fontSize: '0.71rem',
                    }}
                  >
                    <span
                      style={{
                        color: 'var(--ap-blue)',
                        fontWeight: 700,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      Auto-sync link saved
                    </span>
                    <button
                      type="button"
                      className="ap-btn-outline"
                      disabled={syncingIcs}
                      onClick={handleForceRefreshSavedFeed}
                      style={{ padding: '3px 8px', fontSize: '0.7rem' }}
                    >
                      <RefreshCw size={11} />
                      <span>Refresh Now</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Option 3: Paste Moodle Timeline or Raw .ics Text */}
              <div style={{ marginBottom: 12 }}>
                <div
                  style={{
                    fontSize: '0.76rem',
                    fontWeight: 800,
                    marginBottom: 6,
                    color: 'var(--text-secondary)',
                  }}
                >
                  Option 3: Paste Moodle Timeline (All 2027 Dates) or Raw .ics Text
                </div>
                <textarea
                  className="ap-input"
                  rows={5}
                  value={icsPasteText}
                  onChange={(e) => setIcsPasteText(e.target.value)}
                  placeholder="Paste text copied from Moodle Timeline (e.g. Programming with Python (102026-LHK) / Friday, 22 January 2027 / 23:59 / Submission / Assignment is due) OR paste BEGIN:VCALENDAR..."
                  style={{
                    resize: 'vertical',
                    minHeight: 88,
                    marginBottom: 8,
                    fontFamily: 'monospace',
                    fontSize: '0.73rem',
                  }}
                />
                <button
                  type="button"
                  className="ap-btn-outline"
                  disabled={syncingIcs}
                  onClick={handleImportIcsPaste}
                  style={{
                    width: '100%',
                    justifyContent: 'center',
                    padding: '9px 12px',
                    fontSize: '0.78rem',
                    fontWeight: 700,
                  }}
                >
                  <span>Import Pasted Calendar / Timeline</span>
                </button>
              </div>

              {(icsSyncState || savedFeedCfg) && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    paddingTop: 10,
                    borderTop: '1px solid var(--border-color)',
                    fontSize: '0.73rem',
                    color: 'var(--text-muted)',
                  }}
                >
                  <span>
                    {icsSyncState
                      ? `Synced ${icsSyncState.events.length} events from ${icsSyncState.sourceLabel}`
                      : 'Saved Moodle Calendar auto-sync URL'}
                  </span>
                  <button
                    type="button"
                    className="ap-btn-outline"
                    onClick={handleClearIcsSync}
                    style={{
                      padding: '4px 9px',
                      fontSize: '0.71rem',
                      color: '#dc2626',
                      borderColor: 'rgba(220, 38, 38, 0.3)',
                    }}
                  >
                    <Trash2 size={12} color="#dc2626" />
                    <span>Clear</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      <IonToast
        isOpen={Boolean(toastMsg)}
        message={toastMsg}
        duration={2000}
        onDidDismiss={() => setToastMsg('')}
        position="top"
      />

      <IosInstallPrompt />
    </IonApp>
  );
};

export default App;
