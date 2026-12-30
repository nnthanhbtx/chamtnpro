import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Crop,
  FileWarning,
  Loader2,
  PenLine,
  Scale,
  Scissors,
  Sparkles,
} from 'lucide-react';
import type { HandwrittenAiSuggestion } from '../services/geminiParsers';
import { readHandwrittenCropsWithGemini } from '../services/geminiService';
import { formatPart3InputDisplay, formatVnDecimal } from '../scoring';
import {
  CROP_RECT_SCORE_BOX,
  CROP_RECT_STUDENT_NAME,
  getNormalizedCropRectForWarning,
  mapTemplateRectToImageRect,
  type SheetAnomalyReport,
} from '../render/layoutMath';
import { extractRegionCropDataUrl } from '../render/sheetRenderer';
import type {
  AnswerKey,
  ExamConfig,
  OmrWarning,
  Part1Choice,
  SheetScoreBreakdown,
  StudentSheet,
  TrueFalseChoice,
} from '../types';
import { useSheetImageUrl } from '../utils/sheetImageResolver';

interface AnomalySummaryStripProps {
  anomalies: SheetAnomalyReport;
  sheets: StudentSheet[];
  onSelectSheet: (sheetId: string) => void;
  onFilterHasEssay: () => void;
  onFilterDiscrepancy: () => void;
}

/**
 * Thanh tóm tắt bất thường toàn bộ lô phiếu ở Bước 4:
 * Trùng bài (SBD/tên), Cắt mép, Sai mã đề, Có TL > 0, Lệch điểm viết tay >= 0,25đ
 */
export const AnomalySummaryStrip: React.FC<AnomalySummaryStripProps> = ({
  anomalies,
  sheets,
  onSelectSheet,
  onFilterHasEssay,
  onFilterDiscrepancy,
}) => {
  const hasAny =
    anomalies.duplicateSheetIds.length > 0 ||
    anomalies.clippedSheetIds.length > 0 ||
    anomalies.invalidExamCodeSheetIds.length > 0 ||
    anomalies.essayPositiveSheetIds.length > 0 ||
    anomalies.handwrittenMismatchSheetIds.length > 0;

  if (!hasAny) return null;

  const findLabel = (id: string) => {
    const s = sheets.find((item) => item.id === id);
    if (!s) return id;
    return s.detectedSbd ? `SBD ${s.detectedSbd}` : `Trang ${s.pageNumber}`;
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs font-bold text-slate-900">
          Tóm tắt bất thường & cần đối chiếu nhanh
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {anomalies.duplicateSheetIds.length > 0 && (
            <button
              type="button"
              onClick={() => onSelectSheet(anomalies.duplicateSheetIds[0])}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-purple-200 bg-purple-50 text-purple-900 font-semibold hover:bg-purple-100"
            >
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              Trùng bài: {anomalies.duplicateSheetIds.length}
            </button>
          )}
          {anomalies.clippedSheetIds.length > 0 && (
            <button
              type="button"
              onClick={() => onSelectSheet(anomalies.clippedSheetIds[0])}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-orange-200 bg-orange-50 text-orange-900 font-semibold hover:bg-orange-100"
            >
              <Scissors className="w-3.5 h-3.5" aria-hidden="true" />
              Cắt mép: {anomalies.clippedSheetIds.length}
            </button>
          )}
          {anomalies.invalidExamCodeSheetIds.length > 0 && (
            <button
              type="button"
              onClick={() => onSelectSheet(anomalies.invalidExamCodeSheetIds[0])}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-red-200 bg-red-50 text-red-900 font-semibold hover:bg-red-100"
            >
              <FileWarning className="w-3.5 h-3.5" aria-hidden="true" />
              Sai mã đề: {anomalies.invalidExamCodeSheetIds.length}
            </button>
          )}
          {anomalies.handwrittenMismatchSheetIds.length > 0 && (
            <button
              type="button"
              onClick={() => {
                onFilterDiscrepancy();
                onSelectSheet(anomalies.handwrittenMismatchSheetIds[0]);
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-amber-300 bg-amber-50 text-amber-950 font-semibold hover:bg-amber-100"
            >
              <Scale className="w-3.5 h-3.5" aria-hidden="true" />
              Lệch điểm viết tay (≥0,25đ): {anomalies.handwrittenMismatchSheetIds.length}
            </button>
          )}
          {anomalies.essayPositiveSheetIds.length > 0 && (
            <button
              type="button"
              onClick={onFilterHasEssay}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-blue-200 bg-blue-50 text-blue-900 font-semibold hover:bg-blue-100"
            >
              <PenLine className="w-3.5 h-3.5" aria-hidden="true" />
              Có TL &gt; 0: {anomalies.essayPositiveSheetIds.length}
            </button>
          )}
        </div>
      </div>

      {anomalies.duplicateGroups.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-purple-900 bg-purple-50/70 rounded-lg px-2.5 py-1.5">
          <span className="font-bold">Chi tiết trùng:</span>
          {anomalies.duplicateGroups.map((g, idx) => (
            <span key={`${g.reason}-${g.value}-${idx}`} className="inline-flex items-center gap-1">
              <span>
                {g.reason === 'sbd' ? `SBD ${g.value}` : `Tên "${g.value}"`} (
                {g.sheetIds.map((id, i) => (
                  <React.Fragment key={id}>
                    {i > 0 && ', '}
                    <button
                      type="button"
                      onClick={() => onSelectSheet(id)}
                      className="underline font-semibold hover:text-purple-700"
                    >
                      {findLabel(id)}
                    </button>
                  </React.Fragment>
                ))}
                )
              </span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
};

interface SuspiciousCropsPanelProps {
  sheet: StudentSheet;
  config: ExamConfig;
  answerKey: AnswerKey | undefined;
  onFixExamCode: (code: string) => void;
  onFixPart1: (q: number, choice: Part1Choice) => void;
  onFixPart2: (q: number, sub: 'a' | 'b' | 'c' | 'd', choice: TrueFalseChoice) => void;
  onFixPart3: (q: number, value: string, format?: boolean) => void;
}

interface CropItem {
  key: string;
  warning: OmrWarning;
  dataUrl: string;
}

const P1_OPTS: Part1Choice[] = ['A', 'B', 'C', 'D'];

/**
 * Ảnh cắt phóng to đúng từng vùng nghi vấn (câu tô đúp/mờ, Phần III nhạt, cột Mã đề lỗi)
 * kèm nút chạm 1 lần để sửa ngay không cần dò tìm trên cả trang phiếu
 */
export const SuspiciousCropsPanel: React.FC<SuspiciousCropsPanelProps> = ({
  sheet,
  config,
  answerKey,
  onFixExamCode,
  onFixPart1,
  onFixPart2,
  onFixPart3,
}) => {
  const [crops, setCrops] = useState<CropItem[]>([]);
  const resolvedImageUrl = useSheetImageUrl(sheet);

  const actionableWarnings = sheet.warnings.filter(
    (w) =>
      w.code === 'WARN_DOUBLE' ||
      w.code === 'BLANK' ||
      w.code === 'AMBIGUOUS_BUBBLE' ||
      w.code === 'ERR_CODE' ||
      w.code === 'INVALID_EXAM_CODE' ||
      w.code === 'MISSING_SBD'
  );

  // Nếu mã đề chưa có trong danh sách hợp lệ nhưng chưa có warning ERR_CODE -> bổ sung để hiện ảnh cắt cột Mã đề
  const displayWarnings: OmrWarning[] = [...actionableWarnings];
  if (
    !config.examCodes.includes(sheet.detectedExamCode.trim()) &&
    !displayWarnings.some((w) => w.code === 'ERR_CODE' || w.code === 'INVALID_EXAM_CODE')
  ) {
    displayWarnings.unshift({
      code: 'ERR_CODE',
      message: `Mã đề "${sheet.detectedExamCode || '(trống)'}" chưa hợp lệ.`,
      section: 'meta',
    });
  }

  const warningSignature = displayWarnings
    .map((w) => `${w.code}:${w.section}:${w.questionNumber ?? ''}:${w.subItem ?? ''}`)
    .join('|');

  useEffect(() => {
    let active = true;
    if (!resolvedImageUrl || displayWarnings.length === 0) {
      setCrops([]);
      return;
    }

    const capped = displayWarnings.slice(0, 6);
    void Promise.all(
      capped.map(async (w, idx) => {
        const tplRect = getNormalizedCropRectForWarning(w);
        const rect = mapTemplateRectToImageRect(tplRect, sheet.omrMeta?.diagnostics);
        const url = await extractRegionCropDataUrl(
          resolvedImageUrl,
          sheet.rotation,
          rect,
          w.section === 'meta' ? 220 : 320
        );
        return {
          key: `${w.code}-${w.section}-${w.questionNumber ?? idx}-${w.subItem ?? ''}`,
          warning: w,
          dataUrl: url,
        };
      })
    ).then((items) => {
      if (active) setCrops(items);
    });

    return () => {
      active = false;
    };
  }, [sheet.id, resolvedImageUrl, sheet.rotation, warningSignature]);

  if (displayWarnings.length === 0) return null;

  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-bold text-amber-950">
          <Crop className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />
          Ảnh cắt vùng nghi vấn — Chạm 1 lần để sửa nhanh ({displayWarnings.length})
        </div>
      </div>

      <div className="space-y-2">
        {crops.map(({ key, warning, dataUrl }) => {
          const isExamCodeIssue =
            warning.section === 'meta' &&
            (warning.code === 'ERR_CODE' || warning.code === 'INVALID_EXAM_CODE');

          return (
            <div
              key={key}
              className="bg-white border border-amber-200 rounded-lg p-2.5 flex flex-col sm:flex-row sm:items-center gap-2.5"
            >
              {dataUrl && (
                <img
                  src={dataUrl}
                  alt={`Ảnh phóng to vùng nghi vấn: ${warning.message}`}
                  className="w-full sm:w-36 max-h-24 object-contain rounded border border-slate-200 bg-slate-50 shrink-0"
                />
              )}

              <div className="flex-1 min-w-0 space-y-1.5">
                <div className="text-xs font-semibold text-slate-900 leading-snug">
                  {warning.message}
                </div>

                {/* Sửa nhanh Mã đề */}
                {isExamCodeIssue && config.examCodes.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="text-[11px] font-semibold text-slate-500 mr-1">
                      Chọn mã đề:
                    </span>
                    {config.examCodes.map((code) => (
                      <button
                        key={code}
                        type="button"
                        onClick={() => onFixExamCode(code)}
                        className="px-2 py-1 text-xs font-mono font-bold rounded border border-blue-300 bg-blue-50 text-blue-800 hover:bg-blue-700 hover:text-white transition-colors"
                      >
                        {code}
                      </button>
                    ))}
                  </div>
                )}

                {/* Sửa nhanh Phần I */}
                {warning.section === 'part1' && warning.questionNumber && (
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="text-[11px] font-semibold text-slate-500 mr-1">
                      Chọn P.I C{warning.questionNumber}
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
                          onClick={() => onFixPart1(warning.questionNumber!, opt)}
                          className={`w-7 h-7 rounded text-xs font-bold border transition-colors ${
                            picked
                              ? 'bg-blue-700 text-white border-blue-700'
                              : 'bg-white text-slate-800 border-slate-300 hover:bg-blue-50 hover:border-blue-400'
                          }`}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Sửa nhanh Phần II */}
                {warning.section === 'part2' && warning.questionNumber && warning.subItem && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-semibold text-slate-500">
                      Chọn C{warning.questionNumber}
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
                            onFixPart2(warning.questionNumber!, warning.subItem!, tf)
                          }
                          className={`px-2.5 py-1 rounded text-xs font-bold border transition-colors ${
                            picked
                              ? 'bg-blue-700 text-white border-blue-700'
                              : 'bg-white text-slate-800 border-slate-300 hover:bg-blue-50'
                          }`}
                        >
                          {tf === 'Đ' ? 'Đúng (Đ)' : 'Sai (S)'}
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Sửa nhanh Phần III */}
                {warning.section === 'part3' && warning.questionNumber && (
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      inputMode="decimal"
                      aria-label={`Sửa nhanh Phần 3 Câu ${warning.questionNumber}`}
                      value={sheet.answers.part3[warning.questionNumber] || ''}
                      onChange={(e) => onFixPart3(warning.questionNumber!, e.target.value, false)}
                      onBlur={(e) => onFixPart3(warning.questionNumber!, e.target.value, true)}
                      placeholder="Nhập số (VD: -1,5)"
                      className="w-32 px-2.5 py-1 text-xs font-mono font-bold border border-slate-300 rounded bg-white"
                    />
                    {answerKey?.part3[warning.questionNumber] && (
                      <span className="text-[11px] text-slate-500">
                        ĐÁ: <strong>{formatPart3InputDisplay(answerKey.part3[warning.questionNumber])}</strong>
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
  );
};

interface ScoreAndNameCropCardProps {
  sheet: StudentSheet;
  score: SheetScoreBreakdown;
  config: ExamConfig;
  aiKey: string;
  aiModel: string;
  essayInputText: string;
  handwrittenInputText: string;
  essayFeedback: string | null;
  essayInputRef: React.RefObject<HTMLInputElement | null>;
  onChangeStudentName: (val: string) => void;
  onToggleHasHandwritten: (checked: boolean) => void;
  onChangeEssayText: (val: string) => void;
  onChangeHandwrittenText: (val: string) => void;
  onCommitAndAdvance: (advance: boolean) => void;
  onOpenAiSettings: (contextMsg?: string) => void;
}

/**
 * Ảnh cắt vùng "Ô Điểm / TL" và "Họ tên" đặt ngay cạnh ô nhập nhanh:
 * - Nhập TL viết tay + (tùy chọn) điểm tổng viết tay để đối chiếu chéo cảnh báo lệch >= 0,25đ
 * - Tùy chọn bấm "Đọc gợi ý TL / Họ tên (AI)" chỉ gửi 2 ảnh cắt nhỏ để tiết kiệm token
 * - Tick "Phiếu đã có điểm viết tay" để đặt nhãn TN nhỏ gọn góc trên phải ô Điểm
 * - Nhấn Enter lưu ngay và tự chuyển sang phiếu tiếp theo
 */
export const ScoreAndNameCropCard: React.FC<ScoreAndNameCropCardProps> = ({
  sheet,
  score,
  config,
  aiKey,
  aiModel,
  essayInputText,
  handwrittenInputText,
  essayFeedback,
  essayInputRef,
  onChangeStudentName,
  onToggleHasHandwritten,
  onChangeEssayText,
  onChangeHandwrittenText,
  onCommitAndAdvance,
  onOpenAiSettings,
}) => {
  const [scoreCropUrl, setScoreCropUrl] = useState<string>('');
  const [nameCropUrl, setNameCropUrl] = useState<string>('');
  const [isReadingAi, setIsReadingAi] = useState(false);
  const [aiSuggestion, setAiSuggestion] = useState<HandwrittenAiSuggestion | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const resolvedImageUrl = useSheetImageUrl(sheet);

  useEffect(() => {
    setAiSuggestion(null);
    setAiError(null);
    setIsReadingAi(false);
  }, [sheet.id]);

  const handleReadHandwrittenAi = async () => {
    if (!aiKey.trim()) {
      onOpenAiSettings(
        'Tính năng "Đọc gợi ý điểm TL viết tay / Họ tên" dùng Gemini API Key cá nhân (BYOK) và chỉ gửi 2 ảnh cắt nhỏ. Hãy nhập Key cá nhân tại đây hoặc tiếp tục nhập tay trực tiếp ở Bước 4.'
      );
      return;
    }
    if (!scoreCropUrl && !nameCropUrl) return;
    setIsReadingAi(true);
    setAiError(null);
    try {
      const suggestion = await readHandwrittenCropsWithGemini({
        apiKey: aiKey,
        model: aiModel,
        scoreCropDataUrl: scoreCropUrl,
        nameCropDataUrl: nameCropUrl,
        config,
        maxGrandScore: score.maxGrandScore,
      });
      setAiSuggestion(suggestion);
    } catch (err) {
      setAiError(
        err instanceof Error
          ? err.message
          : 'Không thể đọc gợi ý chữ viết tay từ ảnh cắt.'
      );
    } finally {
      setIsReadingAi(false);
    }
  };

  useEffect(() => {
    let active = true;
    if (!resolvedImageUrl) {
      setScoreCropUrl('');
      setNameCropUrl('');
      return;
    }
    const scoreRect = mapTemplateRectToImageRect(
      CROP_RECT_SCORE_BOX,
      sheet.omrMeta?.diagnostics
    );
    const nameRect = mapTemplateRectToImageRect(
      CROP_RECT_STUDENT_NAME,
      sheet.omrMeta?.diagnostics
    );
    void Promise.all([
      extractRegionCropDataUrl(resolvedImageUrl, sheet.rotation, scoreRect, 280),
      extractRegionCropDataUrl(resolvedImageUrl, sheet.rotation, nameRect, 360),
    ]).then(([scoreUrl, nameUrl]) => {
      if (active) {
        setScoreCropUrl(scoreUrl);
        setNameCropUrl(nameUrl);
      }
    });
    return () => {
      active = false;
    };
  }, [sheet.id, resolvedImageUrl, sheet.rotation]);

  return (
    <div className="p-3.5 rounded-lg bg-blue-50/70 border border-blue-200 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs font-bold text-blue-950">
          Đối chiếu ảnh cắt: Ô Điểm / TL &amp; Họ tên
        </div>
        <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={Boolean(sheet.hasHandwrittenScore)}
            onChange={(e) => onToggleHasHandwritten(e.target.checked)}
            className="w-3.5 h-3.5 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
          />
          Phiếu đã có điểm viết tay
        </label>
      </div>

      {/* Hai ảnh cắt phóng to đặt cạnh nhau */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
        <div className="sm:col-span-5 bg-white border border-blue-200/80 rounded-lg p-1.5 space-y-1">
          <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500 px-1">
            Vùng Ô Điểm / TL
          </div>
          {scoreCropUrl ? (
            <img
              src={scoreCropUrl}
              alt="Ảnh cắt ô Điểm trên phiếu"
              className="w-full h-16 object-contain rounded bg-slate-50"
            />
          ) : (
            <div className="h-16 flex items-center justify-center text-[11px] text-slate-400">
              Đang cắt ảnh...
            </div>
          )}
        </div>

        <div className="sm:col-span-7 bg-white border border-blue-200/80 rounded-lg p-1.5 space-y-1">
          <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500 px-1">
            Vùng Họ và tên thí sinh
          </div>
          {nameCropUrl ? (
            <img
              src={nameCropUrl}
              alt="Ảnh cắt vùng Họ tên thí sinh"
              className="w-full h-16 object-contain rounded bg-slate-50"
            />
          ) : (
            <div className="h-16 flex items-center justify-center text-[11px] text-slate-400">
              Đang cắt ảnh...
            </div>
          )}
        </div>
      </div>

      {/* Nút gọi AI tùy chọn chỉ gửi 2 vùng ảnh cắt nhỏ */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          disabled={isReadingAi || (!scoreCropUrl && !nameCropUrl)}
          onClick={() => void handleReadHandwrittenAi()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-blue-800 bg-white border border-blue-300 rounded-lg hover:bg-blue-100/70 disabled:opacity-60 transition-colors"
        >
          {isReadingAi ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              Đang đọc 2 vùng ảnh cắt...
            </>
          ) : (
            <>
              <Sparkles className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
              Đọc gợi ý điểm TL / Họ tên (AI)
            </>
          )}
        </button>
        <span className="text-[11px] text-slate-500">
          {aiKey.trim()
            ? `Chỉ gửi 2 ảnh cắt nhỏ (${aiModel})`
            : 'Tùy chọn BYOK — nhập tay trực tiếp không cần Key'}
        </span>
      </div>

      {aiError && (
        <div
          role="status"
          className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-950"
        >
          {aiError}
        </div>
      )}

      {aiSuggestion && (
        <div className="p-3 rounded-lg bg-white border border-indigo-200 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-[11px] font-bold text-indigo-900">
              <Sparkles className="w-3 h-3 text-indigo-700" aria-hidden="true" />
              Gợi ý AI — cần duyệt
            </span>
            <button
              type="button"
              onClick={() => setAiSuggestion(null)}
              className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 underline"
            >
              Ẩn gợi ý
            </button>
          </div>

          <div className="space-y-1.5 text-xs">
            <div className="flex items-center justify-between gap-2 bg-slate-50 rounded px-2.5 py-1.5">
              <span className="text-slate-700">
                Họ tên:{' '}
                <strong className="text-slate-900">
                  {aiSuggestion.studentName || '(không thấy chữ viết)'}
                </strong>
              </span>
              {aiSuggestion.studentName && (
                <button
                  type="button"
                  onClick={() => onChangeStudentName(aiSuggestion.studentName!)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded hover:bg-emerald-100 shrink-0"
                >
                  <Check className="w-3 h-3" aria-hidden="true" />
                  Áp dụng
                </button>
              )}
            </div>

            {config.hasEssay && (
              <div className="flex items-center justify-between gap-2 bg-slate-50 rounded px-2.5 py-1.5">
                <span className="text-slate-700">
                  Điểm TL:{' '}
                  <strong className="font-mono text-slate-900">
                    {aiSuggestion.essayScore !== null
                      ? `${formatVnDecimal(aiSuggestion.essayScore)} đ`
                      : '(không thấy điểm TL)'}
                  </strong>
                </span>
                {aiSuggestion.essayScore !== null && (
                  <button
                    type="button"
                    onClick={() =>
                      onChangeEssayText(formatVnDecimal(aiSuggestion.essayScore!))
                    }
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded hover:bg-emerald-100 shrink-0"
                  >
                    <Check className="w-3 h-3" aria-hidden="true" />
                    Áp dụng
                  </button>
                )}
              </div>
            )}

            {aiSuggestion.handwrittenTotalScore !== null && (
              <div className="flex items-center justify-between gap-2 bg-slate-50 rounded px-2.5 py-1.5">
                <span className="text-slate-700">
                  Tổng viết tay:{' '}
                  <strong className="font-mono text-slate-900">
                    {formatVnDecimal(aiSuggestion.handwrittenTotalScore)} đ
                  </strong>
                </span>
                <button
                  type="button"
                  onClick={() =>
                    onChangeHandwrittenText(
                      formatVnDecimal(aiSuggestion.handwrittenTotalScore!)
                    )
                  }
                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded hover:bg-emerald-100 shrink-0"
                >
                  <Check className="w-3 h-3" aria-hidden="true" />
                  Áp dụng
                </button>
              </div>
            )}
          </div>

          <p className="text-[11px] text-slate-600 leading-snug">
            {aiSuggestion.confidenceNote}
          </p>
        </div>
      )}

      {/* Ô nhập Họ tên nhanh ngay dưới ảnh cắt */}
      <div>
        <label
          htmlFor="review-student-name"
          className="block text-[11px] font-bold text-slate-700 mb-1"
        >
          Họ và tên thí sinh
        </label>
        <input
          id="review-student-name"
          type="text"
          value={sheet.studentName}
          onChange={(e) => onChangeStudentName(e.target.value)}
          placeholder="Nhập hoặc sửa họ tên theo ảnh cắt phía trên..."
          className="w-full px-3 py-1.5 text-xs font-semibold bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
        />
      </div>

      {/* Ô nhập nhanh điểm Tự luận (nếu có) & điểm viết tay đối chiếu chéo */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {config.hasEssay && (
          <div className="min-w-0">
            <label
              htmlFor="quick-essay-input"
              className="block text-[11px] font-bold text-blue-950 mb-1"
            >
              Điểm Tự luận (TL · tối đa {formatVnDecimal(config.essayMaxScore)} đ)
            </label>
            <input
              ref={essayInputRef}
              id="quick-essay-input"
              type="text"
              inputMode="decimal"
              value={essayInputText}
              onChange={(e) => onChangeEssayText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  onCommitAndAdvance(true);
                }
              }}
              placeholder="VD: 1,50"
              className="w-full min-w-0 px-3 py-2 text-sm font-mono font-bold bg-white border border-blue-300 rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
        )}

        <div className={config.hasEssay ? 'min-w-0' : 'sm:col-span-2 min-w-0'}>
          <label
            htmlFor="quick-handwritten-input"
            className="block text-[11px] font-bold text-slate-700 mb-1 truncate"
            title="Điểm viết tay đối chiếu (tùy chọn · lệch ≥ 0,25đ sẽ báo)"
          >
            Điểm viết tay đối chiếu (lệch ≥ 0,25đ)
          </label>
          <input
            ref={config.hasEssay ? undefined : essayInputRef}
            id="quick-handwritten-input"
            type="text"
            inputMode="decimal"
            value={handwrittenInputText}
            onChange={(e) => onChangeHandwrittenText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                onCommitAndAdvance(true);
              }
            }}
            placeholder={`Tổng giấy (VD: ${formatVnDecimal(score.grandTotalScore)})`}
            className="w-full min-w-0 px-3 py-2 text-sm font-mono font-bold bg-white border border-slate-300 rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-blue-800">
          Nhấn <kbd className="px-1.5 py-0.5 bg-white border border-blue-200 rounded font-mono">Enter</kbd> để lưu &amp; qua phiếu kế tiếp
        </span>
        <button
          type="button"
          onClick={() => onCommitAndAdvance(true)}
          className="px-3.5 py-1.5 text-xs font-bold text-white bg-blue-700 rounded-lg hover:bg-blue-800 whitespace-nowrap"
        >
          Lưu &amp; Kế tiếp
        </button>
      </div>

      {essayFeedback && (
        <p role="alert" className="text-xs font-semibold text-red-700">
          {essayFeedback}
        </p>
      )}

      {/* Cảnh báo đối chiếu chéo điểm viết tay >= 0,25đ */}
      {score.handwrittenMismatch && score.handwrittenDelta !== null && (
        <div
          role="alert"
          className="p-2.5 rounded-lg bg-red-50 border border-red-300 flex items-start gap-2 text-xs text-red-900"
        >
          <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <strong>Cảnh báo lệch điểm viết tay (≥ 0,25đ):</strong> Hệ thống tính{' '}
            <strong className="font-mono">{formatVnDecimal(score.grandTotalScore)} đ</strong>,
            phiếu viết tay ghi{' '}
            <strong className="font-mono">
              {formatVnDecimal(sheet.handwrittenTotalScore ?? 0)} đ
            </strong>{' '}
            (chênh{' '}
            <strong className="font-mono">
              {score.handwrittenDelta >= 0 ? '+' : ''}
              {formatVnDecimal(score.handwrittenDelta)} đ
            </strong>
            ). Vui lòng kiểm tra lại phép cộng ô Điểm!
          </div>
        </div>
      )}
    </div>
  );
};
