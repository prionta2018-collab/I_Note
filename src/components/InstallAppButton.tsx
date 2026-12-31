import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, PlusSquare, Share, X } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function checkIsInstalled(): boolean {
  if (typeof window === 'undefined') return true;
  if (window.matchMedia('(display-mode: standalone)').matches) return true;
  if ((navigator as { standalone?: boolean }).standalone === true) return true;
  return false;
}

function isIosLike(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export const InstallAppButton: React.FC = () => {
  const [installed, setInstalled] = useState<boolean>(() => checkIsInstalled());
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia('(display-mode: standalone)');
    const syncInstalled = () => setInstalled(checkIsInstalled());
    syncInstalled();
    mq.addEventListener('change', syncInstalled);

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setDeferredPrompt(null);
      setInstalled(true);
      setGuideOpen(false);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      mq.removeEventListener('change', syncInstalled);
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  if (installed) return null;

  const handleClick = async () => {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setInstalled(true);
      }
      setDeferredPrompt(null);
      return;
    }
    setGuideOpen(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        className="shrink-0 whitespace-nowrap flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm transition"
        title="Install I_Note on this device for full-screen offline use"
      >
        <Download className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">Install App</span>
      </button>

      {guideOpen &&
        createPortal(
          <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-fade-in-up">
            <div className="w-full max-w-sm bg-paper-50 dark:bg-studio-surface rounded-3xl border border-black/10 dark:border-white/10 shadow-popover overflow-hidden">
              <div className="px-5 py-4 flex items-center justify-between border-b border-black/8 dark:border-white/8">
                <h3 className="text-base font-bold">Install I_Note</h3>
                <button
                  type="button"
                  onClick={() => setGuideOpen(false)}
                  className="p-1.5 rounded-full hover:bg-black/5 dark:hover:bg-white/10"
                  aria-label="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-5 space-y-4 text-xs text-ink-muted dark:text-slate-300">
                {isIosLike() ? (
                  <>
                    <p className="leading-relaxed">
                      Add <strong>I_Note</strong> to your Home Screen so it launches full-screen like a native iPad app and works offline:
                    </p>
                    <ol className="space-y-3 text-[13px] text-ink dark:text-slate-100">
                      <li className="flex items-center gap-3 p-2.5 rounded-xl bg-white dark:bg-studio-elevated border border-black/8 dark:border-white/8">
                        <span className="w-7 h-7 rounded-lg bg-studio-accent/15 text-studio-accent flex items-center justify-center shrink-0">
                          <Share className="w-4 h-4" />
                        </span>
                        <span>Tap the <strong>Share</strong> icon in Safari&apos;s toolbar.</span>
                      </li>
                      <li className="flex items-center gap-3 p-2.5 rounded-xl bg-white dark:bg-studio-elevated border border-black/8 dark:border-white/8">
                        <span className="w-7 h-7 rounded-lg bg-studio-accent/15 text-studio-accent flex items-center justify-center shrink-0">
                          <PlusSquare className="w-4 h-4" />
                        </span>
                        <span>Scroll down and tap <strong>Add to Home Screen</strong>.</span>
                      </li>
                      <li className="flex items-center gap-3 p-2.5 rounded-xl bg-white dark:bg-studio-elevated border border-black/8 dark:border-white/8">
                        <span className="w-7 h-7 rounded-lg bg-emerald-500/15 text-emerald-600 font-bold flex items-center justify-center shrink-0">
                          3
                        </span>
                        <span>Tap <strong>Add</strong> in the top-right corner.</span>
                      </li>
                    </ol>
                  </>
                ) : (
                  <p className="leading-relaxed">
                    To install <strong>I_Note</strong> on this device, open your browser menu and select <strong>Install I_Note</strong> or <strong>Add to Home Screen</strong>.
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => setGuideOpen(false)}
                  className="w-full py-2.5 rounded-xl bg-studio-accent text-white font-semibold"
                >
                  Got it
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
