import React, { useEffect, useState } from 'react';
import { X, PlusSquare, ChevronDown } from 'lucide-react';

const STORAGE_KEY_DISMISSED = 'apexam_ios_install_prompt_dismissed_v1';

export const IosInstallPrompt: React.FC = () => {
  const [showPrompt, setShowPrompt] = useState<boolean>(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    // 1. Check if user already dismissed
    if (localStorage.getItem(STORAGE_KEY_DISMISSED)) return;

    // 2. Check if device is iOS (iPhone / iPad / iPod)
    const ua = window.navigator.userAgent.toLowerCase();
    const isIos =
      /iphone|ipad|ipod/.test(ua) ||
      (window.navigator.platform === 'MacIntel' &&
        window.navigator.maxTouchPoints > 1);

    if (!isIos) return;

    // 3. Check if already running in standalone PWA mode
    const isStandalone =
      (window.navigator as any).standalone === true ||
      window.matchMedia('(display-mode: standalone)').matches;

    if (isStandalone) return;

    // Delay 1.5 seconds after load so it doesn't abruptly pop up
    const timer = setTimeout(() => {
      setShowPrompt(true);
    }, 1500);

    return () => clearTimeout(timer);
  }, []);

  const handleDismiss = () => {
    setShowPrompt(false);
    try {
      localStorage.setItem(STORAGE_KEY_DISMISSED, 'true');
    } catch {}
  };

  if (!showPrompt) return null;

  return (
    <div
      style={{
        position: 'fixed',
        bottom: 20,
        left: '50%',
        transform: 'translateX(-50%)',
        width: 'calc(100% - 28px)',
        maxWidth: 420,
        zIndex: 99999,
        background: 'rgba(255, 255, 255, 0.96)',
        backdropFilter: 'blur(20px)',
        WebkitBackdropFilter: 'blur(20px)',
        borderRadius: 18,
        padding: '16px 18px',
        boxShadow:
          '0 12px 36px rgba(0, 0, 0, 0.22), 0 0 0 1px rgba(0, 102, 235, 0.15)',
        border: '1px solid rgba(0, 102, 235, 0.25)',
        animation: 'apSlideUp 0.35s cubic-bezier(0.16, 1, 0.3, 1)',
      }}
    >
      {/* Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 10,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div
            style={{
              width: 28,
              height: 28,
              borderRadius: 7,
              background: 'var(--ap-blue)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#ffffff',
              fontWeight: 800,
              fontSize: '0.8rem',
            }}
          >
            AP
          </div>
          <div>
            <div
              style={{
                fontSize: '0.86rem',
                fontWeight: 800,
                color: '#0f172a',
                lineHeight: 1.2,
              }}
            >
              Install APExam on iPhone
            </div>
            <div style={{ fontSize: '0.68rem', color: '#64748b' }}>
              Full-screen app with 0 MB storage
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={handleDismiss}
          style={{
            border: 'none',
            background: 'rgba(0, 0, 0, 0.06)',
            borderRadius: '50%',
            width: 26,
            height: 26,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            color: '#64748b',
          }}
          aria-label="Dismiss banner"
        >
          <X size={15} />
        </button>
      </div>

      {/* Instructions list */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
          fontSize: '0.78rem',
          color: '#334155',
          background: 'rgba(0, 102, 235, 0.04)',
          padding: '10px 12px',
          borderRadius: 12,
          border: '1px solid rgba(0, 102, 235, 0.08)',
          marginBottom: 12,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
          <div
            style={{
              width: 24,
              height: 24,
              borderRadius: 6,
              background: 'rgba(0, 102, 235, 0.1)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            {/* iOS Safari Share Icon */}
            <svg
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="#0066EB"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" />
              <polyline points="16 6 12 2 8 6" />
              <line x1="12" y1="2" x2="12" y2="15" />
            </svg>
          </div>
          <span>
            1. Tap the <strong>Share</strong> button in Safari toolbar below
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
          <div
            style={{
              width: 24,
              height: 24,
              borderRadius: 6,
              background: 'rgba(0, 102, 235, 0.1)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <PlusSquare size={15} color="#0066EB" />
          </div>
          <span>
            2. Scroll down and tap <strong>Add to Home Screen</strong>
          </span>
        </div>
      </div>

      {/* Pointer to Safari bottom bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 4,
          fontSize: '0.72rem',
          fontWeight: 700,
          color: 'var(--ap-blue)',
        }}
      >
        <span>Safari Share is at the bottom</span>
        <ChevronDown size={14} />
      </div>
    </div>
  );
};
