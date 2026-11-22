export interface FeedbackSubmission {
  type: 'suggest' | 'bug';
  title: string;
  description: string;
  studentTp: string;
  studentName: string;
  studentEmail: string;
  intake: string;
  moduleCode?: string;
  severity?: 'Low' | 'Medium' | 'High';
}

export interface FeedbackResult {
  success: boolean;
  message: string;
  activationPending?: boolean;
}

const SUPPORT_EMAIL = 'serrelvorne@gmail.com';

class FeedbackServiceClass {
  readonly supportEmail = SUPPORT_EMAIL;

  getSystemDiagnostics(): string {
    const isCapacitor = Boolean(
      (window as any).Capacitor && (window as any).Capacitor.isNativePlatform?.()
    );
    const platform = isCapacitor ? 'Android (Native APK)' : 'Web (Browser / PWA)';
    const screenSize = `${window.innerWidth}x${window.innerHeight}`;
    const ua = navigator.userAgent;
    return `Platform: ${platform} | Screen: ${screenSize} | UA: ${ua}`;
  }

  async sendFeedback(data: FeedbackSubmission): Promise<FeedbackResult> {
    const isSuggest = data.type === 'suggest';
    const tag = isSuggest ? 'SUGGESTION' : 'BUG REPORT';
    const subject = `[APExam ${tag}] ${data.title} (${data.studentTp})`;
    const diagnostics = this.getSystemDiagnostics();

    const payload = {
      _subject: subject,
      _template: 'table',
      _captcha: 'false',
      feedbackType: isSuggest ? 'Feature Suggestion' : 'Bug Report',
      title: data.title,
      description: data.description,
      moduleCode: data.moduleCode || 'Not specified',
      severity: isSuggest ? 'N/A' : data.severity || 'Medium',
      studentTp: data.studentTp,
      studentName: data.studentName,
      studentEmail: data.studentEmail,
      intake: data.intake,
      diagnostics,
      submittedAt: new Date().toISOString(),
    };

    try {
      const response = await fetch(
        `https://formsubmit.co/ajax/${SUPPORT_EMAIL}`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify(payload),
        }
      );

      const json = await response.json().catch(() => null);

      if (response.ok && json) {
        if (json.success === 'true' || json.success === true) {
          return {
            success: true,
            message: 'Report sent successfully to support email.',
          };
        }
        if (json.message && json.message.toLowerCase().includes('activation')) {
          return {
            success: true,
            activationPending: true,
            message:
              'Feedback registered. Check your email activation if needed.',
          };
        }
      }

      // If formsubmit returned non-ok, throw to fallback
      throw new Error(json?.message || `HTTP ${response.status}`);
    } catch (err: any) {
      console.warn('FormSubmit dispatch failed:', err);
      return {
        success: false,
        message: err?.message || 'Network error while contacting support mail service.',
      };
    }
  }

  generateMailtoUrl(data: FeedbackSubmission): string {
    const isSuggest = data.type === 'suggest';
    const tag = isSuggest ? 'SUGGESTION' : 'BUG REPORT';
    const subject = encodeURIComponent(`[APExam ${tag}] ${data.title} (${data.studentTp})`);
    const body = encodeURIComponent(
      `--- APExam Support Ticket ---
Category: ${isSuggest ? 'Feature Suggestion' : 'Bug Report'}
Title: ${data.title}
Student: ${data.studentName} (${data.studentTp})
Email: ${data.studentEmail}
Intake: ${data.intake}
Module: ${data.moduleCode || 'General'}
${!isSuggest ? `Severity: ${data.severity || 'Medium'}\n` : ''}
Details / Steps to reproduce:
${data.description}

--- System Diagnostics ---
${this.getSystemDiagnostics()}
`
    );

    return `mailto:${SUPPORT_EMAIL}?subject=${subject}&body=${body}`;
  }
}

export const FeedbackService = new FeedbackServiceClass();
