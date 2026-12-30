import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  HelpCircle,
  KeyRound,
  Loader2,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wifi,
  X,
  AlertCircle,
} from 'lucide-react';
import {
  DEFAULT_GEMINI_MODEL,
  FAST_GEMINI_MODEL,
  isDeprecatedGeminiModel,
  sanitizeAiModelName,
} from '../services/geminiParsers';
import { testGeminiConnection } from '../services/geminiService';

interface AiSettingsModalProps {
  isOpen: boolean;
  initialKey: string;
  initialModel: string;
  contextMessage?: string | null;
  onClose: () => void;
  onSaveSettings: (key: string, model: string) => void;
}

const MODEL_PRESETS = [
  {
    id: DEFAULT_GEMINI_MODEL,
    label: 'gemini-3.8-flash (Mặc định)',
    desc: 'Cân bằng độ chính xác cao khi bóc bảng đáp án & đọc chữ viết tay.',
  },
  {
    id: FAST_GEMINI_MODEL,
    label: 'gemini-3.5-flash-lite (Nhanh)',
    desc: 'Phản hồi nhanh, tiết kiệm token cho ảnh rõ nét và bảng đáp án gọn.',
  },
];

export const AiSettingsModal: React.FC<AiSettingsModalProps> = ({
  isOpen,
  initialKey,
  initialModel,
  contextMessage,
  onClose,
  onSaveSettings,
}) => {
  const [keyInput, setKeyInput] = useState(initialKey);
  const [modelInput, setModelInput] = useState(initialModel || DEFAULT_GEMINI_MODEL);
  const [showKey, setShowKey] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    if (isOpen) {
      setKeyInput(initialKey);
      setModelInput(sanitizeAiModelName(initialModel));
      setShowKey(false);
      setIsTesting(false);
      setTestResult(null);
    }
  }, [isOpen, initialKey, initialModel]);

  if (!isOpen) return null;

  const isDeprecatedTyped = isDeprecatedGeminiModel(modelInput);

  const handleTestConnection = async () => {
    const trimmedKey = keyInput.trim();
    if (!trimmedKey) {
      setTestResult({
        type: 'error',
        message: 'Vui lòng dán Gemini API Key trước khi bấm Kiểm tra kết nối.',
      });
      return;
    }
    if (isDeprecatedTyped) {
      setTestResult({
        type: 'error',
        message:
          'Model này đã ngừng hỗ trợ chọn mới (ví dụ gemini-2.5-flash ngừng từ 12/2026). Vui lòng chọn gemini-3.8-flash hoặc gemini-3.5-flash-lite.',
      });
      return;
    }

    setIsTesting(true);
    setTestResult(null);
    try {
      const res = await testGeminiConnection(trimmedKey, modelInput);
      setTestResult({
        type: 'success',
        message: `Kết nối thành công tới ${res.model} (${res.latencyMs} ms · Phản hồi: "${res.reply}").`,
      });
    } catch (err) {
      setTestResult({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Không kiểm tra được kết nối tới Gemini API.',
      });
    } finally {
      setIsTesting(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const safeModel = sanitizeAiModelName(modelInput);
    onSaveSettings(keyInput.trim(), safeModel);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-settings-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl shadow-xl w-full max-w-xl overflow-hidden my-auto max-h-[92vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 shrink-0">
          <div className="flex items-center gap-2.5">
            <KeyRound className="w-5 h-5 text-blue-700" aria-hidden="true" />
            <h2 id="ai-settings-title" className="text-base font-bold text-slate-900">
              Cài đặt AI (BYOK — Tùy chọn)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại cài đặt AI"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto">
          {contextMessage && (
            <div className="p-3.5 rounded-lg bg-blue-50 border border-blue-200 text-xs sm:text-sm text-blue-950">
              {contextMessage}
            </div>
          )}

          {/* Core guarantee banner */}
          <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-1.5">
            <div className="flex items-center gap-2 font-bold text-slate-900">
              <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
              Không bắt buộc nhập Key — Chấm OMR chạy 100% cục bộ
            </div>
            <p className="leading-relaxed">
              Mọi luồng cốt lõi (nhập đáp án tay/Excel, chấm OMR từ PDF/ảnh/camera, nhập nhanh TL,
              hậu kiểm, xuất PDF/Excel và lưu <code className="font-mono bg-white px-1 rounded border border-slate-200">.chamtn.json</code>)
              hoạt động đầy đủ ngay cả khi để trống Key.
            </p>
            <p className="leading-relaxed">
              Key cá nhân chỉ lưu trong <code className="font-mono bg-white px-1 rounded border border-slate-200">localStorage</code>{' '}
              của trình duyệt này và chỉ gửi trực tiếp từ trình duyệt tới Gemini API khi bạn bấm
              <strong> Bóc đáp án tự động</strong> hoặc <strong>Đọc gợi ý TL / Họ tên</strong>.
            </p>
          </div>

          {/* API Key Input */}
          <div className="space-y-1.5">
            <label
              htmlFor="gemini-byok-input"
              className="block text-sm font-semibold text-slate-800"
            >
              Gemini API Key cá nhân
            </label>
            <div className="flex items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <input
                  id="gemini-byok-input"
                  type={showKey ? 'text' : 'password'}
                  value={keyInput}
                  onChange={(e) => {
                    setKeyInput(e.target.value);
                    setTestResult(null);
                  }}
                  placeholder="AQ.... hoặc AIzaSy... (để trống nếu không dùng AI)"
                  autoComplete="off"
                  className="w-full pr-11 pl-3.5 py-2.5 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((v) => !v)}
                  aria-label={showKey ? 'Ẩn API Key' : 'Hiện API Key'}
                  title={showKey ? 'Ẩn Key' : 'Hiện Key'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 px-1.5 h-8 inline-flex items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                >
                  {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <button
                type="button"
                onClick={() => void handleTestConnection()}
                disabled={isTesting}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-blue-800 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                {isTesting ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Wifi className="w-4 h-4" aria-hidden="true" />
                )}
                Kiểm tra kết nối
              </button>
            </div>
          </div>

          {/* Connection test feedback */}
          {testResult && (
            <div
              role="status"
              className={`p-3 rounded-lg border text-xs leading-relaxed flex items-start gap-2 ${
                testResult.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-amber-50 border-amber-300 text-amber-950'
              }`}
            >
              {testResult.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
              ) : (
                <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
              )}
              <span>{testResult.message}</span>
            </div>
          )}

          {/* Model selection */}
          <div className="space-y-2 pt-1">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="gemini-model-input"
                className="text-sm font-semibold text-slate-800 flex items-center gap-1.5"
              >
                <Sparkles className="w-4 h-4 text-blue-700" aria-hidden="true" />
                Chọn model Gemini
              </label>
              <span className="text-[11px] text-slate-500">Có thể tự nhập tên model mới về sau</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {MODEL_PRESETS.map((preset) => {
                const active = modelInput.trim() === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      setModelInput(preset.id);
                      setTestResult(null);
                    }}
                    className={`p-2.5 rounded-lg border text-left transition-colors ${
                      active
                        ? 'bg-blue-50 border-blue-600 ring-1 ring-blue-600'
                        : 'bg-white border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="text-xs font-bold font-mono text-slate-900">
                      {preset.label}
                    </div>
                    <div className="text-[11px] text-slate-600 mt-0.5 leading-snug">
                      {preset.desc}
                    </div>
                  </button>
                );
              })}
            </div>

            <input
              id="gemini-model-input"
              type="text"
              value={modelInput}
              onChange={(e) => {
                setModelInput(e.target.value);
                setTestResult(null);
              }}
              placeholder={DEFAULT_GEMINI_MODEL}
              className="w-full px-3.5 py-2 text-xs font-mono font-semibold bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            {isDeprecatedTyped && (
              <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                Model <code className="font-mono font-bold">{modelInput.trim()}</code> đã ngừng chọn mới
                (ví dụ <code className="font-mono">gemini-2.5-flash</code> ngừng từ 12/2026). Khi lưu sẽ tự động
                chuyển về <code className="font-mono font-bold">{DEFAULT_GEMINI_MODEL}</code>.
              </p>
            )}
          </div>

          {/* Short built-in Google AI Studio guide including AQ. May 2026 auth key note */}
          <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-1.5">
            <div className="flex items-center gap-1.5 font-bold text-slate-900">
              <HelpCircle className="w-4 h-4 text-blue-700 shrink-0" aria-hidden="true" />
              Cách lấy khóa cá nhân từ Google AI Studio
            </div>
            <ol className="list-decimal pl-4 space-y-1 leading-relaxed">
              <li>
                Truy cập <span className="font-mono font-semibold text-slate-900">aistudio.google.com/apikey</span>{' '}
                và đăng nhập tài khoản Google của bạn.
              </li>
              <li>
                Bấm <strong>Create API key</strong>, sao chép khóa rồi dán vào ô phía trên.
              </li>
              <li>
                <strong>Lưu ý quan trọng (từ cuối tháng 5/2026):</strong> Các khóa tạo mới là khóa xác thực
                (có thể bắt đầu bằng <code className="font-mono font-bold bg-white px-1 rounded border border-slate-200">AQ.</code>)
                và có thể cần <strong>chờ khoảng 1 phút</strong> sau khi tạo trước khi bấm{' '}
                <em>Kiểm tra kết nối</em> lần đầu.
              </li>
            </ol>
          </div>

          {/* Footer buttons */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200">
            {initialKey || keyInput.trim() ? (
              <button
                type="button"
                onClick={() => {
                  setKeyInput('');
                  setTestResult(null);
                  onSaveSettings('', sanitizeAiModelName(modelInput));
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                Xóa Key
              </button>
            ) : (
              <span className="text-xs text-slate-500">Trạng thái: Chưa lưu Key (không bắt buộc)</span>
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-sm font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                Đóng
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors"
              >
                Lưu cài đặt
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
