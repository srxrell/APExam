<img src="./photo_2026-12-07_14-27-47.jpg" alt="APExam Preview"></img>

# APU Copilot / APSpace Companion

Fully-functional cross-platform application (**Web + Mobile PWA / Capacitor**) written in **Ionic Framework v8 + React 18 + TypeScript + Vite**, inspired by **APSpace Reimagined** theme colors (`#0a192f` Navy, `#d32f2f` Ruby Red, `#f5f7fb` Light Surface и `#0b0f19` Navy-Dark).

## Key modules
1. **Dual-Mode Authentication & Moodle Sync (`AuthService.ts` & `MoodleService.ts`)**
   - **Demo / Quick Preview Mode:** Instant log in with APU intakes (`CT071-3-3-DDAC`, `CT074-3-2-DSTR`, `CT097-3-2-OODJ`, `CT050-3-2-WAPP`), deadlines and course materials
   - **Production Mode:** Moodle REST WebService authentication (`/login/token.php?service=moodle_mobile_app` and `/webservice/rest/server.php?wsfunction=...`).
2. **APSpace Dashboard (`HomePage.tsx`)**
   - Student card with intake(`UC3F2602SE`), CGPA, attendance and sync status
   - **Urgent Deadlines Widget** with live deadlines counters (`RED < 24h`, `Orange < 3 d`, `Green > 3 d`).
   - **Quick Actions Bar** analyzis based on grade `Chart.js`.
3. **PDF Assignment Decoder (`AssignmentDetailPage.tsx` + `PdfParserService.ts`)**
   - local PDF text extraction from browser through `pdfjs-dist` + structured JSON Schema analyzis via `GeminiService`:
     - **Executive Summary**
     - **Strict Constraints** (allowed stack, words limit, archive naming rules, Turnitin* policy)
     - **Distinction Checklist** (interactive checkboxes with saving `IndexedDB` / `LocalStorage`)
     - **Milestone Timeline** (break deadlines on sprints)
4. **AI Mock Quiz Generator & Simulator (`QuizPage.tsx`)**
   -Moodle-like QUIZ system simulator (generates through AI), with `Multiple Choice`, `True/False`, `Multiple Select` support and review detailed screen with theorical breakdown.
5. **Rubric Pre-flight Check (`RubricCheckPage.tsx`)**
   - Upload PDF draft, compare with breaf's criterias, risk of grade losing rating (`Low` / `Medium` / `High`), list of missed requirements and structure errors.
6. **Settings (`SettingsPage.tsx`)**
   - Local storage and Google Gemini API key validation, Theme switch (`Light` / `Dark` / `System`), Intake select (`Intake Code`) and cache reset `Dexie.js` (`IndexedDB`).


# For any updates and suggestions I will use SUGGESTIONS.md / UPDATES.md / BUGREPORT.md / FIX.md
