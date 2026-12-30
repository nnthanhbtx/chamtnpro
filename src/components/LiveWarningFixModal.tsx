import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Crop,
  Eye,
  Play,
  Trash2,
  X,
} from 'lucide-react';
import {
  formatPart3InputDisplay,
  formatVnDecimal,
  scoreStudentSheet,
} from '../scoring';
import {
  CROP_RECT_EXAM_CODE,
  getNormalizedCropRectForWarning,
  mapTemplateRectToImageRect,
  RENDER_25X_WIDTH,
} from '../render/layoutMath';
import {
  extractRegionCropDataUrl,
  renderSheet25xToCanvas,
} from '../render/sheetRenderer';
import {
  createEmptyPart2Answer,
  type AnswerKey,
  type ExamConfig,
  type OmrWarning,
  type Part1Choice,
  type StudentSheet,
  type TrueFalseChoice,
} from '../types';
import { useSheetImageUrl } from '../utils/sheetImageResolver';

interface LiveWarningFixModalProps {
  sheet: StudentSheet;
  reasons: string[];
  actionableWarnings: OmrWarning[];
  config: ExamConfig;
  answerKeys: Record<string, AnswerKey>;
  mode: 'warning' | 'edit';
  onUpdateSheet: (updater: (prev: StudentSheet) => StudentSheet) => void;
  onDiscardSheet: () => void;
  onResumeScanning: () => void;
}

interface CropPreviewItem {
  key: string;
  warning: OmrWarning;
  dataUrl: string;
}

const P1_OPTS: Part1Choice[] = ['A', 'B', 'C', 'D'];

export const LiveWarningFixModal: React.FC<LiveWarningFixModalProps> = ({
  sheet,
  reasons,
  actionableWarnings,
  config,
  answerKeys,
  mode,
  onUpdateSheet,
  onDiscardSheet,
  onResumeScanning,
}) => {
  const resolvedUrl = useSheetImageUrl(sheet);
  const [crops, setCrops] = useState<CropPreviewItem[]>([]);
  const [showFullSheet, setShowFullSheet] = useState(false);
  const [fullSheetUrl, setFullSheetUrl] = useState('');

  const score = useMemo(
    () => scoreStudentSheet(sheet, config, answerKeys),
    [sheet, config, answerKeys]
  );
  const answerKey = answerKeys[sheet.detectedExamCode.trim()];

  const warningsToCrop = useMemo(() => {
    const list: OmrWarning[] = [...actionableWarnings];
    if (
      !config.examCodes.includes(sheet.detectedExamCode.trim()) &&
      !list.some((w) => w.code === 'ERR_CODE' || w.code === 'INVALID_EXAM_CODE')
    ) {
      list.unshift({
        code: 'ERR_CODE',
        message: `Mã đề "${sheet.detectedExamCode || '(trống)'}" không hợp lệ.`,
        section: 'meta',
      });
    }
    // Nếu đang ở chế độ sửa phiếu sạch mà không có cảnh báo -> hiển thị cắt cột Mã đề để đối chiếu
    if (list.length === 0) {
      list.push({
        code: 'ERR_CODE',
        message: `Đối chiếu cột Mã đề (đang nhận: ${sheet.detectedExamCode || '----'})`,
        section: 'meta',
      });
    }
    return list.slice(0, 6);
  }, [actionableWarnings, config.examCodes, sheet.detectedExamCode]);

  const cropSig = warningsToCrop
    .map((w) => `${w.code}:${w.section}:${w.questionNumber ?? ''}:${w.subItem ?? ''}`)
    .join('|');

  useEffect(() => {
    let active = true;
    if (!resolvedUrl) {
      setCrops([]);
      return;
    }

    void Promise.all(
      warningsToCrop.map(async (w, idx) => {
        const tplRect =
          w.code === 'CLIPPED' || w.code === 'LOW_CONFIDENCE'
            ? CROP_RECT_EXAM_CODE
            : getNormalizedCropRectForWarning(w);
        const rect = mapTemplateRectToImageRect(tplRect, sheet.omrMeta?.diagnostics);
        const dataUrl = await extractRegionCropDataUrl(
          resolvedUrl,
          sheet.rotation,
          rect,
          w.section === 'meta' ? 240 : 340
        );
        return {
          key: `${w.code}-${w.section}-${w.questionNumber ?? idx}-${w.subItem ?? ''}`,
          warning: w,
          dataUrl,
        };
      })
    ).then((items) => {
      if (active) setCrops(items);
    });

    return () => {
      active = false;
    };
  }, [resolvedUrl, sheet.rotation, cropSig]);

  // Kết xuất ảnh phiếu 2.5x bằng sheetRenderer.ts khi giáo viên bấm "Xem toàn phiếu đã chấm"
  useEffect(() => {
    if (!showFullSheet || !resolvedUrl) {
      setFullSheetUrl('');
      return;
    }
    let active = true;
    void renderSheet25xToCanvas({
      sheet: { ...sheet, imageDataUrl: resolvedUrl },
      config,
      answerKeys,
      targetWidth: Math.min(900, RENDER_25X_WIDTH),
      showDiagnostics: false,
    }).then((canvas) => {
      if (active) {
        setFullSheetUrl(canvas.toDataURL('image/jpeg', 0.9));
      }
      canvas.width = 0;
      canvas.height = 0;
    });
    return () => {
      active = false;
    };
  }, [showFullSheet, resolvedUrl, sheet, config, answerKeys]);

  const handleFixExamCode = (code: string) => {
    onUpdateSheet((prev) => ({
      ...prev,
      detectedExamCode: code,
      isManuallyEdited: true,
      warnings: prev.warnings.filter(
        (w) => w.code !== 'ERR_CODE' && w.code !== 'INVALID_EXAM_CODE'
      ),
    }));
  };

  const handleFixPart1 = (q: number, choice: Part1Choice) => {
    onUpdateSheet((prev) => ({
      ...prev,
      isManuallyEdited: true,
      answers: {
        ...prev.answers,
        part1: {
          ...prev.answers.part1,
          [q]: prev.answers.part1[q] === choice ? '' : choice,
        },
      },
      warnings: prev.warnings.filter(
        (w) => !(w.section === 'part1' && w.questionNumber === q)
      ),
    }));
  };

  const handleFixPart2 = (
    q: number,
    sub: 'a' | 'b' | 'c' | 'd',
    choice: TrueFalseChoice
  ) => {
    onUpdateSheet((prev) => {
      const cur = prev.answers.part2[q] || createEmptyPart2Answer();
      return {
        ...prev,
        isManuallyEdited: true,
        answers: {
          ...prev.answers,
          part2: {
            ...prev.answers.part2,
            [q]: {
              ...cur,
              [sub]: cur[sub] === choice ? '' : choice,
            },
          },
        },
        warnings: prev.warnings.filter(
          (w) => !(w.section === 'part2' && w.questionNumber === q && w.subItem === sub)
        ),
      };
    });
  };

  const handleFixPart3 = (q: number, val: string, format = false) => {
    onUpdateSheet((prev) => ({
      ...prev,
      isManuallyEdited: true,
      answers: {
        ...prev.answers,
        part3: {
          ...prev.answers.part3,
          [q]: format ? formatPart3InputDisplay(val) : val,
        },
      },
      warnings: prev.warnings.filter(
        (w) => !(w.section === 'part3' && w.questionNumber === q)
      ),
    }));
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="live-warning-modal-title"
      className="fixed inset-0 z-50 bg-slate-950/75 flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div className="bg-white w-full sm:max-w-xl max-h-[92vh] rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div
          className={`px-4 py-3.5 border-b flex items-start justify-between gap-3 ${
            mode === 'warning'
              ? 'bg-amber-50 border-amber-200'
              : 'bg-slate-50 border-slate-200'
          }`}
        >
          <div className="flex items-start gap-2.5 min-w-0">
            {mode === 'warning' ? (
              <AlertTriangle
                className="w-5 h-5 text-amber-700 shrink-0 mt-0.5"
                aria-hidden="true"
              />
            ) : (
              <CheckCircle2
                className="w-5 h-5 text-blue-700 shrink-0 mt-0.5"
                aria-hidden="true"
              />
            )}
            <div className="min-w-0">
              <h2
                id="live-warning-modal-title"
                className="text-sm sm:text-base font-extrabold text-slate-900"
              >
                {mode === 'warning'
                  ? 'Tạm dừng quét — Phiếu có cảnh báo cần xác nhận'
                  : 'Sửa nhanh kết quả phiếu vừa quét'}
              </h2>
              <p className="text-xs text-slate-600 mt-0.5 tabular-nums">
                TỔNG BÀI:{' '}
                <strong className="text-red-700">
                  {formatVnDecimal(score.grandTotalScore)} / {formatVnDecimal(score.maxGrandScore)} đ
                </strong>{' '}
                · Mã đề: <strong className="font-mono">{sheet.detectedExamCode || '----'}</strong>{' '}
                · P.I {formatVnDecimal(score.part1Score)} · P.II {formatVnDecimal(score.part2Score)} · P.III{' '}
                {formatVnDecimal(score.part3Score)}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onResumeScanning}
            aria-label="Đóng và tiếp tục quét"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="p-4 overflow-y-auto flex-1 space-y-4">
          {/* Tóm tắt nguyên nhân cảnh báo */}
          {reasons.length > 0 && (
            <div className="p-3 rounded-lg bg-amber-50/80 border border-amber-200 space-y-1">
              <div className="text-xs font-bold text-amber-950">
                Lý do hệ thống tạm dừng ({reasons.length}):
              </div>
              <ul className="text-xs text-amber-900 list-disc pl-4 space-y-0.5">
                {reasons.map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Chuyển đổi giữa Ảnh cắt phóng to vùng nghi vấn và Toàn phiếu 2.5x */}
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
              <Crop className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
              Ảnh cắt phóng to vùng cần đối chiếu
            </span>
            <button
              type="button"
              onClick={() => setShowFullSheet((v) => !v)}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
            >
              <Eye className="w-3.5 h-3.5" aria-hidden="true" />
              {showFullSheet ? 'Ẩn toàn phiếu' : 'Xem toàn phiếu 2.5x'}
            </button>
          </div>

          {showFullSheet && (
            <div className="rounded-xl border border-slate-200 bg-slate-100 p-2 flex items-center justify-center">
              {fullSheetUrl ? (
                <img
                  src={fullSheetUrl}
                  alt="Ảnh toàn phiếu đã chấm 2.5x"
                  className="max-h-80 w-auto object-contain rounded shadow bg-white"
                />
              ) : (
                <span className="text-xs text-slate-500 py-8">
                  Đang kết xuất ảnh phiếu 2.5x...
                </span>
              )}
            </div>
          )}

          {/* Danh sách ảnh cắt phóng to + nút chạm sửa ngay */}
          <div className="space-y-2.5">
            {crops.map(({ key, warning, dataUrl }) => {
              const isCodeWarn =
                warning.section === 'meta' &&
                (warning.code === 'ERR_CODE' ||
                  warning.code === 'INVALID_EXAM_CODE' ||
                  warning.code === 'CLIPPED' ||
                  warning.code === 'LOW_CONFIDENCE');

              return (
                <div
                  key={key}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 flex flex-col sm:flex-row sm:items-center gap-3"
                >
                  {dataUrl ? (
                    <img
                      src={dataUrl}
                      alt={`Ảnh phóng to: ${warning.message}`}
                      className="w-full sm:w-40 max-h-28 object-contain rounded-lg border border-slate-200 bg-white shrink-0"
                    />
                  ) : (
                    <div className="w-full sm:w-40 h-20 rounded-lg border border-slate-200 bg-white flex items-center justify-center text-[11px] text-slate-400 shrink-0">
                      Đang cắt ảnh...
                    </div>
                  )}

                  <div className="flex-1 min-w-0 space-y-2">
                    <p className="text-xs font-bold text-slate-900 leading-snug">
                      {warning.message}
                    </p>

                    {isCodeWarn && (
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {config.examCodes.map((code) => (
                            <button
                              key={code}
                              type="button"
                              onClick={() => handleFixExamCode(code)}
                              className={`px-2.5 py-1.5 text-xs font-mono font-bold rounded-lg border transition-colors ${
                                sheet.detectedExamCode === code
                                  ? 'bg-blue-700 text-white border-blue-700'
                                  : 'bg-white text-slate-800 border-slate-300 hover:bg-blue-50'
                              }`}
                            >
                              {code}
                            </button>
                          ))}
                        </div>
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={4}
                          aria-label="Nhập mã đề 4 số"
                          value={sheet.detectedExamCode}
                          onChange={(e) =>
                            handleFixExamCode(e.target.value.replace(/\D/g, '').slice(0, 4))
                          }
                          placeholder="Hoặc gõ mã đề 4 số"
                          className="w-40 px-2.5 py-1 text-xs font-mono font-bold bg-white border border-slate-300 rounded-md"
                        />
                      </div>
                    )}

                    {warning.section === 'part1' && warning.questionNumber && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] font-semibold text-slate-600">
                          P.I C{warning.questionNumber}
                          {answerKey?.part1[warning.questionNumber]
                            ? ` (ĐÁ: ${answerKey.part1[warning.questionNumber]})`
                            : ''}
                          :
                        </span>
                        {P1_OPTS.map((opt) => {
                          const picked = sheet.answers.part1[warning.questionNumber!] === opt;
                          return (
                            <button
                              key={opt}
                              type="button"
                              aria-label={`Chọn P.I Câu ${warning.questionNumber} đáp án ${opt}`}
                              onClick={() => handleFixPart1(warning.questionNumber!, opt)}
                              className={`w-9 h-9 rounded-lg text-xs font-extrabold border transition-colors ${
                                picked
                                  ? 'bg-blue-700 text-white border-blue-700'
                                  : 'bg-white text-slate-900 border-slate-300 hover:bg-blue-50'
                              }`}
                            >
                              {opt}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {warning.section === 'part2' && warning.questionNumber && warning.subItem && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] font-semibold text-slate-600">
                          P.II C{warning.questionNumber}
                          {warning.subItem}:
                        </span>
                        {(['Đ', 'S'] as TrueFalseChoice[]).map((tf) => {
                          const picked =
                            sheet.answers.part2[warning.questionNumber!]?.[warning.subItem!] === tf;
                          return (
                            <button
                              key={tf}
                              type="button"
                              onClick={() =>
                                handleFixPart2(warning.questionNumber!, warning.subItem!, tf)
                              }
                              className={`px-3.5 py-1.5 rounded-lg text-xs font-extrabold border transition-colors ${
                                picked
                                  ? 'bg-blue-700 text-white border-blue-700'
                                  : 'bg-white text-slate-900 border-slate-300 hover:bg-blue-50'
                              }`}
                            >
                              {tf === 'Đ' ? 'Đúng (Đ)' : 'Sai (S)'}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {warning.section === 'part3' && warning.questionNumber && (
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          inputMode="decimal"
                          aria-label={`Sửa Phần 3 Câu ${warning.questionNumber}`}
                          value={sheet.answers.part3[warning.questionNumber] || ''}
                          onChange={(e) =>
                            handleFixPart3(warning.questionNumber!, e.target.value, false)
                          }
                          onBlur={(e) =>
                            handleFixPart3(warning.questionNumber!, e.target.value, true)
                          }
                          placeholder="VD: -1,5"
                          className="w-36 px-2.5 py-1.5 text-sm font-mono font-bold bg-white border border-slate-300 rounded-lg"
                        />
                        {answerKey?.part3[warning.questionNumber] && (
                          <span className="text-xs text-slate-600">
                            ĐÁ:{' '}
                            <strong className="font-mono text-slate-900">
                              {formatPart3InputDisplay(answerKey.part3[warning.questionNumber])}
                            </strong>
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onDiscardSheet}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs sm:text-sm font-bold text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 transition-colors"
          >
            <Trash2 className="w-4 h-4" aria-hidden="true" />
            Hủy bài này
          </button>

          <button
            type="button"
            onClick={onResumeScanning}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-extrabold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors shadow-sm"
          >
            <Play className="w-4 h-4" aria-hidden="true" />
            Quét bài tiếp
          </button>
        </div>
      </div>
    </div>
  );
};
