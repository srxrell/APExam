import React, { useState } from 'react';
import {
  ArrowLeft,
  Lightbulb,
  Bug,
  Send,
  CheckCircle2,
  AlertCircle,
  Mail,
  ExternalLink,
} from 'lucide-react';
import { StudentProfile } from '../types/models';
import { FeedbackService } from '../services/FeedbackService';

interface ReportFeedbackViewProps {
  profile: StudentProfile;
  onBack: () => void;
  onShowToast: (message: string) => void;
}

export const ReportFeedbackView: React.FC<ReportFeedbackViewProps> = ({
  profile,
  onBack,
  onShowToast,
}) => {
  const [activeTab, setActiveTab] = useState<'suggest' | 'bug'>('suggest');

  // Form fields
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [moduleCode, setModuleCode] = useState('');
  const [severity, setSeverity] = useState<'Low' | 'Medium' | 'High'>('Medium');
  const [senderEmail, setSenderEmail] = useState(profile.email || '');

  // Submission state
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submittedSuccess, setSubmittedSuccess] = useState(false);
  const [lastSubmissionData, setLastSubmissionData] = useState<any>(null);

  const resetForm = () => {
    setTitle('');
    setDescription('');
    setModuleCode('');
    setSeverity('Medium');
    setSubmittedSuccess(false);
    setLastSubmissionData(null);
  };

  const handleTabSwitch = (tab: 'suggest' | 'bug') => {
    setActiveTab(tab);
    resetForm();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!title.trim()) {
      onShowToast('Please enter a title');
      return;
    }
    if (!description.trim()) {
      onShowToast('Please enter a description');
      return;
    }

    const submission = {
      type: activeTab,
      title: title.trim(),
      description: description.trim(),
      studentTp: profile.tpNumber,
      studentName: profile.name,
      studentEmail: senderEmail.trim() || profile.email,
      intake: profile.intake,
      moduleCode: moduleCode.trim() || undefined,
      severity: activeTab === 'bug' ? severity : undefined,
    };

    setIsSubmitting(true);
    setLastSubmissionData(submission);

    try {
      const res = await FeedbackService.sendFeedback(submission);
      if (res.success) {
        setSubmittedSuccess(true);
        onShowToast(
          activeTab === 'suggest'
            ? 'Suggestion sent to support!'
            : 'Bug report sent to support!'
        );
      } else {
        // Offer manual mailto fallback
        onShowToast('Failed to send automatically. Use mail client fallback.');
      }
    } catch {
      onShowToast('Error connecting to mail service. Try mailto fallback.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleOpenMailto = () => {
    if (!lastSubmissionData) {
      const fallbackData = {
        type: activeTab,
        title: title.trim() || 'Ticket',
        description: description.trim() || 'No description provided.',
        studentTp: profile.tpNumber,
        studentName: profile.name,
        studentEmail: senderEmail.trim() || profile.email,
        intake: profile.intake,
        moduleCode: moduleCode.trim() || undefined,
        severity: activeTab === 'bug' ? severity : undefined,
      };
      window.open(FeedbackService.generateMailtoUrl(fallbackData), '_blank');
      return;
    }
    window.open(FeedbackService.generateMailtoUrl(lastSubmissionData), '_blank');
  };

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 16,
        paddingBottom: 40,
        maxWidth: 680,
        margin: '0 auto',
      }}
    >
      {/* Header bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button
            type="button"
            className="ap-btn-back"
            onClick={onBack}
            aria-label="Back to Settings"
          >
            <ArrowLeft size={16} />
          </button>
          <div>
            <h1 className="ap-screen-title" style={{ margin: 0 }}>
              Report & Feedback
            </h1>
            <div
              style={{
                fontSize: '0.72rem',
                color: 'var(--text-muted)',
                marginTop: 2,
              }}
            >
              Direct dispatch to APExam Support Team
            </div>
          </div>
        </div>
      </div>

      {/* Tab Switcher: Suggest vs Fix a bug */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          gap: 6,
          background: 'var(--bg-muted)',
          padding: 4,
          borderRadius: 12,
        }}
      >
        <button
          type="button"
          onClick={() => handleTabSwitch('suggest')}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 7,
            padding: '10px 14px',
            borderRadius: 9,
            border: 'none',
            fontSize: '0.84rem',
            fontWeight: 800,
            cursor: 'pointer',
            transition: 'all 0.15s ease',
            background:
              activeTab === 'suggest' ? 'var(--card-bg)' : 'transparent',
            color:
              activeTab === 'suggest' ? 'var(--ap-blue)' : 'var(--text-secondary)',
            boxShadow:
              activeTab === 'suggest'
                ? '0 2px 6px rgba(0, 0, 0, 0.06)'
                : 'none',
          }}
        >
          <Lightbulb size={16} />
          <span>Suggest</span>
        </button>

        <button
          type="button"
          onClick={() => handleTabSwitch('bug')}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 7,
            padding: '10px 14px',
            borderRadius: 9,
            border: 'none',
            fontSize: '0.84rem',
            fontWeight: 800,
            cursor: 'pointer',
            transition: 'all 0.15s ease',
            background:
              activeTab === 'bug' ? 'var(--card-bg)' : 'transparent',
            color:
              activeTab === 'bug' ? '#dc2626' : 'var(--text-secondary)',
            boxShadow:
              activeTab === 'bug'
                ? '0 2px 6px rgba(0, 0, 0, 0.06)'
                : 'none',
          }}
        >
          <Bug size={16} />
          <span>Fix a Bug</span>
        </button>
      </div>

      {/* Success View */}
      {submittedSuccess ? (
        <div
          className="ap-card"
          style={{
            textAlign: 'center',
            padding: '32px 20px',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 14,
          }}
        >
          <div
            style={{
              width: 56,
              height: 56,
              borderRadius: '50%',
              background: 'rgba(22, 163, 74, 0.12)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <CheckCircle2 size={32} color="#16a34a" />
          </div>

          <div>
            <h3 style={{ margin: '0 0 6px 0', fontSize: '1.1rem', fontWeight: 800 }}>
              {activeTab === 'suggest'
                ? 'Thank You for the Idea!'
                : 'Bug Report Dispatched!'}
            </h3>
            <p
              style={{
                margin: 0,
                fontSize: '0.82rem',
                color: 'var(--text-secondary)',
                lineHeight: 1.5,
                maxWidth: 420,
              }}
            >
              Your {activeTab === 'suggest' ? 'suggestion' : 'bug report'} has been
              sent directly to the{' '}
              <strong style={{ color: 'var(--text-primary)' }}>
                APExam Support Desk
              </strong>
              . We review feedback regularly to improve APExam for all APU students.
            </p>
          </div>

          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: 10,
              justifyContent: 'center',
              marginTop: 10,
            }}
          >
            <button
              type="button"
              className="ap-btn-blue"
              onClick={resetForm}
              style={{ padding: '8px 18px', fontSize: '0.82rem' }}
            >
              <span>Submit Another</span>
            </button>
            <button
              type="button"
              className="ap-btn-outline"
              onClick={onBack}
              style={{ padding: '8px 18px', fontSize: '0.82rem' }}
            >
              <span>Back to Settings</span>
            </button>
          </div>
        </div>
      ) : (
        /* Submission Form */
        <form onSubmit={handleSubmit} className="ap-card" style={{ padding: 20 }}>
          {/* Context Banner */}
          <div
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: 10,
              padding: '10px 12px',
              borderRadius: 8,
              background:
                activeTab === 'suggest'
                  ? 'rgba(0, 102, 235, 0.06)'
                  : 'rgba(220, 38, 38, 0.06)',
              border: `1px solid ${
                activeTab === 'suggest'
                  ? 'rgba(0, 102, 235, 0.2)'
                  : 'rgba(220, 38, 38, 0.2)'
              }`,
              marginBottom: 16,
            }}
          >
            {activeTab === 'suggest' ? (
              <Lightbulb size={18} color="var(--ap-blue)" style={{ flexShrink: 0, marginTop: 1 }} />
            ) : (
              <AlertCircle size={18} color="#dc2626" style={{ flexShrink: 0, marginTop: 1 }} />
            )}
            <div style={{ fontSize: '0.78rem', lineHeight: 1.45 }}>
              {activeTab === 'suggest' ? (
                <>
                  <strong>Suggest an Idea:</strong> Share features or tools you would
                  like to see in APExam (e.g., viva topics, report hacks, checklist
                  enhancements).
                </>
              ) : (
                <>
                  <strong>Fix a Bug:</strong> Describe what went wrong, including steps
                  to reproduce or any error messages. We will investigate promptly.
                </>
              )}
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {/* Title / Subject */}
            <div>
              <label
                style={{
                  display: 'block',
                  fontSize: '0.8rem',
                  fontWeight: 700,
                  marginBottom: 6,
                }}
              >
                {activeTab === 'suggest' ? 'Suggestion Title' : 'Bug Summary'}
              </label>
              <input
                type="text"
                className="ap-input"
                placeholder={
                  activeTab === 'suggest'
                    ? 'e.g. Add dark mode to Viva Simulator'
                    : 'e.g. Audio stops unexpectedly during Viva question 3'
                }
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
            </div>

            {/* Description / Steps */}
            <div>
              <label
                style={{
                  display: 'block',
                  fontSize: '0.8rem',
                  fontWeight: 700,
                  marginBottom: 6,
                }}
              >
                {activeTab === 'suggest'
                  ? 'Idea Description'
                  : 'Steps to Reproduce / What Happened'}
              </label>
              <textarea
                className="ap-input"
                rows={5}
                style={{ resize: 'vertical', lineHeight: 1.5, fontFamily: 'inherit' }}
                placeholder={
                  activeTab === 'suggest'
                    ? 'Explain your idea and why it would be helpful for your intake or module...'
                    : '1. What were you doing?\n2. What happened?\n3. What did you expect to happen?'
                }
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                required
              />
            </div>

            {/* Extra Options Grid */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                gap: 12,
              }}
            >
              {/* Optional Module Code */}
              <div>
                <label
                  style={{
                    display: 'block',
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    marginBottom: 5,
                  }}
                >
                  Related Module (Optional)
                </label>
                <input
                  type="text"
                  className="ap-input"
                  placeholder="e.g. CT108-3-1-PYP or General"
                  value={moduleCode}
                  onChange={(e) => setModuleCode(e.target.value)}
                />
              </div>

              {/* Bug Severity (Only for Bug Tab) */}
              {activeTab === 'bug' && (
                <div>
                  <label
                    style={{
                      display: 'block',
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      marginBottom: 5,
                    }}
                  >
                    Severity
                  </label>
                  <select
                    className="ap-input"
                    value={severity}
                    onChange={(e) => setSeverity(e.target.value as any)}
                  >
                    <option value="Low">Low (Visual glitch / Typo)</option>
                    <option value="Medium">Medium (Feature partially broken)</option>
                    <option value="High">High (Crash / Cannot continue)</option>
                  </select>
                </div>
              )}

              {/* Contact Email */}
              <div>
                <label
                  style={{
                    display: 'block',
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    marginBottom: 5,
                  }}
                >
                  Your Email for Reply
                </label>
                <input
                  type="email"
                  className="ap-input"
                  placeholder="tp123456@mail.apu.edu.my"
                  value={senderEmail}
                  onChange={(e) => setSenderEmail(e.target.value)}
                />
              </div>
            </div>

            {/* Diagnostic Meta Preview */}
            <div
              style={{
                fontSize: '0.7rem',
                color: 'var(--text-muted)',
                background: 'var(--bg-subtle)',
                padding: '8px 10px',
                borderRadius: 7,
              }}
            >
              Sender: <strong>{profile.name}</strong> ({profile.tpNumber} • {profile.intake})
              <br />
              Recipient: <strong>APExam Support Desk</strong>
            </div>

            {/* Actions */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 10,
                marginTop: 6,
              }}
            >
              <button
                type="button"
                className="ap-btn-outline"
                onClick={handleOpenMailto}
                style={{ fontSize: '0.78rem', padding: '8px 12px' }}
                title="Open system default mail client"
              >
                <Mail size={14} />
                <span>Open in Mail App</span>
                <ExternalLink size={12} />
              </button>

              <button
                type="submit"
                className={activeTab === 'suggest' ? 'ap-btn-blue' : 'ap-btn-blue'}
                style={{
                  background:
                    activeTab === 'suggest' ? 'var(--ap-blue)' : '#dc2626',
                  borderColor:
                    activeTab === 'suggest' ? 'var(--ap-blue)' : '#dc2626',
                  padding: '9px 20px',
                  fontSize: '0.84rem',
                  fontWeight: 800,
                }}
                disabled={isSubmitting}
              >
                <Send size={15} />
                <span>
                  {isSubmitting
                    ? 'Sending...'
                    : activeTab === 'suggest'
                    ? 'Send Suggestion'
                    : 'Send Bug Report'}
                </span>
              </button>
            </div>
          </div>
        </form>
      )}
    </div>
  );
};
