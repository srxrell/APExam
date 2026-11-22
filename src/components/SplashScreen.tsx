import React, { useEffect, useState } from 'react';

interface SplashScreenProps {
  onFinish?: () => void;
  minDuration?: number;
}

export const SplashScreen: React.FC<SplashScreenProps> = ({
  onFinish,
  minDuration = 1200,
}) => {
  const [fading, setFading] = useState<boolean>(false);
  const [visible, setVisible] = useState<boolean>(true);
  const [progress, setProgress] = useState<number>(10);

  useEffect(() => {
    // Progress bar animation
    const progressInterval = setInterval(() => {
      setProgress((p) => {
        if (p >= 95) {
          clearInterval(progressInterval);
          return 95;
        }
        return p + Math.floor(Math.random() * 20) + 12;
      });
    }, 120);

    // Fade out timer
    const fadeTimer = setTimeout(() => {
      setProgress(100);
      setFading(true);
    }, minDuration);

    // Total removal timer
    const hideTimer = setTimeout(() => {
      setVisible(false);
      if (onFinish) {
        onFinish();
      }
    }, minDuration + 360);

    return () => {
      clearInterval(progressInterval);
      clearTimeout(fadeTimer);
      clearTimeout(hideTimer);
    };
  }, [minDuration, onFinish]);

  if (!visible) return null;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 99999,
        background: 'linear-gradient(180deg, #091322 0%, #030712 100%)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: 'calc(env(safe-area-inset-top, 24px) + 32px) 24px calc(env(safe-area-inset-bottom, 24px) + 24px)',
        color: '#ffffff',
        fontFamily: 'var(--font-sans)',
        opacity: fading ? 0 : 1,
        transform: fading ? 'scale(1.03)' : 'scale(1)',
        transition: 'opacity 0.36s cubic-bezier(0.16, 1, 0.3, 1), transform 0.36s cubic-bezier(0.16, 1, 0.3, 1)',
        pointerEvents: fading ? 'none' : 'auto',
      }}
    >
      {/* Top Subtle Pill */}
      <div
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
          padding: '6px 14px',
          borderRadius: 20,
          background: 'rgba(255, 255, 255, 0.06)',
          border: '1px solid rgba(255, 255, 255, 0.12)',
          fontSize: '0.72rem',
          fontWeight: 700,
          letterSpacing: '0.06em',
          textTransform: 'uppercase',
          color: '#93c5fd',
        }}
      >
        <span
          style={{
            width: 6,
            height: 6,
            borderRadius: '50%',
            background: '#38bdf8',
            boxShadow: '0 0 8px #38bdf8',
          }}
        />
        <span>APU Academic Distinction Engine</span>
      </div>

      {/* Center Branding / Emblem */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          textAlign: 'center',
          maxWidth: 320,
        }}
      >
        {/* Glow Ring Behind Emblem */}
        <div
          style={{
            position: 'relative',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            marginBottom: 24,
          }}
        >
          <div
            style={{
              position: 'absolute',
              width: 104,
              height: 104,
              borderRadius: '50%',
              background: 'radial-gradient(circle, rgba(0, 102, 235, 0.45) 0%, rgba(0, 102, 235, 0) 70%)',
              filter: 'blur(12px)',
            }}
          />

          {/* APU Atom Crest */}
          <div
            style={{
              position: 'relative',
              width: 72,
              height: 72,
              borderRadius: 20,
              background: 'linear-gradient(135deg, #0066EB 0%, #004bbb 100%)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 8px 24px rgba(0, 102, 235, 0.45), inset 0 1px 1px rgba(255, 255, 255, 0.35)',
              border: '1px solid rgba(255, 255, 255, 0.18)',
            }}
          >
            <svg width="44" height="44" viewBox="0 0 64 64" fill="none">
              <ellipse
                cx="32"
                cy="32"
                rx="21"
                ry="8.5"
                stroke="#FFFFFF"
                strokeWidth="3.2"
              />
              <ellipse
                cx="32"
                cy="32"
                rx="21"
                ry="8.5"
                transform="rotate(60 32 32)"
                stroke="#FFFFFF"
                strokeWidth="3.2"
              />
              <ellipse
                cx="32"
                cy="32"
                rx="21"
                ry="8.5"
                transform="rotate(-60 32 32)"
                stroke="#FFFFFF"
                strokeWidth="3.2"
              />
              <circle cx="32" cy="32" r="4.8" fill="#FFFFFF" />
            </svg>
          </div>
        </div>

        {/* Title */}
        <h1
          style={{
            margin: '0 0 6px 0',
            fontSize: '1.9rem',
            fontWeight: 900,
            letterSpacing: '-0.03em',
            color: '#ffffff',
            lineHeight: 1.1,
          }}
        >
          APExam
        </h1>

        <p
          style={{
            margin: '0 0 16px 0',
            fontSize: '0.84rem',
            fontWeight: 600,
            color: '#94a3b8',
            letterSpacing: '0.01em',
          }}
        >
          APU Assignment & Exam Copilot
        </p>

        {/* Minimal Progress Line */}
        <div
          style={{
            width: 140,
            height: 3,
            background: 'rgba(255, 255, 255, 0.1)',
            borderRadius: 3,
            overflow: 'hidden',
            position: 'relative',
          }}
        >
          <div
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              bottom: 0,
              width: `${Math.min(progress, 100)}%`,
              background: 'linear-gradient(90deg, #38bdf8 0%, #0066EB 100%)',
              borderRadius: 3,
              transition: 'width 0.18s ease-out',
            }}
          />
        </div>
      </div>

      {/* Bottom Footnote */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 4,
          textAlign: 'center',
        }}
      >
        <div
          style={{
            fontSize: '0.72rem',
            fontWeight: 700,
            color: '#64748b',
            letterSpacing: '0.04em',
            textTransform: 'uppercase',
          }}
        >
          Asia Pacific University of Technology & Innovation
        </div>
        <div
          style={{
            fontSize: '0.66rem',
            color: '#475569',
            letterSpacing: '0.02em',
          }}
        >
          Verified Marking Rubrics • Real-Time Team Rooms
        </div>
      </div>
    </div>
  );
};
