import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Check,
  CheckCircle2,
  ChevronRight,
  HelpCircle,
  Mic,
  MicOff,
  RotateCcw,
  Sparkles,
  UserCheck,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { AssignmentBreakdown } from '../types/models';
import {
  VivaAnswerEvaluation,
  VivaQuestionItem,
  VivaSimulatorService,
} from '../services/VivaSimulatorService';

interface Props {
  breakdown: AssignmentBreakdown;
  studentName: string;
  isOpen: boolean;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

export const VivaSimulatorModal: React.FC<Props> = ({
  breakdown,
  studentName,
  isOpen,
  onClose,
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

  // Audio / Speech Synthesis & Recognition state
  const [isPlayingAudio, setIsPlayingAudio] = useState<boolean>(false);
  const [isListening, setIsListening] = useState<boolean>(false);
  const [showTrapHint, setShowTrapHint] = useState<boolean>(false);

  // Load questions when opened
  useEffect(() => {
    if (!isOpen) {
      // Reset state
      setQuestions([]);
      setCurrentIndex(0);
      setStudentAnswer('');
      setEvaluation(null);
      setEvaluationsHistory([]);
      setIsFinished(false);
      return;
    }

    let active = true;
    setLoadingQuestions(true);

    VivaSimulatorService.generateVivaQuestions(breakdown, studentName)
      .then((qs) => {
        if (active) {
          setQuestions(qs);
          setLoadingQuestions(false);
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
  }, [isOpen, breakdown.moduleCode]);

  const currentQ = questions[currentIndex];

  // Text to Speech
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
      onNotify('Microphone dictation is not supported in this browser. Please type your answer.');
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
    } catch (e: any) {
      onNotify(`Evaluation error: ${e?.message || 'Error'}`);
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

  if (!isOpen) return null;

  const totalQuestions = questions.length || 3;
  const progressPercent = Math.round(((currentIndex + 1) / totalQuestions) * 100);

  // Overall calculations for finished scorecard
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
    <div
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 9999,
        background: 'rgba(0, 0, 0, 0.65)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 14,
      }}
    >
      <div
        className="ap-card ap-fade"
        style={{
          width: '100%',
          maxWidth: 640,
          maxHeight: '92vh',
          overflowY: 'auto',
          background: 'var(--bg-surface)',
          borderRadius: 18,
          border: '1.5px solid var(--border-color)',
          boxShadow: '0 20px 40px rgba(0, 0, 0, 0.25)',
          padding: 0,
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {/* Top Header */}
        <div
          style={{
            padding: '14px 18px',
            borderBottom: '1px solid var(--border-color)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: 'var(--bg-subtle)',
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
              <Award size={18} />
            </div>
            <div>
              <div
                style={{
                  fontWeight: 800,
                  fontSize: '0.92rem',
                  color: 'var(--text-primary)',
                }}
              >
                AI Viva Defense Simulator
              </div>
              <div
                style={{
                  fontSize: '0.72rem',
                  color: 'var(--text-secondary)',
                }}
              >
                {breakdown.moduleCode} • Oral Examination Practice
              </div>
            </div>
          </div>

          <button
            type="button"
            className="ap-btn-outline"
            style={{
              padding: '6px',
              borderRadius: 8,
              border: 'none',
              background: 'transparent',
            }}
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </div>

        {/* Body Container */}
        <div style={{ padding: '16px 18px', flex: 1 }}>
          {loadingQuestions ? (
            <div
              style={{
                textAlign: 'center',
                padding: '48px 16px',
                color: 'var(--text-secondary)',
              }}
            >
              <div
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: 12,
                  background: 'var(--ap-blue-soft)',
                  color: 'var(--ap-blue)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  margin: '0 auto 12px auto',
                }}
              >
                <Sparkles size={22} />
              </div>
              <div style={{ fontWeight: 800, fontSize: '0.94rem', marginBottom: 4 }}>
                Preparing Examiner Questions...
              </div>
              <p style={{ fontSize: '0.76rem', margin: 0 }}>
                Simulating {breakdown.lecturer}’s rubric traps and viva criteria.
              </p>
            </div>
          ) : isFinished ? (
            /* FINAL VIVA SCORECARD & READINESS REPORT */
            <div className="ap-fade" style={{ textAlign: 'center' }}>
              <div
                style={{
                  width: 58,
                  height: 58,
                  borderRadius: 16,
                  background: 'rgba(22, 163, 74, 0.1)',
                  color: '#16a34a',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  margin: '0 auto 12px auto',
                }}
              >
                <Award size={30} />
              </div>

              <h3
                style={{
                  margin: '0 0 6px 0',
                  fontWeight: 800,
                  fontSize: '1.12rem',
                }}
              >
                Viva Defense Simulation Complete
              </h3>

              <div
                style={{
                  fontSize: '0.78rem',
                  color: 'var(--text-secondary)',
                  marginBottom: 16,
                }}
              >
                Simulated examination with {breakdown.lecturer} ({breakdown.moduleCode})
              </div>

              {/* Score Box */}
              <div
                style={{
                  background: 'var(--bg-subtle)',
                  borderRadius: 14,
                  padding: '16px',
                  marginBottom: 16,
                  border: '1px solid var(--border-color)',
                }}
              >
                <div
                  style={{
                    fontSize: '2rem',
                    fontWeight: 900,
                    color: tierBadgeColor,
                    marginBottom: 4,
                  }}
                >
                  {averageScore}%
                </div>
                <div
                  style={{
                    display: 'inline-block',
                    fontSize: '0.76rem',
                    fontWeight: 800,
                    color: tierBadgeColor,
                    background: '#ffffff',
                    border: `1px solid ${tierBadgeColor}`,
                    padding: '3px 12px',
                    borderRadius: 999,
                    marginBottom: 10,
                  }}
                >
                  {overallTier}
                </div>
                <div
                  style={{
                    fontSize: '0.76rem',
                    color: 'var(--text-secondary)',
                    lineHeight: 1.45,
                    maxWidth: 420,
                    margin: '0 auto',
                  }}
                >
                  {averageScore >= 75
                    ? 'Excellent technical defense! You demonstrated strong edge-case validation and code rationale.'
                    : averageScore >= 60
                    ? 'Good working knowledge. Review your boundary test logs and exception handlers before the live session.'
                    : 'Be sure to practice explaining your code line by line to convince the lecturer.'}
                </div>
              </div>

              {/* APU Oral Viva Advice */}
              <div
                style={{
                  textAlign: 'left',
                  background: 'rgba(0, 102, 235, 0.05)',
                  border: '1px solid rgba(0, 102, 235, 0.2)',
                  borderRadius: 12,
                  padding: '12px 14px',
                  marginBottom: 18,
                  fontSize: '0.76rem',
                  lineHeight: 1.5,
                }}
              >
                <div
                  style={{
                    fontWeight: 800,
                    color: 'var(--ap-blue)',
                    marginBottom: 6,
                  }}
                >
                  Key Tips for Your Live APU Viva:
                </div>
                <ul style={{ margin: 0, paddingLeft: 16, color: 'var(--text-primary)' }}>
                  <li style={{ marginBottom: 4 }}>
                    Point directly to your code lines or ERD/flowchart rather than speaking abstractly.
                  </li>
                  <li style={{ marginBottom: 4 }}>
                    Bring your test log with console screenshots for Erroneous test cases.
                  </li>
                  <li>
                    When asked about validation, explain why defensive programming protects user data.
                  </li>
                </ul>
              </div>

              {/* Action Buttons */}
              <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
                <button
                  type="button"
                  className="ap-btn-outline"
                  onClick={handleRestart}
                  style={{ padding: '9px 16px', fontSize: '0.82rem' }}
                >
                  <RotateCcw size={15} />
                  <span>Practice Again</span>
                </button>
                <button
                  type="button"
                  className="ap-btn-blue"
                  onClick={onClose}
                  style={{ padding: '9px 20px', fontSize: '0.82rem' }}
                >
                  <Check size={15} />
                  <span>Finish & Return</span>
                </button>
              </div>
            </div>
          ) : currentQ ? (
            /* ACTIVE QUESTION VIEW */
            <div>
              {/* Simulated Examiner Card */}
              <div
                style={{
                  background: 'var(--bg-subtle)',
                  borderRadius: 12,
                  padding: '10px 14px',
                  marginBottom: 14,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  border: '1px solid var(--border-color)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <div
                    style={{
                      width: 32,
                      height: 32,
                      borderRadius: 8,
                      background: 'var(--ap-blue-soft)',
                      color: 'var(--ap-blue)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <UserCheck size={17} />
                  </div>
                  <div>
                    <div
                      style={{
                        fontSize: '0.78rem',
                        fontWeight: 800,
                        color: 'var(--text-primary)',
                      }}
                    >
                      {currentQ.lecturerPersona}
                    </div>
                    <div
                      style={{
                        fontSize: '0.69rem',
                        color: 'var(--text-muted)',
                      }}
                    >
                      Examiner • {breakdown.room || 'APU Academic Lab'}
                    </div>
                  </div>
                </div>

                {/* Progress pill */}
                <div
                  style={{
                    fontSize: '0.72rem',
                    fontWeight: 800,
                    color: 'var(--ap-blue)',
                    background: '#ffffff',
                    border: '1px solid rgba(0, 102, 235, 0.25)',
                    padding: '2px 8px',
                    borderRadius: 6,
                  }}
                >
                  Question {currentQ.questionNumber} of {totalQuestions}
                </div>
              </div>

              {/* Examiner Question Speech Bubble */}
              <div
                style={{
                  background: 'var(--ap-blue-soft)',
                  border: '1.5px solid var(--ap-blue)',
                  borderRadius: 14,
                  padding: '14px 16px',
                  marginBottom: 14,
                  position: 'relative',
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
                  <span
                    style={{
                      fontSize: '0.72rem',
                      fontWeight: 800,
                      color: 'var(--ap-blue)',
                      textTransform: 'uppercase',
                      letterSpacing: '0.03em',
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
                      padding: '3px 8px',
                      borderRadius: 6,
                      fontSize: '0.7rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                    }}
                    title="Listen to question"
                  >
                    {isPlayingAudio ? (
                      <>
                        <VolumeX size={12} />
                        <span>Stop Voice</span>
                      </>
                    ) : (
                      <>
                        <Volume2 size={12} />
                        <span>Listen</span>
                      </>
                    )}
                  </button>
                </div>

                <div
                  style={{
                    fontSize: '0.88rem',
                    fontWeight: 700,
                    lineHeight: 1.5,
                    color: 'var(--text-primary)',
                  }}
                >
                  &ldquo;{currentQ.question}&rdquo;
                </div>
              </div>

              {/* Examiner Trap Warning (Collapsible) */}
              <div style={{ marginBottom: 14 }}>
                <button
                  type="button"
                  onClick={() => setShowTrapHint((v) => !v)}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#ca8a04',
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    padding: 0,
                  }}
                >
                  <AlertTriangle size={13} />
                  <span>
                    {showTrapHint ? 'Hide Examiner Trap' : 'Reveal Examiner Trap Warning'}
                  </span>
                </button>

                {showTrapHint && (
                  <div
                    className="ap-fade"
                    style={{
                      marginTop: 6,
                      padding: '8px 12px',
                      borderRadius: 8,
                      background: 'rgba(234, 179, 8, 0.08)',
                      border: '1px solid rgba(234, 179, 8, 0.3)',
                      fontSize: '0.73rem',
                      color: 'var(--text-primary)',
                      lineHeight: 1.45,
                    }}
                  >
                    <strong>Watch out:</strong> {currentQ.trapWarning}
                  </div>
                )}
              </div>

              {/* Student Response Area */}
              {!evaluation ? (
                <div>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      marginBottom: 6,
                    }}
                  >
                    <label
                      style={{
                        fontSize: '0.74rem',
                        fontWeight: 800,
                        color: 'var(--text-secondary)',
                      }}
                    >
                      Your Spoken Defense Answer:
                    </label>

                    <button
                      type="button"
                      onClick={toggleSpeechRecognition}
                      style={{
                        background: isListening ? '#dc2626' : 'var(--bg-subtle)',
                        color: isListening ? '#ffffff' : 'var(--text-primary)',
                        border: '1px solid var(--border-color)',
                        padding: '3px 9px',
                        borderRadius: 6,
                        fontSize: '0.7rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                      }}
                    >
                      {isListening ? (
                        <>
                          <MicOff size={12} />
                          <span>Listening... Tap to stop</span>
                        </>
                      ) : (
                        <>
                          <Mic size={12} color="var(--ap-blue)" />
                          <span>Dictate by Voice</span>
                        </>
                      )}
                    </button>
                  </div>

                  <textarea
                    rows={4}
                    value={studentAnswer}
                    onChange={(e) => setStudentAnswer(e.target.value)}
                    placeholder="Explain your approach, error validation logic, and how your code satisfies the Distinction criteria..."
                    style={{
                      width: '100%',
                      padding: '10px 12px',
                      borderRadius: 10,
                      border: '1px solid var(--border-color)',
                      background: 'var(--bg-subtle)',
                      fontSize: '0.8rem',
                      color: 'var(--text-primary)',
                      lineHeight: 1.45,
                      marginBottom: 12,
                      resize: 'vertical',
                      boxSizing: 'border-box',
                    }}
                  />

                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                    <button
                      type="button"
                      className="ap-btn-blue"
                      onClick={handleSubmitAnswer}
                      disabled={isEvaluating || !studentAnswer.trim()}
                      style={{ padding: '9px 18px', fontSize: '0.82rem' }}
                    >
                      <Sparkles size={14} />
                      <span>{isEvaluating ? 'Evaluating Answer...' : 'Submit Answer'}</span>
                    </button>
                  </div>
                </div>
              ) : (
                /* EVALUATION RESULTS CARD */
                <div
                  className="ap-fade"
                  style={{
                    background: 'var(--bg-subtle)',
                    borderRadius: 12,
                    border: '1px solid var(--border-color)',
                    padding: '14px',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      marginBottom: 10,
                    }}
                  >
                    <span
                      style={{
                        fontSize: '0.78rem',
                        fontWeight: 800,
                        color:
                          evaluation.scorePercent >= 75
                            ? '#16a34a'
                            : evaluation.scorePercent >= 60
                            ? 'var(--ap-blue)'
                            : '#dc2626',
                        background: '#ffffff',
                        border: '1px solid var(--border-color)',
                        padding: '3px 10px',
                        borderRadius: 999,
                      }}
                    >
                      {evaluation.gradeTier} ({evaluation.scorePercent}%)
                    </span>

                    <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                      Examiner Assessment
                    </span>
                  </div>

                  {/* Lecturer Reaction Quote */}
                  <div
                    style={{
                      background: '#ffffff',
                      borderLeft: '3px solid var(--ap-blue)',
                      padding: '8px 12px',
                      borderRadius: 8,
                      fontSize: '0.77rem',
                      lineHeight: 1.45,
                      fontStyle: 'italic',
                      marginBottom: 10,
                    }}
                  >
                    {evaluation.lecturerReaction}
                  </div>

                  {/* Strengths */}
                  {evaluation.keyStrengths.length > 0 && (
                    <div style={{ marginBottom: 8 }}>
                      <div
                        style={{
                          fontSize: '0.72rem',
                          fontWeight: 800,
                          color: '#16a34a',
                          marginBottom: 3,
                        }}
                      >
                        Strong Points:
                      </div>
                      <ul
                        style={{
                          margin: 0,
                          paddingLeft: 16,
                          fontSize: '0.74rem',
                          color: 'var(--text-secondary)',
                          lineHeight: 1.4,
                        }}
                      >
                        {evaluation.keyStrengths.map((str, i) => (
                          <li key={i}>{str}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Missed Points */}
                  {evaluation.missedPoints.length > 0 && (
                    <div style={{ marginBottom: 10 }}>
                      <div
                        style={{
                          fontSize: '0.72rem',
                          fontWeight: 800,
                          color: '#dc2626',
                          marginBottom: 3,
                        }}
                      >
                        Points to Clarify:
                      </div>
                      <ul
                        style={{
                          margin: 0,
                          paddingLeft: 16,
                          fontSize: '0.74rem',
                          color: 'var(--text-secondary)',
                          lineHeight: 1.4,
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
                      borderRadius: 8,
                      padding: '10px 12px',
                      marginBottom: 14,
                      fontSize: '0.75rem',
                      lineHeight: 1.45,
                    }}
                  >
                    <div
                      style={{
                        fontWeight: 800,
                        color: 'var(--ap-blue)',
                        marginBottom: 3,
                      }}
                    >
                      Model Distinction Response:
                    </div>
                    <div style={{ color: 'var(--text-primary)' }}>
                      {evaluation.recommendedAnswer}
                    </div>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <button
                      type="button"
                      className="ap-btn-blue"
                      onClick={handleNextQuestion}
                      style={{ padding: '8px 18px', fontSize: '0.8rem' }}
                    >
                      <span>
                        {currentIndex + 1 < totalQuestions
                          ? 'Next Question'
                          : 'View Final Scorecard'}
                      </span>
                      <ChevronRight size={14} />
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
};
