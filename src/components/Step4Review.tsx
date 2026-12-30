import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Maximize2,
  RotateCw,
  Sliders,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  comparePart3Answers,
  formatPart3InputDisplay,
  formatVnDecimal,
  parseVnNumber,
  scoreStudentSheet,
} from '../scoring';
import {
  createEmptyPart2Answer,
  type AnswerKey,
  type ExamConfig,
  type Part1Choice,
  type SheetRotation,
  type StudentSheet,
  type TrueFalseChoice,
} from '../types';
import { renderSheet25xToCanvas } from '../render/sheetRenderer';
import { RENDER_25X_WIDTH, detectSheetAnomalies } from '../render/layoutMath';
import {
  AnomalySummaryStrip,
  ScoreAndNameCropCard,
  SuspiciousCropsPanel,
} from './Step4AnomalyAndCrops';

interface Step4ReviewProps {
  config: ExamConfig;
  answerKeys: Record<string, AnswerKey>;
  sheets: StudentSheet[];
  aiKey: string;
  aiModel: string;
  onUpdateSheet: (sheetId: string, updater: (prev: StudentSheet) => StudentSheet) => void;
  onOpenCalibration: () => void;
  onOpenAiSettings: (contextMsg?: string) => void;
  onPrev: () => void;
  onNext: () => void;
}

type FilterMode = 'all' | 'warnings' | 'has_essay' | 'discrepancy';

const PART1_OPTS: Part1Choice[] = ['A', 'B', 'C', 'D'];
const SUB_ITEMS: Array<'a' | 'b' | 'c' | 'd'> = ['a', 'b', 'c', 'd'];

export const Step4Review: React.FC<Step4ReviewProps> = ({
  config,
  answerKeys,
  sheets,
  aiKey,
  aiModel,
  onUpdateSheet,
  onOpenCalibration,
  onOpenAiSettings,
  onPrev,
  onNext,
}) => {
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [selectedId, setSelectedId] = useState<string>('');
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const [showDiagnostics, setShowDiagnostics] = useState<boolean>(false);
  const [annotatedUrl, setAnnotatedUrl] = useState<string>('');
  const [essayInputText, setEssayInputText] = useState<string>('');
  const [handwrittenInputText, setHandwrittenInputText] = useState<string>('');
  const [essayFeedback, setEssayFeedback] = useState<string | null>(null);
  const essayInputRef = useRef<HTMLInputElement>(null);

  const gradedSheets = useMemo(
    () => sheets.filter((s) => s.status === 'graded'),
    [sheets]
  );

  const anomalies = useMemo(
    () => detectSheetAnomalies(gradedSheets, config, answerKeys),
    [gradedSheets, config, answerKeys]
  );

  const sheetWithScores = useMemo(() => {
    return gradedSheets.map((sheet) => ({
      sheet,
      score: scoreStudentSheet(sheet, config, answerKeys),
    }));
  }, [gradedSheets, config, answerKeys]);

  const counts = useMemo(() => {
    return {
      all: sheetWithScores.length,
      warnings: sheetWithScores.filter(
        ({ sheet, score }) => sheet.warnings.length > 0 || score.hasMissingKey
      ).length,
      has_essay: sheetWithScores.filter(({ score }) => score.essayScore > 0).length,
      discrepancy: sheetWithScores.filter(({ score }) => score.hasDiscrepancy).length,
    };
  }, [sheetWithScores]);

  const filteredItems = useMemo(() => {
    switch (filterMode) {
      case 'warnings':
        return sheetWithScores.filter(
          ({ sheet, score }) => sheet.warnings.length > 0 || score.hasMissingKey
        );
      case 'has_essay':
        return sheetWithScores.filter(({ score }) => score.essayScore > 0);
      case 'discrepancy':
        return sheetWithScores.filter(({ score }) => score.hasDiscrepancy);
      default:
        return sheetWithScores;
    }
  }, [sheetWithScores, filterMode]);

  const currentIndex = useMemo(() => {
    if (filteredItems.length === 0) return -1;
    const idx = filteredItems.findIndex((i) => i.sheet.id === selectedId);
    return idx >= 0 ? idx : 0;
  }, [filteredItems, selectedId]);

  const currentItem = currentIndex >= 0 ? filteredItems[currentIndex] : null;
  const currentSheet = currentItem?.sheet ?? null;
  const currentScore = currentItem?.score ?? null;
  const currentKey = currentSheet
    ? answerKeys[currentSheet.detectedExamCode.trim()]
    : undefined;

  // Sync essay & handwritten cross-check inputs when switching sheet
  useEffect(() => {
    if (currentSheet) {
      setSelectedId(currentSheet.id);
      setEssayInputText(
        currentSheet.essayScore !== null ? formatVnDecimal(currentSheet.essayScore) : ''
      );
      setHandwrittenInputText(
        currentSheet.handwrittenTotalScore !== undefined &&
          currentSheet.handwrittenTotalScore !== null
          ? formatVnDecimal(currentSheet.handwrittenTotalScore)
          : ''
      );
      setEssayFeedback(null);
      setZoom(1);
      setPan({ x: 0, y: 0 });
    }
  }, [currentSheet?.id]);

  // Render 2.5x high-res annotated sheet whenever current sheet or its score changes
  useEffect(() => {
    let active = true;
    if (!currentSheet) {
      setAnnotatedUrl('');
      return;
    }
    void renderSheet25xToCanvas({
      sheet: currentSheet,
      config,
      answerKeys,
      targetWidth: RENDER_25X_WIDTH,
      showDiagnostics,
    }).then((canvas) => {
      if (active) {
        setAnnotatedUrl(canvas.toDataURL('image/jpeg', 0.94));
      }
      canvas.width = 0;
      canvas.height = 0;
    });
    return () => {
      active = false;
    };
  }, [currentSheet, config, answerKeys, showDiagnostics]);

  const selectByIndex = (nextIdx: number) => {
    if (nextIdx >= 0 && nextIdx < filteredItems.length) {
      setSelectedId(filteredItems[nextIdx].sheet.id);
    }
  };

  const handleSaveEssayAndAdvance = (advance: boolean) => {
    if (!currentSheet) return;
    let parsedEssay: number | null = currentSheet.essayScore;

    if (config.hasEssay) {
      const trimmed = essayInputText.trim();
      if (trimmed !== '') {
        const parsed = parseVnNumber(trimmed);
        if (parsed === null || parsed < 0 || parsed > config.essayMaxScore) {
          setEssayFeedback(
            `Điểm TL hợp lệ phải từ 0,00 đến ${formatVnDecimal(config.essayMaxScore)}.`
          );
          return;
        }
        parsedEssay = Math.round(parsed * 100) / 100;
      } else {
        parsedEssay = 0;
      }
    }

    let parsedHandwritten: number | null = null;
    const hwTrimmed = handwrittenInputText.trim();
    if (hwTrimmed !== '') {
      const parsedHw = parseVnNumber(hwTrimmed);
      if (parsedHw === null || parsedHw < 0 || parsedHw > (currentScore?.maxGrandScore ?? 20)) {
        setEssayFeedback(
          `Điểm viết tay đối chiếu hợp lệ phải từ 0,00 đến ${formatVnDecimal(currentScore?.maxGrandScore ?? 10)}.`
        );
        return;
      }
      parsedHandwritten = Math.round(parsedHw * 100) / 100;
    }

    setEssayFeedback(null);
    onUpdateSheet(currentSheet.id, (prev) => ({
      ...prev,
      essayScore: config.hasEssay ? parsedEssay : prev.essayScore,
      handwrittenTotalScore: parsedHandwritten,
      isVerified: true,
    }));

    if (advance && currentIndex < filteredItems.length - 1) {
      const nextSheet = filteredItems[currentIndex + 1].sheet;
      setSelectedId(nextSheet.id);
      setTimeout(() => {
        essayInputRef.current?.focus();
        essayInputRef.current?.select();
      }, 30);
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (zoom <= 1) return;
    setIsDragging(true);
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      panX: pan.x,
      panY: pan.y,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging || !dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    setPan({
      x: dragStartRef.current.panX + dx,
      y: dragStartRef.current.panY + dy,
    });
  };

  const handlePointerUp = () => {
    setIsDragging(false);
    dragStartRef.current = null;
  };

  const updateMetaField = (
    field: 'detectedExamCode' | 'detectedSbd' | 'studentName' | 'notes',
    value: string
  ) => {
    if (!currentSheet) return;
    onUpdateSheet(currentSheet.id, (prev) => {
      const next = { ...prev, [field]: value, isManuallyEdited: true };
      // Cập nhật cảnh báo mã đề / SBD tức thì
      const nextWarnings = prev.warnings.filter(
        (w) =>
          !(
            field === 'detectedExamCode' &&
            (w.code === 'INVALID_EXAM_CODE' || w.code === 'ERR_CODE')
          ) &&
          !(field === 'detectedSbd' && w.code === 'MISSING_SBD')
      );
      if (field === 'detectedExamCode' && !config.examCodes.includes(value.trim())) {
        nextWarnings.push({
          code: 'ERR_CODE',
          message: `Mã đề "${value || '(trống)'}" chưa có trong danh sách cấu hình.`,
          section: 'meta',
        });
      }
      if (field === 'detectedSbd' && value.trim().length < 6) {
        nextWarnings.push({
          code: 'MISSING_SBD',
          message: 'Số báo danh chưa đủ 6 chữ số.',
          section: 'meta',
        });
      }
      return { ...next, warnings: nextWarnings };
    });
  };

  const updatePart1Answer = (q: number, choice: Part1Choice) => {
    if (!currentSheet) return;
    onUpdateSheet(currentSheet.id, (prev) => ({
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

  const updatePart2Answer = (
    q: number,
    sub: 'a' | 'b' | 'c' | 'd',
    val: TrueFalseChoice
  ) => {
    if (!currentSheet) return;
    onUpdateSheet(currentSheet.id, (prev) => {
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
              [sub]: cur[sub] === val ? '' : val,
            },
          },
        },
        warnings: prev.warnings.filter(
          (w) => !(w.section === 'part2' && w.questionNumber === q && w.subItem === sub)
        ),
      };
    });
  };

  const updatePart3Answer = (q: number, value: string, format = false) => {
    if (!currentSheet) return;
    onUpdateSheet(currentSheet.id, (prev) => ({
      ...prev,
      isManuallyEdited: true,
      answers: {
        ...prev.answers,
        part3: {
          ...prev.answers.part3,
          [q]: format ? formatPart3InputDisplay(value) : value,
        },
      },
      warnings: prev.warnings.filter(
        (w) => !(w.section === 'part3' && w.questionNumber === q)
      ),
    }));
  };

  if (gradedSheets.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-4">
        <h1 className="text-xl font-bold text-slate-900">
          Chưa có bài làm đã chấm để hậu kiểm
        </h1>
        <p className="text-sm text-slate-600 max-w-md mx-auto">
          Hãy quay lại Bước 3 để nạp file PDF/Ảnh hoặc tạo bộ phiếu mẫu CV 1239 và bấm{' '}
          <strong>Bắt đầu chấm bài</strong>.
        </p>
        <button
          type="button"
          onClick={onPrev}
          className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-bold text-white bg-blue-700 rounded-lg hover:bg-blue-800"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          Về Bước 3: Tải bài làm học sinh
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header & Quick Filters */}
      <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
            Kết quả & Hậu kiểm phiếu
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Đối chiếu ảnh phiếu đã chấm với bảng đáp án, sửa nhanh Mã đề/SBD và nhập điểm Tự luận
            bằng phím Enter.
          </p>
        </div>

        {/* Filter Bar */}
        <div
          role="group"
          aria-label="Bộ lọc nhanh phiếu bài làm"
          className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-200/70 rounded-lg self-start xl:self-auto"
        >
          {(
            [
              { id: 'all', label: 'Tất cả', count: counts.all },
              { id: 'warnings', label: 'Cần kiểm tra (cảnh báo)', count: counts.warnings },
              { id: 'has_essay', label: 'Có TL > 0', count: counts.has_essay },
              { id: 'discrepancy', label: 'Chênh lệch điểm', count: counts.discrepancy },
            ] as Array<{ id: FilterMode; label: string; count: number }>
          ).map((f) => {
            const active = filterMode === f.id;
            return (
              <button
                key={f.id}
                type="button"
                aria-pressed={active}
                onClick={() => setFilterMode(f.id)}
                className={`px-3 py-1.5 text-xs font-bold rounded-md transition-colors whitespace-nowrap tabular-nums ${
                  active
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {f.label} ({f.count})
              </button>
            );
          })}
        </div>
      </div>

      {/* Tóm tắt danh sách bất thường: trùng bài, cắt mép, sai mã đề, TL > 0, lệch điểm viết tay */}
      <AnomalySummaryStrip
        anomalies={anomalies}
        sheets={gradedSheets}
        onSelectSheet={(id) => {
          setFilterMode('all');
          setSelectedId(id);
        }}
        onFilterHasEssay={() => setFilterMode('has_essay')}
        onFilterDiscrepancy={() => setFilterMode('discrepancy')}
      />

      {/* Horizontal Sheet Strip Navigator */}
      {filteredItems.length > 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-2.5 flex items-center gap-2">
          <button
            type="button"
            disabled={currentIndex <= 0}
            onClick={() => selectByIndex(currentIndex - 1)}
            aria-label="Phiếu trước"
            className="w-9 h-9 rounded-lg border border-slate-200 flex items-center justify-center text-slate-700 hover:bg-slate-100 disabled:opacity-40 shrink-0"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <div className="flex-1 flex items-center gap-2 overflow-x-auto py-0.5">
            {filteredItems.map(({ sheet, score }, idx) => {
              const isSelected = currentSheet?.id === sheet.id;
              const hasWarn = sheet.warnings.length > 0 || score.hasMissingKey;
              return (
                <button
                  key={sheet.id}
                  type="button"
                  onClick={() => setSelectedId(sheet.id)}
                  className={`px-3 py-1.5 rounded-lg border text-left transition-colors shrink-0 ${
                    isSelected
                      ? 'bg-blue-700 text-white border-blue-700'
                      : hasWarn
                        ? 'bg-amber-50 text-slate-900 border-amber-300 hover:bg-amber-100'
                        : 'bg-slate-50 text-slate-800 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs font-bold tabular-nums whitespace-nowrap">
                    <span>#{idx + 1}</span>
                    <span className="font-mono">{sheet.detectedSbd || 'Chưa có SBD'}</span>
                    {hasWarn && (
                      <AlertTriangle
                        className={`w-3.5 h-3.5 ${isSelected ? 'text-amber-200' : 'text-amber-700'}`}
                        aria-hidden="true"
                      />
                    )}
                    {sheet.isVerified && !hasWarn && (
                      <CheckCircle2
                        className={`w-3.5 h-3.5 ${isSelected ? 'text-emerald-200' : 'text-emerald-700'}`}
                        aria-hidden="true"
                      />
                    )}
                  </div>
                  <div
                    className={`text-[11px] tabular-nums whitespace-nowrap ${
                      isSelected ? 'text-blue-100' : 'text-slate-600'
                    }`}
                  >
                    MĐ {sheet.detectedExamCode || '----'} ·{' '}
                    <strong>{formatVnDecimal(score.grandTotalScore)} đ</strong>
                  </div>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            disabled={currentIndex >= filteredItems.length - 1}
            onClick={() => selectByIndex(currentIndex + 1)}
            aria-label="Phiếu tiếp theo"
            className="w-9 h-9 rounded-lg border border-slate-200 flex items-center justify-center text-slate-700 hover:bg-slate-100 disabled:opacity-40 shrink-0"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-2">
          <p className="text-sm font-bold text-slate-800">
            Không có phiếu nào khớp bộ lọc đang chọn.
          </p>
          <button
            type="button"
            onClick={() => setFilterMode('all')}
            className="text-sm font-semibold text-blue-700 hover:underline"
          >
            Hiển thị tất cả phiếu ({counts.all})
          </button>
        </div>
      )}

      {/* Split View: Left = Zoom/Pan Sheet Viewer | Right = Quick Edit & Keyboard TL Entry */}
      {currentSheet && currentScore && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left 7 cols: Interactive Zoom/Pan Sheet Viewer */}
          <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-slate-700 truncate">
                Phiếu {currentIndex + 1}/{filteredItems.length} · {currentSheet.sourceFileName}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {/* Công tắc Xem lớp chẩn đoán OMR */}
                <button
                  type="button"
                  role="switch"
                  aria-checked={showDiagnostics}
                  onClick={() => setShowDiagnostics((v) => !v)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-bold rounded-md border transition-colors whitespace-nowrap ${
                    showDiagnostics
                      ? 'bg-blue-700 text-white border-blue-700'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                  }`}
                >
                  <Crosshair className="w-3.5 h-3.5" aria-hidden="true" />
                  Xem lớp chẩn đoán OMR
                </button>

                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.75, Math.round((z - 0.25) * 100) / 100))}
                  aria-label="Thu nhỏ ảnh phiếu"
                  className="p-1.5 rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                >
                  <ZoomOut className="w-4 h-4" />
                </button>
                <span className="text-xs font-mono font-semibold text-slate-700 w-11 text-center tabular-nums">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(3, Math.round((z + 0.25) * 100) / 100))}
                  aria-label="Phóng to ảnh phiếu"
                  className="p-1.5 rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                >
                  <ZoomIn className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setZoom(1);
                    setPan({ x: 0, y: 0 });
                  }}
                  aria-label="Đặt lại khung nhìn 100%"
                  title="Đặt lại khung nhìn"
                  className="p-1.5 rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                >
                  <Maximize2 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSheet(currentSheet.id, (prev) => ({
                      ...prev,
                      rotation: (((prev.rotation + 90) % 360) as SheetRotation),
                    }))
                  }
                  aria-label="Xoay phiếu 90 độ"
                  title="Xoay 90°"
                  className="p-1.5 rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                >
                  <RotateCw className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              className={`relative h-[460px] sm:h-[620px] lg:h-[760px] bg-slate-100 overflow-hidden flex items-center justify-center select-none ${
                zoom > 1 ? (isDragging ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-default'
              }`}
            >
              {annotatedUrl ? (
                <img
                  src={annotatedUrl}
                  alt={`Ảnh phiếu đã chấm của SBD ${currentSheet.detectedSbd}`}
                  draggable={false}
                  style={{
                    transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                  }}
                  className="max-h-full max-w-full object-contain shadow-md bg-white transition-transform duration-75"
                />
              ) : (
                <span className="text-sm text-slate-500">Đang kết xuất ảnh phiếu đã chấm...</span>
              )}
              {zoom > 1 && (
                <div className="absolute bottom-3 left-3 px-2.5 py-1 rounded bg-slate-900/75 text-[11px] text-white pointer-events-none">
                  Giữ và kéo chuột để di chuyển vùng xem
                </div>
              )}
            </div>
          </section>

          {/* Right 5 cols: Live Score & Rapid Verification Editor */}
          <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col lg:max-h-[812px]">
            {/* Sticky Score Banner inside right pane */}
            <div className="p-4 bg-slate-50 border-b border-slate-200 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold text-slate-500">
                    Tổng điểm tức thì (tự động tính lại)
                  </div>
                  <div className="flex items-baseline gap-2 mt-0.5">
                    <span
                      data-testid="review-grand-total"
                      className="text-3xl font-extrabold text-blue-700 tabular-nums"
                    >
                      {formatVnDecimal(currentScore.grandTotalScore)}
                    </span>
                    <span className="text-sm font-semibold text-slate-500 tabular-nums">
                      / {formatVnDecimal(currentScore.maxGrandScore)} đ
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    onUpdateSheet(currentSheet.id, (prev) => ({
                      ...prev,
                      isVerified: !prev.isVerified,
                    }))
                  }
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg border transition-colors whitespace-nowrap ${
                    currentSheet.isVerified
                      ? 'bg-emerald-700 text-white border-emerald-700'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  {currentSheet.isVerified ? 'Đã duyệt' : 'Đánh dấu đã duyệt'}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 tabular-nums">
                <span>
                  P.I: <strong className="text-slate-900">{formatVnDecimal(currentScore.part1Score)}</strong> ({currentScore.part1Correct}/{config.part1Count})
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  P.II: <strong className="text-slate-900">{formatVnDecimal(currentScore.part2Score)}</strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  P.III: <strong className="text-slate-900">{formatVnDecimal(currentScore.part3Score)}</strong> ({currentScore.part3Correct}/{config.part3Count})
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  TN: <strong className="text-slate-900">{formatVnDecimal(currentScore.mcTotalScore)}</strong>
                </span>
                {Math.abs(currentScore.scoreDelta) > 1e-6 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-bold text-amber-800">
                      Chênh OMR: {currentScore.scoreDelta >= 0 ? '+' : ''}
                      {formatVnDecimal(currentScore.scoreDelta)} đ
                    </span>
                  </>
                )}
                {currentScore.handwrittenMismatch && currentScore.handwrittenDelta !== null && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-bold text-red-700">
                      Lệch viết tay: {currentScore.handwrittenDelta >= 0 ? '+' : ''}
                      {formatVnDecimal(currentScore.handwrittenDelta)} đ
                    </span>
                  </>
                )}
              </div>

              {/* OMR 3-Tier Diagnostic Metrics Strip */}
              {currentSheet.omrMeta?.diagnostics && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 text-[11px] font-mono text-slate-600 tabular-nums">
                  <span>
                    RMS 1x:{' '}
                    <strong
                      className={
                        currentSheet.omrMeta.diagnostics.reprojectionErrorPx >= 2.0
                          ? 'text-amber-800'
                          : 'text-emerald-700'
                      }
                    >
                      {formatVnDecimal(currentSheet.omrMeta.diagnostics.reprojectionErrorPx, 2)} px
                    </strong>{' '}
                    · Mốc lớn {currentSheet.omrMeta.diagnostics.globalMarkersFound}/
                    {currentSheet.omrMeta.diagnostics.globalMarkersTotal} · P.III{' '}
                    {currentSheet.omrMeta.diagnostics.usedTsAffineRansac ? 'TS Affine' : 'CV Affine'}{' '}
                    ({formatVnDecimal(currentSheet.omrMeta.diagnostics.regionalErrorsPx.part3, 2)}px)
                  </span>
                  <button
                    type="button"
                    onClick={onOpenCalibration}
                    className="inline-flex items-center gap-1 font-sans font-semibold text-blue-700 hover:underline"
                  >
                    <Sliders className="w-3 h-3" aria-hidden="true" />
                    Hiệu chuẩn
                  </button>
                </div>
              )}

              {/* Warnings Box */}
              {(currentSheet.warnings.length > 0 || currentScore.hasMissingKey) && (
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 space-y-1">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-amber-900">
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />
                    Cảnh báo cần kiểm tra
                  </div>
                  <ul className="text-xs text-amber-900 space-y-0.5 list-disc pl-5">
                    {currentScore.hasMissingKey && (
                      <li>
                        Không tìm thấy bảng đáp án cho mã đề{' '}
                        <strong className="font-mono">{currentSheet.detectedExamCode || '(trống)'}</strong>.
                      </li>
                    )}
                    {currentSheet.warnings.map((w, idx) => (
                      <li key={`${w.code}-${idx}`}>{w.message}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            {/* Scrollable Editor Body */}
            <div className="p-4 space-y-5 overflow-y-auto overflow-x-hidden flex-1">
              {/* Ảnh cắt phóng to vùng nghi vấn — chạm 1 lần sửa ngay */}
              <SuspiciousCropsPanel
                sheet={currentSheet}
                config={config}
                answerKey={currentKey}
                onFixExamCode={(code) => updateMetaField('detectedExamCode', code)}
                onFixPart1={updatePart1Answer}
                onFixPart2={updatePart2Answer}
                onFixPart3={updatePart3Answer}
              />

              {/* Quick Metadata: Mã đề & SBD */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="review-exam-code"
                    className="block text-xs font-bold text-slate-700 mb-1"
                  >
                    Mã đề (4 số)
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      id="review-exam-code"
                      type="text"
                      maxLength={4}
                      value={currentSheet.detectedExamCode}
                      onChange={(e) =>
                        updateMetaField(
                          'detectedExamCode',
                          e.target.value.replace(/\D/g, '').slice(0, 4)
                        )
                      }
                      className="w-full px-3 py-2 text-sm font-mono font-bold bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                  {config.examCodes.length > 0 && (
                    <div className="flex flex-wrap gap-1 mt-1.5">
                      {config.examCodes.map((code) => (
                        <button
                          key={code}
                          type="button"
                          onClick={() => updateMetaField('detectedExamCode', code)}
                          className={`px-1.5 py-0.5 text-[11px] font-mono rounded border ${
                            currentSheet.detectedExamCode === code
                              ? 'bg-blue-700 text-white border-blue-700'
                              : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {code}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="review-sbd"
                    className="block text-xs font-bold text-slate-700 mb-1"
                  >
                    Số báo danh (SBD)
                  </label>
                  <input
                    id="review-sbd"
                    type="text"
                    maxLength={10}
                    value={currentSheet.detectedSbd}
                    onChange={(e) =>
                      updateMetaField('detectedSbd', e.target.value.replace(/\D/g, '').slice(0, 10))
                    }
                    className="w-full px-3 py-2 text-sm font-mono font-bold bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>

              {/* Ảnh cắt Ô Điểm/TL & Họ tên + Nhập nhanh TL / Điểm viết tay đối chiếu + Enter chuyển bài */}
              <ScoreAndNameCropCard
                sheet={currentSheet}
                score={currentScore}
                config={config}
                aiKey={aiKey}
                aiModel={aiModel}
                essayInputText={essayInputText}
                handwrittenInputText={handwrittenInputText}
                essayFeedback={essayFeedback}
                essayInputRef={essayInputRef}
                onChangeStudentName={(val) => updateMetaField('studentName', val)}
                onToggleHasHandwritten={(checked) =>
                  onUpdateSheet(currentSheet.id, (prev) => ({
                    ...prev,
                    hasHandwrittenScore: checked,
                  }))
                }
                onChangeEssayText={(val) => {
                  setEssayInputText(val);
                  setEssayFeedback(null);
                }}
                onChangeHandwrittenText={(val) => {
                  setHandwrittenInputText(val);
                  setEssayFeedback(null);
                }}
                onCommitAndAdvance={handleSaveEssayAndAdvance}
                onOpenAiSettings={onOpenAiSettings}
              />

              {/* PHẦN I QUICK EDIT */}
              {config.part1Count > 0 && (
                <div className="space-y-2 pt-2 border-t border-slate-200">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xs font-bold text-slate-900">
                      Phần I ({currentScore.part1Correct}/{config.part1Count} đúng ·{' '}
                      {formatVnDecimal(currentScore.part1Score)} đ)
                    </h2>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {Array.from({ length: config.part1Count }, (_, idx) => {
                      const q = idx + 1;
                      const stu = currentSheet.answers.part1[q] || '';
                      const exp = currentKey?.part1[q] || '';
                      const isCorrect = Boolean(exp && stu === exp);
                      return (
                        <div
                          key={q}
                          className={`flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs ${
                            !exp
                              ? 'border-slate-200 bg-slate-50'
                              : isCorrect
                                ? 'border-emerald-200 bg-emerald-50/50'
                                : 'border-red-200 bg-red-50/50'
                          }`}
                        >
                          <div className="min-w-[54px]">
                            <span className="font-mono font-bold text-slate-800">
                              C{String(q).padStart(2, '0')}
                            </span>
                            {exp && (
                              <span
                                className={`ml-1 text-[10px] font-bold ${
                                  isCorrect ? 'text-emerald-700' : 'text-red-700'
                                }`}
                              >
                                {isCorrect ? 'Đúng' : `ĐÁ:${exp}`}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1">
                            {PART1_OPTS.map((opt) => {
                              const picked = stu === opt;
                              return (
                                <button
                                  key={opt}
                                  type="button"
                                  aria-label={`Sửa Phần 1 Câu ${q} thành ${opt}`}
                                  aria-pressed={picked}
                                  onClick={() => updatePart1Answer(q, opt)}
                                  className={`w-7 h-7 rounded text-[11px] font-bold transition-colors ${
                                    picked
                                      ? isCorrect || !exp
                                        ? 'bg-emerald-700 text-white'
                                        : 'bg-red-700 text-white'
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
                </div>
              )}

              {/* PHẦN II QUICK EDIT */}
              {config.part2Count > 0 && (
                <div className="space-y-2 pt-3 border-t border-slate-200">
                  <h2 className="text-xs font-bold text-slate-900">
                    Phần II ({formatVnDecimal(currentScore.part2Score)} đ · Chế độ{' '}
                    {config.part2Mode})
                  </h2>
                  <div className="space-y-2.5">
                    {Array.from({ length: config.part2Count }, (_, idx) => {
                      const q = idx + 1;
                      const stu = currentSheet.answers.part2[q] || createEmptyPart2Answer();
                      const exp = currentKey?.part2[q];
                      const qScore = currentScore.part2Breakdown.find(
                        (b) => b.questionNumber === q
                      );
                      return (
                        <div
                          key={q}
                          className="rounded-lg border border-slate-200 bg-slate-50/50 p-2.5 space-y-1.5"
                        >
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-bold text-slate-900">Câu {q}</span>
                            <span className="font-mono font-bold text-blue-700 tabular-nums">
                              {qScore
                                ? `${qScore.correctSubCount}/4 ý = ${formatVnDecimal(qScore.score)} đ`
                                : '0,00 đ'}
                            </span>
                          </div>
                          <div className="grid grid-cols-2 gap-1.5">
                            {SUB_ITEMS.map((sub) => {
                              const val = stu[sub];
                              const expectedSub = exp?.[sub] || '';
                              const ok = Boolean(expectedSub && val === expectedSub);
                              return (
                                <div
                                  key={sub}
                                  className={`flex items-center justify-between px-2 py-1 rounded border bg-white text-xs ${
                                    !expectedSub
                                      ? 'border-slate-200'
                                      : ok
                                        ? 'border-emerald-300'
                                        : 'border-red-300'
                                  }`}
                                >
                                  <span className="font-mono font-bold text-slate-700">
                                    {sub})
                                    {expectedSub && !ok && (
                                      <span className="ml-1 text-[10px] text-red-700">
                                        ({expectedSub})
                                      </span>
                                    )}
                                  </span>
                                  <div className="flex items-center gap-1">
                                    {(['Đ', 'S'] as TrueFalseChoice[]).map((tf) => (
                                      <button
                                        key={tf}
                                        type="button"
                                        aria-label={`Sửa Phần 2 Câu ${q} ý ${sub} thành ${tf === 'Đ' ? 'Đúng' : 'Sai'}`}
                                        aria-pressed={val === tf}
                                        onClick={() => updatePart2Answer(q, sub, tf)}
                                        className={`w-7 h-6 rounded text-[11px] font-bold ${
                                          val === tf
                                            ? ok || !expectedSub
                                              ? 'bg-emerald-700 text-white'
                                              : 'bg-red-700 text-white'
                                            : 'bg-slate-50 text-slate-700 border border-slate-300 hover:bg-slate-100'
                                        }`}
                                      >
                                        {tf}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* PHẦN III QUICK EDIT */}
              {config.part3Count > 0 && (
                <div className="space-y-2 pt-3 border-t border-slate-200">
                  <h2 className="text-xs font-bold text-slate-900">
                    Phần III ({currentScore.part3Correct}/{config.part3Count} đúng ·{' '}
                    {formatVnDecimal(currentScore.part3Score)} đ)
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {Array.from({ length: config.part3Count }, (_, idx) => {
                      const q = idx + 1;
                      const stuVal = currentSheet.answers.part3[q] || '';
                      const keyVal = currentKey?.part3[q] || '';
                      const ok = keyVal ? comparePart3Answers(stuVal, keyVal) : false;
                      return (
                        <div key={q} className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <label
                              htmlFor={`review-p3-${q}`}
                              className="font-bold text-slate-800"
                            >
                              Câu {q}
                            </label>
                            {keyVal && (
                              <span
                                className={`text-[11px] font-bold ${
                                  ok ? 'text-emerald-700' : 'text-red-700'
                                }`}
                              >
                                {ok ? 'Đúng' : `Đáp án: ${keyVal}`}
                              </span>
                            )}
                          </div>
                          <input
                            id={`review-p3-${q}`}
                            type="text"
                            inputMode="decimal"
                            value={stuVal}
                            onChange={(e) => updatePart3Answer(q, e.target.value, false)}
                            onBlur={(e) => updatePart3Answer(q, e.target.value, true)}
                            className={`w-full px-3 py-1.5 text-sm font-mono font-semibold rounded-lg border tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                              !keyVal
                                ? 'border-slate-300 bg-white'
                                : ok
                                  ? 'border-emerald-300 bg-emerald-50/40'
                                  : 'border-red-300 bg-red-50/40'
                            }`}
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </section>
        </div>
      )}

      {/* Footer Navigation */}
      <div className="flex items-center justify-between gap-4 pt-2">
        <button
          type="button"
          onClick={onPrev}
          className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          Quay lại Tải bài
        </button>

        <button
          type="button"
          onClick={onNext}
          className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-bold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors"
        >
          Tiếp tục: Xuất file & Thống kê
          <ArrowRight className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
};
