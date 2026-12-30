import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  CheckCircle2,
  FileUp,
  ImagePlus,
  Loader2,
  Pause,
  Play,
  RotateCw,
  Sliders,
  Square,
  Trash2,
  Wand2,
  AlertCircle,
} from 'lucide-react';
import { scanSheetWithOpenCv } from '../omr/omrEngine';
import {
  getOpenCvSnapshot,
  loadOpenCv,
  subscribeOpenCvStatus,
  type OpenCvStateSnapshot,
} from '../omr/opencvLoader';
import type { TemplateCalibration } from '../omr/templateCV1239';
import { formatVnDecimal, scoreStudentSheet } from '../scoring';
import type {
  AnswerKey,
  ExamConfig,
  SheetRotation,
  StudentSheet,
} from '../types';
import {
  extractPdfPagesToImages,
  readImageFileAsDataUrl,
} from '../utils/pdfUtils';
import { deleteSheetImageBlob } from '../storage';
import { resolveSheetImageUrl, useSheetImageUrl } from '../utils/sheetImageResolver';
import { LiveCameraScanner } from './LiveCameraScanner';

const SheetThumbnailImg: React.FC<{
  sheet: StudentSheet;
  alt: string;
}> = ({ sheet, alt }) => {
  const url = useSheetImageUrl(sheet);
  if (!url) {
    return <span className="text-xs text-slate-400">Không có ảnh xem trước</span>;
  }
  return (
    <img
      src={url}
      alt={alt}
      style={{ transform: `rotate(${sheet.rotation}deg)` }}
      className="max-h-full max-w-full object-contain transition-transform duration-200 shadow-sm bg-white"
    />
  );
};

interface Step3UploadSheetsProps {
  config: ExamConfig;
  answerKeys: Record<string, AnswerKey>;
  calibration: TemplateCalibration;
  sheets: StudentSheet[];
  isGeneratingDemo: boolean;
  onChangeSheets: React.Dispatch<React.SetStateAction<StudentSheet[]>>;
  onGenerateDemoSheets: () => void;
  onOpenCalibration: () => void;
  onPrev: () => void;
  onNext: () => void;
}

const ROTATION_OPTIONS: SheetRotation[] = [0, 90, 180, 270];

export const Step3UploadSheets: React.FC<Step3UploadSheetsProps> = ({
  config,
  answerKeys,
  calibration,
  sheets,
  isGeneratingDemo,
  onChangeSheets,
  onGenerateDemoSheets,
  onOpenCalibration,
  onPrev,
  onNext,
}) => {
  const [activeTab, setActiveTab] = useState<'files' | 'camera'>('files');
  const [isLoadingFiles, setIsLoadingFiles] = useState(false);
  const [fileLoadMessage, setFileLoadMessage] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [cvState, setCvState] = useState<OpenCvStateSnapshot>(() => getOpenCvSnapshot());

  // Batch grading state
  const [isGrading, setIsGrading] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [gradedProgress, setGradedProgress] = useState({ current: 0, total: 0 });
  const pauseRef = useRef(false);
  const cancelRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return subscribeOpenCvStatus(setCvState);
  }, []);

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setIsLoadingFiles(true);
    setUploadError(null);

    const files = Array.from(fileList);
    const addedSheets: StudentSheet[] = [];
    const baseOrder = sheets.length;
    let cursor = 0;

    try {
      for (const file of files) {
        const lower = file.name.toLowerCase();
        if (lower.endsWith('.pdf') || file.type === 'application/pdf') {
          setFileLoadMessage(`Đang tách trang PDF: ${file.name}...`);
          const pages = await extractPdfPagesToImages(file, (cur, tot) => {
            setFileLoadMessage(`Đang đọc ${file.name} (trang ${cur}/${tot})...`);
          });
          pages.forEach((p) => {
            addedSheets.push({
              id: `sheet-${Date.now()}-${baseOrder + cursor}-${Math.random().toString(36).slice(2, 6)}`,
              orderIndex: baseOrder + cursor,
              sourceFileName: file.name,
              pageNumber: p.pageNumber,
              imageDataUrl: p.imageDataUrl,
              rotation: 0,
              status: 'pending',
              detectedExamCode: '',
              detectedSbd: '',
              studentName: '',
              answers: { part1: {}, part2: {}, part3: {} },
              essayScore: null,
              originalOmrMcScore: null,
              warnings: [],
              omrConfidence: 0,
              isVerified: false,
              isManuallyEdited: false,
              notes: '',
            });
            cursor++;
          });
        } else if (
          file.type.startsWith('image/') ||
          /\.(jpg|jpeg|png|webp)$/i.test(lower)
        ) {
          setFileLoadMessage(`Đang nạp ảnh: ${file.name}...`);
          const dataUrl = await readImageFileAsDataUrl(file);
          addedSheets.push({
            id: `sheet-${Date.now()}-${baseOrder + cursor}-${Math.random().toString(36).slice(2, 6)}`,
            orderIndex: baseOrder + cursor,
            sourceFileName: file.name,
            pageNumber: 1,
            imageDataUrl: dataUrl,
            rotation: 0,
            status: 'pending',
            detectedExamCode: '',
            detectedSbd: '',
            studentName: '',
            answers: { part1: {}, part2: {}, part3: {} },
            essayScore: null,
            originalOmrMcScore: null,
            warnings: [],
            omrConfidence: 0,
            isVerified: false,
            isManuallyEdited: false,
            notes: '',
          });
          cursor++;
        } else {
          setUploadError(`Bỏ qua file không hỗ trợ: ${file.name} (chỉ hỗ trợ PDF, JPG, PNG).`);
        }
      }

      if (addedSheets.length > 0) {
        onChangeSheets((prev) => [...prev, ...addedSheets]);
      }
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : 'Đã xảy ra lỗi khi đọc file PDF/Ảnh.'
      );
    } finally {
      setIsLoadingFiles(false);
      setFileLoadMessage(null);
    }
  };

  const handleSetRotation = (id: string, rotation: SheetRotation) => {
    onChangeSheets((prev) =>
      prev.map((s) => (s.id === id ? { ...s, rotation } : s))
    );
  };

  const handleRotateStep = (id: string) => {
    onChangeSheets((prev) =>
      prev.map((s) =>
        s.id === id ? { ...s, rotation: (((s.rotation + 90) % 360) as SheetRotation) } : s
      )
    );
  };

  const handleRemoveSheet = (id: string) => {
    const target = sheets.find((s) => s.id === id);
    if (target?.imageBlobId) {
      void deleteSheetImageBlob(target.imageBlobId);
    }
    onChangeSheets((prev) =>
      prev
        .filter((s) => s.id !== id)
        .map((s, idx) => ({ ...s, orderIndex: idx }))
    );
  };

  const handleStartGrading = async () => {
    if (sheets.length === 0 || isGrading) return;

    setIsGrading(true);
    setIsPaused(false);
    setUploadError(null);
    pauseRef.current = false;
    cancelRef.current = false;
    setGradedProgress({ current: 0, total: sheets.length });

    try {
      // Khởi tạo nhân OpenCV.js singleton 1 lần duy nhất
      await loadOpenCv();
    } catch (err) {
      setUploadError(
        err instanceof Error
          ? err.message
          : 'Không thể khởi tạo nhân OMR OpenCV.js.'
      );
      setIsGrading(false);
      return;
    }

    const snapshot = [...sheets];

    for (let i = 0; i < snapshot.length; i++) {
      if (cancelRef.current) break;

      while (pauseRef.current && !cancelRef.current) {
        await new Promise((r) => setTimeout(r, 120));
      }
      if (cancelRef.current) break;

      const target = snapshot[i];

      onChangeSheets((prev) =>
        prev.map((s) => (s.id === target.id ? { ...s, status: 'grading' } : s))
      );

      // Nhường 1 frame để trình duyệt cập nhật thanh tiến độ mượt mà khi chấm 50–100+ bài
      await new Promise((r) => setTimeout(r, 16));

      const resolvedImg = await resolveSheetImageUrl(target);
      try {
        const omrResult = await scanSheetWithOpenCv({
          imageDataUrl: resolvedImg.url,
          rotation: target.rotation,
          config,
          calibration,
          includeEnhancedImage: false,
        });

        if (cancelRef.current) break;

        const gradedSheetDraft: StudentSheet = {
          ...target,
          status: 'graded',
          detectedExamCode: omrResult.examCode,
          detectedSbd: omrResult.sbd,
          answers: omrResult.answers,
          warnings: [...omrResult.warnings],
          omrConfidence: omrResult.overallConfidence,
          omrMeta: {
            engineName: omrResult.engineName,
            processedAt: omrResult.processedAt,
            bubbleDetections: omrResult.bubbleDetections,
            diagnostics: omrResult.diagnostics,
          },
        };

        const initialScore = scoreStudentSheet(gradedSheetDraft, config, answerKeys);
        gradedSheetDraft.originalOmrMcScore = initialScore.mcTotalScore;

        onChangeSheets((prev) =>
          prev.map((s) => (s.id === target.id ? gradedSheetDraft : s))
        );
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Lỗi xử lý OpenCV.js trên trang phiếu này.';
        onChangeSheets((prev) =>
          prev.map((s) =>
            s.id === target.id
              ? {
                  ...s,
                  status: 'error',
                  warnings: [{ code: 'LOW_CONFIDENCE', message: msg, section: 'meta' }],
                }
              : s
          )
        );
      } finally {
        resolvedImg.revoke();
      }

      setGradedProgress({ current: i + 1, total: snapshot.length });
    }

    setIsGrading(false);
    setIsPaused(false);
    pauseRef.current = false;
  };

  const handleTogglePause = () => {
    const next = !isPaused;
    setIsPaused(next);
    pauseRef.current = next;
  };

  const handleCancelGrading = () => {
    cancelRef.current = true;
    pauseRef.current = false;
    setIsPaused(false);
    setIsGrading(false);
    onChangeSheets((prev) =>
      prev.map((s) => (s.status === 'grading' ? { ...s, status: 'pending' } : s))
    );
  };

  const gradedCount = sheets.filter((s) => s.status === 'graded').length;
  const progressPercent =
    gradedProgress.total > 0
      ? Math.round((gradedProgress.current / gradedProgress.total) * 100)
      : 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
            Tải bài làm học sinh
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Nạp file PDF nhiều trang hoặc ảnh JPG/PNG và chạy lõi nhận diện OMR 3 tầng chuẩn CV 1239 bằng OpenCV.js ngay trên trình duyệt.
          </p>
        </div>

        {/* Source Mode Tabs */}
        <div
          role="tablist"
          aria-label="Nguồn nhập bài làm"
          className="grid grid-cols-2 sm:inline-flex items-center p-1 bg-slate-200/70 rounded-lg w-full sm:w-auto"
        >
          <button
            role="tab"
            type="button"
            aria-selected={activeTab === 'files'}
            onClick={() => setActiveTab('files')}
            className={`inline-flex items-center justify-center gap-1.5 sm:gap-2 px-2.5 sm:px-3.5 py-2 text-[11px] sm:text-sm font-bold rounded-md transition-colors text-center leading-tight sm:whitespace-nowrap ${
              activeTab === 'files'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <FileUp className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Tải PDF / Ảnh từ máy</span>
          </button>
          <button
            role="tab"
            type="button"
            aria-selected={activeTab === 'camera'}
            onClick={() => setActiveTab('camera')}
            className={`inline-flex items-center justify-center gap-1.5 sm:gap-2 px-2.5 sm:px-3.5 py-2 text-[11px] sm:text-sm font-bold rounded-md transition-colors text-center leading-tight sm:whitespace-nowrap ${
              activeTab === 'camera'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Camera className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Quét trực tiếp bằng Camera</span>
          </button>
        </div>
      </div>

      {/* OpenCV.js Runtime Status Banner (loading or error) */}
      {cvState.status === 'loading' && (
        <div
          role="status"
          className="px-4 py-3 rounded-lg bg-blue-50 border border-blue-200 text-sm font-semibold text-blue-900 flex items-center gap-2.5"
        >
          <Loader2 className="w-4 h-4 animate-spin text-blue-700 shrink-0" aria-hidden="true" />
          <span>{cvState.message}</span>
        </div>
      )}

      {cvState.status === 'error' && cvState.error && (
        <div
          role="alert"
          className="px-4 py-3 rounded-lg bg-red-50 border border-red-200 text-sm font-semibold text-red-900 flex items-center justify-between gap-3"
        >
          <span className="inline-flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            {cvState.error}
          </span>
          <button
            type="button"
            onClick={() => void loadOpenCv()}
            className="px-3 py-1 text-xs font-bold bg-white border border-red-300 rounded-md hover:bg-red-100 shrink-0"
          >
            Thử tải lại
          </button>
        </div>
      )}

      {/* Tab 1: Upload PDF / Images */}
      {activeTab === 'files' ? (
        <div className="space-y-6">
          {/* Upload Zone + Demo Button */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6">
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                void handleFilesSelected(e.dataTransfer.files);
              }}
              className="border-2 border-dashed border-slate-300 rounded-xl p-6 sm:p-8 text-center bg-slate-50/70 hover:border-blue-500 transition-colors"
            >
              <ImagePlus
                className="w-10 h-10 text-blue-700 mx-auto mb-3"
                aria-hidden="true"
              />
              <h2 className="text-base font-bold text-slate-900">
                Kéo thả file PDF nhiều trang hoặc tập ảnh phiếu bài làm (JPG, PNG)
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 mt-1 max-w-2xl mx-auto">
                Lõi OMR 3 tầng OpenCV.js chạy cục bộ 100% (Homography toàn cục + Căn chỉnh vùng &amp; Affine 2D RANSAC Phần III + Khóa tâm từng ô 2x), tự giải phóng bộ nhớ sau từng trang để chấm mượt 50–100+ bài.
              </p>

              <div className="flex flex-wrap items-center justify-center gap-3 mt-5">
                <button
                  type="button"
                  disabled={isLoadingFiles || isGrading || isGeneratingDemo}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-bold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 transition-colors"
                >
                  <FileUp className="w-4 h-4" aria-hidden="true" />
                  Chọn file PDF / Ảnh từ máy
                </button>

                <button
                  type="button"
                  disabled={isLoadingFiles || isGrading || isGeneratingDemo}
                  onClick={onGenerateDemoSheets}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 disabled:opacity-50 transition-colors"
                >
                  {isGeneratingDemo ? (
                    <Loader2 className="w-4 h-4 animate-spin text-blue-700" aria-hidden="true" />
                  ) : (
                    <Wand2 className="w-4 h-4 text-blue-700" aria-hidden="true" />
                  )}
                  {isGeneratingDemo
                    ? 'Đang dựng 6 phiếu từ PDF CV 1239...'
                    : 'Tạo 6 phiếu mẫu CV 1239 để kiểm thử'}
                </button>

                <button
                  type="button"
                  disabled={isGrading}
                  onClick={onOpenCalibration}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 disabled:opacity-50 transition-colors"
                >
                  <Sliders className="w-4 h-4 text-slate-600" aria-hidden="true" />
                  Hiệu chuẩn mẫu phiếu
                </button>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".pdf,application/pdf,image/jpeg,image/png,image/webp"
                onChange={(e) => {
                  void handleFilesSelected(e.target.files);
                  e.target.value = '';
                }}
                className="hidden"
                aria-label="Chọn file PDF hoặc ảnh phiếu trả lời học sinh"
              />
            </div>

            {isLoadingFiles && fileLoadMessage && (
              <div className="mt-4 px-4 py-3 rounded-lg bg-blue-50 border border-blue-200 text-sm font-semibold text-blue-900">
                {fileLoadMessage}
              </div>
            )}

            {uploadError && (
              <div
                role="alert"
                className="mt-4 px-4 py-3 rounded-lg bg-red-50 border border-red-200 text-sm font-semibold text-red-900 flex items-center gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                {uploadError}
              </div>
            )}
          </div>

          {/* Grading Action & Progress Bar */}
          {sheets.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Danh sách phiếu đã nạp ({sheets.length} phiếu)
                  </h2>
                  <p className="text-xs text-slate-600 mt-0.5 tabular-nums">
                    Đã chấm: <strong className="text-slate-900">{gradedCount}</strong> /{' '}
                    {sheets.length} phiếu · Nhân nhận diện:{' '}
                    <strong className="text-slate-900">OpenCV.js 3 tầng (CV 1239)</strong>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {!isGrading ? (
                    <button
                      type="button"
                      onClick={() => void handleStartGrading()}
                      className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-bold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors whitespace-nowrap"
                    >
                      <Play className="w-4 h-4" aria-hidden="true" />
                      {gradedCount > 0 ? 'Chấm lại toàn bộ phiếu' : 'Bắt đầu chấm bài'}
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={handleTogglePause}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-amber-900 bg-amber-100 border border-amber-300 rounded-lg hover:bg-amber-200 whitespace-nowrap"
                      >
                        {isPaused ? (
                          <>
                            <Play className="w-4 h-4" aria-hidden="true" />
                            Tiếp tục
                          </>
                        ) : (
                          <>
                            <Pause className="w-4 h-4" aria-hidden="true" />
                            Tạm dừng
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={handleCancelGrading}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 whitespace-nowrap"
                      >
                        <Square className="w-4 h-4" aria-hidden="true" />
                        Hủy chấm
                      </button>
                    </>
                  )}
                </div>
              </div>

              {(isGrading || gradedProgress.total > 0) && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-semibold text-slate-700 tabular-nums">
                    <span>
                      {isGrading
                        ? isPaused
                          ? 'Đã tạm dừng chấm bài'
                          : cvState.status === 'loading'
                            ? 'Đang khởi tạo nhân OMR (OpenCV.js)...'
                            : `Đang chấm OpenCV.js phiếu ${gradedProgress.current}/${gradedProgress.total}...`
                        : `Hoàn tất tiến trình chấm (${gradedCount}/${sheets.length} phiếu)`}
                    </span>
                    <span>{progressPercent}%</span>
                  </div>
                  <div
                    role="progressbar"
                    aria-valuenow={progressPercent}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden border border-slate-200"
                  >
                    <div
                      className={`h-full transition-all duration-200 ${
                        isPaused ? 'bg-amber-500' : 'bg-blue-700'
                      }`}
                      style={{ width: `${progressPercent}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Thumbnails Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 pt-2">
                {sheets.map((sheet, index) => {
                  const score =
                    sheet.status === 'graded'
                      ? scoreStudentSheet(sheet, config, answerKeys)
                      : null;
                  const diag = sheet.omrMeta?.diagnostics;

                  return (
                    <article
                      key={sheet.id}
                      className="border border-slate-200 rounded-xl bg-white overflow-hidden flex flex-col"
                    >
                      {/* Thumbnail Viewport */}
                      <div className="relative h-56 bg-slate-100 border-b border-slate-200 flex items-center justify-center overflow-hidden p-2">
                        <SheetThumbnailImg
                          sheet={sheet}
                          alt={`Phiếu số ${index + 1} - ${sheet.sourceFileName}`}
                        />
                      </div>

                      {/* Metadata & Rotation Controls */}
                      <div className="p-3.5 space-y-3 flex-1 flex flex-col justify-between">
                        <div>
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-bold text-slate-900 tabular-nums">
                              #{index + 1} · Trang {sheet.pageNumber}
                            </span>
                            {sheet.status === 'graded' ? (
                              <span className="inline-flex items-center gap-1 font-bold text-emerald-700 tabular-nums">
                                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                                {score ? `${formatVnDecimal(score.grandTotalScore)} đ` : 'Đã chấm'}
                              </span>
                            ) : sheet.status === 'grading' ? (
                              <span className="font-semibold text-blue-700">Đang chấm...</span>
                            ) : sheet.status === 'error' ? (
                              <span className="font-semibold text-red-700">Lỗi OMR</span>
                            ) : (
                              <span className="text-slate-500 font-medium">Chờ chấm</span>
                            )}
                          </div>
                          <p
                            className="text-xs text-slate-600 truncate mt-1"
                            title={sheet.sourceFileName}
                          >
                            {sheet.sourceFileName}
                          </p>
                          {sheet.status === 'graded' && (
                            <p className="text-[11px] font-mono text-slate-500 mt-1 tabular-nums">
                              SBD: {sheet.detectedSbd || '---'} · MĐ:{' '}
                              {sheet.detectedExamCode || '----'}
                              {diag && (
                                <span
                                  className={
                                    diag.reprojectionErrorPx >= 2.0
                                      ? ' text-amber-700 font-bold'
                                      : ' text-slate-500'
                                  }
                                >
                                  {' '}
                                  · RMS {formatVnDecimal(diag.reprojectionErrorPx, 2)}px
                                </span>
                              )}
                            </p>
                          )}
                        </div>

                        {/* Rotation 90°/180°/270° & Delete */}
                        <div className="pt-2 border-t border-slate-100 space-y-2">
                          <div className="flex items-center justify-between gap-1">
                            <div
                              className="flex items-center gap-1"
                              role="group"
                              aria-label={`Góc xoay phiếu ${index + 1}`}
                            >
                              {ROTATION_OPTIONS.map((deg) => (
                                <button
                                  key={deg}
                                  type="button"
                                  disabled={isGrading}
                                  onClick={() => handleSetRotation(sheet.id, deg)}
                                  className={`px-1.5 py-1 text-[11px] font-mono font-semibold rounded border transition-colors ${
                                    sheet.rotation === deg
                                      ? 'bg-slate-900 text-white border-slate-900'
                                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                                  }`}
                                >
                                  {deg}°
                                </button>
                              ))}
                            </div>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={isGrading}
                                onClick={() => handleRotateStep(sheet.id)}
                                aria-label={`Xoay thêm 90 độ cho phiếu ${index + 1}`}
                                title="Xoay 90°"
                                className="p-1.5 text-slate-600 hover:text-blue-700 hover:bg-blue-50 rounded-md"
                              >
                                <RotateCw className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                disabled={isGrading}
                                onClick={() => handleRemoveSheet(sheet.id)}
                                aria-label={`Xóa phiếu ${index + 1}`}
                                title="Xóa phiếu"
                                className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-md"
                              >
                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      ) : (
        /* Tab 2: Live Camera Scanner (100% cục bộ OpenCV.js) */
        <LiveCameraScanner
          config={config}
          answerKeys={answerKeys}
          calibration={calibration}
          sheets={sheets}
          onChangeSheets={onChangeSheets}
          onSwitchToFilesTab={() => setActiveTab('files')}
        />
      )}

      {/* Footer Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
        <button
          type="button"
          onClick={onPrev}
          className="inline-flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2.5 text-xs sm:text-sm font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
        >
          <ArrowLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
          Quay lại Đáp án
        </button>

        <button
          type="button"
          onClick={onNext}
          className="inline-flex items-center gap-1.5 sm:gap-2 px-4 sm:px-5 py-2.5 text-xs sm:text-sm font-bold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors"
        >
          Tiếp tục: Kết quả & Hậu kiểm
          <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
};
