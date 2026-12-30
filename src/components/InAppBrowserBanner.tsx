import React, { useMemo, useState } from 'react';
import { Check, Copy, ExternalLink, X } from 'lucide-react';
import { detectInAppBrowser } from '../utils/mobileBrowser';

export const InAppBrowserBanner: React.FC = () => {
  const [dismissed, setDismissed] = useState(false);
  const [copied, setCopied] = useState(false);

  const info = useMemo(() => {
    if (typeof navigator === 'undefined') {
      return { isInApp: false, appName: null, platform: 'other' as const };
    }
    return detectInAppBrowser(navigator.userAgent);
  }, []);

  if (!info.isInApp || dismissed) {
    return null;
  }

  const handleCopyLink = async () => {
    const url = window.location.href;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(url);
      } else {
        throw new Error('fallback');
      }
    } catch {
      // Dự phòng cho WebView cũ trong Zalo/Facebook không bật navigator.clipboard
      const textarea = document.createElement('textarea');
      textarea.value = url;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.left = '-9999px';
      document.body.appendChild(textarea);
      textarea.select();
      try {
        document.execCommand('copy');
      } catch {
        // ignore
      }
      document.body.removeChild(textarea);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2600);
  };

  return (
    <div
      role="region"
      aria-label="Cảnh báo trình duyệt nhúng"
      data-testid="in-app-browser-banner"
      className="sticky top-0 z-50 bg-amber-500 text-slate-950 border-b border-amber-600 shadow-md pt-[env(safe-area-inset-top)]"
    >
      <div className="max-w-[1400px] mx-auto px-3 sm:px-6 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-start gap-2.5 text-xs sm:text-sm leading-snug">
          <ExternalLink className="w-4 h-4 shrink-0 mt-0.5 text-slate-950" aria-hidden="true" />
          <div>
            <span className="font-extrabold">
              Đang mở trong trình duyệt nhúng {info.appName}:
            </span>{' '}
            <span className="font-semibold">
              Bấm dấu 3 chấm góc trên -&gt; Mở bằng Safari (iPhone) hoặc Chrome (Android) để dùng
              Camera và tải file ổn định.
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
          <button
            type="button"
            onClick={() => void handleCopyLink()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-extrabold rounded-lg bg-slate-950 text-white hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                Đã sao chép link
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                Sao chép link
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => setDismissed(true)}
            aria-label="Ẩn thông báo trình duyệt nhúng"
            className="w-8 h-8 rounded-lg inline-flex items-center justify-center text-slate-950 hover:bg-amber-600/40 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
