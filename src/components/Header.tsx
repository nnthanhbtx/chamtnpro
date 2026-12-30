import React, { useRef, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Download,
  FolderOpen,
  KeyRound,
  Menu,
  Sliders,
  Trash2,
  X,
} from 'lucide-react';
import { PwaInstallButton } from './PwaInstallButton';

interface HeaderProps {
  hasAiKey: boolean;
  lastSavedAt: string | null;
  onSaveProject: () => void;
  onLoadProject: (file: File) => void;
  onOpenCalibration: () => void;
  onOpenAiSettings: () => void;
  onOpenGuide: () => void;
  onRequestResetSession: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  hasAiKey,
  lastSavedAt,
  onSaveProject,
  onLoadProject,
  onOpenCalibration,
  onOpenAiSettings,
  onOpenGuide,
  onRequestResetSession,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onLoadProject(file);
      e.target.value = '';
    }
    setMobileMenuOpen(false);
  };

  return (
    <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
      <div className="max-w-[1400px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
        {/* Zone 1: Brand Wordmark */}
        <div className="flex items-center gap-2.5 min-w-0 shrink-0">
          <div
            className="w-8 h-8 rounded-lg bg-blue-700 text-white font-extrabold text-sm flex items-center justify-center tracking-tight shrink-0"
            aria-hidden="true"
          >
            CT
          </div>
          <span className="text-lg font-extrabold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            CHAMTN PRO
          </span>
        </div>

        {/* Zone 2: Quiet single-line autosave meta on wide desktop */}
        <div className="hidden 2xl:flex items-center gap-2 text-xs text-slate-500 min-w-0 truncate">
          <span className="truncate whitespace-nowrap">CV 1239 · OpenCV 3 tầng</span>
          {lastSavedAt && (
            <>
              <span aria-hidden="true" className="shrink-0">·</span>
              <span className="inline-flex items-center gap-1 text-slate-600 tabular-nums whitespace-nowrap shrink-0">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" aria-hidden="true" />
                Tự lưu {lastSavedAt}
              </span>
            </>
          )}
        </div>

        {/* Zone 3: Desktop Header Actions */}
        <div className="hidden md:flex items-center gap-1.5 lg:gap-2 shrink-0">
          <PwaInstallButton variant="header" />

          <button
            type="button"
            onClick={onOpenGuide}
            title="Hướng dẫn sử dụng nhanh"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
          >
            <BookOpen className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
            <span>
              Hướng dẫn<span className="hidden xl:inline"> sử dụng</span>
            </span>
          </button>

          <button
            type="button"
            onClick={onSaveProject}
            title="Lưu dự án (.chamtn.json)"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>
              Lưu dự án<span className="hidden 2xl:inline"> (.chamtn.json)</span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="Mở dự án đã lưu"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
          >
            <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Mở dự án</span>
          </button>

          <button
            type="button"
            onClick={onOpenCalibration}
            title="Hiệu chuẩn mẫu phiếu CV 1239"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
          >
            <Sliders className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Hiệu chuẩn</span>
          </button>

          <button
            type="button"
            onClick={onOpenAiSettings}
            title={hasAiKey ? 'Cài đặt AI (Đã lưu Key cá nhân)' : 'Cài đặt AI tùy chọn (BYOK)'}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
              hasAiKey
                ? 'text-blue-800 bg-blue-50 border-blue-200 hover:bg-blue-100'
                : 'text-slate-700 bg-white border-slate-200 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
            {hasAiKey ? 'AI (Đã lưu Key)' : 'Cài đặt AI (BYOK)'}
          </button>

          <button
            type="button"
            onClick={onRequestResetSession}
            aria-label="Xóa dữ liệu phiên này"
            title="Xóa dữ liệu phiên này"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden xl:inline">Xóa phiên</span>
          </button>
        </div>

        {/* Mobile Menu Toggle */}
        <button
          type="button"
          onClick={() => setMobileMenuOpen((v) => !v)}
          aria-expanded={mobileMenuOpen}
          aria-label={mobileMenuOpen ? 'Đóng menu dự án' : 'Mở menu dự án'}
          className="md:hidden inline-flex items-center justify-center w-10 h-10 rounded-lg text-slate-700 hover:bg-slate-100 transition-colors"
        >
          {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      {/* Hidden JSON file loader */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,.chamtn.json,application/json"
        onChange={handleFileChange}
        className="hidden"
        aria-label="Chọn file dự án chamtn.json"
      />

      {/* Mobile Dropdown Drawer */}
      {mobileMenuOpen && (
        <div className="md:hidden border-t border-slate-200 bg-white px-4 py-3 space-y-2 shadow-sm">
          {lastSavedAt && (
            <p className="text-xs text-slate-500 pb-1 tabular-nums">
              Đã tự lưu nháp cục bộ lúc {lastSavedAt}
            </p>
          )}
          <PwaInstallButton
            variant="mobile-menu"
            onDone={() => setMobileMenuOpen(false)}
          />
          <button
            type="button"
            onClick={() => {
              onOpenGuide();
              setMobileMenuOpen(false);
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2.5 text-sm font-semibold text-blue-900 bg-blue-50 rounded-lg hover:bg-blue-100"
          >
            <BookOpen className="w-4 h-4 text-blue-700" aria-hidden="true" />
            Hướng dẫn sử dụng
          </button>
          <button
            type="button"
            onClick={() => {
              onSaveProject();
              setMobileMenuOpen(false);
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2.5 text-sm font-semibold text-slate-800 bg-slate-50 rounded-lg hover:bg-slate-100"
          >
            <Download className="w-4 h-4 text-slate-600" aria-hidden="true" />
            Lưu dự án (.chamtn.json)
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="w-full flex items-center gap-2.5 px-3 py-2.5 text-sm font-semibold text-slate-800 bg-slate-50 rounded-lg hover:bg-slate-100"
          >
            <FolderOpen className="w-4 h-4 text-slate-600" aria-hidden="true" />
            Mở dự án đã lưu
          </button>
          <button
            type="button"
            onClick={() => {
              onOpenCalibration();
              setMobileMenuOpen(false);
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2.5 text-sm font-semibold text-slate-800 bg-slate-50 rounded-lg hover:bg-slate-100"
          >
            <Sliders className="w-4 h-4 text-blue-700" aria-hidden="true" />
            Hiệu chuẩn mẫu phiếu (CV 1239)
          </button>
          <button
            type="button"
            onClick={() => {
              onOpenAiSettings();
              setMobileMenuOpen(false);
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2.5 text-sm font-semibold text-blue-800 bg-blue-50 rounded-lg hover:bg-blue-100"
          >
            <KeyRound className="w-4 h-4 text-blue-700" aria-hidden="true" />
            {hasAiKey ? 'Cài đặt AI (Đã lưu Key)' : 'Cài đặt AI (Tùy chọn — BYOK)'}
          </button>
          <button
            type="button"
            onClick={() => {
              onRequestResetSession();
              setMobileMenuOpen(false);
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2.5 text-sm font-semibold text-red-700 bg-red-50 rounded-lg hover:bg-red-100"
          >
            <Trash2 className="w-4 h-4 text-red-600" aria-hidden="true" />
            Xóa dữ liệu phiên này
          </button>
        </div>
      )}
    </header>
  );
};
