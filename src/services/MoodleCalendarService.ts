import { Capacitor, CapacitorHttp } from '@capacitor/core';
import {
  ApuModuleItem,
  AssignmentBreakdown,
  ChecklistPhase,
  CustomModuleDeadline,
  GlobalIntakeDeadlineItem,
  MoodleCalendarEvent,
} from '../types/models';

const STORAGE_KEY_ICS_STATE = 'apexam_moodle_ics_events_v1';
const STORAGE_KEY_CUSTOM_DEADLINES = 'apexam_custom_deadlines_v1';
const STORAGE_KEY_ICS_FEED_CONFIG = 'apexam_moodle_ics_feed_config_v1';
const AUTO_REFRESH_INTERVAL_MS = 4 * 60 * 60 * 1000;

export interface SavedMoodleFeedConfig {
  url: string;
  autoRefresh: boolean;
  lastSyncedAt?: string;
}

export interface MoodleCalendarSyncState {
  importedAt: string;
  sourceLabel: string;
  events: MoodleCalendarEvent[];
}

export interface StudyMilestoneItem {
  phase: ChecklistPhase;
  label: string;
  targetIso: string;
  targetDisplay: string;
  taskCount: number;
  doneCount: number;
  recommendedShare: string;
}

export interface DeadlineCountdown {
  label: string;
  daysLeft: number | null;
  tone: 'none' | 'normal' | 'soon' | 'urgent' | 'overdue';
}

function safeStorageGet(key: string): string | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeStorageSet(key: string, value: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(key, value);
  } catch {
    // ignore storage quota errors
  }
}

function safeStorageRemove(key: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

export function formatMalaysiaDateTime(isoOrDate: string | Date): string {
  const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (isNaN(d.getTime())) return 'Not set yet';

  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'Asia/Kuala_Lumpur',
    }).formatToParts(d);

    const getPart = (type: string) =>
      parts.find((p) => p.type === type)?.value || '';
    const day = getPart('day');
    const month = getPart('month');
    const year = getPart('year');
    const hour = getPart('hour');
    const minute = getPart('minute');
    if (day && month && year && hour && minute) {
      return `${day} ${month} ${year}, ${hour}:${minute}`;
    }
  } catch {
    // fallback below
  }

  return d.toISOString().slice(0, 16).replace('T', ', ');
}

export function getMalaysiaDateIso(date: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      timeZone: 'Asia/Kuala_Lumpur',
    }).formatToParts(date);
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // fallback below
  }
  return date.toISOString().slice(0, 10);
}

export function getDeadlineCountdown(
  deadlineIso?: string,
  nowMs: number = Date.now()
): DeadlineCountdown {
  if (!deadlineIso || !deadlineIso.trim()) {
    return { label: 'No deadline set', daysLeft: null, tone: 'none' };
  }
  const targetMs = new Date(deadlineIso).getTime();
  if (isNaN(targetMs)) {
    return { label: 'No deadline set', daysLeft: null, tone: 'none' };
  }

  const diffMs = targetMs - nowMs;
  if (diffMs < 0) {
    const overdueDays = Math.ceil(Math.abs(diffMs) / 86400000);
    return {
      label: overdueDays <= 1 ? 'Past due' : `Overdue ${overdueDays}d`,
      daysLeft: -overdueDays,
      tone: 'overdue',
    };
  }

  const diffHours = Math.ceil(diffMs / 3600000);
  if (diffHours <= 24) {
    return {
      label: diffHours <= 1 ? 'Due in <1h' : `Due in ${diffHours}h`,
      daysLeft: 0,
      tone: 'urgent',
    };
  }

  const days = Math.ceil(diffMs / 86400000);
  if (days <= 3) {
    return { label: `${days}d left`, daysLeft: days, tone: 'urgent' };
  }
  if (days <= 7) {
    return { label: `${days}d left`, daysLeft: days, tone: 'soon' };
  }
  return { label: `In ${days} days`, daysLeft: days, tone: 'normal' };
}

const STOPWORDS = new Set([
  'a',
  'an',
  'the',
  'of',
  'in',
  'to',
  'for',
  'and',
  'with',
  'on',
  'at',
  'by',
  'from',
  'using',
  'into',
  'via',
  'or',
  'is',
  'due',
]);

const LECTURER_HONORIFICS = new Set([
  'TS',
  'DR',
  'IR',
  'PROF',
  'MR',
  'MS',
  'MRS',
  'MDM',
  'EN',
  'PN',
  'HJ',
  'HJH',
  'BIN',
  'BINTI',
  'BT',
  'A/P',
  'A/L',
  'AP',
  'AL',
]);

const MONTH_INDEX: Record<string, number> = {
  january: 1,
  jan: 1,
  february: 2,
  feb: 2,
  march: 3,
  mar: 3,
  april: 4,
  apr: 4,
  may: 5,
  june: 6,
  jun: 6,
  july: 7,
  jul: 7,
  august: 8,
  aug: 8,
  september: 9,
  sept: 9,
  sep: 9,
  october: 10,
  oct: 10,
  november: 11,
  nov: 11,
  december: 12,
  dec: 12,
};

const TIMELINE_UI_NOISE = new Set([
  'timeline',
  'dashboard',
  'my courses',
  'calendar',
  'course overview',
  'search by activity type or name',
  'sort by courses',
  'sort by dates',
  'all',
  'overdue',
  'next 7 days',
  'next 30 days',
  'next 3 months',
  'next 6 months',
  'add submission',
  'edit submission',
  'view submission',
  'attempt quiz',
  'attempt quiz now',
  'continue your attempt',
  're-attempt quiz',
  'review',
  'view',
  'enter',
  'show more activities',
  'show more courses',
  'show more',
  'no activities require action',
  'upcoming events',
  'go to calendar...',
  'export calendar',
]);

class MoodleCalendarServiceClass {
  private normalizeTitleTokens(raw: string): string[] {
    const cleaned = String(raw || '')
      // Remove Moodle cohort-lecturer suffixes like (102026-LHK) before word comparison
      .replace(/\(\s*\d{4,6}-[A-Z0-9]{2,8}\s*\)/gi, ' ')
      .toLowerCase()
      .replace(/[-/&,:;()[\]'"`]/g, ' ')
      .replace(/[^a-z0-9\s]/g, ' ');

    const tokens: string[] = [];
    for (const part of cleaned.split(/\s+/)) {
      if (!part || STOPWORDS.has(part)) continue;
      let tok = part;
      if (
        tok.length >= 5 &&
        tok.endsWith('s') &&
        !tok.endsWith('ss') &&
        !tok.endsWith('us') &&
        !tok.endsWith('is')
      ) {
        tok = tok.slice(0, -1);
      }
      if (tok && !STOPWORDS.has(tok)) {
        tokens.push(tok);
      }
    }
    return Array.from(new Set(tokens));
  }

  private extractLecturerInitialsFromTag(text: string): string {
    const match = String(text || '').match(
      /\(\s*\d{4,6}-([A-Z]{2,5})\s*\)/i
    );
    return match ? match[1].toUpperCase() : '';
  }

  private doesLecturerMatchInitials(
    lecturer: string,
    initials: string
  ): boolean {
    if (!lecturer || !initials || initials.length < 2) return false;
    const words = lecturer
      .toUpperCase()
      .replace(/[.&,/()]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 0 && !LECTURER_HONORIFICS.has(w));
    if (words.length === 0) return false;

    const firstLetters = words.map((w) => w[0]).join('');
    // Ordered subsequence check (e.g. LHK in MLHK, FFM in FFBM, NIO in NIO)
    let pos = 0;
    for (const ch of initials) {
      const idx = firstLetters.indexOf(ch, pos);
      if (idx === -1) {
        // Fallback for compound names like NYY (NUR AZYYATI -> N + YY inside surname)
        const flat = words.join('');
        let fPos = 0;
        let allFoundInFlat = true;
        for (const c2 of initials) {
          const fi = flat.indexOf(c2, fPos);
          if (fi === -1) {
            allFoundInFlat = false;
            break;
          }
          fPos = fi + 1;
        }
        return allFoundInFlat && firstLetters.includes(initials[0]);
      }
      pos = idx + 1;
    }
    return true;
  }

  classifyEventKind(
    summary: string,
    description: string = '',
    statusLine?: string,
    url?: string
  ): 'assignment' | 'quiz' | 'attendance' | 'other' {
    const combinedHead = `${statusLine || ''} ${summary}`.trim();
    const combinedAll = `${combinedHead} ${description}`.trim();

    if (
      !/\b(assignment|submission|submit|coursework|report|project|quiz|mock test|scorm|closes|is due)\b/i.test(
        combinedHead
      ) &&
      /\b(attendance|lecture session|class session|consultation|briefing|zoom meeting|ms teams|bigbluebutton)\b/i.test(
        combinedAll
      )
    ) {
      return 'attendance';
    }

    if (url && /\/mod\/assign\//i.test(url)) {
      return 'assignment';
    }
    if (
      statusLine &&
      /\b(assignment|coursework|submission|workshop)\b.*\b(is due|due|closes)\b/i.test(
        statusLine
      )
    ) {
      return 'assignment';
    }

    if (url && /\/mod\/(quiz|scorm|lti|h5pactivity|lesson)\//i.test(url)) {
      return 'quiz';
    }
    if (
      statusLine &&
      /\b(quiz|scorm|lesson|choice|h5p)\b/i.test(statusLine)
    ) {
      return 'quiz';
    }

    if (
      /\b(assignment|coursework|submission|submit|report|project|portfolio|case study|proposal|deliverable|turnitin|practical test)\b/i.test(
        combinedHead
      )
    ) {
      return 'assignment';
    }

    if (
      /\bis due\b/i.test(summary) &&
      !/\b(quiz|mock test|scorm|feedback|survey|evaluation|attendance)\b/i.test(
        summary
      )
    ) {
      return 'assignment';
    }

    if (
      /\b(quiz|closes|scorm|mock test|class test|test\s*\d+|online test|introductory exercise|mcq|h5p|tutorial\s*\d+:?\s*.*(?:logic|circuit|hardware|sql|network))\b/i.test(
        combinedHead
      )
    ) {
      return 'quiz';
    }

    return 'other';
  }

  private isAttendanceLike(ev: MoodleCalendarEvent): boolean {
    const kind =
      ev.eventKind ||
      this.classifyEventKind(ev.summary, ev.description, undefined, ev.url);
    return kind === 'attendance';
  }

  private pickBestEventForModule(
    events: MoodleCalendarEvent[],
    nowMs: number = Date.now()
  ): MoodleCalendarEvent | null {
    const actionable = events.filter((ev) => !this.isAttendanceLike(ev));
    if (actionable.length === 0) return null;

    const cutoffMs = nowMs - 3600000; // 1h grace window for submissions due right now
    const getMs = (ev: MoodleCalendarEvent) => new Date(ev.startIso).getTime();
    const getKind = (ev: MoodleCalendarEvent) =>
      ev.eventKind ||
      this.classifyEventKind(ev.summary, ev.description, undefined, ev.url);

    const upcoming = actionable
      .filter((ev) => getMs(ev) >= cutoffMs)
      .sort((a, b) => getMs(a) - getMs(b));
    const overdue = actionable
      .filter((ev) => getMs(ev) < cutoffMs)
      .sort((a, b) => getMs(b) - getMs(a)); // latest overdue first

    const upAssign = upcoming.find((ev) => getKind(ev) === 'assignment');
    if (upAssign) return upAssign;

    const upQuiz = upcoming.find((ev) => getKind(ev) === 'quiz');
    if (upQuiz) return upQuiz;

    if (upcoming.length > 0) return upcoming[0];

    const overAssign = overdue.find((ev) => getKind(ev) === 'assignment');
    if (overAssign) return overAssign;

    return overdue[0] || null;
  }

  private unescapeIcsValue(raw: string): string {
    return raw
      .replace(/\\n/gi, '\n')
      .replace(/\\,/g, ',')
      .replace(/\\;/g, ';')
      .replace(/\\\\/g, '\\')
      .trim();
  }

  private escapeIcsText(raw: string): string {
    return raw
      .replace(/\\/g, '\\\\')
      .replace(/\r?\n/g, '\\n')
      .replace(/,/g, '\\,')
      .replace(/;/g, '\\;');
  }

  parseIcsDate(rawValue: string): { iso: string; displayDate: string } | null {
    const clean = rawValue.trim();
    if (!clean) return null;

    // 1. Standard UTC or Floating DateTime: YYYYMMDDTHHMMSS(Z)?
    const dtMatch = clean.match(
      /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/i
    );
    if (dtMatch) {
      const [, y, m, d, hh, mm, ss, z] = dtMatch;
      const iso = z
        ? new Date(
            Date.UTC(
              Number(y),
              Number(m) - 1,
              Number(d),
              Number(hh),
              Number(mm),
              Number(ss)
            )
          ).toISOString()
        : new Date(`${y}-${m}-${d}T${hh}:${mm}:${ss}+08:00`).toISOString();

      if (isNaN(new Date(iso).getTime())) return null;
      return {
        iso,
        displayDate: formatMalaysiaDateTime(iso),
      };
    }

    // 2. Date-only VALUE=DATE: YYYYMMDD -> end of day in MYT (+08:00)
    const dateOnlyMatch = clean.match(/^(\d{4})(\d{2})(\d{2})$/);
    if (dateOnlyMatch) {
      const [, y, m, d] = dateOnlyMatch;
      const iso = new Date(`${y}-${m}-${d}T23:59:00+08:00`).toISOString();
      if (isNaN(new Date(iso).getTime())) return null;
      return {
        iso,
        displayDate: formatMalaysiaDateTime(iso),
      };
    }

    return null;
  }

  private scrubTpNumbers(text?: string): string {
    return String(text || '')
      .replace(/\bTP\d{5,8}\b/gi, 'TPxxxxxx')
      .trim()
      .slice(0, 140);
  }

  private matchEventToModule(
    summary: string,
    categories: string[],
    description: string,
    modules: ApuModuleItem[],
    courseHint: string = ''
  ): { code?: string; name?: string } {
    if (!modules || modules.length === 0) return {};

    const primarySegments = [courseHint, ...categories, summary]
      .map((s) => String(s || '').trim())
      .filter(Boolean);
    const primaryText = primarySegments.join(' ').trim();
    const allText = [primaryText, description].filter(Boolean).join(' ').trim();
    const upperAllText = allText.toUpperCase();
    const lowerPrimaryText = primaryText.toLowerCase();
    const tagInitials = this.extractLecturerInitialsFromTag(primaryText);

    // Split primary strings on separators for clean title-level token matching
    const subSegments: string[] = [];
    for (const seg of primarySegments) {
      subSegments.push(seg);
      for (const piece of seg.split(/[|·•\n:]/)) {
        const cleanPiece = piece.trim();
        if (cleanPiece.length >= 6) subSegments.push(cleanPiece);
      }
    }

    let bestScore = 0;
    let bestMatch: { code?: string; name?: string } = {};

    for (const mod of modules) {
      let score = 0;
      const fullCode = mod.code.trim().toUpperCase();
      const fullCodeNoParen = fullCode.replace(/\([^)]*\)/g, '').trim();

      if (
        (fullCode && upperAllText.includes(fullCode)) ||
        (fullCodeNoParen.length >= 6 && upperAllText.includes(fullCodeNoParen))
      ) {
        score = Math.max(score, 130);
      }

      const courseNumMatch = fullCode.match(/^([A-Z]{2,4}\d{3,4})/);
      if (courseNumMatch) {
        const baseEsc = courseNumMatch[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        if (new RegExp(`\\b${baseEsc}(?:\\b|-)`, 'i').test(allText)) {
          score = Math.max(score, 110);
        }
      }

      const tokens = fullCode.split('-');
      const shortSuffix = tokens[tokens.length - 1] || '';
      const cleanSuffix = shortSuffix.replace(/\([^)]*\)/g, '').trim();
      if (cleanSuffix.length >= 4) {
        const escaped = cleanSuffix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        if (new RegExp(`\\b${escaped}\\b`, 'i').test(primaryText)) {
          score = Math.max(score, 82);
        }
      } else if (cleanSuffix.length === 3) {
        const escaped = cleanSuffix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        // 3-char codes (PYP, IDB, PEP): require uppercase word OR explicit hyphen prefix to avoid common words like "pep talk"
        if (
          new RegExp(`\\b${escaped}\\b`).test(primaryText) ||
          new RegExp(`-${escaped}\\b`, 'i').test(primaryText)
        ) {
          score = Math.max(score, 82);
        }
      } else if (cleanSuffix.length === 2) {
        const escaped = cleanSuffix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        // 2-char codes like "-IN" (Introduction to Networking): strictly case-sensitive uppercase "-IN" so "check-in" / "sign-in" never match
        if (new RegExp(`-${escaped}\\b`).test(primaryText)) {
          score = Math.max(score, 78);
        }
      }

      const modName = mod.name.trim().toLowerCase();
      if (modName.length >= 8 && lowerPrimaryText.includes(modName)) {
        score = Math.max(score, 96);
      }

      const modTokens = this.normalizeTitleTokens(mod.name);
      if (modTokens.length >= 1) {
        for (const seg of subSegments) {
          const segTokens = this.normalizeTitleTokens(seg);
          if (segTokens.length === 0) continue;
          const segSet = new Set(segTokens);
          let hits = 0;
          for (const mt of modTokens) {
            if (segSet.has(mt)) hits++;
          }
          const minRequired = modTokens.length >= 2 ? 2 : 1;
          if (hits < minRequired) continue;
          if (modTokens.length === 1 && segTokens.length > 3) continue;

          const dice = (2 * hits) / (modTokens.length + segTokens.length);
          const coverage = hits / modTokens.length;
          if (dice >= 0.72 || (coverage === 1 && segTokens.length <= modTokens.length + 2)) {
            const tokenScore = dice >= 0.9 ? 90 : Math.round(70 + dice * 18);
            score = Math.max(score, tokenScore);
          }
        }
      }

      if (
        score >= 65 &&
        tagInitials &&
        this.doesLecturerMatchInitials(mod.lecturer, tagInitials)
      ) {
        score += 25;
      }

      if (score > bestScore) {
        bestScore = score;
        bestMatch = { code: mod.code, name: mod.name };
      }
    }

    return bestScore >= 65 ? bestMatch : {};
  }

  parseIcsText(
    icsRaw: string,
    modules: ApuModuleItem[] = []
  ): MoodleCalendarEvent[] {
    if (!icsRaw || !icsRaw.trim()) return [];

    // RFC 5545 Section 3.1: Unfold CRLF + whitespace continuation lines
    const unfolded = icsRaw.replace(/\r?\n[ \t]/g, '');
    const lines = unfolded.split(/\r?\n/);

    const events: MoodleCalendarEvent[] = [];
    let current: Record<string, string> | null = null;
    let inSubcomponent = false;

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;

      if (trimmed.toUpperCase() === 'BEGIN:VEVENT') {
        current = {};
        inSubcomponent = false;
        continue;
      }

      if (trimmed.toUpperCase() === 'END:VEVENT') {
        if (current) {
          const dtStart = current.DTSTART || '';
          const parsedStart = this.parseIcsDate(dtStart);
          if (parsedStart && current.SUMMARY) {
            const parsedEnd = current.DTEND
              ? this.parseIcsDate(current.DTEND)
              : null;
            const summary = this.unescapeIcsValue(current.SUMMARY);
            const description = this.unescapeIcsValue(current.DESCRIPTION || '');
            const categories = (current.CATEGORIES || '')
              .split(',')
              .map((c) => this.unescapeIcsValue(c))
              .filter(Boolean);
            const url = current.URL ? current.URL.trim() : undefined;

            const match = this.matchEventToModule(
              summary,
              categories,
              description,
              modules
            );
            const eventKind = this.classifyEventKind(
              summary,
              description,
              undefined,
              url
            );

            events.push({
              uid:
                current.UID ||
                `evt_${events.length + 1}_${parsedStart.iso.slice(0, 10)}`,
              summary,
              description,
              categories,
              startIso: parsedStart.iso,
              endIso: parsedEnd?.iso,
              displayDate: parsedStart.displayDate,
              matchedModuleCode: match.code,
              matchedModuleName: match.name,
              url,
              eventKind,
            });
          }
        }
        current = null;
        inSubcomponent = false;
        continue;
      }

      if (!current) continue;

      if (trimmed.toUpperCase().startsWith('BEGIN:')) {
        inSubcomponent = true;
        continue;
      }
      if (trimmed.toUpperCase().startsWith('END:')) {
        inSubcomponent = false;
        continue;
      }
      if (inSubcomponent) continue;

      const colonIdx = trimmed.indexOf(':');
      if (colonIdx <= 0) continue;

      const propPart = trimmed.slice(0, colonIdx);
      const valPart = trimmed.slice(colonIdx + 1);
      const propName = propPart.split(';')[0].trim().toUpperCase();

      if (propName === 'CATEGORIES' && current.CATEGORIES) {
        current.CATEGORIES = `${current.CATEGORIES},${valPart}`;
      } else {
        current[propName] = valPart;
      }
    }

    return events.sort(
      (a, b) => new Date(a.startIso).getTime() - new Date(b.startIso).getTime()
    );
  }

  private parseTimelineDateLine(
    rawLine: string
  ): { year: number; month: number; day: number } | null {
    const clean = rawLine
      .replace(/^[#>*\s]+/, '')
      .replace(/[*_`]+/g, '')
      .trim();
    if (!clean) return null;

    if (/^Today$/i.test(clean)) {
      const [y, m, d] = getMalaysiaDateIso().split('-').map(Number);
      return { year: y, month: m, day: d };
    }
    if (/^Tomorrow$/i.test(clean)) {
      const [y, m, d] = getMalaysiaDateIso(new Date(Date.now() + 86400000))
        .split('-')
        .map(Number);
      return { year: y, month: m, day: d };
    }

    // Standard Moodle 4 format: "Thursday, 29 October 2026" or "29 October 2026"
    const m1 = clean.match(
      /^(?:(?:Monday|Mon|Tuesday|Tue|Tues|Wednesday|Wed|Thursday|Thu|Thur|Friday|Fri|Saturday|Sat|Sunday|Sun)\s*,?\s+)?(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/i
    );
    if (m1) {
      const day = Number(m1[1]);
      const month = MONTH_INDEX[m1[2].toLowerCase()];
      const year = Number(m1[3]);
      if (month && day >= 1 && day <= 31 && year >= 2020 && year <= 2040) {
        return { year, month, day };
      }
    }

    // US/Alt format fallback: "October 29, 2026"
    const m2 = clean.match(
      /^(?:(?:Monday|Mon|Tuesday|Tue|Tues|Wednesday|Wed|Thursday|Thu|Thur|Friday|Fri|Saturday|Sat|Sunday|Sun)\s*,?\s+)?([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})$/i
    );
    if (m2) {
      const month = MONTH_INDEX[m2[1].toLowerCase()];
      const day = Number(m2[2]);
      const year = Number(m2[3]);
      if (month && day >= 1 && day <= 31 && year >= 2020 && year <= 2040) {
        return { year, month, day };
      }
    }

    return null;
  }

  private parseTimelineTimeLine(
    rawLine: string
  ): { hour: number; minute: number } | null {
    const clean = rawLine.trim();
    const m = clean.match(/^(\d{1,2}):(\d{2})(?:\s*(AM|PM))?(?:\s*MYT)?$/i);
    if (!m) return null;
    let hour = Number(m[1]);
    const minute = Number(m[2]);
    const mer = m[3]?.toUpperCase();
    if (mer === 'PM' && hour < 12) hour += 12;
    if (mer === 'AM' && hour === 12) hour = 0;
    if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
    return { hour, minute };
  }

  private parseTimelineTypeStatusLine(rawLine: string): {
    kindLabel: string;
    coursePart?: string;
    isOpenOnly: boolean;
  } | null {
    const clean = rawLine.trim();
    const m = clean.match(
      /^(Assignment|Coursework|Submission|Workshop|Quiz|SCORM(?:\s+package)?|Lesson|Feedback|Forum|Choice|Database|Survey|Questionnaire|Attendance|H5P|Turnitin(?:\s+Assignment(?:\s+\d+)?)?)\s+(is\s+due|closes|opens|ends|due)(?:\s*(?:·|•|\u00b7|-|–|\|)\s*(.+))?$/i
    );
    if (!m) return null;
    const isOpenOnly = /^opens$/i.test(m[2]);
    return {
      kindLabel: `${m[1]} ${m[2]}`.trim(),
      coursePart: m[3]?.trim() || undefined,
      isOpenOnly,
    };
  }

  private extractTimelineTitleAndUrl(rawLine: string): {
    title: string;
    url?: string;
  } {
    let clean = rawLine.trim();
    clean = clean.replace(/^Overdue(?=\[|[A-Z0-9]|\s|$)/, '').trim();
    const mdMatch = clean.match(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/);
    if (mdMatch) {
      return {
        title: mdMatch[1].trim(),
        url: mdMatch[2].trim(),
      };
    }
    return { title: clean };
  }

  /**
   * Isolates the Moodle Dashboard "Timeline" section when a user copies the whole page (Ctrl+A / Select All).
   * Falls back cleanly to all lines if the user already copied only the Timeline block.
   */
  private extractTimelineSectionLines(rawLines: string[]): string[] {
    if (rawLines.length === 0) return [];

    const END_MARKERS = new Set([
      'upcoming events',
      'calendar',
      'latest announcements',
      'online users',
      'badges',
      'private files',
      'data retention summary',
      'get the mobile app',
      'switch to the standard theme',
      'contact site support',
      'powered by moodle',
    ]);

    const looksLikeFullDashboard = rawLines.some((l) => {
      const low = l.toLowerCase();
      return (
        low === 'skip to main content' ||
        low === 'recently accessed courses' ||
        low === 'course overview' ||
        low === 'my courses' ||
        low.startsWith('you are logged in as ') ||
        low === 'data retention summary'
      );
    });

    if (!looksLikeFullDashboard) {
      return rawLines;
    }

    // Find the Timeline section heading that actually precedes timeline date lines
    let startIdx = -1;
    for (let i = 0; i < rawLines.length; i++) {
      const low = rawLines[i].toLowerCase();
      if (low === 'timeline' || low === 'timeline search by activity type or name') {
        // Confirm at least one Timeline date line appears after this heading before hitting an end marker
        let sawDate = false;
        for (let j = i + 1; j < rawLines.length; j++) {
          const jLow = rawLines[j].toLowerCase();
          if (sawDate || END_MARKERS.has(jLow)) break;
          if (this.parseTimelineDateLine(rawLines[j])) {
            sawDate = true;
            break;
          }
        }
        if (sawDate) {
          startIdx = i + 1;
        }
      }
    }

    if (startIdx < 0) {
      return rawLines;
    }

    const sliced: string[] = [];
    for (let i = startIdx; i < rawLines.length; i++) {
      const low = rawLines[i].toLowerCase();
      if (
        sliced.length > 0 &&
        (END_MARKERS.has(low) ||
          low.startsWith('you are logged in as ') ||
          low.startsWith('recently accessed courses') ||
          low.startsWith('course overview'))
      ) {
        break;
      }
      sliced.push(rawLines[i]);
    }

    const hasDateInside = sliced.some((l) => Boolean(this.parseTimelineDateLine(l)));
    return hasDateInside ? sliced : rawLines;
  }

  /**
   * Parses copy-pasted text from APU Moodle Dashboard Timeline (lms2.apiit.edu.my/my/)
   * Supports both "Sort by courses" and "Sort by dates", plain browser selection, full-page Ctrl+A, and Markdown links.
   */
  parseMoodleTimelineText(
    rawText: string,
    modules: ApuModuleItem[] = []
  ): MoodleCalendarEvent[] {
    if (!rawText || !rawText.trim()) return [];

    const allLines = rawText
      .split(/\r?\n/)
      .map((l) => l.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim())
      .filter(Boolean);

    const lines = this.extractTimelineSectionLines(allLines);

    const events: MoodleCalendarEvent[] = [];
    let currentCourse = '';
    let pendingDate: { year: number; month: number; day: number } | null = null;
    let pendingTime: { hour: number; minute: number } | null = null;
    let pendingTitle = '';
    let pendingUrl: string | undefined;

    const flushPending = (statusLabel?: string, inlineCourse?: string, skipOpenOnly = false) => {
      if (skipOpenOnly || !pendingTitle || !pendingDate) {
        pendingTitle = '';
        pendingUrl = undefined;
        pendingTime = null;
        return;
      }

      const hh = String(pendingTime ? pendingTime.hour : 23).padStart(2, '0');
      const mm = String(pendingTime ? pendingTime.minute : 59).padStart(2, '0');
      const mStr = String(pendingDate.month).padStart(2, '0');
      const dStr = String(pendingDate.day).padStart(2, '0');
      const parsedDt = new Date(
        `${pendingDate.year}-${mStr}-${dStr}T${hh}:${mm}:00+08:00`
      );

      if (!isNaN(parsedDt.getTime())) {
        const startIso = parsedDt.toISOString();
        const courseContext = inlineCourse || currentCourse;
        const categories = courseContext ? [courseContext] : [];
        const description = [courseContext, statusLabel].filter(Boolean).join(' • ');
        const match = this.matchEventToModule(
          pendingTitle,
          categories,
          description,
          modules,
          courseContext
        );
        const eventKind = this.classifyEventKind(
          pendingTitle,
          description,
          statusLabel,
          pendingUrl
        );

        events.push({
          uid: `tl_${events.length + 1}_${startIso.slice(0, 10)}_${pendingTitle
            .slice(0, 16)
            .replace(/[^a-zA-Z0-9]/g, '')}`,
          summary: pendingTitle,
          description,
          categories,
          startIso,
          displayDate: formatMalaysiaDateTime(startIso),
          matchedModuleCode: match.code,
          matchedModuleName: match.name,
          url: pendingUrl,
          eventKind,
        });
      }

      pendingTitle = '';
      pendingUrl = undefined;
      pendingTime = null;
    };

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];

      const dateVal = this.parseTimelineDateLine(line);
      if (dateVal) {
        if (pendingTitle && pendingDate) {
          flushPending();
        }
        pendingDate = dateVal;
        pendingTime = null;
        continue;
      }

      const timeVal = this.parseTimelineTimeLine(line);
      if (timeVal) {
        if (pendingTitle && pendingDate) {
          flushPending();
        }
        pendingTime = timeVal;
        continue;
      }

      const statusVal = this.parseTimelineTypeStatusLine(line);
      if (statusVal) {
        flushPending(
          statusVal.kindLabel,
          statusVal.coursePart,
          statusVal.isOpenOnly
        );
        continue;
      }

      const extracted = this.extractTimelineTitleAndUrl(line);
      if (!extracted.title) continue;

      const lowerTitle = extracted.title.toLowerCase();
      if (TIMELINE_UI_NOISE.has(lowerTitle) || /^\d{1,2}$/.test(lowerTitle)) {
        continue;
      }

      // Course header detection:
      // Case A: Standard Moodle course suffix like "Programming with Python (102026-LHK)" (no activity link)
      // Case B: Line directly preceding a Date line and not containing a link / status
      const nextDateVal =
        i + 1 < lines.length ? this.parseTimelineDateLine(lines[i + 1]) : null;
      const hasCohortTag = /\(\s*\d{4,6}-[A-Z0-9]{2,8}\s*\)/i.test(
        extracted.title
      );
      const hasModulePrefix = /^(?:CT|MPU|BM|ENG|AQ|FN)\d{3}/i.test(
        extracted.title
      );

      if (
        !extracted.url &&
        (hasCohortTag ||
          nextDateVal !== null ||
          (hasModulePrefix && !pendingDate && !pendingTime))
      ) {
        if (pendingTitle && pendingDate) {
          flushPending();
        }
        currentCourse = extracted.title;
        pendingDate = null;
        pendingTime = null;
        continue;
      }

      // Otherwise treat as the Activity Title line (e.g. "[Submission](...)" or "Tutorial Week 5: Digital Security")
      if (pendingDate) {
        if (pendingTitle) {
          flushPending();
        }
        pendingTitle = extracted.title;
        pendingUrl = extracted.url;
      }
    }

    if (pendingTitle && pendingDate) {
      flushPending();
    }

    return events.sort(
      (a, b) => new Date(a.startIso).getTime() - new Date(b.startIso).getTime()
    );
  }

  getCalendarSyncState(): MoodleCalendarSyncState | null {
    const raw = safeStorageGet(STORAGE_KEY_ICS_STATE);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as MoodleCalendarSyncState;
      if (parsed && Array.isArray(parsed.events)) return parsed;
    } catch {
      // ignore
    }
    return null;
  }

  getSyncedEvents(): MoodleCalendarEvent[] {
    return this.getCalendarSyncState()?.events || [];
  }

  getCustomDeadlinesMap(): Record<string, CustomModuleDeadline> {
    const raw = safeStorageGet(STORAGE_KEY_CUSTOM_DEADLINES);
    if (!raw) return {};
    try {
      return (JSON.parse(raw) as Record<string, CustomModuleDeadline>) || {};
    } catch {
      return {};
    }
  }

  setCustomDeadline(
    moduleCode: string,
    deadlineIso: string,
    source: CustomModuleDeadline['source'] = 'manual',
    customLabel?: string,
    summary?: string,
    eventKind?: CustomModuleDeadline['eventKind']
  ): CustomModuleDeadline | null {
    const cleanCode = moduleCode.trim().toUpperCase();
    if (!cleanCode) return null;

    const map = this.getCustomDeadlinesMap();
    if (!deadlineIso.trim()) {
      delete map[cleanCode];
      safeStorageSet(STORAGE_KEY_CUSTOM_DEADLINES, JSON.stringify(map));
      return null;
    }

    const parsed = new Date(deadlineIso);
    if (isNaN(parsed.getTime())) return null;

    const entry: CustomModuleDeadline = {
      moduleCode: cleanCode,
      deadlineIso: parsed.toISOString(),
      deadlineText: customLabel?.trim() || formatMalaysiaDateTime(parsed),
      source,
      updatedAt: new Date().toISOString(),
    };
    if (summary && summary.trim()) {
      entry.summary = summary.trim().slice(0, 140);
    }
    if (eventKind) {
      entry.eventKind = eventKind;
    }
    map[cleanCode] = entry;
    safeStorageSet(STORAGE_KEY_CUSTOM_DEADLINES, JSON.stringify(map));
    return entry;
  }

  saveBriefExtractedDeadline(
    moduleCode: string,
    deadlineIso: string,
    deadlineText?: string
  ): void {
    const cleanCode = moduleCode.trim().toUpperCase();
    if (!cleanCode || !deadlineIso.trim()) return;
    const existing = this.getCustomDeadlinesMap()[cleanCode];
    // Respect explicit manual or Moodle ICS/Timeline deadlines over brief auto-extraction
    if (existing && (existing.source === 'manual' || existing.source === 'moodle_ics')) {
      return;
    }
    this.setCustomDeadline(cleanCode, deadlineIso, 'brief_pdf', deadlineText);
  }

  saveCrowdSyncedDeadlines(
    deadlines: GlobalIntakeDeadlineItem[],
    sourceType: 'crowd_sync' | 'cohort_sync' = 'crowd_sync',
    options?: { reconcilePastDue?: boolean; nowMs?: number }
  ): number {
    if (!Array.isArray(deadlines) || deadlines.length === 0) return 0;
    const map = this.getCustomDeadlinesMap();
    let updatedCount = 0;
    const incomingCodes = new Set<string>();
    const cutoffMs = (options?.nowMs ?? Date.now()) - 86400000;

    if (options?.reconcilePastDue) {
      for (const item of deadlines) {
        const cleanCode = (item.moduleCode || '').trim().toUpperCase();
        if (cleanCode) incomingCodes.add(cleanCode);
      }
      for (const [key, entry] of Object.entries(map)) {
        if (entry.source !== sourceType) continue;
        if (incomingCodes.has(key)) continue;
        const ms = new Date(entry.deadlineIso).getTime();
        if (!isNaN(ms) && ms < cutoffMs) {
          delete map[key];
          updatedCount++;
        }
      }
    }

    for (const item of deadlines) {
      const cleanCode = (item.moduleCode || '').trim().toUpperCase();
      const rawIso = (item.deadlineIso || '').trim();
      if (!cleanCode || !rawIso) continue;
      const parsed = new Date(rawIso);
      if (isNaN(parsed.getTime())) continue;

      const existing = map[cleanCode];
      // Priority: manual > moodle_ics > brief_pdf > crowd_sync (exact intake) > cohort_sync (sibling intake)
      if (
        existing &&
        (existing.source === 'manual' ||
          existing.source === 'moodle_ics' ||
          existing.source === 'brief_pdf')
      ) {
        continue;
      }
      if (sourceType === 'cohort_sync' && existing?.source === 'crowd_sync') {
        continue;
      }

      const normalizedIso = parsed.toISOString();
      const nextText =
        item.deadlineText &&
        item.deadlineText !== 'Not set yet' &&
        item.deadlineText !== 'Week 14'
          ? item.deadlineText.trim()
          : formatMalaysiaDateTime(parsed);
      const nextSummary = item.summary ? this.scrubTpNumbers(item.summary) : undefined;

      if (
        existing?.source === sourceType &&
        existing.deadlineIso === normalizedIso &&
        existing.deadlineText === nextText &&
        (existing.summary || undefined) === nextSummary
      ) {
        continue;
      }

      const entry: CustomModuleDeadline = {
        moduleCode: cleanCode,
        deadlineIso: normalizedIso,
        deadlineText: nextText,
        source: sourceType,
        updatedAt: new Date().toISOString(),
      };
      if (nextSummary) {
        entry.summary = nextSummary;
      }
      map[cleanCode] = entry;
      updatedCount++;
    }

    if (updatedCount > 0) {
      safeStorageSet(STORAGE_KEY_CUSTOM_DEADLINES, JSON.stringify(map));
    }
    return updatedCount;
  }

  getDeadlineSourceForModule(
    moduleCode: string
  ): CustomModuleDeadline['source'] | null {
    const cleanCode = moduleCode.trim().toUpperCase();
    if (!cleanCode) return null;
    return this.getEffectiveDeadlineForModule(cleanCode)?.source || null;
  }

  getMatchedModuleDeadlinesSnapshot(): GlobalIntakeDeadlineItem[] {
    const map = this.getCustomDeadlinesMap();
    const out: GlobalIntakeDeadlineItem[] = [];
    for (const entry of Object.values(map)) {
      if (
        (entry.source === 'moodle_ics' || entry.source === 'brief_pdf') &&
        entry.deadlineIso
      ) {
        const snapItem: GlobalIntakeDeadlineItem = {
          moduleCode: entry.moduleCode,
          deadlineIso: entry.deadlineIso,
          deadlineText: entry.deadlineText,
        };
        const cleanSummary = this.scrubTpNumbers(entry.summary);
        if (cleanSummary) {
          snapItem.summary = cleanSummary;
        }
        out.push(snapItem);
      }
    }
    return out;
  }

  getEffectiveDeadlineForModule(moduleCode: string): CustomModuleDeadline | null {
    const cleanCode = moduleCode.trim().toUpperCase();
    if (!cleanCode) return null;

    const custom = this.getCustomDeadlinesMap()[cleanCode];
    if (custom) return custom;

    const events = this.getSyncedEvents().filter(
      (ev) => ev.matchedModuleCode?.toUpperCase() === cleanCode
    );
    if (events.length === 0) return null;

    const chosen = this.pickBestEventForModule(events);
    if (!chosen) return null;

    return {
      moduleCode: cleanCode,
      deadlineIso: chosen.startIso,
      deadlineText: chosen.displayDate,
      source: 'moodle_ics',
      updatedAt: this.getCalendarSyncState()?.importedAt || new Date().toISOString(),
      summary: chosen.summary,
      eventKind:
        chosen.eventKind ||
        this.classifyEventKind(chosen.summary, chosen.description, undefined, chosen.url),
    };
  }

  saveSyncedEvents(
    events: MoodleCalendarEvent[],
    sourceLabel: string,
    nowMs: number = Date.now()
  ): MoodleCalendarSyncState {
    const state: MoodleCalendarSyncState = {
      importedAt: new Date().toISOString(),
      sourceLabel,
      events,
    };
    safeStorageSet(STORAGE_KEY_ICS_STATE, JSON.stringify(state));

    // Replace previous moodle_ics entries so stale/wrongly matched ghosts disappear cleanly; preserve manual overrides
    const currentMap = this.getCustomDeadlinesMap();
    for (const [key, entry] of Object.entries(currentMap)) {
      if (entry.source === 'moodle_ics') {
        delete currentMap[key];
      }
    }

    const grouped = new Map<string, MoodleCalendarEvent[]>();
    for (const ev of events) {
      if (!ev.matchedModuleCode) continue;
      const key = ev.matchedModuleCode.trim().toUpperCase();
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key)!.push(ev);
    }

    for (const [modCode, list] of grouped.entries()) {
      if (currentMap[modCode]?.source === 'manual') continue;
      const picked = this.pickBestEventForModule(list, nowMs);
      if (!picked) continue;
      currentMap[modCode] = {
        moduleCode: modCode,
        deadlineIso: picked.startIso,
        deadlineText: picked.displayDate,
        source: 'moodle_ics',
        updatedAt: state.importedAt,
        summary: picked.summary,
        eventKind:
          picked.eventKind ||
          this.classifyEventKind(picked.summary, picked.description, undefined, picked.url),
      };
    }

    safeStorageSet(STORAGE_KEY_CUSTOM_DEADLINES, JSON.stringify(currentMap));
    return state;
  }

  importFromIcsText(
    icsRaw: string,
    modules: ApuModuleItem[],
    sourceLabel: string = 'Moodle Calendar (.ics)',
    nowMs?: number
  ): { ok: boolean; events: MoodleCalendarEvent[]; matchedCount: number; message: string } {
    if (!icsRaw.includes('BEGIN:VCALENDAR') || !icsRaw.includes('BEGIN:VEVENT')) {
      return {
        ok: false,
        events: [],
        matchedCount: 0,
        message: 'No valid calendar events found. Make sure it is a Moodle .ics export.',
      };
    }

    const events = this.parseIcsText(icsRaw, modules);
    if (events.length === 0) {
      return {
        ok: false,
        events: [],
        matchedCount: 0,
        message: 'The .ics calendar contains 0 events.',
      };
    }

    this.saveSyncedEvents(events, sourceLabel, nowMs);
    const matchedCount = events.filter((e) => Boolean(e.matchedModuleCode)).length;
    return {
      ok: true,
      events,
      matchedCount,
      message: `Synced ${events.length} Moodle events (${matchedCount} matched to your intake modules).`,
    };
  }

  importFromTimelineText(
    rawText: string,
    modules: ApuModuleItem[],
    sourceLabel: string = 'Moodle Timeline',
    nowMs?: number
  ): { ok: boolean; events: MoodleCalendarEvent[]; matchedCount: number; message: string } {
    const events = this.parseMoodleTimelineText(rawText, modules);
    if (events.length === 0) {
      return {
        ok: false,
        events: [],
        matchedCount: 0,
        message:
          'No Moodle Timeline dates recognized. Select and copy text from Moodle Dashboard Timeline (or paste raw .ics BEGIN:VCALENDAR).',
      };
    }

    this.saveSyncedEvents(events, sourceLabel, nowMs);
    const matchedModules = new Set(
      events.map((e) => e.matchedModuleCode).filter(Boolean)
    );
    const matchedCount = matchedModules.size;
    return {
      ok: true,
      events,
      matchedCount,
      message: `Synced ${events.length} Timeline activities (${matchedCount} intake modules matched).`,
    };
  }

  importFromPastedText(
    rawText: string,
    modules: ApuModuleItem[],
    nowMs?: number
  ): { ok: boolean; events: MoodleCalendarEvent[]; matchedCount: number; message: string } {
    const clean = (rawText || '').trim();
    if (!clean) {
      return {
        ok: false,
        events: [],
        matchedCount: 0,
        message: 'Paste Moodle Timeline text or raw .ics calendar content first.',
      };
    }
    if (clean.includes('BEGIN:VCALENDAR')) {
      return this.importFromIcsText(clean, modules, 'Pasted Moodle .ics', nowMs);
    }
    return this.importFromTimelineText(clean, modules, 'Moodle Timeline', nowMs);
  }

  async importFromIcsFile(
    file: File,
    modules: ApuModuleItem[]
  ): Promise<{ ok: boolean; events: MoodleCalendarEvent[]; matchedCount: number; message: string }> {
    const text = await file.text();
    if (text.includes('BEGIN:VCALENDAR')) {
      return this.importFromIcsText(text, modules, file.name);
    }
    return this.importFromTimelineText(text, modules, file.name);
  }

  getSavedFeedConfig(): SavedMoodleFeedConfig | null {
    const raw = safeStorageGet(STORAGE_KEY_ICS_FEED_CONFIG);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as SavedMoodleFeedConfig;
      if (parsed && typeof parsed.url === 'string' && parsed.url.trim()) {
        return parsed;
      }
    } catch {
      // ignore
    }
    return null;
  }

  saveFeedConfig(url: string, autoRefresh = true): void {
    const clean = url.trim();
    if (!clean) {
      safeStorageRemove(STORAGE_KEY_ICS_FEED_CONFIG);
      return;
    }
    const next: SavedMoodleFeedConfig = {
      url: clean,
      autoRefresh,
      lastSyncedAt: new Date().toISOString(),
    };
    safeStorageSet(STORAGE_KEY_ICS_FEED_CONFIG, JSON.stringify(next));
  }

  async importFromIcsUrl(
    rawUrl: string,
    modules: ApuModuleItem[],
    options?: { saveFeedUrl?: boolean; autoRefresh?: boolean }
  ): Promise<{
    ok: boolean;
    corsBlocked?: boolean;
    events: MoodleCalendarEvent[];
    matchedCount: number;
    message: string;
  }> {
    let cleanUrl = rawUrl.trim();
    if (!cleanUrl) {
      return {
        ok: false,
        events: [],
        matchedCount: 0,
        message: 'Paste your Moodle calendar export URL first.',
      };
    }

    if (cleanUrl.toLowerCase().startsWith('webcal://')) {
      cleanUrl = `https://${cleanUrl.slice(9)}`;
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(cleanUrl);
    } catch {
      return {
        ok: false,
        events: [],
        matchedCount: 0,
        message: 'Invalid URL format. Paste the full https:// Moodle calendar link.',
      };
    }

    if (parsedUrl.protocol !== 'https:') {
      return {
        ok: false,
        events: [],
        matchedCount: 0,
        message: 'Only HTTPS calendar links are allowed.',
      };
    }

    const shouldSaveFeed = options?.saveFeedUrl !== false;
    const autoRefreshFlag = options?.autoRefresh !== false;

    // 1. On native Android / iOS, CapacitorHttp fetches directly without browser CORS limits
    if (Capacitor.isNativePlatform()) {
      try {
        const res = await CapacitorHttp.get({
          url: parsedUrl.toString(),
          connectTimeout: 8000,
          readTimeout: 8000,
        });
        const bodyText = typeof res.data === 'string' ? res.data : '';
        if (res.status >= 200 && res.status < 300 && bodyText.includes('BEGIN:VCALENDAR')) {
          const imported = this.importFromIcsText(bodyText, modules, parsedUrl.hostname);
          if (imported.ok && shouldSaveFeed) {
            this.saveFeedConfig(parsedUrl.toString(), autoRefreshFlag);
          }
          return imported;
        }
        return {
          ok: false,
          events: [],
          matchedCount: 0,
          message: `Calendar link returned HTTP ${res.status}. Try "Export" to download the .ics file and upload it directly.`,
        };
      } catch {
        return {
          ok: false,
          events: [],
          matchedCount: 0,
          message: 'Could not reach the calendar URL. Check your internet connection or upload the .ics file.',
        };
      }
    }

    // 2. Web browser: try first-party Worker proxy (/api/ics-proxy) then direct CORS fetch
    const candidates = [
      `/api/ics-proxy?url=${encodeURIComponent(parsedUrl.toString())}`,
      parsedUrl.toString(),
    ];
    let proxyErrorDetail = '';

    for (const candidate of candidates) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 7000);
        const res = await fetch(candidate, { signal: controller.signal });
        clearTimeout(timer);
        if (!res.ok) {
          if (candidate.startsWith('/api/ics-proxy')) {
            try {
              const errJson = await res.json();
              if (errJson?.error) proxyErrorDetail = String(errJson.error);
            } catch {
              // ignore non-JSON
            }
          }
          continue;
        }
        const text = await res.text();
        if (text.includes('BEGIN:VCALENDAR')) {
          const imported = this.importFromIcsText(text, modules, parsedUrl.hostname);
          if (imported.ok && shouldSaveFeed) {
            this.saveFeedConfig(parsedUrl.toString(), autoRefreshFlag);
          }
          return imported;
        }
      } catch {
        // try next or report browser CORS limitation
      }
    }

    return {
      ok: false,
      corsBlocked: !proxyErrorDetail,
      events: [],
      matchedCount: 0,
      message:
        proxyErrorDetail ||
        'Browser security blocked direct remote fetch from this domain. Open the link or click "Export" in Moodle Calendar to save the .ics file, then drop it above (100% offline-ready).',
    };
  }

  async autoRefreshSavedFeedIfDue(
    modules: ApuModuleItem[],
    force = false
  ): Promise<{
    ok: boolean;
    refreshed: boolean;
    eventsCount: number;
    message: string;
  }> {
    const cfg = this.getSavedFeedConfig();
    if (!cfg || !cfg.url) {
      return { ok: false, refreshed: false, eventsCount: 0, message: '' };
    }
    if (!force && !cfg.autoRefresh) {
      return { ok: false, refreshed: false, eventsCount: 0, message: '' };
    }
    const lastMs = cfg.lastSyncedAt ? new Date(cfg.lastSyncedAt).getTime() : 0;
    if (!force && lastMs > 0 && Date.now() - lastMs < AUTO_REFRESH_INTERVAL_MS) {
      return { ok: true, refreshed: false, eventsCount: 0, message: '' };
    }

    const res = await this.importFromIcsUrl(cfg.url, modules, {
      saveFeedUrl: true,
      autoRefresh: cfg.autoRefresh,
    });
    if (res.ok) {
      return {
        ok: true,
        refreshed: true,
        eventsCount: res.events.length,
        message: res.message,
      };
    }
    // Bump timestamp cleanly when auto-polling fails so we don't spam failed fetches on every screen switch
    safeStorageSet(
      STORAGE_KEY_ICS_FEED_CONFIG,
      JSON.stringify({ ...cfg, lastSyncedAt: new Date().toISOString() })
    );
    return {
      ok: false,
      refreshed: false,
      eventsCount: 0,
      message: res.message,
    };
  }

  clearCalendarSync(): void {
    safeStorageRemove(STORAGE_KEY_ICS_STATE);
    safeStorageRemove(STORAGE_KEY_ICS_FEED_CONFIG);
    const map = this.getCustomDeadlinesMap();
    const remaining: Record<string, CustomModuleDeadline> = {};
    for (const [k, v] of Object.entries(map)) {
      if (v.source !== 'moodle_ics') {
        remaining[k] = v;
      }
    }
    safeStorageSet(STORAGE_KEY_CUSTOM_DEADLINES, JSON.stringify(remaining));
  }

  clearCrowdSyncedDeadlines(): void {
    const map = this.getCustomDeadlinesMap();
    const remaining: Record<string, CustomModuleDeadline> = {};
    let changed = false;
    for (const [k, v] of Object.entries(map)) {
      if (v.source === 'crowd_sync' || v.source === 'cohort_sync') {
        changed = true;
      } else {
        remaining[k] = v;
      }
    }
    if (changed) {
      safeStorageSet(STORAGE_KEY_CUSTOM_DEADLINES, JSON.stringify(remaining));
    }
  }

  buildMilestonePlan(
    breakdown: AssignmentBreakdown,
    checkedMap: Record<string, boolean>,
    overrideDeadlineIso?: string
  ): {
    targetDeadlineIso: string;
    hasRealDeadline: boolean;
    milestones: StudyMilestoneItem[];
  } {
    const rawDeadline =
      overrideDeadlineIso?.trim() || breakdown.constraints?.deadlineIso?.trim() || '';
    const parsedTarget = rawDeadline ? new Date(rawDeadline) : null;
    const nowMs = Date.now();

    const hasRealDeadline = Boolean(parsedTarget && !isNaN(parsedTarget.getTime()));
    const fallbackEndMs = nowMs + 14 * 86400000;
    const targetMs = hasRealDeadline ? parsedTarget!.getTime() : fallbackEndMs;
    const remainingMs = Math.max(2 * 86400000, targetMs - nowMs);

    const guardMs = targetMs - Math.min(2 * 86400000, remainingMs * 0.15);
    const p1Ms = nowMs + Math.max(86400000, remainingMs * 0.3);
    const p2Ms = nowMs + Math.max(2 * 86400000, remainingMs * 0.68);
    const p3Ms = Math.max(p2Ms + 12 * 3600000, guardMs);

    const phases: {
      phase: ChecklistPhase;
      label: string;
      atMs: number;
      share: string;
    }[] = [
      {
        phase: 'Architecture & Data',
        label: 'Phase 1: Diagrams, DB/Architecture & Outline',
        atMs: Math.min(p1Ms, guardMs),
        share: '30% of time',
      },
      {
        phase: 'Core Implementation',
        label: 'Phase 2: Core Code, Validation & Innovation',
        atMs: Math.min(p2Ms, guardMs),
        share: '40% of time',
      },
      {
        phase: 'Testing & Report',
        label: 'Phase 3: Test Log, Word Report & Pre-Flight',
        atMs: Math.min(p3Ms, targetMs - 6 * 3600000),
        share: '30% + 48h buffer',
      },
    ];

    const tasks = breakdown.checklist || [];
    const milestones: StudyMilestoneItem[] = phases.map((item) => {
      const phaseTasks = tasks.filter((t) => t.phase === item.phase);
      const done = phaseTasks.filter((t) => checkedMap[t.id]).length;
      const d = new Date(item.atMs);
      return {
        phase: item.phase,
        label: item.label,
        targetIso: d.toISOString(),
        targetDisplay: formatMalaysiaDateTime(d),
        taskCount: phaseTasks.length,
        doneCount: done,
        recommendedShare: item.share,
      };
    });

    return {
      targetDeadlineIso: new Date(targetMs).toISOString(),
      hasRealDeadline,
      milestones,
    };
  }

  buildStudyScheduleIcsContent(
    breakdown: AssignmentBreakdown,
    tpNumber: string,
    checkedMap: Record<string, boolean> = {}
  ): string {
    const plan = this.buildMilestonePlan(breakdown, checkedMap);
    const toIcsUtc = (iso: string) =>
      new Date(iso)
        .toISOString()
        .replace(/[-:]/g, '')
        .replace(/\.\d{3}Z$/, 'Z');

    const nowStamp = toIcsUtc(new Date().toISOString());
    const cleanTp = (tpNumber || 'TPxxxxxx').toUpperCase();

    const vevents: string[] = plan.milestones.map((m, idx) => {
      const startMs = new Date(m.targetIso).getTime();
      const endMs = startMs + 60 * 60 * 1000;
      const summary = `${breakdown.moduleCode}: ${m.label}`;
      const desc = [
        `Module: ${breakdown.moduleName}`,
        `Target: ${m.phase} (${m.taskCount} checklist tasks)`,
        `Submission ZIP: ${cleanTp}_${breakdown.moduleCode}.zip`,
        `Word Limit: ${breakdown.constraints?.wordLimit || 'Check brief'}`,
      ].join('\n');

      return [
        'BEGIN:VEVENT',
        `UID:apexam-${breakdown.moduleCode}-${idx + 1}-${cleanTp}@apexam`,
        `DTSTAMP:${nowStamp}`,
        `DTSTART:${toIcsUtc(new Date(startMs).toISOString())}`,
        `DTEND:${toIcsUtc(new Date(endMs).toISOString())}`,
        `SUMMARY:${this.escapeIcsText(summary)}`,
        `DESCRIPTION:${this.escapeIcsText(desc)}`,
        'BEGIN:VALARM',
        'TRIGGER:-PT12H',
        'ACTION:DISPLAY',
        `DESCRIPTION:${this.escapeIcsText(summary)}`,
        'END:VALARM',
        'END:VEVENT',
      ].join('\r\n');
    });

    if (plan.hasRealDeadline) {
      const dueMs = new Date(plan.targetDeadlineIso).getTime();
      const preflightStart = new Date(dueMs - 60 * 60 * 1000).toISOString();
      const summary = `DEADLINE: ${breakdown.moduleCode} Submission (${cleanTp})`;
      const desc = `Upload PDF Report (Turnitin <20%) + ${cleanTp}_${breakdown.moduleCode}.zip to Moodle before cutoff.`;

      vevents.push(
        [
          'BEGIN:VEVENT',
          `UID:apexam-${breakdown.moduleCode}-deadline-${cleanTp}@apexam`,
          `DTSTAMP:${nowStamp}`,
          `DTSTART:${toIcsUtc(preflightStart)}`,
          `DTEND:${toIcsUtc(plan.targetDeadlineIso)}`,
          `SUMMARY:${this.escapeIcsText(summary)}`,
          `DESCRIPTION:${this.escapeIcsText(desc)}`,
          'BEGIN:VALARM',
          'TRIGGER:-P1D',
          'ACTION:DISPLAY',
          `DESCRIPTION:${this.escapeIcsText(summary)}`,
          'END:VALARM',
          'END:VEVENT',
        ].join('\r\n')
      );
    }

    return [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//APExam//Study Milestone Scheduler//EN',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      ...vevents,
      'END:VCALENDAR',
      '',
    ].join('\r\n');
  }

  downloadStudyScheduleIcs(
    breakdown: AssignmentBreakdown,
    tpNumber: string,
    checkedMap: Record<string, boolean> = {}
  ): string {
    const content = this.buildStudyScheduleIcsContent(
      breakdown,
      tpNumber,
      checkedMap
    );
    const fileName = `${(tpNumber || 'TPxxxxxx').toUpperCase()}_${breakdown.moduleCode}_Study_Plan.ics`;
    const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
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

export const MoodleCalendarService = new MoodleCalendarServiceClass();
