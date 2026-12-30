import React, { useEffect, useState } from 'react';
import { Download, Share, Smartphone, X } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface PwaInstallButtonProps {
  variant?: 'header' | 'mobile-menu';
  onDone?: () => void;
}

export const PwaInstallButton: React.FC<PwaInstallButtonProps> = ({
  variant = 'header',
  onDone,
}) => {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [showIosGuide, setShowIosGuide] = useState(false);

  useEffect(() => {
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(standalone);

    const ua = window.navigator.userAgent || '';
    setIsIOS(/iPhone|iPad|iPod/i.test(ua));

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const handleInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleInstalled);
    };
  }, []);

  if (isInstalled) return null;
  if (!deferredPrompt && !isIOS) return null;

  const handleInstallClick = async () => {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === 'accepted') {
        setIsInstalled(true);
        setDeferredPrompt(null);
      }
      onDone?.();
      return;
    }
    if (isIOS) {
      setShowIosGuide(true);
    }
  };

  return (
    <>
      {variant === 'mobile-menu' ? (
        <button
          type="button"
          onClick={() => void handleInstallClick()}
          className="w-full flex items-center gap-2.5 px-3 py-2.5 text-sm font-semibold text-emerald-900 bg-emerald-50 rounded-lg hover:bg-emerald-100"
        >
          <Smartphone className="w-4 h-4 text-emerald-700" aria-hidden="true" />
          Cài ra màn hình chính (PWA)
        </button>
      ) : (
        <button
          type="button"
          onClick={() => void handleInstallClick()}
          title="Cài đặt CHAMTN PRO ra màn hình chính"
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Cài App</span>
        </button>
      )}

      {showIosGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ios-pwa-title"
        >
          <div className="bg-white border border-slate-200 rounded-xl shadow-xl w-full max-w-sm p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <h3 id="ios-pwa-title" className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-blue-700" aria-hidden="true" />
                Cài CHAMTN PRO lên iPhone / iPad
              </h3>
              <button
                type="button"
                onClick={() => setShowIosGuide(false)}
                aria-label="Đóng hướng dẫn cài đặt iOS"
                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <ol className="list-decimal pl-5 space-y-2 text-xs sm:text-sm text-slate-700 leading-relaxed">
              <li>
                Mở trang này bằng trình duyệt <strong>Safari</strong>.
              </li>
              <li className="flex items-start gap-1.5">
                <span>
                  Bấm biểu tượng <strong>Chia sẻ</strong>{' '}
                  <Share className="inline w-3.5 h-3.5 text-blue-700 align-text-bottom" aria-hidden="true" />{' '}
                  ở thanh dưới cùng Safari.
                </span>
              </li>
              <li>
                Cuộn xuống chọn <strong>Thêm vào MH chính (Add to Home Screen)</strong> → bấm{' '}
                <strong>Thêm</strong>.
              </li>
            </ol>
            <button
              type="button"
              onClick={() => {
                setShowIosGuide(false);
                onDone?.();
              }}
              className="w-full py-2 text-sm font-bold text-white bg-blue-700 rounded-lg hover:bg-blue-800"
            >
              Đã hiểu
            </button>
          </div>
        </div>
      )}
    </>
  );
};
