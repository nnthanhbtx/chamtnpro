import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Download,
  FileSpreadsheet,
  Sparkles,
  Upload,
  Wand2,
} from 'lucide-react';
import { formatPart3InputDisplay } from '../scoring';
import {
  createEmptyAnswerKey,
  createEmptyPart2Answer,
  type AnswerKey,
  type ExamConfig,
  type Part1Choice,
  type TrueFalseChoice,
} from '../types';
import {
  downloadAnswerKeyTemplate,
  importAnswerKeysFromExcel,
} from '../utils/excelUtils';
import { AiExtractKeyModal } from './AiExtractKeyModal';

interface Step2AnswerKeysProps {
  config: ExamConfig;
  answerKeys: Record<string, AnswerKey>;
  aiKey: string;
  aiModel: string;
  onChangeAnswerKeys: (next: Record<string, AnswerKey>, addedCodes?: string[]) => void;
  onFillSampleKeys: () => void;
  onOpenAiSettings: () => void;
  onPrev: () => void;
  onNext: () => void;
}

const PART1_OPTS: Part1Choice[] = ['A', 'B', 'C', 'D'];
const SUB_ITEMS: Array<'a' | 'b' | 'c' | 'd'> = ['a', 'b', 'c', 'd'];

export const Step2AnswerKeys: React.FC<Step2AnswerKeysProps> = ({
  config,
  answerKeys,
  aiKey,
  aiModel,
  onChangeAnswerKeys,
  onFillSampleKeys,
  onOpenAiSettings,
  onPrev,
  onNext,
}) => {
  const [activeCode, setActiveCode] = useState<string>(config.examCodes[0] || '1101');
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [importFeedback, setImportFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const excelInputRef = useRef<HTMLInputElement>(null);

  const effectiveCode = config.examCodes.includes(activeCode)
    ? activeCode
    : config.examCodes[0] || '1101';

  const currentKey: AnswerKey = useMemo(() => {
    return answerKeys[effectiveCode] || createEmptyAnswerKey(effectiveCode, config);
  }, [answerKeys, effectiveCode, config]);

  const countFilledForCode = (code: string): { filled: number; total: number } => {
    const key = answerKeys[code];
    const total = config.part1Count + config.part2Count * 4 + config.part3Count;
    if (!key) return { filled: 0, total };
    let filled = 0;
    for (let q = 1; q <= config.part1Count; q++) {
      if (key.part1[q]) filled++;
    }
    for (let q = 1; q <= config.part2Count; q++) {
      const p2 = key.part2[q];
      if (p2) {
        SUB_ITEMS.forEach((s) => {
          if (p2[s]) filled++;
        });
      }
    }
    for (let q = 1; q <= config.part3Count; q++) {
      if ((key.part3[q] || '').trim()) filled++;
    }
    return { filled, total };
  };

  const updateKey = (updater: (prev: AnswerKey) => AnswerKey) => {
    const updated = updater(currentKey);
    onChangeAnswerKeys({
      ...answerKeys,
      [effectiveCode]: updated,
    });
  };

  const handleSetPart1 = (q: number, choice: Part1Choice) => {
    updateKey((prev) => ({
      ...prev,
      part1: {
        ...prev.part1,
        [q]: prev.part1[q] === choice ? '' : choice,
      },
    }));
  };

  const handleSetPart2 = (q: number, sub: 'a' | 'b' | 'c' | 'd', val: TrueFalseChoice) => {
    updateKey((prev) => {
      const cur = prev.part2[q] || createEmptyPart2Answer();
      return {
        ...prev,
        part2: {
          ...prev.part2,
          [q]: {
            ...cur,
            [sub]: cur[sub] === val ? '' : val,
          },
        },
      };
    });
  };

  const handleSetPart3 = (q: number, raw: string) => {
    updateKey((prev) => ({
      ...prev,
      part3: {
        ...prev.part3,
        [q]: raw,
      },
    }));
  };

  const handleBlurPart3 = (q: number) => {
    updateKey((prev) => ({
      ...prev,
      part3: {
        ...prev.part3,
        [q]: formatPart3InputDisplay(prev.part3[q] || ''),
      },
    }));
  };

  const handleExcelUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const result = await importAnswerKeysFromExcel(file, config, answerKeys);
      const addedCodes = result.importedCodes.filter((c) => !config.examCodes.includes(c));
      onChangeAnswerKeys(result.answerKeys, addedCodes);
      if (result.importedCodes[0]) {
        setActiveCode(result.importedCodes[0]);
      }
      setImportFeedback({
        type: 'success',
        message: `Đã nhập thành công ${result.importedCells} ô đáp án cho ${result.importedCodes.length} mã đề (${result.importedCodes.join(', ')}).`,
      });
    } catch (err) {
      setImportFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Không thể đọc file đáp án Excel/CSV.',
      });
    } finally {
      e.target.value = '';
    }
  };

  const activeStats = countFilledForCode(effectiveCode);

  return (
    <div className="space-y-6">
      {/* Page Title & Action Toolbar */}
      <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
            Đáp án nhiều mã đề
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Chọn từng mã đề để nhập trực tiếp hoặc nhập hàng loạt từ file Excel (.xlsx / .csv).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => downloadAnswerKeyTemplate(config, answerKeys)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
          >
            <Download className="w-4 h-4 text-slate-600" aria-hidden="true" />
            Tải file Excel mẫu đáp án
          </button>

          <button
            type="button"
            onClick={() => excelInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 transition-colors whitespace-nowrap"
          >
            <Upload className="w-4 h-4 text-emerald-700" aria-hidden="true" />
            Nhập đáp án từ Excel (.xlsx/.csv)
          </button>

          <button
            type="button"
            onClick={() => setAiModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-semibold text-blue-800 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors whitespace-nowrap"
          >
            <Sparkles className="w-4 h-4 text-blue-700" aria-hidden="true" />
            {aiKey ? 'Bóc đáp án tự động (AI)' : 'Bóc đáp án PDF/Word/Ảnh (AI tùy chọn)'}
          </button>

          <button
            type="button"
            onClick={onFillSampleKeys}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-semibold text-slate-700 bg-slate-100 border border-slate-200 rounded-lg hover:bg-slate-200 transition-colors whitespace-nowrap"
          >
            <Wand2 className="w-4 h-4 text-slate-600" aria-hidden="true" />
            Tạo đáp án mẫu nhanh
          </button>
        </div>

        <input
          ref={excelInputRef}
          type="file"
          accept=".xlsx,.xls,.csv"
          onChange={handleExcelUpload}
          className="hidden"
          aria-label="Chọn file Excel hoặc CSV đáp án"
        />
      </div>

      {importFeedback && (
        <div
          role="status"
          className={`px-4 py-3 rounded-lg border text-sm font-medium flex items-center justify-between gap-3 ${
            importFeedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          <span className="inline-flex items-center gap-2">
            <FileSpreadsheet className="w-4 h-4 shrink-0" aria-hidden="true" />
            {importFeedback.message}
          </span>
          <button
            type="button"
            onClick={() => setImportFeedback(null)}
            className="text-xs font-semibold underline shrink-0"
          >
            Đóng
          </button>
        </div>
      )}

      {/* Exam Code Tabs */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div
          role="tablist"
          aria-label="Danh sách mã đề"
          className="flex items-center gap-1.5 p-2.5 bg-slate-50 border-b border-slate-200 overflow-x-auto"
        >
          {config.examCodes.map((code) => {
            const isSelected = code === effectiveCode;
            const stats = countFilledForCode(code);
            const isDone = stats.total > 0 && stats.filled === stats.total;
            return (
              <button
                key={code}
                role="tab"
                type="button"
                aria-selected={isSelected}
                onClick={() => setActiveCode(code)}
                className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-bold transition-colors whitespace-nowrap shrink-0 ${
                  isSelected
                    ? 'bg-blue-700 text-white shadow-sm'
                    : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                }`}
              >
                <span className="font-mono tracking-wider">Mã {code}</span>
                <span
                  className={`text-xs font-semibold tabular-nums ${
                    isSelected
                      ? 'text-blue-100'
                      : isDone
                        ? 'text-emerald-700'
                        : 'text-slate-500'
                  }`}
                >
                  ({stats.filled}/{stats.total})
                </span>
              </button>
            );
          })}
        </div>

        {/* Active Exam Code Editor */}
        <div className="p-5 sm:p-6 space-y-8">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-200 text-sm">
            <div className="font-bold text-slate-900">
              Bảng đáp án mã đề{' '}
              <span className="font-mono text-blue-700">{effectiveCode}</span>
            </div>
            <div className="text-xs text-slate-600 tabular-nums">
              Đã nhập <strong className="text-slate-900">{activeStats.filled}</strong> /{' '}
              {activeStats.total} ý đáp án
            </div>
          </div>

          {/* PHẦN I */}
          {config.part1Count > 0 && (
            <section className="space-y-3">
              <div className="flex items-baseline justify-between">
                <h2 className="text-base font-bold text-slate-900">
                  Phần I — Trắc nghiệm nhiều phương án lựa chọn ({config.part1Count} câu)
                </h2>
                <span className="text-xs text-slate-500">Bấm chọn A / B / C / D</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                {Array.from({ length: config.part1Count }, (_, idx) => {
                  const q = idx + 1;
                  const val = currentKey.part1[q] || '';
                  return (
                    <div
                      key={q}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-200 bg-slate-50/60"
                    >
                      <span className="text-xs font-bold font-mono text-slate-700 w-12 shrink-0">
                        Câu {String(q).padStart(2, '0')}
                      </span>
                      <div className="flex items-center gap-1">
                        {PART1_OPTS.map((opt) => {
                          const active = val === opt;
                          return (
                            <button
                              key={opt}
                              type="button"
                              onClick={() => handleSetPart1(q, opt)}
                              aria-label={`Mã đề ${effectiveCode} Phần 1 Câu ${q} chọn ${opt}`}
                              aria-pressed={active}
                              className={`w-9 h-9 rounded-md text-xs font-bold transition-colors ${
                                active
                                  ? 'bg-blue-700 text-white'
                                  : 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-100'
                              }`}
                            >
                              {opt}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* PHẦN II */}
          {config.part2Count > 0 && (
            <section className="space-y-3 pt-4 border-t border-slate-200">
              <div className="flex items-baseline justify-between">
                <h2 className="text-base font-bold text-slate-900">
                  Phần II — Trắc nghiệm Đúng / Sai ({config.part2Count} câu)
                </h2>
                <span className="text-xs text-slate-500">Chọn Đ (Đúng) hoặc S (Sai) cho từng ý a–d</span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
                {Array.from({ length: config.part2Count }, (_, idx) => {
                  const q = idx + 1;
                  const ans = currentKey.part2[q] || createEmptyPart2Answer();
                  return (
                    <div
                      key={q}
                      className="rounded-lg border border-slate-200 bg-white overflow-hidden"
                    >
                      <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-800">
                        Câu {q}
                      </div>
                      <div className="divide-y divide-slate-100">
                        {SUB_ITEMS.map((sub) => {
                          const subVal = ans[sub];
                          return (
                            <div
                              key={sub}
                              className="flex items-center justify-between px-3.5 py-2"
                            >
                              <span className="text-sm font-mono font-semibold text-slate-700">
                                Ý {sub})
                              </span>
                              <div className="flex items-center gap-1.5">
                                {(['Đ', 'S'] as TrueFalseChoice[]).map((tf) => {
                                  const isPicked = subVal === tf;
                                  return (
                                    <button
                                      key={tf}
                                      type="button"
                                      onClick={() => handleSetPart2(q, sub, tf)}
                                      aria-label={`Mã đề ${effectiveCode} Phần 2 Câu ${q} ý ${sub} chọn ${tf === 'Đ' ? 'Đúng' : 'Sai'}`}
                                      aria-pressed={isPicked}
                                      className={`w-11 h-9 rounded-md text-xs font-bold transition-colors ${
                                        isPicked
                                          ? tf === 'Đ'
                                            ? 'bg-emerald-700 text-white'
                                            : 'bg-red-700 text-white'
                                          : 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-100'
                                      }`}
                                    >
                                      {tf}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* PHẦN III */}
          {config.part3Count > 0 && (
            <section className="space-y-3 pt-4 border-t border-slate-200">
              <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1">
                <h2 className="text-base font-bold text-slate-900">
                  Phần III — Trắc nghiệm trả lời ngắn ({config.part3Count} câu)
                </h2>
                <span className="text-xs text-slate-500">
                  Nhập số dùng dấu phẩy (2,5) hoặc chấm (2.5) — tự động chuẩn hóa so khớp hai chiều
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {Array.from({ length: config.part3Count }, (_, idx) => {
                  const q = idx + 1;
                  const val = currentKey.part3[q] || '';
                  return (
                    <div key={q} className="space-y-1.5">
                      <label
                        htmlFor={`p3-key-${effectiveCode}-${q}`}
                        className="block text-xs font-bold text-slate-700"
                      >
                        Câu {q} (Phần III)
                      </label>
                      <input
                        id={`p3-key-${effectiveCode}-${q}`}
                        type="text"
                        inputMode="decimal"
                        value={val}
                        onChange={(e) => handleSetPart3(q, e.target.value)}
                        onBlur={() => handleBlurPart3(q)}
                        placeholder="VD: 2,5 hoặc -1,25"
                        className="w-full px-3.5 py-2.5 text-sm font-mono font-semibold bg-white border border-slate-300 rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      </div>

      {/* Footer Navigation */}
      <div className="flex items-center justify-between gap-4 pt-2">
        <button
          type="button"
          onClick={onPrev}
          className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          Quay lại Cấu hình
        </button>
        <button
          type="button"
          onClick={onNext}
          className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-bold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors"
        >
          Tiếp tục: Tải bài làm học sinh
          <ArrowRight className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      <AiExtractKeyModal
        isOpen={aiModalOpen}
        aiKey={aiKey}
        aiModel={aiModel}
        config={config}
        onClose={() => setAiModalOpen(false)}
        onOpenAiSettings={onOpenAiSettings}
        onApplyExtractedKeys={(extractedKeys, selectedCodes) => {
          const merged: Record<string, AnswerKey> = {
            ...answerKeys,
            ...extractedKeys,
          };
          const addedCodes = selectedCodes.filter((c) => !config.examCodes.includes(c));
          onChangeAnswerKeys(merged, addedCodes);
          if (selectedCodes[0]) {
            setActiveCode(selectedCodes[0]);
          }
          setImportFeedback({
            type: 'success',
            message: `Đã áp dụng đáp án AI cho ${selectedCodes.length} mã đề (${selectedCodes.join(', ')}). Vui lòng rà soát nhanh trước khi sang Bước 3.`,
          });
        }}
      />
    </div>
  );
};
