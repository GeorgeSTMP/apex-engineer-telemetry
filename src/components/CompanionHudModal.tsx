import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, Smartphone, X } from 'lucide-react';
import { buildCompanionHudUrl } from '../engine/coachingExperience';

interface CompanionHudModalProps {
  isOpen: boolean;
  onClose: () => void;
  trackId: string;
  carId: string;
  trackName: string;
  carName: string;
}

export function CompanionHudModal({
  isOpen,
  onClose,
  trackId,
  carId,
  trackName,
  carName,
}: CompanionHudModalProps) {
  const [svgMarkup, setSvgMarkup] = useState<string>('');
  const [copied, setCopied] = useState(false);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
  const companionUrl = buildCompanionHudUrl(origin, trackId, carId);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    QRCode.toString(companionUrl, {
      type: 'svg',
      margin: 1,
      width: 196,
      color: {
        dark: '#0F172A',
        light: '#F8FAFC',
      },
    })
      .then((svg) => {
        if (active) setSvgMarkup(svg);
      })
      .catch(() => {
        if (active) setSvgMarkup('');
      });

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      active = false;
      window.removeEventListener('keydown', onKey);
    };
  }, [isOpen, companionUrl, onClose]);

  if (!isOpen) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(companionUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Open Drive HUD on phone or tablet"
      data-testid="companion-hud-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-xl border border-white/[0.09] bg-[#0F131C] p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="inline-flex items-center gap-2 font-display text-lg font-semibold text-slate-100">
              <Smartphone className="h-4 w-4 text-cyan-400" aria-hidden="true" />
              <span>Phone / Tablet Dash</span>
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Scan to open a clean <strong className="text-slate-200">Drive HUD</strong> beside your steering wheel ({trackName} · {carName}).
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close companion HUD modal"
            data-testid="close-companion-hud-btn"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/[0.06] hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-5 flex flex-col items-center gap-4">
          <div
            className="flex h-[212px] w-[212px] items-center justify-center rounded-xl bg-slate-50 p-2"
            data-testid="companion-hud-qr"
            dangerouslySetInnerHTML={{ __html: svgMarkup }}
          />

          <div className="flex w-full items-center gap-2">
            <input
              type="text"
              readOnly
              value={companionUrl}
              aria-label="Companion Drive HUD URL"
              className="h-9 min-w-0 flex-1 rounded-lg border border-white/[0.1] bg-[#0B0F18] px-3 font-mono text-[11px] text-slate-200"
            />
            <button
              type="button"
              onClick={handleCopy}
              data-testid="copy-companion-url-btn"
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-cyan-400 px-3 text-xs font-semibold text-slate-950 hover:bg-cyan-300 cursor-pointer whitespace-nowrap"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
          </div>

          <p className="text-center text-[11px] leading-relaxed text-slate-400">
            Keep your phone or tablet on the same Wi-Fi network as your PC when running locally.
            Tip: Add it to your home screen for fullscreen dash mode.
          </p>
        </div>
      </div>
    </div>
  );
}
