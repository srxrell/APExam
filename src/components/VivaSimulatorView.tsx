import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  Check,
  CheckCircle2,
  ChevronRight,
  Mic,
  MicOff,
  RotateCcw,
  Sparkles,
  UserCheck,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { AssignmentBreakdown, StudentProfile } from '../types/models';
import {
  VivaAnswerEvaluation,
  VivaQuestionItem,
  VivaSimulatorService,
} from '../services/VivaSimulatorService';
import { StorageService } from '../services/StorageService';

interface Props {
  breakdown: AssignmentBreakdown;
  profile: StudentProfile;
  onBack: () => void;
  onNotify: (msg: string) => void;
}

export const VivaSimulatorView: React.FC<Props> = ({
  breakdown,
  profile,
  onBack,
  onNotify,
}) => {
  const [loadingQuestions, setLoadingQuestions] = useState<boolean>(true);
  const [questions, setQuestions] = useState<VivaQuestionItem[]>([]);
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [studentAnswer, setStudentAnswer] = useState<string>('');
  const [isEvaluating, setIsEvaluating] = useState<boolean>(false);
  const [evaluation, setEvaluation] = useState<VivaAnswerEvaluation | null>(null);
  const [evaluationsHistory, setEvaluationsHistory] = useState<
    VivaAnswerEvaluation[]
  >([]);
  const [isFinished, setIsFinished] = useState<boolean>(false);

  // Audio & Speech State
  const [isPlayingAudio, setIsPlayingAudio] = useState<boolean>(false);
  const [isListening, setIsListening] = useState<boolean>(false);
  const [showTrapHint, setShowTrapHint] = useState<boolean>(false);

  useEffect(() => {
    let active = true;

    // Fast path: if pre-generated viva questions exist in Firestore crowd-cache or local cache, skip LLM call!
    if (breakdown.vivaQuestions && breakdown.vivaQuestions.length > 0) {
      setQuestions(breakdown.vivaQuestions);
      setLoadingQuestions(false);
      return () => {
        active = false;
        stopAudio();
        stopListening();
      };
    }

    setLoadingQuestions(true);

    VivaSimulatorService.generateVivaQuestionsDetailed(breakdown, profile.name)
      .then((res) => {
        if (active) {
          setQuestions(res.questions);
          setLoadingQuestions(false);
          if (
            res.isAiGenerated &&
            breakdown.checklist &&
            breakdown.checklist.length > 0 &&
            res.questions.length > 0
          ) {
            StorageService.saveBreakdown({
              ...breakdown,
              vivaQuestions: res.questions,
            });
          } else if (res.rateLimited) {
            onNotify('AI examiner is busy right now — using built-in APU practice questions');
          }
        }
      })
      .catch((err) => {
        console.warn('Failed to generate viva questions:', err);
        if (active) {
          setLoadingQuestions(false);
        }
      });

    return () => {
      active = false;
      stopAudio();
      stopListening();
    };
  }, [breakdown.moduleCode, breakdown.vivaQuestions, profile.name]);

  const currentQ = questions[currentIndex];

  // Text-To-Speech
  const playLecturerQuestion = () => {
    if (!currentQ || !('speechSynthesis' in window)) return;
    if (isPlayingAudio) {
      stopAudio();
      return;
    }

    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(currentQ.question);
      utterance.rate = 0.95;
      utterance.pitch = 1.0;
      utterance.lang = 'en-US';
      utterance.onend = () => setIsPlayingAudio(false);
      utterance.onerror = () => setIsPlayingAudio(false);
      setIsPlayingAudio(true);
      window.speechSynthesis.speak(utterance);
    } catch {
      setIsPlayingAudio(false);
    }
  };

  const stopAudio = () => {
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsPlayingAudio(false);
  };

  // Speech Recognition (Dictation)
  const toggleSpeechRecognition = () => {
    const SpeechRecognition =
      (window as any).SpeechRecognition ||
      (window as any).webkitSpeechRecognition;

    if (!SpeechRecognition) {
      onNotify('Microphone dictation is not supported in this browser. Please type your defense answer.');
      return;
    }

    if (isListening) {
      stopListening();
      return;
    }

    try {
      const recognition = new SpeechRecognition();
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.lang = 'en-US';

      recognition.onstart = () => setIsListening(true);
      recognition.onresult = (event: any) => {
        const transcript = event.results[0][0].transcript;
        setStudentAnswer((prev) => (prev ? `${prev} ${transcript}` : transcript));
        setIsListening(false);
      };
      recognition.onerror = () => setIsListening(false);
      recognition.onend = () => setIsListening(false);

      (window as any).__vivaRecognition = recognition;
      recognition.start();
    } catch {
      setIsListening(false);
    }
  };

  const stopListening = () => {
    if ((window as any).__vivaRecognition) {
      try {
        (window as any).__vivaRecognition.stop();
      } catch {}
    }
    setIsListening(false);
  };

  const handleSubmitAnswer = async () => {
    if (!currentQ) return;
    if (!studentAnswer.trim()) {
      onNotify('Please enter or speak an answer to the examiner.');
      return;
    }

    stopAudio();
    stopListening();
    setIsEvaluating(true);

    try {
      const result = await VivaSimulatorService.evaluateAnswer(
        currentQ,
        studentAnswer,
        breakdown
      );
      setEvaluation(result);
      setEvaluationsHistory((prev) => [...prev, result]);
      if (result.isOfflineFallback) {
        onNotify('AI examiner busy — scored with built-in rubric evaluator');
      }
    } catch (e: any) {
      onNotify(`Evaluation error: ${e?.message || 'Error evaluating answer'}`);
    } finally {
      setIsEvaluating(false);
    }
  };

  const handleNextQuestion = () => {
    stopAudio();
    stopListening();
    if (currentIndex + 1 < questions.length) {
      setCurrentIndex((i) => i + 1);
      setStudentAnswer('');
      setEvaluation(null);
      setShowTrapHint(false);
    } else {
      setIsFinished(true);
    }
  };

  const handleRestart = () => {
    stopAudio();
    stopListening();
    setCurrentIndex(0);
    setStudentAnswer('');
    setEvaluation(null);
    setEvaluationsHistory([]);
    setIsFinished(false);
    setShowTrapHint(false);
  };

  const totalQuestions = questions.length || 3;
  const progressPercent = Math.round(((currentIndex + 1) / totalQuestions) * 100);

  // Overall Score Calculations
  const totalScore = evaluationsHistory.reduce(
    (acc, cur) => acc + cur.scorePercent,
    0
  );
  const averageScore = evaluationsHistory.length
    ? Math.round(totalScore / evaluationsHistory.length)
    : 0;

  let overallTier = 'Distinction Ready (75%+)';
  let tierBadgeColor = '#16a34a';
  if (averageScore < 50) {
    overallTier = 'Revision Required (<50%)';
    tierBadgeColor = '#dc2626';
  } else if (averageScore < 65) {
    overallTier = 'Pass Ready (50-64%)';
    tierBadgeColor = '#ca8a04';
  } else if (averageScore < 75) {
    overallTier = 'Credit Ready (65-74%)';
    tierBadgeColor = 'var(--ap-blue)';
  }

  return (
    <div style={{ maxWidth: 780, margin: '0 auto', paddingBottom: 60 }}>
      {/* Top Header / Navigation Bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 16,
          flexWrap: 'wrap',
          gap: 10,
        }}
      >
        <button
          type="button"
          className="ap-btn-outline"
          onClick={() => {
            stopAudio();
            stopListening();
            onBack();
          }}
        >
          <ArrowLeft size={16} />
          <span>Back to Assignment</span>
        </button>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span
            style={{
              fontSize: '0.74rem',
              fontWeight: 800,
              padding: '3px 10px',
              borderRadius: 6,
              background: 'var(--ap-blue-soft)',
              color: 'var(--ap-blue)',
            }}
          >
            {breakdown.moduleCode}
          </span>
          <span
            style={{
              fontSize: '0.72rem',
              fontWeight: 700,
              color: 'var(--text-secondary)',
            }}
          >
            Oral Viva Defense
          </span>
        </div>
      </div>

      {/* Screen Title Card */}
      <div
        className="ap-card"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 12,
          marginBottom: 16,
          background: 'linear-gradient(135deg, var(--bg-surface) 0%, var(--bg-subtle) 100%)',
          border: '1.5px solid rgba(0, 102, 235, 0.2)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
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
              boxShadow: '0 4px 12px rgba(0, 102, 235, 0.25)',
            }}
          >
            <Award size={24} />
          </div>
          <div>
            <div
              style={{
                fontSize: '1.05rem',
                fontWeight: 800,
                color: 'var(--text-primary)',
                letterSpacing: '-0.01em',
              }}
            >
              AI Viva Defense Simulator
            </div>
            <div
              style={{
                fontSize: '0.75rem',
                color: 'var(--text-secondary)',
                lineHeight: 1.4,
              }}
            >
              Simulating APU oral defense viva for {breakdown.moduleName} ({breakdown.moduleCode})
            </div>
          </div>
        </div>

        {!loadingQuestions && !isFinished && questions.length > 0 && (
          <div
            style={{
              fontSize: '0.74rem',
              fontWeight: 800,
              color: 'var(--ap-blue)',
              background: 'var(--ap-blue-soft)',
              padding: '4px 12px',
              borderRadius: 999,
              border: '1px solid rgba(0, 102, 235, 0.25)',
            }}
          >
            Question {currentIndex + 1} of {totalQuestions}
          </div>
        )}
      </div>

      {/* Progress Bar (When session active) */}
      {!loadingQuestions && !isFinished && questions.length > 0 && (
        <div
          style={{
            height: 5,
            borderRadius: 999,
            background: 'var(--bg-muted)',
            overflow: 'hidden',
            marginBottom: 18,
          }}
        >
          <div
            style={{
              width: `${progressPercent}%`,
              height: '100%',
              background: 'var(--ap-blue)',
              transition: 'width 0.3s ease',
            }}
          />
        </div>
      )}

      {/* Main Container */}
      {loadingQuestions ? (
        <div
          className="ap-card"
          style={{
            textAlign: 'center',
            padding: '60px 20px',
            color: 'var(--text-secondary)',
          }}
        >
          <div
            style={{
              width: 50,
              height: 50,
              borderRadius: 14,
              background: 'var(--ap-blue-soft)',
              color: 'var(--ap-blue)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '0 auto 16px auto',
            }}
          >
            <Sparkles size={24} />
          </div>
          <div
            style={{
              fontWeight: 800,
              fontSize: '1rem',
              color: 'var(--text-primary)',
              marginBottom: 6,
            }}
          >
            Preparing Examiner Questions...
          </div>
          <p
            style={{
              fontSize: '0.8rem',
              margin: 0,
              maxWidth: 440,
              marginInline: 'auto',
              lineHeight: 1.5,
            }}
          >
            Formulating realistic oral defense questions based on {breakdown.lecturer}’s rubric traps, defensive coding criteria, and distinction standards.
          </p>
        </div>
      ) : isFinished ? (
        /* FINAL VIVA SCORECARD & READINESS REPORT */
        <div className="ap-card ap-fade" style={{ textAlign: 'center', padding: '24px 20px' }}>
          <div
            style={{
              width: 64,
              height: 64,
              borderRadius: 18,
              background: 'rgba(22, 163, 74, 0.1)',
              color: '#16a34a',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '0 auto 14px auto',
            }}
          >
            <Award size={34} />
          </div>

          <h3
            style={{
              margin: '0 0 6px 0',
              fontWeight: 800,
              fontSize: '1.24rem',
              color: 'var(--text-primary)',
            }}
          >
            Viva Defense Simulation Complete
          </h3>

          <div
            style={{
              fontSize: '0.8rem',
              color: 'var(--text-secondary)',
              marginBottom: 20,
            }}
          >
            Assessed against {breakdown.lecturer}’s marking standards for {breakdown.moduleCode}
          </div>

          {/* Big Score Box */}
          <div
            style={{
              background: 'var(--bg-subtle)',
              borderRadius: 16,
              padding: '20px 16px',
              marginBottom: 20,
              border: '1px solid var(--border-color)',
              maxWidth: 480,
              marginInline: 'auto',
            }}
          >
            <div
              style={{
                fontSize: '2.4rem',
                fontWeight: 900,
                color: tierBadgeColor,
                lineHeight: 1,
                marginBottom: 8,
              }}
            >
              {averageScore}%
            </div>
            <div
              style={{
                display: 'inline-block',
                fontSize: '0.78rem',
                fontWeight: 800,
                color: tierBadgeColor,
                background: '#ffffff',
                border: `1.5px solid ${tierBadgeColor}`,
                padding: '4px 14px',
                borderRadius: 999,
                marginBottom: 12,
              }}
            >
              {overallTier}
            </div>
            <div
              style={{
                fontSize: '0.78rem',
                color: 'var(--text-secondary)',
                lineHeight: 1.5,
              }}
            >
              {averageScore >= 75
                ? 'Outstanding oral defense readiness! You demonstrated solid command over defensive validation, architecture, and distinction criteria.'
                : averageScore >= 60
                ? 'Good technical understanding. Review edge cases, test logs, and exception handling details before your live session.'
                : 'Further preparation recommended. Focus on explaining your code line by line and justifying design choices.'}
            </div>
          </div>

          {/* Question-By-Question Breakdown */}
          {evaluationsHistory.length > 0 && (
            <div
              style={{
                textAlign: 'left',
                maxWidth: 580,
                margin: '0 auto 20px auto',
              }}
            >
              <div
                style={{
                  fontSize: '0.76rem',
                  fontWeight: 800,
                  color: 'var(--text-secondary)',
                  textTransform: 'uppercase',
                  letterSpacing: '0.04em',
                  marginBottom: 8,
                }}
              >
                Question Breakdown ({evaluationsHistory.length})
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {evaluationsHistory.map((ev, i) => (
                  <div
                    key={i}
                    style={{
                      background: 'var(--bg-subtle)',
                      border: '1px solid var(--border-color)',
                      borderRadius: 10,
                      padding: '10px 12px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                    }}
                  >
                    <div style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                      Question {i + 1}: {questions[i]?.topic || 'Technical Defense'}
                    </div>
                    <div
                      style={{
                        fontSize: '0.74rem',
                        fontWeight: 800,
                        color: ev.scorePercent >= 75 ? '#16a34a' : ev.scorePercent >= 60 ? 'var(--ap-blue)' : '#dc2626',
                        background: '#ffffff',
                        border: '1px solid var(--border-color)',
                        padding: '2px 8px',
                        borderRadius: 6,
                      }}
                    >
                      {ev.scorePercent}% • {ev.gradeTier}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Key APU Viva Advice Card */}
          <div
            style={{
              textAlign: 'left',
              background: 'rgba(0, 102, 235, 0.05)',
              border: '1px solid rgba(0, 102, 235, 0.2)',
              borderRadius: 14,
              padding: '14px 18px',
              marginBottom: 24,
              fontSize: '0.78rem',
              lineHeight: 1.55,
              maxWidth: 580,
              marginInline: 'auto',
            }}
          >
            <div
              style={{
                fontWeight: 800,
                color: 'var(--ap-blue)',
                marginBottom: 8,
                display: 'flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              <CheckCircle2 size={16} />
              <span>APU Lecturer Viva Defense Guidelines:</span>
            </div>
            <ul style={{ margin: 0, paddingLeft: 18, color: 'var(--text-primary)' }}>
              <li style={{ marginBottom: 6 }}>
                <strong>Anchor on Code:</strong> Refer directly to your file and line numbers rather than answering purely conceptually.
              </li>
              <li style={{ marginBottom: 6 }}>
                <strong>Evidence-Based Testing:</strong> Keep your Test Case Log (Normal, Boundary, Erroneous) open with terminal screenshots.
              </li>
              <li style={{ marginBottom: 6 }}>
                <strong>Distinction Rationale:</strong> Explain <em>why</em> your architectural approach prevents crashes and invalid input states.
              </li>
              <li>
                <strong>Group Contributions:</strong> Clearly state which sections and modules were individually developed by you.
              </li>
            </ul>
          </div>

          {/* Action Buttons */}
          <div
            style={{
              display: 'flex',
              gap: 10,
              justifyContent: 'center',
              flexWrap: 'wrap',
            }}
          >
            <button
              type="button"
              className="ap-btn-outline"
              onClick={handleRestart}
              style={{ padding: '10px 18px', fontSize: '0.84rem' }}
            >
              <RotateCcw size={15} />
              <span>Practice Again</span>
            </button>
            <button
              type="button"
              className="ap-btn-blue"
              onClick={onBack}
              style={{ padding: '10px 24px', fontSize: '0.84rem' }}
            >
              <Check size={16} />
              <span>Return to Assignment</span>
            </button>
          </div>
        </div>
      ) : currentQ ? (
        /* ACTIVE QUESTION WORKSPACE */
        <div>
          {/* Simulated Examiner Persona Card */}
          <div
            className="ap-card"
            style={{
              background: 'var(--bg-subtle)',
              borderRadius: 14,
              padding: '12px 16px',
              marginBottom: 14,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              border: '1px solid var(--border-color)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 10,
                  background: 'var(--ap-blue-soft)',
                  color: 'var(--ap-blue)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <UserCheck size={18} />
              </div>
              <div>
                <div
                  style={{
                    fontSize: '0.82rem',
                    fontWeight: 800,
                    color: 'var(--text-primary)',
                  }}
                >
                  {currentQ.lecturerPersona}
                </div>
                <div
                  style={{
                    fontSize: '0.71rem',
                    color: 'var(--text-secondary)',
                  }}
                >
                  APU Academic Assessor • {breakdown.room || 'Academic Examination Room'}
                </div>
              </div>
            </div>

            <div
              style={{
                fontSize: '0.72rem',
                fontWeight: 800,
                color: 'var(--ap-blue)',
                background: '#ffffff',
                border: '1px solid rgba(0, 102, 235, 0.25)',
                padding: '3px 10px',
                borderRadius: 6,
              }}
            >
              Question {currentQ.questionNumber} / {totalQuestions}
            </div>
          </div>

          {/* Examiner Question Card */}
          <div
            className="ap-card"
            style={{
              background: 'var(--ap-blue-soft)',
              border: '1.5px solid var(--ap-blue)',
              borderRadius: 16,
              padding: '18px 20px',
              marginBottom: 14,
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 10,
                flexWrap: 'wrap',
                gap: 8,
              }}
            >
              <span
                style={{
                  fontSize: '0.74rem',
                  fontWeight: 800,
                  color: 'var(--ap-blue)',
                  textTransform: 'uppercase',
                  letterSpacing: '0.04em',
                }}
              >
                {currentQ.topic}
              </span>

              <button
                type="button"
                onClick={playLecturerQuestion}
                style={{
                  background: '#ffffff',
                  border: '1px solid var(--ap-blue)',
                  color: 'var(--ap-blue)',
                  padding: '4px 10px',
                  borderRadius: 8,
                  fontSize: '0.73rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  transition: 'background 0.15s ease',
                }}
                title="Listen to question spoken out loud"
              >
                {isPlayingAudio ? (
                  <>
                    <VolumeX size={14} />
                    <span>Stop Voice</span>
                  </>
                ) : (
                  <>
                    <Volume2 size={14} />
                    <span>Listen to Examiner</span>
                  </>
                )}
              </button>
            </div>

            <div
              style={{
                fontSize: '0.94rem',
                fontWeight: 700,
                lineHeight: 1.55,
                color: 'var(--text-primary)',
              }}
            >
              &ldquo;{currentQ.question}&rdquo;
            </div>
          </div>

          {/* Examiner Trap Warning Callout */}
          <div style={{ marginBottom: 14 }}>
            <button
              type="button"
              onClick={() => setShowTrapHint((v) => !v)}
              style={{
                background: 'none',
                border: 'none',
                color: '#ca8a04',
                fontSize: '0.75rem',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '4px 2px',
              }}
            >
              <AlertTriangle size={14} />
              <span>
                {showTrapHint ? 'Hide Examiner Trap Warning' : 'Reveal Examiner Trap Warning'}
              </span>
            </button>

            {showTrapHint && (
              <div
                className="ap-fade"
                style={{
                  marginTop: 8,
                  padding: '10px 14px',
                  borderRadius: 10,
                  background: 'rgba(234, 179, 8, 0.08)',
                  border: '1px solid rgba(234, 179, 8, 0.3)',
                  fontSize: '0.76rem',
                  color: 'var(--text-primary)',
                  lineHeight: 1.5,
                }}
              >
                <strong>Examiner Trap:</strong> {currentQ.trapWarning}
              </div>
            )}
          </div>

          {/* Student Response Area */}
          {!evaluation ? (
            <div className="ap-card" style={{ padding: '16px 18px' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: 10,
                  flexWrap: 'wrap',
                  gap: 8,
                }}
              >
                <label
                  style={{
                    fontSize: '0.78rem',
                    fontWeight: 800,
                    color: 'var(--text-secondary)',
                  }}
                >
                  Your Spoken Defense Response:
                </label>

                <button
                  type="button"
                  onClick={toggleSpeechRecognition}
                  style={{
                    background: isListening ? '#dc2626' : 'var(--bg-subtle)',
                    color: isListening ? '#ffffff' : 'var(--text-primary)',
                    border: '1px solid var(--border-color)',
                    padding: '5px 12px',
                    borderRadius: 8,
                    fontSize: '0.73rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  {isListening ? (
                    <>
                      <MicOff size={14} />
                      <span>Listening... Tap to stop</span>
                    </>
                  ) : (
                    <>
                      <Mic size={14} color="var(--ap-blue)" />
                      <span>Dictate by Voice</span>
                    </>
                  )}
                </button>
              </div>

              <textarea
                rows={5}
                value={studentAnswer}
                onChange={(e) => setStudentAnswer(e.target.value)}
                placeholder="Explain your approach, defensive error validation, test case log, and how your code satisfies APU Distinction criteria..."
                style={{
                  width: '100%',
                  padding: '12px 14px',
                  borderRadius: 12,
                  border: '1.5px solid var(--border-color)',
                  background: 'var(--bg-subtle)',
                  fontSize: '0.84rem',
                  color: 'var(--text-primary)',
                  lineHeight: 1.5,
                  marginBottom: 14,
                  resize: 'vertical',
                  boxSizing: 'border-box',
                }}
              />

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                <button
                  type="button"
                  className="ap-btn-blue"
                  onClick={handleSubmitAnswer}
                  disabled={isEvaluating || !studentAnswer.trim()}
                  style={{ padding: '10px 22px', fontSize: '0.84rem' }}
                >
                  <Sparkles size={15} />
                  <span>{isEvaluating ? 'Evaluating Answer...' : 'Submit Defense Answer'}</span>
                </button>
              </div>
            </div>
          ) : (
            /* EVALUATION RESULTS CARD */
            <div
              className="ap-card ap-fade"
              style={{
                background: 'var(--bg-subtle)',
                borderRadius: 16,
                border: '1.5px solid var(--border-color)',
                padding: '18px 20px',
              }}
            >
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
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span
                    style={{
                      fontSize: '0.82rem',
                      fontWeight: 800,
                      color:
                        evaluation.scorePercent >= 75
                          ? '#16a34a'
                          : evaluation.scorePercent >= 60
                          ? 'var(--ap-blue)'
                          : '#dc2626',
                      background: '#ffffff',
                      border: '1px solid var(--border-color)',
                      padding: '4px 12px',
                      borderRadius: 999,
                    }}
                  >
                    {evaluation.gradeTier} ({evaluation.scorePercent}%)
                  </span>
                </div>

                <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                  Examiner Assessment
                </span>
              </div>

              {/* Examiner Reaction Quote */}
              <div
                style={{
                  background: '#ffffff',
                  borderLeft: '4px solid var(--ap-blue)',
                  padding: '10px 14px',
                  borderRadius: 10,
                  fontSize: '0.8rem',
                  lineHeight: 1.5,
                  fontStyle: 'italic',
                  marginBottom: 14,
                  color: 'var(--text-primary)',
                }}
              >
                {evaluation.lecturerReaction}
              </div>

              {/* Key Strengths */}
              {evaluation.keyStrengths.length > 0 && (
                <div style={{ marginBottom: 12 }}>
                  <div
                    style={{
                      fontSize: '0.75rem',
                      fontWeight: 800,
                      color: '#16a34a',
                      marginBottom: 4,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 5,
                    }}
                  >
                    <CheckCircle2 size={14} />
                    <span>What Went Well:</span>
                  </div>
                  <ul
                    style={{
                      margin: 0,
                      paddingLeft: 18,
                      fontSize: '0.76rem',
                      color: 'var(--text-secondary)',
                      lineHeight: 1.45,
                    }}
                  >
                    {evaluation.keyStrengths.map((str, i) => (
                      <li key={i}>{str}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Points to Clarify */}
              {evaluation.missedPoints.length > 0 && (
                <div style={{ marginBottom: 14 }}>
                  <div
                    style={{
                      fontSize: '0.75rem',
                      fontWeight: 800,
                      color: '#dc2626',
                      marginBottom: 4,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 5,
                    }}
                  >
                    <AlertTriangle size={14} />
                    <span>Points to Clarify with the Lecturer:</span>
                  </div>
                  <ul
                    style={{
                      margin: 0,
                      paddingLeft: 18,
                      fontSize: '0.76rem',
                      color: 'var(--text-secondary)',
                      lineHeight: 1.45,
                    }}
                  >
                    {evaluation.missedPoints.map((mis, i) => (
                      <li key={i}>{mis}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Recommended Distinction Answer */}
              <div
                style={{
                  background: 'rgba(0, 102, 235, 0.05)',
                  border: '1px solid rgba(0, 102, 235, 0.2)',
                  borderRadius: 12,
                  padding: '12px 16px',
                  marginBottom: 16,
                  fontSize: '0.77rem',
                  lineHeight: 1.5,
                }}
              >
                <div
                  style={{
                    fontWeight: 800,
                    color: 'var(--ap-blue)',
                    marginBottom: 4,
                  }}
                >
                  Model APU Distinction Defense:
                </div>
                <div style={{ color: 'var(--text-primary)' }}>
                  {evaluation.recommendedAnswer}
                </div>
              </div>

              {/* Next Question Button */}
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="ap-btn-blue"
                  onClick={handleNextQuestion}
                  style={{ padding: '10px 22px', fontSize: '0.84rem' }}
                >
                  <span>
                    {currentIndex + 1 < totalQuestions
                      ? 'Next Question'
                      : 'View Final Scorecard'}
                  </span>
                  <ChevronRight size={15} />
                </button>
              </div>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
};
