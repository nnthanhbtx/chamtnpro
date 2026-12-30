import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileText,
  KeyRound,
  Loader2,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import type { ExtractedAnswerKeysResult } from '../services/geminiParsers';
import { extractAnswerKeysWithGemini } from '../services/geminiService';
import type { AnswerKey, ExamConfig } from '../types';

interface AiExtractKeyModalProps {
  isOpen: boolean;
  aiKey: string;
  aiModel: string;
  config: ExamConfig;
  onClose: () => void;
  onOpenAiSettings: () => void;
  onApplyExtractedKeys: (keys: Record<string, AnswerKey>, selectedCodes: string[]) => void;
}

export const AiExtractKeyModal: React.FC<AiExtractKeyModalProps> = ({
  isOpen,
  aiKey,
  aiModel,
  config,
  onClose,
  onOpenAiSettings,
  onApplyExtractedKeys,
}) => {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isExtracting, setIsExtracting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<ExtractedAnswerKeysResult | null>(null);
  const [checkedCodes, setCheckedCodes] = useState<string[]>([]);
  const [previewCode, setPreviewCode] = useState<string>('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setErrorMsg(null);
      setIsExtracting(false);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const hasKey = Boolean(aiKey.trim());

  const handleFilePicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSelectedFile(file);
    setErrorMsg(null);
    setResult(null);
    setCheckedCodes([]);
    setPreviewCode('');
    e.target.value = '';
  };

  const handleRunExtract = async () => {
    if (!selectedFile || !hasKey) return;
    setIsExtracting(true);
    setErrorMsg(null);
    try {
      const extracted = await extractAnswerKeysWithGemini({
        apiKey: aiKey,
        model: aiModel,
        file: selectedFile,
        config,
      });
      setResult(extracted);
      setCheckedCodes(extracted.codes);
      setPreviewCode(extracted.codes[0] || '');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Không thể bóc tách bảng đáp án từ file đã chọn.'
      );
    } finally {
      setIsExtracting(false);
    }
  };

  const toggleCode = (code: string) => {
    setCheckedCodes((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
    );
  };

  const handleApply = () => {
    if (!result || checkedCodes.length === 0) return;
    const filtered: Record<string, AnswerKey> = {};
    checkedCodes.forEach((code) => {
      if (result.keys[code]) {
        filtered[code] = result.keys[code];
      }
    });
    onApplyExtractedKeys(filtered, checkedCodes);
    onClose();
  };

  const activePreviewKey = result && previewCode ? result.keys[previewCode] : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-extract-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl shadow-xl w-full max-w-3xl overflow-hidden my-auto max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 shrink-0">
          <div className="flex items-center gap-2.5">
            <Sparkles className="w-5 h-5 text-blue-700" aria-hidden="true" />
            <div>
              <h2 id="ai-extract-title" className="text-base font-bold text-slate-900">
                Bóc đáp án tự động từ PDF / Word (.docx) / Ảnh
              </h2>
              <p className="text-xs text-slate-500">
                Dùng Gemini API Key cá nhân (BYOK) · Xem trước và kiểm tra trước khi đổ vào bảng đáp án
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng cửa sổ bóc đáp án AI"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 overflow-y-auto">
          {!hasKey ? (
            <div className="p-5 rounded-xl bg-blue-50/70 border border-blue-200 space-y-3">
              <div className="flex items-center gap-2 text-sm font-bold text-blue-950">
                <KeyRound className="w-4 h-4 text-blue-700 shrink-0" aria-hidden="true" />
                Tính năng tùy chọn cần Gemini API Key cá nhân
              </div>
              <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                Bạn chưa lưu Gemini API Key trên trình duyệt này. Bạn có thể bấm nút bên dưới để
                nhập khóa cá nhân từ Google AI Studio, hoặc đóng cửa sổ này để nhập đáp án bằng{' '}
                <strong>Excel (.xlsx/.csv)</strong> và <strong>nhập tay</strong> hoàn toàn miễn phí.
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenAiSettings();
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-bold text-white bg-blue-700 rounded-lg hover:bg-blue-800"
                >
                  <KeyRound className="w-4 h-4" aria-hidden="true" />
                  Mở Cài đặt AI (BYOK)
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-xs sm:text-sm font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                >
                  Quay lại nhập tay / Excel
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Active model strip + File upload */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5">
                <span className="text-slate-600">
                  Model đang dùng:{' '}
                  <strong className="font-mono text-slate-900">{aiModel}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenAiSettings();
                  }}
                  className="font-semibold text-blue-700 hover:underline"
                >
                  Đổi model / API Key
                </button>
              </div>

              <div className="border-2 border-dashed border-slate-300 rounded-xl p-5 text-center space-y-3 bg-slate-50/50">
                <div className="flex flex-col items-center gap-2">
                  <Upload className="w-7 h-7 text-blue-700" aria-hidden="true" />
                  <div className="text-sm font-bold text-slate-900">
                    Chọn file bảng đáp án (PDF, Word .docx hoặc Ảnh chụp)
                  </div>
                  <p className="text-xs text-slate-600 max-w-md">
                    Với file Word <code className="font-mono">.docx</code>, trình duyệt tự trích xuất bảng
                    cục bộ rồi mới gửi phần văn bản cho Gemini. Chỉ gửi đúng file đáp án bạn chọn.
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-100"
                  >
                    <FileText className="w-4 h-4 text-blue-700" aria-hidden="true" />
                    {selectedFile ? 'Đổi file khác' : 'Chọn file đáp án'}
                  </button>

                  {selectedFile && (
                    <button
                      type="button"
                      disabled={isExtracting}
                      onClick={() => void handleRunExtract()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-bold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60"
                    >
                      {isExtracting ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                          Đang bóc tách bằng AI...
                        </>
                      ) : (
                        <>
                          <Sparkles className="w-4 h-4" aria-hidden="true" />
                          Bắt đầu bóc đáp án
                        </>
                      )}
                    </button>
                  )}
                </div>

                {selectedFile && (
                  <p className="text-xs font-medium text-slate-700">
                    Đã chọn: <strong className="font-mono">{selectedFile.name}</strong> (
                    {(selectedFile.size / 1024).toFixed(0)} KB)
                  </p>
                )}

                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.docx,image/jpeg,image/png,image/webp"
                  onChange={handleFilePicked}
                  className="hidden"
                  aria-label="Chọn file PDF, Word docx hoặc ảnh bảng đáp án"
                />
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="p-3.5 rounded-lg bg-amber-50 border border-amber-300 text-xs sm:text-sm text-amber-950 flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {/* Preview & Review Panel before applying */}
              {result && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm font-bold text-emerald-950">
                      <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
                      Đã bóc được {result.codes.length} mã đề ({result.totalFilledCells} ô đáp án) — Kiểm tra trước khi áp dụng
                    </div>
                  </div>

                  {result.notes.length > 0 && (
                    <div className="text-xs text-slate-700 bg-white border border-slate-200 rounded-lg px-3 py-2">
                      <strong>Ghi chú từ AI:</strong> {result.notes.join(' · ')}
                    </div>
                  )}

                  {/* Code selector with checkboxes */}
                  <div className="flex flex-wrap items-center gap-2">
                    {result.codes.map((code) => {
                      const isChecked = checkedCodes.includes(code);
                      const isViewing = previewCode === code;
                      return (
                        <div
                          key={code}
                          className={`inline-flex items-center rounded-lg border text-xs font-bold overflow-hidden ${
                            isViewing
                              ? 'border-blue-600 bg-blue-50 text-blue-900'
                              : 'border-slate-300 bg-white text-slate-800'
                          }`}
                        >
                          <label className="px-2 py-1.5 cursor-pointer flex items-center">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggleCode(code)}
                              aria-label={`Chọn áp dụng mã đề ${code}`}
                              className="w-3.5 h-3.5 accent-blue-700"
                            />
                          </label>
                          <button
                            type="button"
                            onClick={() => setPreviewCode(code)}
                            className="pr-3 py-1.5 font-mono hover:underline"
                          >
                            Mã {code}
                          </button>
                        </div>
                      );
                    })}
                  </div>

                  {/* Preview table for selected exam code */}
                  {activePreviewKey && (
                    <div className="bg-white border border-slate-200 rounded-lg p-3 space-y-2.5 text-xs">
                      <div className="font-bold text-slate-900">
                        Xem trước mã đề{' '}
                        <span className="font-mono text-blue-700">{activePreviewKey.examCode}</span>
                      </div>

                      {config.part1Count > 0 && (
                        <div>
                          <div className="font-semibold text-slate-600 mb-1">Phần I:</div>
                          <div className="flex flex-wrap gap-1.5 font-mono">
                            {Array.from({ length: config.part1Count }, (_, idx) => {
                              const q = idx + 1;
                              const val = activePreviewKey.part1[q] || '-';
                              return (
                                <span
                                  key={q}
                                  className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-800 border border-slate-200"
                                >
                                  {q}:{val}
                                </span>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {config.part2Count > 0 && (
                        <div>
                          <div className="font-semibold text-slate-600 mb-1">Phần II (Đ/S):</div>
                          <div className="flex flex-wrap gap-2 font-mono">
                            {Array.from({ length: config.part2Count }, (_, idx) => {
                              const q = idx + 1;
                              const p2 = activePreviewKey.part2[q];
                              const str = p2
                                ? `${p2.a || '-'}${p2.b || '-'}${p2.c || '-'}${p2.d || '-'}`
                                : '----';
                              return (
                                <span
                                  key={q}
                                  className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 border border-slate-200"
                                >
                                  C{q}: {str}
                                </span>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {config.part3Count > 0 && (
                        <div>
                          <div className="font-semibold text-slate-600 mb-1">Phần III (Trả lời ngắn):</div>
                          <div className="flex flex-wrap gap-2 font-mono">
                            {Array.from({ length: config.part3Count }, (_, idx) => {
                              const q = idx + 1;
                              const val = activePreviewKey.part3[q] || '-';
                              return (
                                <span
                                  key={q}
                                  className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 border border-slate-200"
                                >
                                  C{q}: {val}
                                </span>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        {hasKey && (
          <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-2 shrink-0">
            <span className="text-xs text-slate-500">
              Bạn vẫn có thể sửa lại từng ô sau khi áp dụng vào Bước 2.
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs sm:text-sm font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                Đóng
              </button>
              {result && (
                <button
                  type="button"
                  disabled={checkedCodes.length === 0}
                  onClick={handleApply}
                  className="px-4 py-2 text-xs sm:text-sm font-bold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50"
                >
                  Áp dụng {checkedCodes.length} mã đề vào bảng
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
