import { useEffect, useMemo, useRef, useState } from 'react';
import { AiSettingsModal } from './components/AiSettingsModal';
import { CalibrationModal } from './components/CalibrationModal';
import { ConfirmModal } from './components/ConfirmModal';
import { Header } from './components/Header';
import { InAppBrowserBanner } from './components/InAppBrowserBanner';
import { Step1Config } from './components/Step1Config';
import { Step2AnswerKeys } from './components/Step2AnswerKeys';
import { Step3UploadSheets } from './components/Step3UploadSheets';
import { Step4Review } from './components/Step4Review';
import { Step5ExportStats } from './components/Step5ExportStats';
import { Stepper } from './components/Stepper';
import { UserGuideModal } from './components/UserGuideModal';
import { scanSheetWithOpenCv } from './omr/omrEngine';
import { loadOpenCv } from './omr/opencvLoader';
import {
  ATTACHED_BLANK_CV1239_PDF_URL,
  loadStoredCalibration,
  saveStoredCalibration,
  type TemplateCalibration,
} from './omr/templateCV1239';
import { scoreStudentSheet } from './scoring';
import {
  clearDraftFromIndexedDB,
  exportProjectToJson,
  getStoredAiKey,
  getStoredAiModel,
  importProjectFromJson,
  loadDraftFromIndexedDB,
  saveDraftToIndexedDB,
  setStoredAiKey,
  setStoredAiModel,
} from './storage';
import {
  createEmptyAnswerKey,
  DEFAULT_EXAM_CONFIG,
  type AnswerKey,
  type ChamtnProject,
  type ExamConfig,
  type StepId,
  type StudentSheet,
} from './types';
import {
  createSampleAnswerKeys,
  generateDemoStudentSheets,
} from './utils/omrMockEngine';

function ensureAnswerKeysMatchConfig(
  keys: Record<string, AnswerKey>,
  config: ExamConfig
): Record<string, AnswerKey> {
  const next: Record<string, AnswerKey> = { ...keys };
  for (const code of config.examCodes) {
    if (!next[code]) {
      next[code] = createEmptyAnswerKey(code, config);
    }
  }
  return next;
}

export default function App() {
  const [currentStep, setCurrentStep] = useState<StepId>(1);
  const [config, setConfig] = useState<ExamConfig>(DEFAULT_EXAM_CONFIG);
  const [answerKeys, setAnswerKeys] = useState<Record<string, AnswerKey>>(() =>
    createSampleAnswerKeys(DEFAULT_EXAM_CONFIG)
  );
  const [sheets, setSheets] = useState<StudentSheet[]>([]);
  const [calibration, setCalibration] = useState<TemplateCalibration>(() =>
    loadStoredCalibration()
  );

  const [aiKey, setAiKey] = useState<string>(() => getStoredAiKey());
  const [aiModel, setAiModel] = useState<string>(() => getStoredAiModel());
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [aiModalNotice, setAiModalNotice] = useState<string | null>(null);
  const [guideModalOpen, setGuideModalOpen] = useState(false);
  const [calibrationModalOpen, setCalibrationModalOpen] = useState(false);
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [isGeneratingDemo, setIsGeneratingDemo] = useState(false);
  const [isRunningQuickDemo, setIsRunningQuickDemo] = useState(false);
  const [quickDemoProgress, setQuickDemoProgress] = useState<string | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'info' | 'error'; message: string } | null>(null);

  const hydratedRef = useRef(false);

  const showToast = (message: string, type: 'info' | 'error' = 'info') => {
    setToast({ message, type });
  };

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 5200);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [currentStep]);

  // Khôi phục bản nháp từ IndexedDB khi mở ứng dụng
  useEffect(() => {
    let mounted = true;
    void loadDraftFromIndexedDB().then((draft) => {
      if (!mounted) return;
      if (draft) {
        setConfig(draft.config);
        setAnswerKeys(ensureAnswerKeysMatchConfig(draft.answerKeys || {}, draft.config));
        setSheets(Array.isArray(draft.sheets) ? draft.sheets : []);
        setCurrentStep(draft.currentStep || 1);
        const dt = new Date(draft.savedAt);
        if (!Number.isNaN(dt.getTime())) {
          setLastSavedAt(
            dt.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
          );
        }
      }
      hydratedRef.current = true;
    });
    return () => {
      mounted = false;
    };
  }, []);

  // Tự động lưu nháp an toàn vào IndexedDB (debounce 500ms)
  useEffect(() => {
    if (!hydratedRef.current) return;
    const timer = setTimeout(() => {
      const now = new Date();
      const project: ChamtnProject = {
        version: '1.0.0',
        appName: 'CHAMTN PRO',
        savedAt: now.toISOString(),
        currentStep,
        config,
        answerKeys,
        sheets,
      };
      void saveDraftToIndexedDB(project).then(() => {
        setLastSavedAt(
          now.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
        );
      });
    }, 500);
    return () => clearTimeout(timer);
  }, [currentStep, config, answerKeys, sheets]);

  const handleConfigChange = (nextConfig: ExamConfig) => {
    setConfig(nextConfig);
    setAnswerKeys((prev) => ensureAnswerKeysMatchConfig(prev, nextConfig));
  };

  const handleAnswerKeysChange = (
    nextKeys: Record<string, AnswerKey>,
    addedCodes?: string[]
  ) => {
    setAnswerKeys(nextKeys);
    if (addedCodes && addedCodes.length > 0) {
      setConfig((prev) => ({
        ...prev,
        examCodes: Array.from(new Set([...prev.examCodes, ...addedCodes])),
      }));
    }
  };

  const handleFillSampleKeys = () => {
    setAnswerKeys(createSampleAnswerKeys(config));
    showToast(`Đã tạo đáp án mẫu đầy đủ cho ${config.examCodes.length} mã đề.`);
  };

  const handleDownloadBlankSheet = () => {
    const a = document.createElement('a');
    a.href = ATTACHED_BLANK_CV1239_PDF_URL;
    a.download = 'Phieu_TLTN_2025_CV1239_MaDe4So_Trang.pdf';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    showToast('Đang tải xuống Phiếu mẫu trắng chuẩn Bộ GD&ĐT 2025 (CV 1239 — mã đề 4 số).');
  };

  const handleGenerateDemoSheets = async () => {
    if (isGeneratingDemo) return;
    setIsGeneratingDemo(true);
    try {
      let keysToUse = answerKeys;
      const hasAnyAnswer = config.examCodes.some(
        (code) =>
          Object.values(answerKeys[code]?.part1 || {}).some(Boolean) ||
          Object.values(answerKeys[code]?.part3 || {}).some(Boolean)
      );
      if (!hasAnyAnswer) {
        keysToUse = createSampleAnswerKeys(config);
        setAnswerKeys(keysToUse);
      }

      const demo = await generateDemoStudentSheets(config, keysToUse);
      setSheets(demo);
      showToast(
        'Đã tạo 6 phiếu bài làm trực tiếp trên nền PDF CV 1239 chuẩn (có nghiêng nhẹ, tô đúp, bỏ trống, mã sai). Bấm "Bắt đầu chấm bài" để chạy lõi OpenCV.js 3 tầng thật!'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Không thể tạo bộ phiếu mẫu CV 1239.',
        'error'
      );
    } finally {
      setIsGeneratingDemo(false);
    }
  };

  /**
   * Trải nghiệm nhanh trong 30 giây: tự thiết lập cấu hình 9đ TN + 1đ TL, đáp án 4 mã đề,
   * tạo 6 phiếu CV 1239 thật và chạy lõi OMR OpenCV.js 3 tầng -> mở thẳng màn hình Bước 4 hậu kiểm.
   */
  const handleQuickRunDemo = async () => {
    if (isRunningQuickDemo) return;
    setIsRunningQuickDemo(true);
    setQuickDemoProgress('Đang khởi tạo cấu hình & 6 phiếu mẫu CV 1239...');

    try {
      const demoConfig: ExamConfig = {
        ...DEFAULT_EXAM_CONFIG,
        examName: 'Kiểm tra giữa kỳ II — Toán 12 (Dữ liệu mẫu CV 1239)',
        subjectClass: 'Toán 12A1',
        part1Count: 12,
        part2Count: 4,
        part3Count: 4,
        part1Point: 0.25,
        part2Mode: 'A',
        part3Point: 0.5,
        hasEssay: true,
        essayMaxScore: 1,
        examCodes: ['1101', '1102', '1103', '1104'],
      };
      const demoKeys = createSampleAnswerKeys(demoConfig);
      setConfig(demoConfig);
      setAnswerKeys(demoKeys);

      const rawSheets = await generateDemoStudentSheets(demoConfig, demoKeys);
      setQuickDemoProgress('Đang nạp nhân OMR OpenCV.js cục bộ...');
      await loadOpenCv();

      const graded: StudentSheet[] = [];
      const sampleEssayScores: Array<number | null> = [0.75, 1.0, 0.5, null, 0.75, null];

      for (let i = 0; i < rawSheets.length; i++) {
        const sheet = rawSheets[i];
        setQuickDemoProgress(`Đang chấm OMR mẫu ${i + 1}/${rawSheets.length} phiếu...`);
        const omr = await scanSheetWithOpenCv({
          imageDataUrl: sheet.imageDataUrl,
          rotation: sheet.rotation,
          config: demoConfig,
          calibration,
        });

        const draftSheet: StudentSheet = {
          ...sheet,
          status: 'graded',
          detectedExamCode: omr.examCode,
          detectedSbd: omr.sbd,
          answers: omr.answers,
          warnings: omr.warnings,
          omrConfidence: omr.overallConfidence,
          essayScore: sampleEssayScores[i] ?? null,
          omrMeta: {
            engineName: omr.engineName,
            processedAt: omr.processedAt,
            bubbleDetections: omr.bubbleDetections,
            diagnostics: omr.diagnostics,
          },
        };
        const breakdown = scoreStudentSheet(draftSheet, demoConfig, demoKeys);
        graded.push({
          ...draftSheet,
          originalOmrMcScore: breakdown.mcTotalScore,
        });
      }

      setSheets(graded);
      setCurrentStep(4);
      showToast(
        `Đã chấm mẫu thành công ${graded.length} phiếu CV 1239 bằng lõi OpenCV.js cục bộ (không cần API Key). Bạn có thể hậu kiểm ở Bước 4 hoặc sang Bước 5 xuất PDF/Excel!`
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Không thể chạy thử dữ liệu mẫu.',
        'error'
      );
    } finally {
      setIsRunningQuickDemo(false);
      setQuickDemoProgress(null);
    }
  };

  const handleUpdateSheet = (
    sheetId: string,
    updater: (prev: StudentSheet) => StudentSheet
  ) => {
    setSheets((prev) => prev.map((s) => (s.id === sheetId ? updater(s) : s)));
  };

  const handleSaveProject = () => {
    const project: ChamtnProject = {
      version: '1.0.0',
      appName: 'CHAMTN PRO',
      savedAt: new Date().toISOString(),
      currentStep,
      config,
      answerKeys,
      sheets,
    };
    exportProjectToJson(project);
    showToast('Đã tải xuống file dự án (.chamtn.json).');
  };

  const handleLoadProject = async (file: File) => {
    try {
      const loaded = await importProjectFromJson(file);
      setConfig(loaded.config);
      setAnswerKeys(ensureAnswerKeysMatchConfig(loaded.answerKeys, loaded.config));
      setSheets(loaded.sheets);
      setCurrentStep(loaded.currentStep);
      showToast(`Đã mở dự án "${loaded.config.examName}" (${loaded.sheets.length} phiếu).`);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Không thể mở file dự án đã chọn.',
        'error'
      );
    }
  };

  const handleSaveCalibration = (next: TemplateCalibration) => {
    setCalibration(next);
    saveStoredCalibration(next);
    showToast('Đã lưu và áp dụng tọa độ hiệu chuẩn mẫu phiếu CV 1239.');
  };

  const handleSaveAiSettings = (nextKey: string, nextModel: string) => {
    setStoredAiKey(nextKey);
    setStoredAiModel(nextModel);
    setAiKey(nextKey);
    setAiModel(nextModel);
    setAiModalNotice(null);
    showToast(
      nextKey
        ? `Đã lưu Gemini API Key cá nhân cục bộ (model: ${nextModel}).`
        : `Đã xóa Gemini API Key khỏi trình duyệt (mọi tính năng cốt lõi vẫn hoạt động 100%).`
    );
  };

  const handleOpenAiSettings = (contextMsg?: string) => {
    setAiModalNotice(contextMsg ?? null);
    setAiModalOpen(true);
  };

  const handleConfirmResetSession = async () => {
    await clearDraftFromIndexedDB();
    setConfig(DEFAULT_EXAM_CONFIG);
    setAnswerKeys(createSampleAnswerKeys(DEFAULT_EXAM_CONFIG));
    setSheets([]);
    setCurrentStep(1);
    setLastSavedAt(null);
    setResetModalOpen(false);
    showToast('Đã xóa sạch dữ liệu phiên làm việc trong IndexedDB.');
  };

  const stepperSummary = useMemo(() => {
    const totalItemsPerCode =
      config.part1Count + config.part2Count * 4 + config.part3Count;
    let completedKeysCount = 0;
    for (const code of config.examCodes) {
      const key = answerKeys[code];
      if (!key) continue;
      let filled = 0;
      for (let q = 1; q <= config.part1Count; q++) {
        if (key.part1[q]) filled++;
      }
      for (let q = 1; q <= config.part2Count; q++) {
        const p2 = key.part2[q];
        if (p2) {
          if (p2.a) filled++;
          if (p2.b) filled++;
          if (p2.c) filled++;
          if (p2.d) filled++;
        }
      }
      for (let q = 1; q <= config.part3Count; q++) {
        if ((key.part3[q] || '').trim()) filled++;
      }
      if (totalItemsPerCode > 0 && filled === totalItemsPerCode) {
        completedKeysCount++;
      }
    }

    const gradedSheets = sheets.filter((s) => s.status === 'graded');
    const warningSheets = gradedSheets.filter(
      (s) => s.warnings.length > 0 || !answerKeys[s.detectedExamCode.trim()]
    );

    return {
      examCodesCount: config.examCodes.length,
      completedKeysCount,
      uploadedSheetsCount: sheets.length,
      gradedSheetsCount: gradedSheets.length,
      warningSheetsCount: warningSheets.length,
    };
  }, [config, answerKeys, sheets]);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <InAppBrowserBanner />

      <Header
        hasAiKey={Boolean(aiKey)}
        lastSavedAt={lastSavedAt}
        onSaveProject={handleSaveProject}
        onLoadProject={(file) => void handleLoadProject(file)}
        onOpenCalibration={() => setCalibrationModalOpen(true)}
        onOpenAiSettings={() => handleOpenAiSettings()}
        onOpenGuide={() => setGuideModalOpen(true)}
        onRequestResetSession={() => setResetModalOpen(true)}
      />

      <Stepper
        currentStep={currentStep}
        onSelectStep={setCurrentStep}
        summary={stepperSummary}
      />

      <main className="flex-1 max-w-[1400px] w-full mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {toast && (
          <div
            role="status"
            className={`mb-5 px-4 py-3 rounded-lg border text-sm font-semibold flex items-center justify-between gap-3 ${
              toast.type === 'error'
                ? 'bg-red-50 border-red-200 text-red-900'
                : 'bg-blue-50 border-blue-200 text-blue-950'
            }`}
          >
            <span>{toast.message}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="text-xs underline shrink-0"
            >
              Đóng
            </button>
          </div>
        )}

        {currentStep === 1 && (
          <Step1Config
            config={config}
            isRunningQuickDemo={isRunningQuickDemo}
            quickDemoProgress={quickDemoProgress}
            onChangeConfig={handleConfigChange}
            onQuickRunDemo={() => void handleQuickRunDemo()}
            onDownloadBlankSheet={handleDownloadBlankSheet}
            onOpenGuide={() => setGuideModalOpen(true)}
            onNext={() => setCurrentStep(2)}
          />
        )}

        {currentStep === 2 && (
          <Step2AnswerKeys
            config={config}
            answerKeys={answerKeys}
            aiKey={aiKey}
            aiModel={aiModel}
            onChangeAnswerKeys={handleAnswerKeysChange}
            onFillSampleKeys={handleFillSampleKeys}
            onOpenAiSettings={() => handleOpenAiSettings()}
            onPrev={() => setCurrentStep(1)}
            onNext={() => setCurrentStep(3)}
          />
        )}

        {currentStep === 3 && (
          <Step3UploadSheets
            config={config}
            answerKeys={answerKeys}
            calibration={calibration}
            sheets={sheets}
            isGeneratingDemo={isGeneratingDemo}
            onChangeSheets={setSheets}
            onGenerateDemoSheets={() => void handleGenerateDemoSheets()}
            onOpenCalibration={() => setCalibrationModalOpen(true)}
            onPrev={() => setCurrentStep(2)}
            onNext={() => setCurrentStep(4)}
          />
        )}

        {currentStep === 4 && (
          <Step4Review
            config={config}
            answerKeys={answerKeys}
            sheets={sheets}
            aiKey={aiKey}
            aiModel={aiModel}
            onUpdateSheet={handleUpdateSheet}
            onOpenCalibration={() => setCalibrationModalOpen(true)}
            onOpenAiSettings={handleOpenAiSettings}
            onPrev={() => setCurrentStep(3)}
            onNext={() => setCurrentStep(5)}
          />
        )}

        {currentStep === 5 && (
          <Step5ExportStats
            config={config}
            answerKeys={answerKeys}
            sheets={sheets}
            onPrev={() => setCurrentStep(4)}
            onJumpToReview={() => setCurrentStep(4)}
          />
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white mt-auto pb-[env(safe-area-inset-bottom)]">
        <div className="max-w-[1400px] mx-auto px-4 sm:px-6 py-4 space-y-1.5 text-xs text-slate-600">
          <p className="leading-relaxed">
            Ảnh bài làm và điểm học sinh được xử lý cục bộ ngay trên trình duyệt, không tải lên máy chủ lưu trữ. Khi bạn chủ động bấm tính năng AI, chỉ bảng đáp án hoặc vùng ảnh cắt sẽ gửi tới Gemini API bằng khóa cá nhân của bạn.
          </p>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
            <span>CHAMTN PRO — Chuẩn Bộ GD&ĐT 2025 (CV 1239 · mã đề 4 số)</span>
            <span>Lõi OMR 3 tầng OpenCV.js · Tự giải phóng bộ nhớ sau từng trang</span>
          </div>
        </div>
      </footer>

      <UserGuideModal
        isOpen={guideModalOpen}
        isRunningQuickDemo={isRunningQuickDemo}
        onClose={() => setGuideModalOpen(false)}
        onQuickRunDemo={() => void handleQuickRunDemo()}
        onDownloadBlankSheet={handleDownloadBlankSheet}
        onOpenAiSettings={() => handleOpenAiSettings()}
      />

      <CalibrationModal
        isOpen={calibrationModalOpen}
        config={config}
        calibration={calibration}
        onSaveCalibration={handleSaveCalibration}
        onClose={() => setCalibrationModalOpen(false)}
      />

      <AiSettingsModal
        isOpen={aiModalOpen}
        initialKey={aiKey}
        initialModel={aiModel}
        contextMessage={aiModalNotice}
        onClose={() => {
          setAiModalOpen(false);
          setAiModalNotice(null);
        }}
        onSaveSettings={handleSaveAiSettings}
      />

      <ConfirmModal
        isOpen={resetModalOpen}
        title="Xóa dữ liệu phiên làm việc?"
        description="Toàn bộ cấu hình kỳ thi, đáp án các mã đề và danh sách phiếu bài làm đang lưu nháp trong IndexedDB sẽ được xóa về mặc định. Gemini API Key và cấu hình hiệu chuẩn vẫn được giữ nguyên."
        confirmLabel="Xóa dữ liệu phiên này"
        onCancel={() => setResetModalOpen(false)}
        onConfirm={() => void handleConfirmResetSession()}
      />
    </div>
  );
}
