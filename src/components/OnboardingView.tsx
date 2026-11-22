import React, { useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  FileText,
  FolderArchive,
  Mic,
  Share2,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { StorageService } from '../services/StorageService';
import slide1Img from '../assets/onboarding/slide-1.png';
import slide2Img from '../assets/onboarding/slide-2.png';
import slide3Img from '../assets/onboarding/slide-3.png';

interface OnboardingViewProps {
  onComplete: () => void;
  slides?: OnboardingSlide[];
}

export interface OnboardingSlide {
  id: string;
  tag: string;
  title: string;
  subtitle: string;
  illustration?: string;
  fallbackChips: {
    label: string;
    tone: 'blue' | 'emerald' | 'amber';
  }[];
}

const DEFAULT_SLIDES: OnboardingSlide[] = [
  {
    id: 'deconstruction',
    tag: '01 / DECONSTRUCTION',
    title: 'Turn long PDFs into distinction checklists',
    subtitle:
      'Break down APU briefs into clear Pass, Credit, and Distinction steps with penalty traps flagged automatically.',
    illustration: slide1Img,
    fallbackChips: [
      { label: 'Pass', tone: 'emerald' },
      { label: 'Credit', tone: 'blue' },
      { label: 'Distinction', tone: 'amber' },
    ],
  },
  {
    id: 'collaboration',
    tag: '02 / TEAM ROOMS',
    title: 'Collaborate live with 6-digit Team Rooms',
    subtitle:
      'Split tasks by room code, track teammate progress bars in real time, and sync across devices with no signup.',
    illustration: slide2Img,
    fallbackChips: [
      { label: 'APU-7429', tone: 'blue' },
      { label: 'Task Sync', tone: 'emerald' },
      { label: 'Live Progress', tone: 'amber' },
    ],
  },
  {
    id: 'delivery',
    tag: '03 / VIVA & DELIVERY',
    title: 'Nail your Viva and submit error-free',
    subtitle:
      'Rehearse voice Viva prompts, check Moodle ZIP naming before upload, and export summaries to WhatsApp.',
    illustration: slide3Img,
    fallbackChips: [
      { label: 'Voice Viva', tone: 'blue' },
      { label: 'ZIP Guard', tone: 'emerald' },
      { label: 'WhatsApp', tone: 'emerald' },
    ],
  },
];

const chipToneStyles: Record<
  'blue' | 'emerald' | 'amber',
  { bg: string; border: string; text: string }
> = {
  blue: {
    bg: 'rgba(0, 102, 235, 0.1)',
    border: 'rgba(0, 102, 235, 0.28)',
    text: 'var(--ap-blue)',
  },
  emerald: {
    bg: 'rgba(16, 185, 129, 0.12)',
    border: 'rgba(16, 185, 129, 0.32)',
    text: '#059669',
  },
  amber: {
    bg: 'rgba(245, 158, 11, 0.12)',
    border: 'rgba(245, 158, 11, 0.32)',
    text: '#d97706',
  },
};

export const OnboardingView: React.FC<OnboardingViewProps> = ({
  onComplete,
  slides = DEFAULT_SLIDES,
}) => {
  const [currentStep, setCurrentStep] = useState<number>(0);
  const [touchStartX, setTouchStartX] = useState<number | null>(null);
  const [failedSlides, setFailedSlides] = useState<Record<number, boolean>>({});

  const safeSlides = slides.length > 0 ? slides : DEFAULT_SLIDES;
  const isLastSlide = currentStep === safeSlides.length - 1;
  const slide = safeSlides[currentStep] || safeSlides[0];

  const handleFinish = () => {
    StorageService.setCompletedOnboarding(true);
    onComplete();
  };

  const handleNext = () => {
    if (currentStep < safeSlides.length - 1) {
      setCurrentStep((s) => s + 1);
    } else {
      handleFinish();
    }
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    setTouchStartX(e.touches[0].clientX);
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX === null) return;
    const deltaX = e.changedTouches[0].clientX - touchStartX;
    if (deltaX < -50 && currentStep < safeSlides.length - 1) {
      setCurrentStep((s) => s + 1);
    } else if (deltaX > 50 && currentStep > 0) {
      setCurrentStep((s) => s - 1);
    }
    setTouchStartX(null);
  };

  const showImage =
    Boolean(slide.illustration) && !failedSlides[currentStep];

  const renderFallbackArtwork = (idx: number) => {
    const icon =
      idx === 0 ? (
        <FileText size={32} color="var(--ap-blue)" strokeWidth={2} />
      ) : idx === 1 ? (
        <Users size={32} color="var(--ap-blue)" strokeWidth={2} />
      ) : (
        <ShieldCheck size={32} color="var(--ap-blue)" strokeWidth={2} />
      );

    return (
      <div
        data-testid="onboarding-fallback-art"
        style={{
          width: '100%',
          maxWidth: 280,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 14,
          padding: 16,
        }}
      >
        <div
          style={{
            width: 72,
            height: 72,
            borderRadius: 20,
            background: 'var(--bg-surface)',
            border: '1px solid var(--ap-blue-border)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: '0 10px 24px rgba(0, 102, 235, 0.14)',
          }}
        >
          {icon}
        </div>

        <div
          style={{
            width: '100%',
            background: 'var(--bg-surface)',
            borderRadius: 14,
            border: '1px solid var(--ap-blue-border)',
            padding: '12px 14px',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            boxShadow: '0 8px 20px rgba(0, 102, 235, 0.08)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <CheckCircle2 size={15} color="#10b981" />
            <div
              style={{
                height: 8,
                flex: 1,
                borderRadius: 4,
                background: 'var(--ap-blue)',
                opacity: 0.85,
              }}
            />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {idx === 2 ? (
              <Mic size={15} color="var(--ap-blue)" />
            ) : (
              <FolderArchive size={15} color="var(--ap-blue)" />
            )}
            <div
              style={{
                height: 8,
                width: '72%',
                borderRadius: 4,
                background: 'var(--ap-blue-border)',
              }}
            />
          </div>
          {idx === 2 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Share2 size={15} color="#10b981" />
              <div
                style={{
                  height: 8,
                  width: '56%',
                  borderRadius: 4,
                  background: 'rgba(16, 185, 129, 0.3)',
                }}
              />
            </div>
          )}
        </div>

        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'center',
            gap: 6,
          }}
        >
          {slide.fallbackChips.map((chip) => {
            const palette = chipToneStyles[chip.tone];
            return (
              <span
                key={chip.label}
                style={{
                  fontSize: '0.72rem',
                  fontWeight: 700,
                  padding: '4px 10px',
                  borderRadius: 999,
                  background: palette.bg,
                  border: `1px solid ${palette.border}`,
                  color: palette.text,
                }}
              >
                {chip.label}
              </span>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div
      data-testid="onboarding-view"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 99990,
        background: 'var(--bg-page)',
        color: 'var(--text-primary)',
        display: 'flex',
        justifyContent: 'center',
        overflow: 'hidden',
        fontFamily: 'var(--font-sans)',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 460,
          height: '100%',
          background: 'var(--bg-surface)',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          paddingTop: 'calc(env(safe-area-inset-top, 12px) + 12px)',
          paddingBottom: 'calc(env(safe-area-inset-bottom, 16px) + 22px)',
          paddingLeft: 24,
          paddingRight: 24,
          position: 'relative',
        }}
      >
        {/* Minimalist Top Bar: Only Top-Right Skip Action */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'flex-end',
            flexShrink: 0,
            minHeight: 36,
          }}
        >
          <button
            type="button"
            data-testid="onboarding-skip"
            onClick={handleFinish}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--text-muted)',
              cursor: 'pointer',
              padding: '6px 4px',
              fontSize: '0.88rem',
              fontWeight: 600,
              letterSpacing: '-0.01em',
            }}
          >
            Skip
          </button>
        </div>

        {/* Large Central Illustration Stage */}
        <div
          key={`stage-${currentStep}`}
          className="ap-fade"
          style={{
            flex: 1,
            minHeight: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '14px 0 22px 0',
          }}
        >
          <div
            style={{
              width: '100%',
              height: '100%',
              maxHeight: 372,
              minHeight: 200,
              borderRadius: 24,
              background: 'var(--ap-blue-soft)',
              border: '1px solid var(--ap-blue-border)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '20px 18px',
              position: 'relative',
              overflow: 'hidden',
            }}
          >
            {showImage ? (
              <img
                src={slide.illustration}
                alt={slide.title}
                onError={() =>
                  setFailedSlides((prev) => ({ ...prev, [currentStep]: true }))
                }
                style={{
                  width: '100%',
                  height: '100%',
                  maxWidth: 310,
                  maxHeight: 310,
                  objectFit: 'contain',
                  display: 'block',
                  userSelect: 'none',
                  WebkitUserDrag: 'none',
                } as React.CSSProperties}
              />
            ) : (
              renderFallbackArtwork(currentStep)
            )}
          </div>
        </div>

        {/* Lower Copy + Minimalist Stepper Navigation */}
        <div style={{ flexShrink: 0 }}>
          <div
            key={`copy-${currentStep}`}
            className="ap-fade"
            style={{ marginBottom: 24 }}
          >
            <h2
              style={{
                margin: '0 0 10px 0',
                fontSize: 'clamp(1.38rem, 5.4vw, 1.62rem)',
                fontWeight: 800,
                color: 'var(--text-primary)',
                letterSpacing: '-0.025em',
                lineHeight: 1.2,
                textAlign: 'left',
              }}
            >
              {slide.title}
            </h2>

            <p
              style={{
                margin: 0,
                fontSize: '0.92rem',
                color: 'var(--text-secondary)',
                lineHeight: 1.48,
                textAlign: 'left',
              }}
            >
              {slide.subtitle}
            </p>
          </div>

          {/* Stepper Dots + Primary Action Control */}
          {isLastSlide ? (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 12,
              }}
            >
              <div
                role="tablist"
                aria-label="Onboarding steps"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'flex-start',
                  gap: 6,
                }}
              >
                {safeSlides.map((s, i) => {
                  const active = currentStep === i;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      aria-label={`Go to step ${i + 1}`}
                      data-testid={`onboarding-dot-${i}`}
                      onClick={() => setCurrentStep(i)}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        padding: '6px 2px',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                      }}
                    >
                      <span
                        style={{
                          display: 'block',
                          height: 8,
                          width: active ? 28 : 8,
                          borderRadius: 999,
                          background: active
                            ? 'var(--ap-blue)'
                            : 'var(--border-color)',
                          transition: 'all 0.24s cubic-bezier(0.16, 1, 0.3, 1)',
                        }}
                      />
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                data-testid="onboarding-get-started"
                onClick={handleFinish}
                style={{
                  width: '100%',
                  height: 52,
                  borderRadius: 14,
                  border: 'none',
                  background: 'var(--ap-blue)',
                  color: '#ffffff',
                  fontSize: '0.98rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  boxShadow: '0 8px 20px rgba(0, 102, 235, 0.24)',
                  transition: 'transform 0.12s ease, background-color 0.15s ease',
                }}
              >
                Get Started
              </button>
            </div>
          ) : (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 16,
                minHeight: 52,
              }}
            >
              <div
                role="tablist"
                aria-label="Onboarding steps"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                {safeSlides.map((s, i) => {
                  const active = currentStep === i;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      aria-label={`Go to step ${i + 1}`}
                      data-testid={`onboarding-dot-${i}`}
                      onClick={() => setCurrentStep(i)}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        padding: '10px 2px',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                      }}
                    >
                      <span
                        style={{
                          display: 'block',
                          height: 8,
                          width: active ? 28 : 8,
                          borderRadius: 999,
                          background: active
                            ? 'var(--ap-blue)'
                            : 'var(--border-color)',
                          transition: 'all 0.24s cubic-bezier(0.16, 1, 0.3, 1)',
                        }}
                      />
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                data-testid="onboarding-next"
                aria-label="Next step"
                onClick={handleNext}
                style={{
                  width: 52,
                  height: 52,
                  borderRadius: 14,
                  border: 'none',
                  background: 'var(--ap-blue)',
                  color: '#ffffff',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                  boxShadow: '0 8px 20px rgba(0, 102, 235, 0.24)',
                  transition: 'transform 0.12s ease, background-color 0.15s ease',
                }}
              >
                <ArrowRight size={22} strokeWidth={2.2} />
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
