import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Download,
  Loader2,
  PlayCircle,
  Plus,
  X,
} from 'lucide-react';
import {
  calculateMaxScores,
  formatVnDecimal,
  isValidExamCode,
  parseVnNumber,
} from '../scoring';
import type { ExamConfig, Part2Mode } from '../types';

interface Step1ConfigProps {
  config: ExamConfig;
  isRunningQuickDemo: boolean;
  quickDemoProgress: string | null;
  onChangeConfig: (next: ExamConfig) => void;
  onQuickRunDemo: () => void;
  onDownloadBlankSheet: () => void;
  onOpenGuide: () => void;
  onNext: () => void;
}

interface StructurePreset {
  label: string;
  desc: string;
  patch: Partial<ExamConfig>;
}

const STRUCTURE_PRESETS: StructurePreset[] = [
  {
    label: '10,00đ Trắc nghiệm (12-4-6)',
    desc: 'Chuẩn đề tốt nghiệp Toán 2025',
    patch: {
      part1Count: 12,
      part1Point: 0.25,
      part2Count: 4,
      part3Count: 6,
      part3Point: 0.5,
      hasEssay: false,
      essayMaxScore: 0,
    },
  },
  {
    label: '9,00đ TN + 1,00đ TL (12-4-4)',
    desc: 'Mặc định giữa kỳ / học kỳ',
    patch: {
      part1Count: 12,
      part1Point: 0.25,
      part2Count: 4,
      part3Count: 4,
      part3Point: 0.5,
      hasEssay: true,
      essayMaxScore: 1,
    },
  },
  {
    label: '8,00đ TN + 2,00đ TL (12-3-4)',
    desc: '80% TN + 20% Tự luận',
    patch: {
      part1Count: 12,
      part1Point: 0.25,
      part2Count: 3,
      part3Count: 4,
      part3Point: 0.5,
      hasEssay: true,
      essayMaxScore: 2,
    },
  },
  {
    label: '7,00đ TN + 3,00đ TL (12-2-4)',
    desc: '70% TN + 30% Tự luận',
    patch: {
      part1Count: 12,
      part1Point: 0.25,
      part2Count: 2,
      part3Count: 4,
      part3Point: 0.5,
      hasEssay: true,
      essayMaxScore: 3,
    },
  },
];

export const Step1Config: React.FC<Step1ConfigProps> = ({
  config,
  isRunningQuickDemo,
  quickDemoProgress,
  onChangeConfig,
  onQuickRunDemo,
  onDownloadBlankSheet,
  onOpenGuide,
  onNext,
}) => {
  const [newCode, setNewCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [p1PointText, setP1PointText] = useState(formatVnDecimal(config.part1Point));
  const [p3PointText, setP3PointText] = useState(formatVnDecimal(config.part3Point));
  const [essayMaxText, setEssayMaxText] = useState(formatVnDecimal(config.essayMaxScore));

  useEffect(() => {
    setP1PointText(formatVnDecimal(config.part1Point));
    setP3PointText(formatVnDecimal(config.part3Point));
    setEssayMaxText(formatVnDecimal(config.essayMaxScore));
  }, [config.part1Point, config.part3Point, config.essayMaxScore]);

  const maxScores = calculateMaxScores(config);

  const updateField = <K extends keyof ExamConfig>(key: K, value: ExamConfig[K]) => {
    onChangeConfig({ ...config, [key]: value });
  };

  const applyPreset = (preset: StructurePreset) => {
    const next = { ...config, ...preset.patch };
    onChangeConfig(next);
    setP1PointText(formatVnDecimal(next.part1Point));
    setP3PointText(formatVnDecimal(next.part3Point));
    setEssayMaxText(formatVnDecimal(next.essayMaxScore));
  };

  const handleDecimalBlur = (
    raw: string,
    fallback: number,
    min: number,
    max: number,
    setter: (v: string) => void,
    field: 'part1Point' | 'part3Point' | 'essayMaxScore'
  ) => {
    const parsed = parseVnNumber(raw);
    if (parsed === null || parsed < min || parsed > max) {
      setter(formatVnDecimal(fallback));
      return;
    }
    const rounded = Math.round(parsed * 100) / 100;
    setter(formatVnDecimal(rounded));
    updateField(field, rounded);
  };

  const handleAddExamCode = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newCode.trim();
    if (!isValidExamCode(trimmed)) {
      setCodeError('Mã đề phải gồm đúng 4 chữ số theo chuẩn CV 1239 (ví dụ: 1105).');
      return;
    }
    if (config.examCodes.includes(trimmed)) {
      setCodeError(`Mã đề ${trimmed} đã có trong danh sách.`);
      return;
    }
    setCodeError(null);
    updateField('examCodes', [...config.examCodes, trimmed]);
    setNewCode('');
  };

  const handleRemoveExamCode = (code: string) => {
    if (config.examCodes.length <= 1) {
      setCodeError('Cần giữ lại tối thiểu 1 mã đề hợp lệ.');
      return;
    }
    setCodeError(null);
    updateField(
      'examCodes',
      config.examCodes.filter((c) => c !== code)
    );
  };

  const handleQuickNextCode = () => {
    const numericCodes = config.examCodes
      .map((c) => Number(c))
      .filter((n) => Number.isFinite(n));
    const maxCode = numericCodes.length > 0 ? Math.max(...numericCodes) : 1100;
    const candidate = String(Math.min(9999, maxCode + 1)).padStart(4, '0');
    if (!config.examCodes.includes(candidate)) {
      setCodeError(null);
      updateField('examCodes', [...config.examCodes, candidate]);
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header + Live Score Summary */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
            Cấu hình bài thi
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Thiết lập số câu thực dùng, thang điểm Phần I–II–III, phần Tự luận và danh sách mã đề 4 số.
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl px-5 py-3.5 flex flex-wrap items-center gap-x-6 gap-y-2">
          <div>
            <div className="text-xs text-slate-500 font-semibold">Tổng Trắc nghiệm</div>
            <div className="text-xl font-extrabold text-slate-900 tabular-nums">
              {formatVnDecimal(maxScores.mcMax)} đ
            </div>
          </div>
          {config.hasEssay && (
            <>
              <div className="h-8 w-px bg-slate-200 hidden sm:block" aria-hidden="true" />
              <div>
                <div className="text-xs text-slate-500 font-semibold">Tự luận tối đa</div>
                <div className="text-xl font-extrabold text-slate-900 tabular-nums">
                  {formatVnDecimal(maxScores.essayMax)} đ
                </div>
              </div>
            </>
          )}
          <div className="h-8 w-px bg-slate-200 hidden sm:block" aria-hidden="true" />
          <div>
            <div className="text-xs text-blue-700 font-semibold">Tổng điểm tối đa</div>
            <div className="text-2xl font-extrabold text-blue-700 tabular-nums">
              {formatVnDecimal(maxScores.grandMax)} đ
            </div>
          </div>
        </div>
      </div>

      {/* Onboarding & Sharing Quick-Start Strip */}
      <div className="bg-white border border-blue-200/80 rounded-xl px-4 sm:px-5 py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="text-xs sm:text-sm font-bold text-slate-900">
            Bắt đầu nhanh cho giáo viên mới
          </div>
          <p className="text-xs text-slate-600">
            {quickDemoProgress ||
              'Trải nghiệm trọn luồng chấm OMR chuẩn CV 1239 trong 30 giây mà không cần API Key, hoặc tải phiếu mẫu trắng để in phát cho học sinh.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={isRunningQuickDemo}
            onClick={onQuickRunDemo}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 transition-colors whitespace-nowrap"
          >
            {isRunningQuickDemo ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                Đang chấm bộ mẫu...
              </>
            ) : (
              <>
                <PlayCircle className="w-3.5 h-3.5" aria-hidden="true" />
                Chạy thử với dữ liệu mẫu
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onDownloadBlankSheet}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-slate-800 bg-slate-50 border border-slate-300 rounded-lg hover:bg-slate-100 transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
            Tải phiếu mẫu trắng
          </button>

          <button
            type="button"
            onClick={onOpenGuide}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-blue-800 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors whitespace-nowrap"
          >
            <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
            Hướng dẫn 1 trang
          </button>
        </div>
      </div>

      {/* Main 2-column grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left 7 columns: Exam metadata + Question Counts + Scoring */}
        <div className="lg:col-span-7 space-y-6">
          {/* Section 1: Thông tin chung */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
            <h2 className="text-base font-bold text-slate-900">
              1. Thông tin kỳ thi
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label
                  htmlFor="exam-name-input"
                  className="block text-sm font-semibold text-slate-700 mb-1.5"
                >
                  Tên kỳ thi
                </label>
                <input
                  id="exam-name-input"
                  type="text"
                  value={config.examName}
                  onChange={(e) => updateField('examName', e.target.value)}
                  placeholder="Ví dụ: Kiểm tra giữa kỳ II — Toán 12"
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                />
              </div>

              <div>
                <label
                  htmlFor="subject-class-input"
                  className="block text-sm font-semibold text-slate-700 mb-1.5"
                >
                  Môn / Lớp
                </label>
                <input
                  id="subject-class-input"
                  type="text"
                  value={config.subjectClass}
                  onChange={(e) => updateField('subjectClass', e.target.value)}
                  placeholder="Ví dụ: Toán 12A1"
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                />
              </div>

              <div>
                <label
                  htmlFor="exam-date-input"
                  className="block text-sm font-semibold text-slate-700 mb-1.5"
                >
                  Ngày thi (tùy chọn)
                </label>
                <input
                  id="exam-date-input"
                  type="date"
                  value={config.examDate}
                  onChange={(e) => updateField('examDate', e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600 tabular-nums"
                />
              </div>
            </div>
          </section>

          {/* Section 2: Số câu thực dùng & Thang điểm linh hoạt */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <h2 className="text-base font-bold text-slate-900">
                2. Cấu trúc đề & Thang điểm
              </h2>
              <span className="text-xs text-slate-500">
                Chọn nhanh cấu trúc phổ biến bên dưới hoặc tự điều chỉnh
              </span>
            </div>

            {/* Quick Presets */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {STRUCTURE_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => applyPreset(preset)}
                  className="px-3 py-2 text-left rounded-lg border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-300 transition-colors"
                >
                  <div className="text-xs font-bold text-slate-900 tabular-nums">
                    {preset.label}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">{preset.desc}</div>
                </button>
              ))}
            </div>

            {/* Part I */}
            <div className="pt-3 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-12 gap-4 items-end">
              <div className="sm:col-span-5">
                <label
                  htmlFor="part1-count"
                  className="block text-sm font-semibold text-slate-800 mb-1"
                >
                  Phần I — Trắc nghiệm 4 lựa chọn
                </label>
                <p className="text-xs text-slate-500 mb-2">
                  Số câu thực dùng (tối đa 40 câu)
                </p>
                <input
                  id="part1-count"
                  type="number"
                  min={0}
                  max={40}
                  value={config.part1Count}
                  onChange={(e) => {
                    const n = Math.max(0, Math.min(40, Number(e.target.value) || 0));
                    updateField('part1Count', n);
                  }}
                  className="w-full px-3.5 py-2 text-sm font-semibold bg-white border border-slate-300 rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="sm:col-span-4">
                <label
                  htmlFor="part1-point"
                  className="block text-sm font-semibold text-slate-800 mb-1"
                >
                  Điểm mỗi câu Phần I
                </label>
                <p className="text-xs text-slate-500 mb-2">Mặc định 0,25 đ</p>
                <input
                  id="part1-point"
                  type="text"
                  inputMode="decimal"
                  value={p1PointText}
                  onChange={(e) => {
                    setP1PointText(e.target.value);
                    const p = parseVnNumber(e.target.value);
                    if (p !== null && p >= 0 && p <= 5) {
                      updateField('part1Point', Math.round(p * 100) / 100);
                    }
                  }}
                  onBlur={() =>
                    handleDecimalBlur(
                      p1PointText,
                      config.part1Point,
                      0,
                      5,
                      setP1PointText,
                      'part1Point'
                    )
                  }
                  className="w-full px-3.5 py-2 text-sm font-semibold bg-white border border-slate-300 rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="sm:col-span-3 text-left sm:text-right pb-2">
                <div className="text-xs text-slate-500">Tổng Phần I</div>
                <div className="text-base font-bold text-slate-900 tabular-nums">
                  {formatVnDecimal(maxScores.part1Max)} đ
                </div>
              </div>
            </div>

            {/* Part II */}
            <div className="pt-4 border-t border-slate-200 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-end">
                <div className="sm:col-span-5">
                  <label
                    htmlFor="part2-count"
                    className="block text-sm font-semibold text-slate-800 mb-1"
                  >
                    Phần II — Trắc nghiệm Đúng / Sai
                  </label>
                  <p className="text-xs text-slate-500 mb-2">
                    Số câu thực dùng (tối đa 8 câu · 1,00 đ/câu)
                  </p>
                  <input
                    id="part2-count"
                    type="number"
                    min={0}
                    max={8}
                    value={config.part2Count}
                    onChange={(e) => {
                      const n = Math.max(0, Math.min(8, Number(e.target.value) || 0));
                      updateField('part2Count', n);
                    }}
                    className="w-full px-3.5 py-2 text-sm font-semibold bg-white border border-slate-300 rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div className="sm:col-span-7 text-left sm:text-right pb-2">
                  <div className="text-xs text-slate-500">Tổng Phần II (mỗi câu 4 ý a, b, c, d)</div>
                  <div className="text-base font-bold text-slate-900 tabular-nums">
                    {formatVnDecimal(maxScores.part2Max)} đ
                  </div>
                </div>
              </div>

              <fieldset className="space-y-2">
                <legend className="text-xs font-semibold text-slate-700">
                  Cách tính điểm mỗi câu Phần II
                </legend>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {(['A', 'B'] as Part2Mode[]).map((mode) => {
                    const selected = config.part2Mode === mode;
                    return (
                      <label
                        key={mode}
                        className={`flex items-start gap-3 p-3.5 rounded-lg border cursor-pointer transition-colors ${
                          selected
                            ? 'bg-blue-50/70 border-blue-600'
                            : 'bg-white border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <input
                          type="radio"
                          name="part2Mode"
                          value={mode}
                          checked={selected}
                          onChange={() => updateField('part2Mode', mode)}
                          className="mt-0.5 accent-blue-700"
                        />
                        <div className="text-xs leading-relaxed">
                          <div className="font-bold text-slate-900">
                            {mode === 'A'
                              ? 'Chế độ A — Lũy tiến chuẩn Bộ GD&ĐT'
                              : 'Chế độ B — Tuyến tính đều nhau'}
                          </div>
                          <div className="text-slate-600 mt-1 tabular-nums">
                            {mode === 'A'
                              ? '1 ý = 0,10 · 2 ý = 0,25 · 3 ý = 0,50 · 4 ý = 1,00'
                              : '1 ý = 0,25 · 2 ý = 0,50 · 3 ý = 0,75 · 4 ý = 1,00'}
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            </div>

            {/* Part III */}
            <div className="pt-4 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-12 gap-4 items-end">
              <div className="sm:col-span-5">
                <label
                  htmlFor="part3-count"
                  className="block text-sm font-semibold text-slate-800 mb-1"
                >
                  Phần III — Trả lời ngắn
                </label>
                <p className="text-xs text-slate-500 mb-2">
                  Số câu thực dùng (tối đa 6 câu)
                </p>
                <input
                  id="part3-count"
                  type="number"
                  min={0}
                  max={6}
                  value={config.part3Count}
                  onChange={(e) => {
                    const n = Math.max(0, Math.min(6, Number(e.target.value) || 0));
                    updateField('part3Count', n);
                  }}
                  className="w-full px-3.5 py-2 text-sm font-semibold bg-white border border-slate-300 rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="sm:col-span-4">
                <label
                  htmlFor="part3-point"
                  className="block text-sm font-semibold text-slate-800 mb-1"
                >
                  Điểm mỗi câu Phần III
                </label>
                <p className="text-xs text-slate-500 mb-2">Mặc định 0,50 đ</p>
                <input
                  id="part3-point"
                  type="text"
                  inputMode="decimal"
                  value={p3PointText}
                  onChange={(e) => {
                    setP3PointText(e.target.value);
                    const p = parseVnNumber(e.target.value);
                    if (p !== null && p >= 0 && p <= 5) {
                      updateField('part3Point', Math.round(p * 100) / 100);
                    }
                  }}
                  onBlur={() =>
                    handleDecimalBlur(
                      p3PointText,
                      config.part3Point,
                      0,
                      5,
                      setP3PointText,
                      'part3Point'
                    )
                  }
                  className="w-full px-3.5 py-2 text-sm font-semibold bg-white border border-slate-300 rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="sm:col-span-3 text-left sm:text-right pb-2">
                <div className="text-xs text-slate-500">Tổng Phần III</div>
                <div className="text-base font-bold text-slate-900 tabular-nums">
                  {formatVnDecimal(maxScores.part3Max)} đ
                </div>
              </div>
            </div>

            {/* Tự luận (TL) */}
            <div className="pt-4 border-t border-slate-200 space-y-3">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <label
                    htmlFor="has-essay-toggle"
                    className="text-sm font-semibold text-slate-900 cursor-pointer"
                  >
                    Có phần Tự luận (TL)
                  </label>
                  <p className="text-xs text-slate-500">
                    Bật để cộng thêm điểm Tự luận khi hậu kiểm (nhập nhanh bằng bàn phím)
                  </p>
                </div>
                <input
                  id="has-essay-toggle"
                  type="checkbox"
                  checked={config.hasEssay}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    const nextEssay = checked && config.essayMaxScore <= 0 ? 2 : config.essayMaxScore;
                    onChangeConfig({
                      ...config,
                      hasEssay: checked,
                      essayMaxScore: nextEssay,
                    });
                    setEssayMaxText(formatVnDecimal(nextEssay));
                  }}
                  className="w-5 h-5 accent-blue-700 rounded cursor-pointer"
                />
              </div>

              {config.hasEssay && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                  <div>
                    <label
                      htmlFor="essay-max-input"
                      className="block text-sm font-semibold text-slate-700 mb-1.5"
                    >
                      Điểm tối đa phần Tự luận (TL)
                    </label>
                    <input
                      id="essay-max-input"
                      type="text"
                      inputMode="decimal"
                      value={essayMaxText}
                      onChange={(e) => {
                        setEssayMaxText(e.target.value);
                        const p = parseVnNumber(e.target.value);
                        if (p !== null && p >= 0 && p <= 10) {
                          updateField('essayMaxScore', Math.round(p * 100) / 100);
                        }
                      }}
                      onBlur={() =>
                        handleDecimalBlur(
                          essayMaxText,
                          config.essayMaxScore,
                          0,
                          10,
                          setEssayMaxText,
                          'essayMaxScore'
                        )
                      }
                      className="w-full px-3.5 py-2 text-sm font-semibold bg-white border border-slate-300 rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                  <div className="flex items-end pb-2 text-xs text-slate-600 tabular-nums">
                    Tổng điểm tối đa = {formatVnDecimal(maxScores.mcMax)} (TN) +{' '}
                    {formatVnDecimal(maxScores.essayMax)} (TL) ={' '}
                    <strong className="ml-1 text-slate-900">
                      {formatVnDecimal(maxScores.grandMax)} đ
                    </strong>
                  </div>
                </div>
              )}
            </div>
          </section>
        </div>

        {/* Right 5 columns: Exam Codes (4 digits) + Next Step CTA */}
        <div className="lg:col-span-5 space-y-6">
          <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-slate-900">
                3. Danh sách mã đề hợp lệ (4 số)
              </h2>
              <button
                type="button"
                onClick={handleQuickNextCode}
                className="text-xs font-semibold text-blue-700 hover:text-blue-900 whitespace-nowrap"
              >
                + Thêm mã kế tiếp
              </button>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              Phiếu chuẩn Bộ GD&ĐT 2025 (CV 1239) sử dụng mã đề gồm đúng 4 chữ số. Những phiếu quét
              có mã đề nằm ngoài danh sách này sẽ được tự động gắn cảnh báo để giáo viên hậu kiểm.
            </p>

            <form onSubmit={handleAddExamCode} className="flex items-center gap-2">
              <label htmlFor="new-exam-code-input" className="sr-only">
                Nhập mã đề 4 chữ số mới
              </label>
              <input
                id="new-exam-code-input"
                type="text"
                inputMode="numeric"
                maxLength={4}
                value={newCode}
                onChange={(e) => {
                  setNewCode(e.target.value.replace(/\D/g, '').slice(0, 4));
                  setCodeError(null);
                }}
                placeholder="Nhập mã đề 4 số (VD: 1105)"
                className="flex-1 px-3.5 py-2.5 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                Thêm mã
              </button>
            </form>

            {codeError && (
              <p role="alert" className="text-xs font-semibold text-red-700">
                {codeError}
              </p>
            )}

            <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
              {config.examCodes.map((code, idx) => (
                <div
                  key={code}
                  className="flex items-center justify-between px-3.5 py-2.5 bg-white hover:bg-slate-50"
                >
                  <div className="flex items-center gap-3">
                    <span className="text-xs text-slate-400 tabular-nums w-5">
                      {idx + 1}.
                    </span>
                    <span className="font-mono text-sm font-bold text-slate-900 tracking-wider">
                      {code}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveExamCode(code)}
                    aria-label={`Xóa mã đề ${code}`}
                    className="inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-md transition-colors"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                    Xóa
                  </button>
                </div>
              ))}
            </div>

            <div className="pt-2 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600 tabular-nums">
              <span>Tổng số câu mỗi mã đề</span>
              <strong className="text-slate-900">
                {config.part1Count + config.part2Count + config.part3Count} câu (
                {config.part1Count} P.I · {config.part2Count} P.II · {config.part3Count} P.III)
              </strong>
            </div>
          </section>

          <div className="bg-white border border-slate-200 rounded-xl p-5 flex items-center justify-between gap-4">
            <div className="text-xs text-slate-600">
              Bước kế tiếp: Nhập bảng đáp án cho{' '}
              <strong className="text-slate-900">{config.examCodes.length} mã đề</strong> hoặc tải
              từ Excel.
            </div>
            <button
              type="button"
              onClick={onNext}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-bold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0"
            >
              Nhập đáp án
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
