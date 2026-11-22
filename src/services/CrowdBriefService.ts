import {
  collection,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore/lite';
import {
  ApuModuleItem,
  AssignmentBreakdown,
  ChecklistPhase,
  ChecklistTask,
  GlobalIntakeDeadlineItem,
  GlobalIntakeDeadlinesDoc,
  GlobalModuleBriefDoc,
  VivaQuestionItem,
} from '../types/models';
import { getFirebaseAppInstance } from './FirebaseWebService';
import { MoodleCalendarService } from './MoodleCalendarService';

const COLLECTION_NAME = 'global_module_briefs';
const INTAKE_DEADLINES_COLLECTION = 'global_intake_deadlines';
const FIRESTORE_REST_BASE =
  'https://firestore.googleapis.com/v1/projects/apexam-fb372/databases/(default)/documents';
const READ_TIMEOUT_MS = 3500;
const WRITE_TIMEOUT_MS = 5500;

class CrowdBriefServiceClass {
  private readyModulesByIntake = new Map<string, Set<string>>();
  private memoryDocCache = new Map<string, GlobalModuleBriefDoc>();

  private getDb() {
    const app = getFirebaseAppInstance();
    return getFirestore(app);
  }

  private normalizePart(val: string): string {
    return (val || '')
      .trim()
      .toUpperCase()
      .replace(/\//g, '-')
      .replace(/\s+/g, '');
  }

  buildDocId(intakeCode: string, moduleCode: string): string {
    const cleanIntake = this.normalizePart(intakeCode);
    const cleanMod = this.normalizePart(moduleCode);
    return cleanIntake ? `${cleanIntake}__${cleanMod}` : cleanMod;
  }

  private extractCohortKey(intakeCode: string): string {
    const clean = this.normalizePart(intakeCode);
    const match = clean.match(/^([A-Z]{2,5}\d[A-Z]?\d{4})/);
    return match ? `COHORT__${match[1]}` : '';
  }

  private extractCohortPrefix(intakeCode: string): string {
    const clean = this.normalizePart(intakeCode);
    const match = clean.match(/^([A-Z]{2,5}\d[A-Z]?\d{4})/);
    return match ? match[1] : '';
  }

  private async withTimeout<T>(
    promise: Promise<T>,
    ms: number,
    fallback: T
  ): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeoutPromise = new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), ms);
      });
      return await Promise.race([promise, timeoutPromise]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  private stripUndefinedDeep<T>(value: T): T {
    if (Array.isArray(value)) {
      return value.map((item) => this.stripUndefinedDeep(item)) as unknown as T;
    }
    if (value && typeof value === 'object') {
      const proto = Object.getPrototypeOf(value);
      // Leave class instances intact (e.g. Firestore serverTimestamp() sentinel / Date)
      if (proto !== Object.prototype && proto !== null) {
        return value;
      }
      const out: Record<string, any> = {};
      for (const [k, v] of Object.entries(value as Record<string, any>)) {
        if (v !== undefined) {
          out[k] = this.stripUndefinedDeep(v);
        }
      }
      return out as T;
    }
    return value;
  }

  private anonymizeTpText(text: string | undefined, tpNumber?: string): string {
    if (!text) return '';
    let sanitized = text.replace(/\bTP\d{5,8}\b/gi, 'TPxxxxxx');
    if (tpNumber && tpNumber.trim()) {
      const escaped = tpNumber.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      sanitized = sanitized.replace(new RegExp(escaped, 'gi'), 'TPxxxxxx');
    }
    return sanitized;
  }

  private personalizeTpText(text: string | undefined, tpNumber: string): string {
    if (!text) return '';
    const cleanTp = (tpNumber || 'TPxxxxxx').trim().toUpperCase();
    return text.replace(/TPxxxxxx/gi, cleanTp).replace(/TP123456/gi, cleanTp);
  }

  private extractTimestampIso(rawTs: any, fallbackIso?: string): string {
    try {
      if (rawTs && typeof rawTs.toDate === 'function') {
        return rawTs.toDate().toISOString();
      }
      if (rawTs && typeof rawTs.seconds === 'number') {
        return new Date(rawTs.seconds * 1000).toISOString();
      }
      if (typeof rawTs === 'string' && rawTs.trim()) {
        return rawTs;
      }
    } catch {}
    return fallbackIso || new Date().toISOString();
  }

  private hydrateToBreakdown(
    rawDoc: any,
    params: {
      intakeCode: string;
      moduleCode: string;
      module?: ApuModuleItem;
      tpNumber?: string;
      studentName?: string;
    }
  ): AssignmentBreakdown | null {
    if (!rawDoc || rawDoc.isOfficialReady !== true) return null;

    const rawChecklist = Array.isArray(rawDoc.parsedChecklist)
      ? rawDoc.parsedChecklist
      : Array.isArray(rawDoc.checklist)
      ? rawDoc.checklist
      : [];

    if (rawChecklist.length === 0) return null;

    const cleanIntake = this.normalizePart(
      params.intakeCode || rawDoc.intakeCode || 'APU1F2609IT'
    );
    const cleanMod = this.normalizePart(
      params.moduleCode || rawDoc.moduleCode || ''
    );
    if (!cleanMod) return null;

    const tp = (params.tpNumber || 'TPxxxxxx').trim().toUpperCase();
    const shortSlug = cleanMod.toLowerCase().replace(/[^a-z0-9]+/g, '-');

    const checklist: ChecklistTask[] = rawChecklist.map((t: any, idx: number) => {
      const task: ChecklistTask = {
        id:
          typeof t?.id === 'string' && t.id.trim()
            ? t.id
            : `${cleanMod.toLowerCase()}_chk_${idx + 1}`,
        phase: (t?.phase as ChecklistPhase) || 'Core Implementation',
        title: String(t?.title || `Task ${idx + 1}`),
        hint: String(t?.hint || t?.description || t?.tips || ''),
        isDistinction: Boolean(t?.isDistinction),
        weight: typeof t?.weight === 'string' ? t.weight : '15%',
      };
      if (typeof t?.codeSnippet === 'string' && t.codeSnippet.trim()) {
        task.codeSnippet = t.codeSnippet;
      }
      return task;
    });

    const vivaQuestions: VivaQuestionItem[] | undefined =
      Array.isArray(rawDoc.vivaQuestions) && rawDoc.vivaQuestions.length > 0
        ? rawDoc.vivaQuestions.map((q: any, idx: number) => ({
            id: String(q?.id || `q_${idx + 1}`),
            questionNumber: Number(q?.questionNumber) || idx + 1,
            totalQuestions:
              Number(q?.totalQuestions) || rawDoc.vivaQuestions.length,
            topic: String(q?.topic || `Viva Question ${idx + 1}`),
            question: String(
              q?.question || `Explain your implementation for step ${idx + 1}.`
            ),
            lecturerPersona: String(
              q?.lecturerPersona ||
                rawDoc.lecturer ||
                params.module?.lecturer ||
                'Lecturer'
            ),
            distinctionAnswerKey: String(
              q?.distinctionAnswerKey ||
                'Demonstrate edge-case handling and modular architecture.'
            ),
            trapWarning: String(
              q?.trapWarning ||
                'Giving a vague surface-level answer without pointing to code logic.'
            ),
          }))
        : undefined;

    const moduleName = String(
      rawDoc.moduleName || params.module?.name || cleanMod
    );
    const lecturer = String(
      rawDoc.lecturer || params.module?.lecturer || 'APU Lecturer'
    );
    const lecturerEmail = String(
      rawDoc.lecturerEmail || params.module?.lecturerEmail || 'info@apu.edu.my'
    );
    const room = String(
      rawDoc.room || params.module?.room || 'APU Campus Lab'
    );

    const updatedIso = this.extractTimestampIso(
      rawDoc.lastUpdated,
      rawDoc.lastUpdatedIso
    );

    return {
      id: `bd_${cleanIntake}_${cleanMod}`,
      shortSlug,
      intakeCode: cleanIntake,
      moduleCode: cleanMod,
      moduleName,
      lecturer,
      lecturerEmail,
      room,
      createdAt: updatedIso,
      fileName: String(
        rawDoc.fileName || `${cleanMod}_Official_Brief_${cleanIntake}.pdf`
      ),
      pageCount: Number(rawDoc.pageCount) || 10,
      wordCount: Number(rawDoc.wordCount) || 2400,
      aiEngine: 'gemini-2.5-flash',
      briefOrigin: 'crowd_cache',
      crowdUpdatedAt: updatedIso,
      isCompletedApproved: false,
      realityCheck: String(
        rawDoc.realityCheck ||
          `Official intake brief requirements for ${cleanMod} (${moduleName}) with ${lecturer}.`
      ),
      penaltyGuard: {
        archiveFormat: String(
          rawDoc.penaltyGuard?.archiveFormat ||
            'Strictly .ZIP archive only (no .rar or external links)'
        ),
        namingRule: this.personalizeTpText(
          rawDoc.penaltyGuard?.namingRule ||
            `Strictly TPxxxxxx_${cleanMod}.zip`,
          tp
        ),
        wordAndTurnitinLimit: String(
          rawDoc.penaltyGuard?.wordAndTurnitinLimit ||
            'Max 2,500 words • Turnitin strictly below 20%'
        ),
        latePenalty: String(
          rawDoc.penaltyGuard?.latePenalty || '5% deduction per day late'
        ),
      },
      rubricHack: {
        deductionTraps: Array.isArray(rawDoc.rubricHack?.deductionTraps)
          ? rawDoc.rubricHack.deductionTraps
          : ['Missing input validation or inconsistent naming'],
        distinctionSecrets: Array.isArray(rawDoc.rubricHack?.distinctionSecrets)
          ? rawDoc.rubricHack.distinctionSecrets
          : ['Complete Normal, Boundary, and Erroneous test cases'],
      },
      starterKit: {
        folderTree: this.personalizeTpText(
          rawDoc.starterKit?.folderTree ||
            `TPxxxxxx_${cleanMod}/\n├── src/\n├── docs/\n└── README.md`,
          tp
        ),
        configFileName: String(
          rawDoc.starterKit?.configFileName || 'requirements.txt'
        ),
        configFileContent: String(
          rawDoc.starterKit?.configFileContent || `# ${cleanMod} Configuration`
        ),
        starterReadme: this.personalizeTpText(
          rawDoc.starterKit?.starterReadme ||
            `# ${cleanMod} — ${moduleName}\nStudent: ${params.studentName || 'Student'} (${tp})`,
          tp
        ),
      },
      constraints: (() => {
        const effective = MoodleCalendarService.getEffectiveDeadlineForModule(cleanMod);
        const docDeadline =
          rawDoc.constraints?.deadline &&
          rawDoc.constraints.deadline !== 'Week 14'
            ? String(rawDoc.constraints.deadline)
            : '';
        const docDeadlineIso = rawDoc.constraints?.deadlineIso
          ? String(rawDoc.constraints.deadlineIso)
          : '';
        return {
          deadline:
            effective?.deadlineText ||
            docDeadline ||
            params.module?.deadlineText ||
            'Not set yet',
          deadlineIso:
            effective?.deadlineIso ||
            docDeadlineIso ||
            params.module?.deadlineIso ||
            '',
          wordLimit: String(
            rawDoc.constraints?.wordLimit || 'Max 2,500 words (PDF Turnitin)'
          ),
          submissionFormat: String(
            rawDoc.constraints?.submissionFormat || '.PDF Report + .ZIP Source Code'
          ),
          folderStructure: this.personalizeTpText(
            rawDoc.constraints?.folderStructure || `TPxxxxxx_${cleanMod}.zip`,
            tp
          ),
          techStack: Array.isArray(rawDoc.constraints?.techStack)
            ? rawDoc.constraints.techStack
            : [cleanMod],
        };
      })(),
      checklist,
      resources: Array.isArray(rawDoc.resources) ? rawDoc.resources : [],
      vivaQuestions,
    };
  }

  /**
   * Fast GET lookup in Firestore `global_module_briefs`.
   * Checks `${intakeCode}__${moduleCode}` first, then falls back to `${moduleCode}`.
   */
  async getModuleBrief(
    intakeCode: string,
    moduleCode: string,
    options?: {
      module?: ApuModuleItem;
      tpNumber?: string;
      studentName?: string;
    }
  ): Promise<{ breakdown: AssignmentBreakdown; isOfficialReady: boolean } | null> {
    const cleanIntake = this.normalizePart(intakeCode);
    const cleanMod = this.normalizePart(moduleCode);
    if (!cleanMod) return null;

    const primaryId = this.buildDocId(cleanIntake, cleanMod);
    const cachedMem =
      this.memoryDocCache.get(primaryId) || this.memoryDocCache.get(cleanMod);
    if (cachedMem) {
      const hydrated = this.hydrateToBreakdown(cachedMem, {
        intakeCode: cleanIntake,
        moduleCode: cleanMod,
        ...options,
      });
      if (hydrated) {
        return { breakdown: hydrated, isOfficialReady: true };
      }
    }

    const fetchFromFirestore = async (): Promise<{
      breakdown: AssignmentBreakdown;
      isOfficialReady: boolean;
    } | null> => {
      try {
        const db = this.getDb();

        // 1. Primary lookup: intakeCode__moduleCode
        const primarySnap = await getDoc(doc(db, COLLECTION_NAME, primaryId));
        if (primarySnap.exists()) {
          const data = primarySnap.data() as GlobalModuleBriefDoc;
          if (data?.isOfficialReady === true) {
            const hydrated = this.hydrateToBreakdown(data, {
              intakeCode: cleanIntake,
              moduleCode: cleanMod,
              ...options,
            });
            if (hydrated) {
              this.memoryDocCache.set(primaryId, data);
              this.markModuleReadyLocally(cleanIntake, cleanMod);
              return { breakdown: hydrated, isOfficialReady: true };
            }
          }
        }

        // 2. Secondary fallback lookup: moduleCode alone (e.g. manually curated doc)
        if (primaryId !== cleanMod) {
          const fallbackSnap = await getDoc(doc(db, COLLECTION_NAME, cleanMod));
          if (fallbackSnap.exists()) {
            const data = fallbackSnap.data() as GlobalModuleBriefDoc;
            const docIntake = this.normalizePart(data?.intakeCode || '');
            const cohortPrefix = this.extractCohortPrefix(cleanIntake);
            const intakeMatches =
              !docIntake ||
              docIntake === cleanIntake ||
              (cohortPrefix && docIntake.startsWith(cohortPrefix));
            if (data?.isOfficialReady === true && intakeMatches) {
              const hydrated = this.hydrateToBreakdown(data, {
                intakeCode: cleanIntake,
                moduleCode: cleanMod,
                ...options,
              });
              if (hydrated) {
                this.memoryDocCache.set(cleanMod, data);
                this.markModuleReadyLocally(cleanIntake, cleanMod);
                return { breakdown: hydrated, isOfficialReady: true };
              }
            }
          }
        }

        // 3. Cross-Intake Module Fallback: share parsed briefs across sibling intakes (same moduleCode)
        const siblingQuery = query(
          collection(db, COLLECTION_NAME),
          where('moduleCode', '==', cleanMod),
          limit(8)
        );
        const siblingSnap = await getDocs(siblingQuery).catch(() => null);
        if (siblingSnap && !siblingSnap.empty) {
          const cohortPrefix = this.extractCohortPrefix(cleanIntake);
          const candidates: GlobalModuleBriefDoc[] = [];
          siblingSnap.forEach((d) => {
            const docData = d.data() as GlobalModuleBriefDoc;
            if (docData?.isOfficialReady === true) {
              candidates.push(docData);
            }
          });
          if (candidates.length > 0) {
            const preferred =
              candidates.find((c) => {
                const ci = this.normalizePart(c.intakeCode || '');
                return cohortPrefix && ci.startsWith(cohortPrefix);
              }) || candidates[0];
            const hydrated = this.hydrateToBreakdown(preferred, {
              intakeCode: cleanIntake,
              moduleCode: cleanMod,
              ...options,
            });
            if (hydrated) {
              this.memoryDocCache.set(primaryId, preferred);
              this.markModuleReadyLocally(cleanIntake, cleanMod);
              return { breakdown: hydrated, isOfficialReady: true };
            }
          }
        }
      } catch (err) {
        console.warn('[CrowdBriefService] Firestore GET skipped/fallback:', err);
      }
      return null;
    };

    return this.withTimeout(fetchFromFirestore(), READ_TIMEOUT_MS, null);
  }

  /**
   * Direct REST prefetch for public `global_intake_deadlines/{docId}` (~120ms even on cold Firebase SDK init).
   */
  private async fetchDeadlinesDocFastRest(
    docId: string
  ): Promise<GlobalIntakeDeadlineItem[] | null> {
    if (!docId || typeof fetch !== 'function') return null;
    const ctrl =
      typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = setTimeout(() => ctrl?.abort(), 2400);
    try {
      const url = `${FIRESTORE_REST_BASE}/${INTAKE_DEADLINES_COLLECTION}/${encodeURIComponent(
        docId
      )}`;
      const res = await fetch(url, ctrl ? { signal: ctrl.signal } : undefined);
      if (!res.ok) return res.status === 404 ? [] : null;
      const json = await res.json();
      const rawVals = json?.fields?.deadlines?.arrayValue?.values;
      if (!Array.isArray(rawVals)) return [];
      const out: GlobalIntakeDeadlineItem[] = [];
      for (const v of rawVals) {
        const f = v?.mapValue?.fields;
        if (!f) continue;
        const mod = this.normalizePart(String(f.moduleCode?.stringValue || ''));
        const iso = String(f.deadlineIso?.stringValue || '').trim();
        if (!mod || !iso || isNaN(new Date(iso).getTime())) continue;
        const item: GlobalIntakeDeadlineItem = {
          moduleCode: mod,
          deadlineIso: iso,
          deadlineText: String(f.deadlineText?.stringValue || '').trim(),
        };
        const sum = String(f.summary?.stringValue || '').trim();
        if (sum) item.summary = sum;
        out.push(item);
      }
      return out;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Prefetches all ready module codes AND intake-wide / cohort-wide crowd-synced deadlines.
   * Uses fast REST + single-field Firestore queries so cold startup takes < 300ms and needs no composite index.
   */
  async getReadyModulesAndSyncDeadlines(
    intakeCode: string,
    moduleCodes: string[] = [],
    onDeadlinesSynced?: (count: number) => void
  ): Promise<{
    readyModules: Set<string>;
    syncedDeadlinesCount: number;
  }> {
    const cleanIntake = this.normalizePart(intakeCode);
    if (!cleanIntake) return { readyModules: new Set(), syncedDeadlinesCount: 0 };

    const normalizedStudentMods = Array.from(
      new Set((moduleCodes || []).map((c) => this.normalizePart(c)).filter(Boolean))
    );
    const allowedModSet = new Set(normalizedStudentMods);
    const cohortDocId = this.extractCohortKey(cleanIntake);
    const cohortPrefix = this.extractCohortPrefix(cleanIntake);

    const fetchReady = async (): Promise<{
      readyModules: Set<string>;
      syncedDeadlinesCount: number;
    }> => {
      const set = new Set<string>(this.readyModulesByIntake.get(cleanIntake) || []);
      const exactDeadlines: GlobalIntakeDeadlineItem[] = [];
      const cohortDeadlines: GlobalIntakeDeadlineItem[] = [];
      let hasLiveIntakeDeadlinesDoc = false;
      let syncedDeadlinesCount = 0;

      // Fast REST prefetch runs concurrently with Firebase SDK boot (~120ms cold latency)
      const fastRestPromise = Promise.all([
        this.fetchDeadlinesDocFastRest(cleanIntake),
        cohortDocId && cohortDocId !== cleanIntake
          ? this.fetchDeadlinesDocFastRest(cohortDocId)
          : Promise.resolve(null),
      ])
        .then(([fastExact, fastCohort]) => {
          let fastCount = 0;
          if (fastExact && fastExact.length > 0) {
            fastCount += MoodleCalendarService.saveCrowdSyncedDeadlines(
              fastExact,
              'crowd_sync',
              { reconcilePastDue: true }
            );
          }
          if (fastCohort && fastCohort.length > 0) {
            const filteredCohort =
              allowedModSet.size > 0
                ? fastCohort.filter((i) => allowedModSet.has(i.moduleCode))
                : fastCohort;
            if (filteredCohort.length > 0) {
              fastCount += MoodleCalendarService.saveCrowdSyncedDeadlines(
                filteredCohort,
                'cohort_sync'
              );
            }
          }
          if (fastCount > 0) {
            syncedDeadlinesCount += fastCount;
            onDeadlinesSynced?.(fastCount);
          }
        })
        .catch(() => {});

      try {
        const db = this.getDb();
        const q = query(
          collection(db, COLLECTION_NAME),
          where('intakeCode', '==', cleanIntake)
        );
        const intakeDeadlinesRef = doc(db, INTAKE_DEADLINES_COLLECTION, cleanIntake);
        const cohortDeadlinesRef =
          cohortDocId && cohortDocId !== cleanIntake
            ? doc(db, INTAKE_DEADLINES_COLLECTION, cohortDocId)
            : null;

        const [snap, deadlinesSnap, cohortSnap] = await Promise.all([
          getDocs(q).catch(() => null),
          getDoc(intakeDeadlinesRef).catch(() => null),
          cohortDeadlinesRef ? getDoc(cohortDeadlinesRef).catch(() => null) : Promise.resolve(null),
          fastRestPromise,
        ]);

        if (snap) {
          snap.forEach((docSnap) => {
            const data = docSnap.data() as GlobalModuleBriefDoc;
            if (data?.isOfficialReady !== true) return;
            const mod = this.normalizePart(data?.moduleCode || docSnap.id);
            if (mod) {
              set.add(mod);
              this.memoryDocCache.set(docSnap.id, data);
              const rawIso = String(data?.constraints?.deadlineIso || '').trim();
              const rawText = String(data?.constraints?.deadline || '').trim();
              if (rawIso && !isNaN(new Date(rawIso).getTime())) {
                exactDeadlines.push({
                  moduleCode: mod,
                  deadlineIso: rawIso,
                  deadlineText:
                    rawText && rawText !== 'Week 14' && rawText !== 'Not set yet'
                      ? rawText
                      : '',
                });
              }
            }
          });
        }

        if (deadlinesSnap && deadlinesSnap.exists()) {
          hasLiveIntakeDeadlinesDoc = true;
          const docData = deadlinesSnap.data() as GlobalIntakeDeadlinesDoc;
          if (Array.isArray(docData?.deadlines)) {
            for (const item of docData.deadlines) {
              if (item?.moduleCode && item?.deadlineIso) {
                exactDeadlines.push({
                  moduleCode: this.normalizePart(item.moduleCode),
                  deadlineIso: String(item.deadlineIso),
                  deadlineText: String(item.deadlineText || ''),
                  summary: item.summary ? String(item.summary) : undefined,
                });
              }
            }
          }
        }

        if (cohortSnap && cohortSnap.exists()) {
          const docData = cohortSnap.data() as GlobalIntakeDeadlinesDoc;
          if (Array.isArray(docData?.deadlines)) {
            for (const item of docData.deadlines) {
              const mod = this.normalizePart(item?.moduleCode || '');
              if (!mod || !item?.deadlineIso) continue;
              if (allowedModSet.size > 0 && !allowedModSet.has(mod)) continue;
              cohortDeadlines.push({
                moduleCode: mod,
                deadlineIso: String(item.deadlineIso),
                deadlineText: String(item.deadlineText || ''),
                summary: item.summary ? String(item.summary) : undefined,
              });
            }
          }
        }

        // Flush exact + cohort intake deadlines immediately before sibling brief queries
        let immediateCount = 0;
        if (exactDeadlines.length > 0) {
          immediateCount += MoodleCalendarService.saveCrowdSyncedDeadlines(
            exactDeadlines,
            'crowd_sync',
            { reconcilePastDue: hasLiveIntakeDeadlinesDoc }
          );
        }
        if (cohortDeadlines.length > 0) {
          immediateCount += MoodleCalendarService.saveCrowdSyncedDeadlines(
            cohortDeadlines,
            'cohort_sync'
          );
        }
        if (immediateCount > 0) {
          syncedDeadlinesCount += immediateCount;
          onDeadlinesSynced?.(immediateCount);
        }

        // Cross-intake brief discovery for any remaining student modules in chunks of 10
        const extraSiblingDeadlines: GlobalIntakeDeadlineItem[] = [];
        const missingMods = normalizedStudentMods.filter((m) => !set.has(m));
        if (missingMods.length > 0) {
          const chunks: string[][] = [];
          for (let i = 0; i < missingMods.length; i += 10) {
            chunks.push(missingMods.slice(i, i + 10));
          }
          const siblingResults = await Promise.all(
            chunks.map((chunk) =>
              getDocs(
                query(collection(db, COLLECTION_NAME), where('moduleCode', 'in', chunk))
              ).catch(() => null)
            )
          );
          const bestByMod = new Map<string, GlobalModuleBriefDoc>();
          for (const sSnap of siblingResults) {
            if (!sSnap) continue;
            sSnap.forEach((d) => {
              const data = d.data() as GlobalModuleBriefDoc;
              if (data?.isOfficialReady !== true) return;
              const mod = this.normalizePart(data?.moduleCode || '');
              if (!mod) return;
              const prev = bestByMod.get(mod);
              const isSameCohort =
                Boolean(cohortPrefix) &&
                this.normalizePart(data?.intakeCode || '').startsWith(cohortPrefix);
              if (!prev || isSameCohort) {
                bestByMod.set(mod, data);
              }
            });
          }
          for (const [mod, data] of bestByMod.entries()) {
            set.add(mod);
            this.memoryDocCache.set(this.buildDocId(cleanIntake, mod), data);
            const rawIso = String(data?.constraints?.deadlineIso || '').trim();
            const rawText = String(data?.constraints?.deadline || '').trim();
            if (rawIso && !isNaN(new Date(rawIso).getTime())) {
              extraSiblingDeadlines.push({
                moduleCode: mod,
                deadlineIso: rawIso,
                deadlineText:
                  rawText && rawText !== 'Week 14' && rawText !== 'Not set yet'
                    ? rawText
                    : '',
              });
            }
          }
        }

        if (extraSiblingDeadlines.length > 0) {
          const extraCount = MoodleCalendarService.saveCrowdSyncedDeadlines(
            extraSiblingDeadlines,
            'cohort_sync'
          );
          if (extraCount > 0) {
            syncedDeadlinesCount += extraCount;
            onDeadlinesSynced?.(extraCount);
          }
        }

        this.readyModulesByIntake.set(cleanIntake, set);
      } catch (err) {
        console.warn('[CrowdBriefService] Ready list prefetch note:', err);
      }

      return { readyModules: set, syncedDeadlinesCount };
    };

    return this.withTimeout(fetchReady(), 8000, {
      readyModules: new Set<string>(this.readyModulesByIntake.get(cleanIntake) || []),
      syncedDeadlinesCount: 0,
    });
  }

  async getReadyModulesForIntake(intakeCode: string): Promise<Set<string>> {
    const res = await this.getReadyModulesAndSyncDeadlines(intakeCode);
    return res.readyModules;
  }

  private async upsertDeadlinesDoc(
    db: ReturnType<CrowdBriefServiceClass['getDb']>,
    targetId: string,
    incoming: GlobalIntakeDeadlineItem[],
    pruneStalePastDue: boolean = false
  ): Promise<number> {
    const ref = doc(db, INTAKE_DEADLINES_COLLECTION, targetId);
    const merged = new Map<string, GlobalIntakeDeadlineItem>();
    const incomingSet = new Set(incoming.map((d) => d.moduleCode));
    const pastCutoffMs = Date.now() - 86400000;

    try {
      const existingSnap = await getDoc(ref);
      if (existingSnap.exists()) {
        const existing = existingSnap.data() as GlobalIntakeDeadlinesDoc;
        if (Array.isArray(existing?.deadlines)) {
          for (const item of existing.deadlines) {
            const mod = this.normalizePart(item?.moduleCode || '');
            const iso = String(item?.deadlineIso || '').trim();
            const parsedMs = iso ? new Date(iso).getTime() : NaN;
            if (mod && iso && !isNaN(parsedMs)) {
              // When syncing a fresh Moodle Timeline/Calendar snapshot, prune orphaned past-due rows not in the fresh export
              if (pruneStalePastDue && !incomingSet.has(mod) && parsedMs < pastCutoffMs) {
                continue;
              }
              const entry: GlobalIntakeDeadlineItem = {
                moduleCode: mod,
                deadlineIso: iso,
                deadlineText: String(item.deadlineText || ''),
              };
              const cleanSummary = this.anonymizeTpText(
                item.summary ? String(item.summary) : ''
              ).trim();
              if (cleanSummary) {
                entry.summary = cleanSummary.slice(0, 140);
              }
              merged.set(mod, entry);
            }
          }
        }
      }
    } catch {
      // proceed cleanly with incoming deadlines
    }

    for (const item of incoming) {
      merged.set(item.moduleCode, item);
    }

    const list = Array.from(merged.values()).slice(0, 30);
    const nowIso = new Date().toISOString();
    const payload: GlobalIntakeDeadlinesDoc = this.stripUndefinedDeep({
      intakeCode: targetId,
      deadlines: list,
      lastUpdated: serverTimestamp(),
      lastUpdatedIso: nowIso,
    });

    await setDoc(ref, payload);
    return list.length;
  }

  /**
   * Publishes anonymized coursework deadlines for an intake (`global_intake_deadlines/{intakeCode}`)
   * AND mirrors into the cohort doc so sibling intakes sharing modules benefit automatically.
   */
  async publishIntakeDeadlines(params: {
    intakeCode: string;
    deadlines: GlobalIntakeDeadlineItem[];
    pruneStalePastDue?: boolean;
  }): Promise<{ published: boolean; count: number; reason?: string }> {
    const cleanIntake = this.normalizePart(params.intakeCode);
    if (!cleanIntake || cleanIntake.length < 3) {
      return { published: false, count: 0, reason: 'invalid_intake' };
    }

    const incoming = (params.deadlines || [])
      .map((d) => {
        const item: GlobalIntakeDeadlineItem = {
          moduleCode: this.normalizePart(d.moduleCode),
          deadlineIso: String(d.deadlineIso || '').trim(),
          deadlineText: String(d.deadlineText || '').trim(),
        };
        const cleanSummary = this.anonymizeTpText(
          d.summary ? String(d.summary) : ''
        ).trim();
        if (cleanSummary) {
          item.summary = cleanSummary.slice(0, 140);
        }
        return item;
      })
      .filter(
        (d) =>
          d.moduleCode.length >= 3 &&
          d.deadlineIso.length > 0 &&
          !isNaN(new Date(d.deadlineIso).getTime())
      );

    if (incoming.length === 0) {
      return { published: false, count: 0, reason: 'no_valid_deadlines' };
    }

    const cohortDocId = this.extractCohortKey(cleanIntake);

    const writeTask = async (): Promise<{
      published: boolean;
      count: number;
      reason?: string;
    }> => {
      try {
        const db = this.getDb();
        const prune = Boolean(params.pruneStalePastDue);
        const count = await this.upsertDeadlinesDoc(db, cleanIntake, incoming, prune);
        if (cohortDocId && cohortDocId !== cleanIntake) {
          this.upsertDeadlinesDoc(db, cohortDocId, incoming, prune).catch(() => {});
        }
        return { published: true, count };
      } catch (err: any) {
        console.warn('[CrowdBriefService] Intake deadlines publish note:', err);
        return {
          published: false,
          count: 0,
          reason: err?.code || err?.message || 'write_failed',
        };
      }
    };

    return this.withTimeout(writeTask(), WRITE_TIMEOUT_MS, {
      published: false,
      count: 0,
      reason: 'timeout',
    });
  }

  private markModuleReadyLocally(intakeCode: string, moduleCode: string): void {
    const cleanIntake = this.normalizePart(intakeCode);
    const cleanMod = this.normalizePart(moduleCode);
    if (!cleanIntake || !cleanMod) return;
    const set = this.readyModulesByIntake.get(cleanIntake) || new Set<string>();
    set.add(cleanMod);
    this.readyModulesByIntake.set(cleanIntake, set);
  }

  /**
   * Publishes a real AI-parsed brief + Viva questions into `global_module_briefs`.
   * Never publishes sample briefs or empty checklists, and never overwrites an existing official entry.
   */
  async publishModuleBrief(params: {
    breakdown: AssignmentBreakdown;
    vivaQuestions: VivaQuestionItem[];
    uploaderTp?: string;
  }): Promise<{ published: boolean; reason?: string }> {
    const { breakdown, vivaQuestions, uploaderTp } = params;

    if (!breakdown.checklist || breakdown.checklist.length === 0) {
      return { published: false, reason: 'empty_checklist' };
    }
    if ((breakdown.wordCount || 0) < 25) {
      return { published: false, reason: 'insufficient_pdf_text' };
    }
    if (breakdown.briefOrigin === 'sample') {
      return { published: false, reason: 'sample_brief_ignored' };
    }
    if (breakdown.aiEngine === 'local-deconstructor') {
      return { published: false, reason: 'local_fallback_ignored' };
    }

    const cleanIntake = this.normalizePart(breakdown.intakeCode);
    const cleanMod = this.normalizePart(breakdown.moduleCode);
    if (!cleanIntake || !cleanMod) {
      return { published: false, reason: 'missing_keys' };
    }

    const docId = this.buildDocId(cleanIntake, cleanMod);

    const writeTask = async (): Promise<{
      published: boolean;
      reason?: string;
    }> => {
      try {
        const db = this.getDb();
        const ref = doc(db, COLLECTION_NAME, docId);

        // Guard: do not overwrite an already-verified official module brief
        const existingSnap = await getDoc(ref);
        if (existingSnap.exists()) {
          const existing = existingSnap.data() as GlobalModuleBriefDoc;
          if (existing?.isOfficialReady === true) {
            this.memoryDocCache.set(docId, existing);
            this.markModuleReadyLocally(cleanIntake, cleanMod);
            return { published: false, reason: 'already_published' };
          }
        }

        const sanitizedChecklist: ChecklistTask[] = breakdown.checklist.map(
          (t) => {
            const item: ChecklistTask = {
              id: t.id,
              phase: t.phase,
              title: t.title,
              hint: t.hint || '',
              isDistinction: Boolean(t.isDistinction),
              weight: t.weight || '15%',
            };
            if (t.codeSnippet && t.codeSnippet.trim()) {
              item.codeSnippet = t.codeSnippet;
            }
            return item;
          }
        );

        const nowIso = new Date().toISOString();
        const payload: GlobalModuleBriefDoc = this.stripUndefinedDeep({
          intakeCode: cleanIntake,
          moduleCode: cleanMod,
          moduleName: breakdown.moduleName,
          lecturer: breakdown.lecturer,
          lecturerEmail: breakdown.lecturerEmail || '',
          room: breakdown.room || '',
          fileName: breakdown.fileName,
          pageCount: breakdown.pageCount,
          wordCount: breakdown.wordCount,
          realityCheck: breakdown.realityCheck,
          penaltyGuard: {
            ...breakdown.penaltyGuard,
            namingRule: this.anonymizeTpText(
              breakdown.penaltyGuard?.namingRule,
              uploaderTp
            ),
          },
          rubricHack: breakdown.rubricHack,
          starterKit: {
            ...breakdown.starterKit,
            folderTree: this.anonymizeTpText(
              breakdown.starterKit?.folderTree,
              uploaderTp
            ),
            starterReadme: this.anonymizeTpText(
              breakdown.starterKit?.starterReadme,
              uploaderTp
            ),
          },
          constraints: {
            ...breakdown.constraints,
            folderStructure: this.anonymizeTpText(
              breakdown.constraints?.folderStructure,
              uploaderTp
            ),
          },
          parsedChecklist: sanitizedChecklist,
          resources: breakdown.resources || [],
          vivaQuestions: Array.isArray(vivaQuestions) ? vivaQuestions : [],
          lastUpdated: serverTimestamp(),
          lastUpdatedIso: nowIso,
          isOfficialReady: true,
        });

        await setDoc(ref, payload);
        this.memoryDocCache.set(docId, {
          ...payload,
          lastUpdated: nowIso,
        });
        this.markModuleReadyLocally(cleanIntake, cleanMod);

        const extractedIso = String(breakdown.constraints?.deadlineIso || '').trim();
        if (extractedIso && !isNaN(new Date(extractedIso).getTime())) {
          this.publishIntakeDeadlines({
            intakeCode: cleanIntake,
            deadlines: [
              {
                moduleCode: cleanMod,
                deadlineIso: extractedIso,
                deadlineText: String(breakdown.constraints?.deadline || ''),
              },
            ],
          }).catch(() => {});
        }
        return { published: true };
      } catch (err: any) {
        console.warn('[CrowdBriefService] Firestore publish skipped:', err);
        return {
          published: false,
          reason: err?.code || err?.message || 'write_failed',
        };
      }
    };

    return this.withTimeout(writeTask(), WRITE_TIMEOUT_MS, {
      published: false,
      reason: 'timeout',
    });
  }
}

export const CrowdBriefService = new CrowdBriefServiceClass();
