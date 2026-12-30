import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CameraOff,
  CheckCircle2,
  Delete,
  Edit3,
  Flashlight,
  FlashlightOff,
  Loader2,
  Play,
  RefreshCw,
  ScanLine,
  Sparkles,
  SwitchCamera,
  Trash2,
  Zap,
} from 'lucide-react';
import {
  applyEssayKeypadKey,
  classifyLiveScanResult,
  createInitialAutoCaptureState,
  enterAutoCaptureCooldown,
  PREVIEW_LOOP_INTERVAL_MS,
  REQUIRED_STABLE_FRAMES,
  SHARPNESS_LAPLACIAN_MIN,
  stepAutoCaptureState,
  type AutoCaptureTrackerState,
  type LiveCaptureMode,
  type LiveViewfinderObservation,
} from '../omr/liveScanLogic';
import {
  captureHighResViewfinderBlob,
  LiveViewfinderAnalyzer,
} from '../omr/livePreviewAnalyzer';
import { scanSheetWithOpenCv } from '../omr/omrEngine';
import { loadOpenCv } from '../omr/opencvLoader';
import type { TemplateCalibration } from '../omr/templateCV1239';
import { formatVnDecimal, parseVnNumber, scoreStudentSheet } from '../scoring';
import { deleteSheetImageBlob, saveSheetImageBlob } from '../storage';
import type { AnswerKey, ExamConfig, OmrWarning, StudentSheet } from '../types';
import {
  playCleanScanFeedback,
  playWarningScanFeedback,
  unlockScanAudioContext,
} from '../utils/scanFeedback';
import {
  isTorchSupportedByTrack,
  mapCameraErrorToVietnamese,
} from '../utils/mobileBrowser';
import { LiveWarningFixModal } from './LiveWarningFixModal';

interface LiveCameraScannerProps {
  config: ExamConfig;
  answerKeys: Record<string, AnswerKey>;
  calibration: TemplateCalibration;
  sheets: StudentSheet[];
  onChangeSheets: React.Dispatch<React.SetStateAction<StudentSheet[]>>;
  onSwitchToFilesTab: () => void;
}

interface PendingWarningModalState {
  sheetId: string;
  reasons: string[];
  actionableWarnings: OmrWarning[];
  mode: 'warning' | 'edit';
}

const KEYPAD_ROWS = [
  ['7', '8', '9', '+0,25'],
  ['4', '5', '6', '+0,5'],
  ['1', '2', '3', 'BACKSPACE'],
  ['0', ',', 'CLEAR', 'SAVE'],
] as const;

export const LiveCameraScanner: React.FC<LiveCameraScannerProps> = ({
  config,
  answerKeys,
  calibration,
  sheets,
  onChangeSheets,
  onSwitchToFilesTab,
}) => {
  const [captureMode, setCaptureMode] = useState<LiveCaptureMode>('auto');
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [isStartingCamera, setIsStartingCamera] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraRecoveryNotice, setCameraRecoveryNotice] = useState<string | null>(null);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchEnabled, setTorchEnabled] = useState(false);
  const [videoDims, setVideoDims] = useState<{ width: number; height: number } | null>(null);
  const [isGradingFrame, setIsGradingFrame] = useState(false);
  const [captureFlash, setCaptureFlash] = useState(false);

  const [trackerUi, setTrackerUi] = useState<AutoCaptureTrackerState>(() =>
    createInitialAutoCaptureState()
  );
  const [lastObs, setLastObs] = useState<LiveViewfinderObservation | null>(null);

  // Phiếu vừa quét xong (hiển thị thẻ điểm lớn ở cạnh dưới)
  const [activeResultSheetId, setActiveResultSheetId] = useState<string | null>(null);
  const [essayKeypadText, setEssayKeypadText] = useState<string>('');
  const [essaySavedNotice, setEssaySavedNotice] = useState<string | null>(null);

  // Popup cảnh báo tạm dừng quét (hoặc khi giáo viên bấm "Sửa")
  const [warningModal, setWarningModal] = useState<PendingWarningModalState | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const analyzerRef = useRef<LiveViewfinderAnalyzer | null>(null);
  const trackerRef = useRef<AutoCaptureTrackerState>(createInitialAutoCaptureState());
  const loopTimerRef = useRef<number | null>(null);
  const isGradingRef = useRef(false);
  const isPausedByModalRef = useRef(false);
  const lastFingerprintRef = useRef<number[] | null>(null);
  const captureModeRef = useRef<LiveCaptureMode>(captureMode);
  const facingModeRef = useRef<'environment' | 'user'>(facingMode);
  const isCameraActiveRef = useRef(false);
  const needsRecoveryRef = useRef(false);
  const mountedRef = useRef(true);
  const configRef = useRef(config);
  const answerKeysRef = useRef(answerKeys);
  const calibrationRef = useRef(calibration);

  useEffect(() => {
    captureModeRef.current = captureMode;
  }, [captureMode]);

  useEffect(() => {
    facingModeRef.current = facingMode;
  }, [facingMode]);

  useEffect(() => {
    isCameraActiveRef.current = isCameraActive;
  }, [isCameraActive]);

  useEffect(() => {
    configRef.current = config;
    answerKeysRef.current = answerKeys;
    calibrationRef.current = calibration;
  }, [config, answerKeys, calibration]);

  useEffect(() => {
    isPausedByModalRef.current = warningModal !== null;
  }, [warningModal]);

  const stopCameraResources = useCallback((clearRecoveryFlag = true) => {
    if (clearRecoveryFlag) {
      needsRecoveryRef.current = false;
      setCameraRecoveryNotice(null);
    }
    if (loopTimerRef.current !== null) {
      window.clearInterval(loopTimerRef.current);
      loopTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => {
        t.onended = null;
        t.stop();
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    if (analyzerRef.current) {
      analyzerRef.current.dispose();
      analyzerRef.current = null;
    }
    isGradingRef.current = false;
    isCameraActiveRef.current = false;
    setIsGradingFrame(false);
    setIsCameraActive(false);
    setTorchSupported(false);
    setTorchEnabled(false);
    setVideoDims(null);
    setTrackerUi(createInitialAutoCaptureState());
    trackerRef.current = createInitialAutoCaptureState();
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    const handlePageHide = () => {
      stopCameraResources(true);
    };
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      mountedRef.current = false;
      window.removeEventListener('pagehide', handlePageHide);
      stopCameraResources(true);
    };
  }, [stopCameraResources]);

  // Gắn MediaStream chắc chắn ngay sau khi thẻ <video> đã mount trong DOM (chuẩn iOS Safari & Android Chrome)
  useEffect(() => {
    if (!isCameraActive) return;
    const videoEl = videoRef.current;
    const stream = streamRef.current;
    if (!videoEl || !stream) return;
    videoEl.setAttribute('playsinline', 'true');
    videoEl.setAttribute('webkit-playsinline', 'true');
    if (videoEl.srcObject !== stream) {
      videoEl.srcObject = stream;
    }
    const updateDims = () => {
      if (videoEl.videoWidth > 0 && videoEl.videoHeight > 0) {
        setVideoDims({ width: videoEl.videoWidth, height: videoEl.videoHeight });
      }
    };
    videoEl.addEventListener('loadedmetadata', updateDims);
    videoEl.addEventListener('resize', updateDims);
    updateDims();
    void videoEl.play().catch(() => {
      // Trình duyệt có thể tự phát nhờ autoPlay + muted + playsInline
    });
    return () => {
      videoEl.removeEventListener('loadedmetadata', updateDims);
      videoEl.removeEventListener('resize', updateDims);
    };
  }, [isCameraActive]);

  const activeResultSheet = useMemo(
    () => sheets.find((s) => s.id === activeResultSheetId) ?? null,
    [sheets, activeResultSheetId]
  );

  const activeResultScore = useMemo(
    () =>
      activeResultSheet
        ? scoreStudentSheet(activeResultSheet, config, answerKeys)
        : null,
    [activeResultSheet, config, answerKeys]
  );

  const modalSheet = useMemo(
    () => (warningModal ? sheets.find((s) => s.id === warningModal.sheetId) ?? null : null),
    [sheets, warningModal]
  );

  const cameraSheets = useMemo(
    () =>
      sheets
        .filter((s) => Boolean(s.imageBlobId) || s.sourceFileName.startsWith('Camera_'))
        .slice()
        .reverse(),
    [sheets]
  );

  /**
   * Nhịp 2 (Nhịp chấm): Chụp khung hình độ phân giải cao từ <video> -> nén JPEG Blob vào IndexedDB
   * -> chạy thẳng lõi OMR 3 tầng OpenCV.js (KHÔNG gọi Gemini API) -> phản hồi tức thì & chống quét trùng
   */
  const runHighResCaptureAndGrade = useCallback(async () => {
    const video = videoRef.current;
    if (!video || isGradingRef.current || isPausedByModalRef.current) return;

    isGradingRef.current = true;
    setIsGradingFrame(true);
    setCaptureFlash(true);
    window.setTimeout(() => {
      if (mountedRef.current) setCaptureFlash(false);
    }, 180);

    let tempObjectUrl: string | null = null;
    const sheetId = `cam-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    try {
      // 1. Chụp frame độ phân giải cao và nén JPEG Blob (giải phóng canvas ngay lập tức)
      const jpegBlob = await captureHighResViewfinderBlob(video, 0.92);

      // 2. Lưu thẳng Blob vào IndexedDB (tuyệt đối KHÔNG lưu chuỗi base64 lớn trong React state)
      await saveSheetImageBlob(sheetId, jpegBlob);

      // 3. Tạo Object URL tạm cho lõi OMR 3 tầng OpenCV.js và thu hồi ngay trong finally
      tempObjectUrl = URL.createObjectURL(jpegBlob);

      const omrResult = await scanSheetWithOpenCv({
        imageDataUrl: tempObjectUrl,
        rotation: 0,
        config: configRef.current,
        calibration: calibrationRef.current,
        includeEnhancedImage: false,
      });

      if (!mountedRef.current) return;

      const scanStamp = new Date().toLocaleTimeString('vi-VN', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });

      const newSheet: StudentSheet = {
        id: sheetId,
        orderIndex: 0,
        sourceFileName: `Camera_${scanStamp.replace(/:/g, '')}.jpg`,
        pageNumber: 1,
        imageDataUrl: '', // Không giữ base64 lớn trong React state
        imageBlobId: sheetId,
        rotation: 0,
        status: 'graded',
        detectedExamCode: omrResult.examCode,
        detectedSbd: omrResult.sbd,
        studentName: '',
        answers: omrResult.answers,
        essayScore: null,
        originalOmrMcScore: null,
        warnings: [...omrResult.warnings],
        omrConfidence: omrResult.overallConfidence,
        isVerified: false,
        isManuallyEdited: false,
        notes: '',
        omrMeta: {
          engineName: omrResult.engineName,
          processedAt: omrResult.processedAt,
          bubbleDetections: omrResult.bubbleDetections,
          diagnostics: omrResult.diagnostics,
        },
      };

      const scoreBreakdown = scoreStudentSheet(
        newSheet,
        configRef.current,
        answerKeysRef.current
      );
      newSheet.originalOmrMcScore = scoreBreakdown.mcTotalScore;

      // Thêm vào danh sách bài làm toàn cục với orderIndex chuẩn
      onChangeSheets((prev) => [
        ...prev,
        { ...newSheet, orderIndex: prev.length },
      ]);

      // Phân loại phiếu sạch hay phiếu có cảnh báo
      const classification = classifyLiveScanResult(
        newSheet,
        configRef.current,
        answerKeysRef.current
      );

      setActiveResultSheetId(sheetId);
      setEssayKeypadText('');
      setEssaySavedNotice(null);

      if (classification.isClean) {
        // Phiếu sạch: 1 tiếng bíp gọn + rung 60ms + kích hoạt chống quét trùng (đợi nhấc phiếu hoặc 1,5s + đổi tờ)
        playCleanScanFeedback();
        const cooldownState = enterAutoCaptureCooldown(
          performance.now(),
          lastFingerprintRef.current
        );
        trackerRef.current = cooldownState;
        setTrackerUi(cooldownState);
      } else {
        // Phiếu có cảnh báo: 2 tiếng cảnh báo + rung [80, 60, 80] + tạm dừng quét & mở popup ảnh cắt phóng to
        playWarningScanFeedback();
        isPausedByModalRef.current = true;
        setWarningModal({
          sheetId,
          reasons: classification.reasons,
          actionableWarnings: classification.actionableWarnings,
          mode: 'warning',
        });
      }
    } catch (err) {
      if (mountedRef.current) {
        setCameraError(
          err instanceof Error
            ? err.message
            : 'Không thể xử lý khung hình vừa chụp bằng lõi OMR OpenCV.js.'
        );
      }
      await deleteSheetImageBlob(sheetId);
    } finally {
      if (tempObjectUrl) {
        URL.revokeObjectURL(tempObjectUrl);
      }
      isGradingRef.current = false;
      if (mountedRef.current) {
        setIsGradingFrame(false);
      }
    }
  }, [onChangeSheets]);

  /**
   * Mở luồng Camera an toàn chuẩn iOS Safari & Android Chrome:
   * 1. Kiểm tra window.isSecureContext (bắt buộc HTTPS)
   * 2. Dừng sạch track cũ trước khi mở/đổi camera
   * 3. Lần đầu mở với ràng buộc tối giản { video: { facingMode }, audio: false }
   *    (tự hạ xuống { video: true, audio: false } nếu gặp OverconstrainedError)
   * 4. Áp độ phân giải cao bằng track.applyConstraints() bọc trong try/catch để máy yếu không crash
   * 5. Gắn track.onended để khôi phục khi giáo viên chuyển app quay lại
   */
  const openCameraStream = useCallback(
    async (targetFacing: 'environment' | 'user', isAutoRecovery = false) => {
      // Dừng sạch mọi track cũ trước khi mở lại hoặc đổi camera
      stopCameraResources(true);
      setIsStartingCamera(true);
      setCameraError(null);
      setCameraRecoveryNotice(null);

      try {
        const isSecure = typeof window !== 'undefined' ? window.isSecureContext : false;
        const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';

        if (!isSecure) {
          throw new Error(
            mapCameraErrorToVietnamese(null, { isSecureContext: false, userAgent: ua }).message
          );
        }

        if (
          typeof navigator === 'undefined' ||
          !navigator.mediaDevices ||
          typeof navigator.mediaDevices.getUserMedia !== 'function'
        ) {
          throw new Error(
            'Trình duyệt hiện tại không hỗ trợ truy cập Camera. Nếu đang mở trong Zalo/Facebook, hãy mở bằng Safari (iPhone) hoặc Chrome (Android).'
          );
        }

        // Mở bằng ràng buộc tối giản trước để đảm bảo tương thích tối đa trên iOS Safari & Android đời cũ
        const acquireStream = async (): Promise<MediaStream> => {
          try {
            return await navigator.mediaDevices.getUserMedia({
              video: { facingMode: targetFacing },
              audio: false,
            });
          } catch (firstErr) {
            const mapped = mapCameraErrorToVietnamese(firstErr, {
              isSecureContext: isSecure,
              userAgent: ua,
            });
            if (mapped.shouldRetryWithFallback) {
              // Tự hạ cấu hình về tối giản nhất khi gặp OverconstrainedError
              return await navigator.mediaDevices.getUserMedia({
                video: true,
                audio: false,
              });
            }
            throw firstErr;
          }
        };

        const [stream] = await Promise.all([acquireStream(), loadOpenCv()]);

        if (!mountedRef.current) {
          stream.getTracks().forEach((t) => {
            t.onended = null;
            t.stop();
          });
          return;
        }

        const videoTrack = stream.getVideoTracks()[0];
        if (videoTrack) {
          // Bước 2: Nâng độ phân giải cao bằng applyConstraints (bọc try/catch để máy yếu không crash)
          try {
            await videoTrack.applyConstraints({
              width: { ideal: 1920 },
              height: { ideal: 1080 },
            });
          } catch {
            // Giữ nguyên độ phân giải mặc định của thiết bị nếu applyConstraints không được hỗ trợ
          }

          // Chỉ bật nút đèn flash khi thiết bị thực sự có capabilities.torch === true
          setTorchSupported(isTorchSupportedByTrack(videoTrack));
          setTorchEnabled(false);

          // Lắng nghe track.onended (xảy ra khi hệ điều hành thu hồi camera lúc chuyển app)
          videoTrack.onended = () => {
            if (!mountedRef.current) return;
            if (isCameraActiveRef.current) {
              needsRecoveryRef.current = true;
              stopCameraResources(false);
              setCameraRecoveryNotice(
                'Camera tạm dừng do hệ điều hành thu hồi khi chuyển ứng dụng. Bấm "Mở lại Camera" nếu trình duyệt không tự khôi phục.'
              );
            }
          };
        }

        streamRef.current = stream;
        const analyzer = new LiveViewfinderAnalyzer();
        await analyzer.init();
        analyzerRef.current = analyzer;

        const initState = createInitialAutoCaptureState();
        trackerRef.current = initState;
        setTrackerUi(initState);
        isCameraActiveRef.current = true;
        setIsCameraActive(true);

        // Nhịp 1 (Nhịp ngắm nhẹ ~180ms trên bản thu nhỏ từ <video> — KHÔNG dùng ImageCapture)
        loopTimerRef.current = window.setInterval(() => {
          if (!mountedRef.current) return;
          if (isGradingRef.current || isPausedByModalRef.current) return;
          const videoEl = videoRef.current;
          const currentAnalyzer = analyzerRef.current;
          if (!videoEl || !currentAnalyzer || videoEl.readyState < 2) return;

          const now = performance.now();
          const obs = currentAnalyzer.analyzeVideoFrame(videoEl, now);
          if (obs.frameFingerprint) {
            lastFingerprintRef.current = obs.frameFingerprint;
          }
          setLastObs(obs);

          if (captureModeRef.current === 'manual') {
            const manualPhase = !obs.hasRequiredCluster
              ? 'searching'
              : obs.laplacianVariance < SHARPNESS_LAPLACIAN_MIN
                ? 'blurry'
                : 'locked';
            const manualState: AutoCaptureTrackerState = {
              ...trackerRef.current,
              phase: manualPhase,
              inCooldown: false,
            };
            trackerRef.current = manualState;
            setTrackerUi(manualState);
            return;
          }

          const step = stepAutoCaptureState(trackerRef.current, obs);
          trackerRef.current = step.nextState;
          setTrackerUi(step.nextState);

          if (step.shouldTriggerCapture) {
            void runHighResCaptureAndGrade();
          }
        }, PREVIEW_LOOP_INTERVAL_MS);
      } catch (err) {
        stopCameraResources(true);
        const isSecure = typeof window !== 'undefined' ? window.isSecureContext : false;
        const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
        const mapped = mapCameraErrorToVietnamese(err, {
          isSecureContext: isSecure,
          userAgent: ua,
        });
        if (isAutoRecovery) {
          setCameraRecoveryNotice(
            'Bạn vừa quay lại ứng dụng. Bấm "Bắt đầu quét" để mở lại Camera an toàn trên điện thoại.'
          );
        } else {
          setCameraError(mapped.message);
        }
      } finally {
        if (mountedRef.current) {
          setIsStartingCamera(false);
        }
      }
    },
    [runHighResCaptureAndGrade, stopCameraResources]
  );

  // Lắng nghe visibilitychange để tự dừng khi rời app và khôi phục khi giáo viên quay lại
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        if (isCameraActiveRef.current) {
          needsRecoveryRef.current = true;
          stopCameraResources(false);
        }
      } else if (document.visibilityState === 'visible') {
        if (needsRecoveryRef.current && mountedRef.current) {
          needsRecoveryRef.current = false;
          void openCameraStream(facingModeRef.current, true);
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [openCameraStream, stopCameraResources]);

  /**
   * Bắt đầu quét: CHỈ gọi getUserMedia bên trong sự kiện chạm (onClick) của nút "Bắt đầu quét",
   * đồng thời mở khóa AudioContext đồng bộ cho iOS Safari.
   */
  const handleStartScanning = async () => {
    unlockScanAudioContext();
    if (isStartingCamera || isCameraActive) return;
    await openCameraStream(facingMode, false);
  };

  const handleSwitchCamera = async () => {
    unlockScanAudioContext();
    if (isStartingCamera) return;
    const nextFacing: 'environment' | 'user' =
      facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(nextFacing);
    if (isCameraActive) {
      await openCameraStream(nextFacing, false);
    }
  };

  const handleToggleTorch = async () => {
    const stream = streamRef.current;
    const videoTrack = stream?.getVideoTracks()[0];
    if (!videoTrack || !isTorchSupportedByTrack(videoTrack)) {
      setTorchSupported(false);
      return;
    }
    const nextTorch = !torchEnabled;
    try {
      await videoTrack.applyConstraints({
        advanced: [{ torch: nextTorch } as MediaTrackConstraintSet],
      });
      setTorchEnabled(nextTorch);
    } catch {
      // Thiết bị không cho phép đổi torch trong trạng thái hiện tại
      setTorchEnabled(false);
    }
  };

  const handleDiscardSheet = async (sheetId: string) => {
    onChangeSheets((prev) =>
      prev
        .filter((s) => s.id !== sheetId)
        .map((s, idx) => ({ ...s, orderIndex: idx }))
    );
    await deleteSheetImageBlob(sheetId);

    if (activeResultSheetId === sheetId) {
      setActiveResultSheetId(null);
      setEssayKeypadText('');
    }
    if (warningModal?.sheetId === sheetId) {
      setWarningModal(null);
      isPausedByModalRef.current = false;
      const nextState = enterAutoCaptureCooldown(performance.now());
      trackerRef.current = nextState;
      setTrackerUi(nextState);
    }
  };

  const handleResumeFromModal = () => {
    setWarningModal(null);
    isPausedByModalRef.current = false;
    const nextState = enterAutoCaptureCooldown(
      performance.now(),
      lastFingerprintRef.current
    );
    trackerRef.current = nextState;
    setTrackerUi(nextState);
  };

  const handleKeypadPress = (key: string) => {
    if (!activeResultSheet) return;
    if (key === 'SAVE') {
      const parsed = parseVnNumber(essayKeypadText);
      const safeVal =
        parsed === null
          ? 0
          : Math.max(0, Math.min(config.essayMaxScore, Math.round(parsed * 100) / 100));
      onChangeSheets((prev) =>
        prev.map((s) =>
          s.id === activeResultSheet.id
            ? { ...s, essayScore: safeVal, isManuallyEdited: true }
            : s
        )
      );
      setEssaySavedNotice(`Đã lưu điểm TL: ${formatVnDecimal(safeVal)} đ`);
      return;
    }

    const nextText = applyEssayKeypadKey(essayKeypadText, key, config.essayMaxScore);
    setEssayKeypadText(nextText);
    setEssaySavedNotice(null);

    // Cập nhật điểm TL xem trước ngay khi gõ số hợp lệ
    const parsed = parseVnNumber(nextText);
    onChangeSheets((prev) =>
      prev.map((s) =>
        s.id === activeResultSheet.id
          ? {
              ...s,
              essayScore:
                nextText === ''
                  ? null
                  : parsed !== null && parsed <= config.essayMaxScore
                    ? Math.round(parsed * 100) / 100
                    : s.essayScore,
            }
          : s
      )
    );
  };

  // Xác định màu viền & thông điệp khung ngắm theo trạng thái khóa nét
  const frameStyle = useMemo(() => {
    if (isGradingFrame) {
      return {
        border: 'border-blue-400',
        corner: 'border-blue-400',
        badgeBg: 'bg-blue-700/90 text-white',
        label: 'Đang chấm OMR 3 tầng (OpenCV.js)...',
      };
    }
    if (warningModal) {
      return {
        border: 'border-amber-400',
        corner: 'border-amber-400',
        badgeBg: 'bg-amber-600/90 text-white',
        label: 'Đang tạm dừng — xác nhận cảnh báo trên phiếu',
      };
    }
    switch (trackerUi.phase) {
      case 'locked':
        return {
          border: 'border-emerald-400 shadow-[0_0_0_3px_rgba(52,211,153,0.45)]',
          corner: 'border-emerald-400',
          badgeBg: 'bg-emerald-600/95 text-white',
          label:
            captureMode === 'auto'
              ? 'Đã khóa nét — Tự động chụp!'
              : 'Khóa nét tốt — Bấm nút Chụp thủ công',
        };
      case 'locking':
        return {
          border: 'border-amber-300',
          corner: 'border-amber-300',
          badgeBg: 'bg-amber-500/90 text-slate-950',
          label: `Đang giữ ổn định (${trackerUi.stableFrameCount}/${REQUIRED_STABLE_FRAMES})...`,
        };
      case 'blurry':
        return {
          border: 'border-amber-400/90',
          corner: 'border-amber-400',
          badgeBg: 'bg-amber-600/90 text-white',
          label: 'Thấy mốc nhưng ảnh chưa nét — giữ yên điện thoại',
        };
      case 'cooldown':
        return {
          border: 'border-sky-400',
          corner: 'border-sky-400',
          badgeBg: 'bg-sky-700/90 text-white',
          label: 'Đã chấm xong — Nhấc phiếu cũ ra để quét tờ tiếp theo',
        };
      default:
        return {
          border: 'border-white/75',
          corner: 'border-white',
          badgeBg: 'bg-slate-900/80 text-white',
          label: `Đang tìm mốc định vị CV 1239 (${lastObs?.markersFound ?? 0}/8 mốc)...`,
        };
    }
  }, [isGradingFrame, warningModal, trackerUi, captureMode, lastObs]);

  return (
    <section
      aria-label="Quét trực tiếp bằng Camera"
      className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-5"
    >
      {/* Top Toolbar: Chế độ chụp + Bắt đầu / Dừng quét */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-4 border-b border-slate-200">
        <div className="min-w-0">
          <h2 className="text-base sm:text-lg font-extrabold text-slate-900 flex items-center gap-2">
            <ScanLine className="w-5 h-5 text-blue-700 shrink-0" aria-hidden="true" />
            Quét trực tiếp bằng Camera (100% cục bộ OpenCV.js)
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Tự động kiểm tra mốc định vị, độ nét Laplacian và độ ổn định 3 khung hình — ảnh nén JPEG Blob lưu an toàn trong IndexedDB.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 w-full lg:w-auto shrink-0">
          {/* Chuyển đổi Tự động chụp khi khóa nét vs Chụp thủ công */}
          <div
            role="group"
            aria-label="Chế độ chụp Camera"
            className="grid grid-cols-2 sm:inline-flex items-center p-1 bg-slate-100 border border-slate-200 rounded-lg w-full sm:w-auto"
          >
            <button
              type="button"
              aria-pressed={captureMode === 'auto'}
              onClick={() => setCaptureMode('auto')}
              className={`inline-flex items-center justify-center gap-1.5 px-2 sm:px-3 py-1.5 text-[11px] sm:text-xs font-bold rounded-md transition-colors text-center leading-tight sm:whitespace-nowrap ${
                captureMode === 'auto'
                  ? 'bg-blue-700 text-white shadow-sm'
                  : 'text-slate-700 hover:text-slate-900'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Tự động chụp khi khóa nét</span>
            </button>
            <button
              type="button"
              aria-pressed={captureMode === 'manual'}
              onClick={() => setCaptureMode('manual')}
              className={`inline-flex items-center justify-center gap-1.5 px-2 sm:px-3 py-1.5 text-[11px] sm:text-xs font-bold rounded-md transition-colors text-center leading-tight sm:whitespace-nowrap ${
                captureMode === 'manual'
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'text-slate-700 hover:text-slate-900'
              }`}
            >
              <Camera className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Chụp thủ công</span>
            </button>
          </div>

          {!isCameraActive ? (
            <button
              type="button"
              disabled={isStartingCamera}
              onClick={() => void handleStartScanning()}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-extrabold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-60 transition-colors shadow-sm whitespace-nowrap w-full sm:w-auto"
            >
              {isStartingCamera ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <Play className="w-4 h-4" aria-hidden="true" />
              )}
              {isStartingCamera ? 'Đang mở Camera & OMR...' : 'Bắt đầu quét'}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => stopCameraResources(true)}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-bold text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 transition-colors whitespace-nowrap w-full sm:w-auto"
            >
              <CameraOff className="w-4 h-4" aria-hidden="true" />
              Dừng quét
            </button>
          )}
        </div>
      </div>

      {/* Camera Recovery Notice (khi quay lại ứng dụng trên iOS Safari / Android) */}
      {cameraRecoveryNotice && !cameraError && (
        <div
          role="status"
          className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs sm:text-sm text-amber-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <span className="font-semibold">{cameraRecoveryNotice}</span>
          <button
            type="button"
            onClick={() => void handleStartScanning()}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            Mở lại Camera
          </button>
        </div>
      )}

      {/* Camera Error Banner */}
      {cameraError && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <span className="inline-flex items-start gap-2 font-semibold">
            <AlertCircle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{cameraError}</span>
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleStartScanning()}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold bg-white border border-red-300 rounded-lg hover:bg-red-100"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              Thử lại
            </button>
            <button
              type="button"
              onClick={onSwitchToFilesTab}
              className="px-3 py-1.5 text-xs font-bold bg-blue-700 text-white rounded-lg hover:bg-blue-800"
            >
              Tải ảnh từ máy
            </button>
          </div>
        </div>
      )}

      {/* Main Split Layout: Viewfinder (Left / Top on mobile) + Instant Result Card & Session Log (Right / Bottom on mobile) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Khung ngắm tỷ lệ chuẩn 461 : 1000 */}
        <div className="lg:col-span-5 flex flex-col items-center space-y-3">
          <div
            data-testid="live-viewfinder-frame"
            data-phase={isCameraActive ? trackerUi.phase : 'idle'}
            style={{ aspectRatio: '461 / 1000' }}
            className="relative w-full max-w-[272px] sm:max-w-[280px] rounded-2xl overflow-hidden bg-slate-950 border-2 border-slate-800 shadow-lg select-none"
          >
            {/* Video Live Stream */}
            {isCameraActive ? (
              <video
                ref={videoRef}
                autoPlay
                muted
                playsInline
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center text-slate-300 bg-gradient-to-b from-slate-900 to-slate-950">
                <div className="w-14 h-14 rounded-2xl bg-slate-800/90 border border-slate-700 flex items-center justify-center mb-3">
                  <Camera className="w-7 h-7 text-emerald-400" aria-hidden="true" />
                </div>
                <p className="text-sm font-extrabold text-white">
                  Khung ngắm chuẩn phiếu CV 1239 (461 : 1000)
                </p>
                <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                  Bấm <strong className="text-emerald-400">Bắt đầu quét</strong> để mở camera sau. Đưa phiếu vào vừa khung — hệ thống sẽ tự khóa nét và chấm ngay trong ~2–4 giây/bài.
                </p>
                <button
                  type="button"
                  disabled={isStartingCamera}
                  onClick={() => void handleStartScanning()}
                  className="mt-5 inline-flex items-center gap-2 px-5 py-2.5 text-sm font-extrabold text-white bg-emerald-600 rounded-xl hover:bg-emerald-500 transition-colors shadow"
                >
                  <Play className="w-4 h-4" aria-hidden="true" />
                  Bắt đầu quét
                </button>
              </div>
            )}

            {/* Flash nhẹ khi tự chụp */}
            {captureFlash && (
              <div className="absolute inset-0 bg-emerald-300/35 pointer-events-none transition-opacity" />
            )}

            {/* Lớp khung căn mốc viền dọc tỷ lệ phiếu mẫu 461:1000 */}
            <div className="absolute inset-3 pointer-events-none flex flex-col justify-between">
              {/* Khung viền đổi màu theo trạng thái khóa nét */}
              <div
                className={`absolute inset-0 rounded-xl border-2 transition-colors duration-150 ${
                  isCameraActive ? frameStyle.border : 'border-dashed border-slate-500/70'
                }`}
              />

              {/* 4 góc căn mốc định vị */}
              <div className="relative flex justify-between p-0.5">
                <span
                  className={`w-6 h-6 border-t-4 border-l-4 rounded-tl-md transition-colors ${
                    isCameraActive ? frameStyle.corner : 'border-blue-400'
                  }`}
                />
                <span
                  className={`w-6 h-6 border-t-4 border-r-4 rounded-tr-md transition-colors ${
                    isCameraActive ? frameStyle.corner : 'border-blue-400'
                  }`}
                />
              </div>

              {/* Hướng dẫn ngắn phía trên khung ngắm */}
              <div className="relative -mt-auto mb-auto pt-1 px-2 text-center">
                <div className="inline-block px-3 py-1.5 rounded-lg bg-slate-950/75 backdrop-blur-xs text-[11px] font-bold text-white leading-snug shadow">
                  Đưa phiếu vừa khung — giữ phẳng, tránh bóng đổ
                </div>
              </div>

              {/* Thanh trạng thái nhịp ngắm nhẹ dưới đáy khung */}
              {isCameraActive && (
                <div className="relative px-2 pb-2 space-y-1.5 text-center">
                  <div
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold shadow ${frameStyle.badgeBg}`}
                  >
                    {isGradingFrame ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                    ) : trackerUi.phase === 'locked' ? (
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    ) : (
                      <Zap className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    )}
                    <span>{frameStyle.label}</span>
                  </div>

                  {/* Chỉ báo 3 điều kiện khóa nét siêu gọn */}
                  {lastObs && !isGradingFrame && (
                    <div className="flex items-center justify-center gap-2 text-[10px] font-mono text-white/95">
                      <span className="px-1.5 py-0.5 rounded bg-slate-950/70">
                        Mốc: {lastObs.markersFound}/8
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-slate-950/70">
                        Nét: {Math.round(lastObs.laplacianVariance)}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-slate-950/70">
                        Ổn định: {trackerUi.stableFrameCount}/{REQUIRED_STABLE_FRAMES}
                      </span>
                    </div>
                  )}
                </div>
              )}

              <div className="relative flex justify-between p-0.5">
                <span
                  className={`w-6 h-6 border-b-4 border-l-4 rounded-bl-md transition-colors ${
                    isCameraActive ? frameStyle.corner : 'border-blue-400'
                  }`}
                />
                <span
                  className={`w-6 h-6 border-b-4 border-r-4 rounded-br-md transition-colors ${
                    isCameraActive ? frameStyle.corner : 'border-blue-400'
                  }`}
                />
              </div>
            </div>

            {/* Overlay đang chấm OMR 3 tầng */}
            {isGradingFrame && (
              <div className="absolute inset-0 bg-slate-950/55 flex flex-col items-center justify-center gap-2 text-white p-4 text-center">
                <Loader2 className="w-9 h-9 animate-spin text-emerald-400" aria-hidden="true" />
                <span className="text-sm font-extrabold">
                  Đang chấm lõi OMR 3 tầng...
                </span>
                <span className="text-[11px] text-slate-200">
                  Không gọi API ngoài · Tự giải phóng RAM WASM
                </span>
              </div>
            )}
          </div>

          {/* Thanh điều khiển dưới khung ngắm: Chụp thủ công + Đổi camera + Đèn flash (chỉ hiện khi hỗ trợ torch) */}
          {isCameraActive && (
            <div className="w-full max-w-[272px] sm:max-w-[280px] space-y-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isGradingFrame || Boolean(warningModal)}
                  onClick={() => void runHighResCaptureAndGrade()}
                  className={`flex-1 inline-flex items-center justify-center gap-2 px-3.5 py-3 text-sm font-extrabold rounded-xl transition-colors disabled:opacity-50 ${
                    captureMode === 'manual'
                      ? 'bg-blue-700 text-white hover:bg-blue-800 shadow-sm'
                      : 'bg-slate-900 text-white hover:bg-slate-800'
                  }`}
                >
                  <Camera className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">
                    {captureMode === 'manual' ? 'Chụp & Chấm' : 'Chụp ngay'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={isStartingCamera || isGradingFrame}
                  onClick={() => void handleSwitchCamera()}
                  title="Đổi camera sau / trước"
                  aria-label="Đổi camera sau hoặc trước"
                  className="w-11 h-11 rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 flex items-center justify-center shrink-0 disabled:opacity-50"
                >
                  <SwitchCamera className="w-4 h-4" aria-hidden="true" />
                </button>

                {torchSupported && (
                  <button
                    type="button"
                    onClick={() => void handleToggleTorch()}
                    title={torchEnabled ? 'Tắt đèn flash' : 'Bật đèn flash'}
                    aria-label={torchEnabled ? 'Tắt đèn flash' : 'Bật đèn flash'}
                    aria-pressed={torchEnabled}
                    className={`w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 transition-colors ${
                      torchEnabled
                        ? 'bg-amber-500 text-slate-950 border-amber-600'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                    }`}
                  >
                    {torchEnabled ? (
                      <FlashlightOff className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <Flashlight className="w-4 h-4" aria-hidden="true" />
                    )}
                  </button>
                )}
              </div>

              {videoDims && (
                <div className="text-[11px] font-mono text-slate-500 text-center tabular-nums">
                  Luồng thực tế: {videoDims.width}×{videoDims.height}px ·{' '}
                  {facingMode === 'environment' ? 'Camera sau' : 'Camera trước'}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Cột phải / dưới: Thẻ kết quả tức thì lớn + Bàn phím TL gọn (nếu có TL) + Danh sách vừa quét */}
        <div className="lg:col-span-7 space-y-4">
          {/* Thẻ điểm lớn tức thì sau khi quét */}
          {activeResultSheet && activeResultScore ? (
            <div
              data-testid="live-result-card"
              className="rounded-2xl border-2 border-emerald-500 bg-white shadow-md overflow-hidden"
            >
              <div className="bg-emerald-50 px-4 py-3 border-b border-emerald-200 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <CheckCircle2
                    className="w-5 h-5 text-emerald-700 shrink-0"
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-emerald-950 uppercase tracking-wide">
                      Kết quả phiếu vừa quét #{activeResultSheet.orderIndex + 1}
                    </div>
                    <div className="text-[11px] text-emerald-800 font-mono truncate">
                      {activeResultSheet.sourceFileName} · SBD:{' '}
                      {activeResultSheet.detectedSbd || '---'}
                      {activeResultSheet.omrMeta?.diagnostics
                        ? ` · RMS ${formatVnDecimal(
                            activeResultSheet.omrMeta.diagnostics.reprojectionErrorPx,
                            2
                          )}px (${activeResultSheet.omrMeta.diagnostics.durationMs}ms)`
                        : ''}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      const cls = classifyLiveScanResult(
                        activeResultSheet,
                        config,
                        answerKeys
                      );
                      setWarningModal({
                        sheetId: activeResultSheet.id,
                        reasons: cls.reasons,
                        actionableWarnings: cls.actionableWarnings,
                        mode: 'edit',
                      });
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-100"
                  >
                    <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                    Sửa
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDiscardSheet(activeResultSheet.id)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    Hủy bài này
                  </button>
                </div>
              </div>

              {/* Số điểm TỔNG BÀI lớn + Mã đề + P.I / P.II / P.III */}
              <div className="p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 bg-red-50/70 border border-red-200 rounded-xl px-4 py-3">
                  <div>
                    <div className="text-[11px] font-extrabold uppercase tracking-wide text-red-800">
                      TỔNG BÀI
                    </div>
                    <div className="flex items-baseline gap-2 mt-0.5 tabular-nums">
                      <span
                        data-testid="live-card-grand-total"
                        className="text-4xl font-extrabold text-red-700 leading-none"
                      >
                        {formatVnDecimal(activeResultScore.grandTotalScore)}
                      </span>
                      <span className="text-base font-bold text-slate-600">
                        / {formatVnDecimal(activeResultScore.maxGrandScore)} đ
                      </span>
                    </div>
                    {config.hasEssay && (
                      <div className="text-xs font-semibold text-slate-700 mt-1 tabular-nums">
                        TN: <strong>{formatVnDecimal(activeResultScore.mcTotalScore)}</strong> + TL:{' '}
                        <strong className="text-blue-700">
                          {formatVnDecimal(activeResultScore.essayScore)}
                        </strong>
                      </div>
                    )}
                  </div>

                  <div className="text-right">
                    <div className="text-[11px] font-bold text-slate-500 uppercase">Mã đề</div>
                    <div className="text-2xl font-mono font-extrabold text-slate-900 tabular-nums">
                      {activeResultSheet.detectedExamCode || '----'}
                    </div>
                  </div>
                </div>

                {/* Chi tiết P.I / P.II / P.III */}
                <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
                  <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5">
                    <div className="text-[11px] font-bold text-slate-500">Phần I</div>
                    <div className="text-base font-extrabold text-slate-900 mt-0.5">
                      {formatVnDecimal(activeResultScore.part1Score)} đ
                    </div>
                    <div className="text-[11px] text-slate-600">
                      {activeResultScore.part1Correct}/{config.part1Count} đúng
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5">
                    <div className="text-[11px] font-bold text-slate-500">Phần II</div>
                    <div className="text-base font-extrabold text-slate-900 mt-0.5">
                      {formatVnDecimal(activeResultScore.part2Score)} đ
                    </div>
                    <div className="text-[11px] text-slate-600">
                      {activeResultScore.part2Breakdown.map((b) => `${b.correctSubCount}ý`).join('+') || '0ý'}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5">
                    <div className="text-[11px] font-bold text-slate-500">Phần III</div>
                    <div className="text-base font-extrabold text-slate-900 mt-0.5">
                      {formatVnDecimal(activeResultScore.part3Score)} đ
                    </div>
                    <div className="text-[11px] text-slate-600">
                      {activeResultScore.part3Correct}/{config.part3Count} đúng
                    </div>
                  </div>
                </div>

                {/* Bàn phím số gọn nhập nhanh điểm Tự luận (TL) ngay tại chỗ khi bật TL */}
                {config.hasEssay && (
                  <div
                    data-testid="live-essay-keypad"
                    className="rounded-xl bg-blue-50/70 border border-blue-200 p-3 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-extrabold text-blue-950">
                          Nhập nhanh điểm Tự luận (tối đa {formatVnDecimal(config.essayMaxScore)} đ)
                        </div>
                        <div className="text-[11px] text-blue-800">
                          Có thể bỏ qua để nhập sau ở Bước 4
                        </div>
                      </div>
                      <div className="px-3 py-1 rounded-lg bg-white border border-blue-300 font-mono text-lg font-extrabold text-blue-800 min-w-[82px] text-right tabular-nums">
                        {essayKeypadText || '0,00'}
                      </div>
                    </div>

                    <div className="grid grid-cols-4 gap-1.5">
                      {KEYPAD_ROWS.flat().map((key) => {
                        const isSave = key === 'SAVE';
                        const isClear = key === 'CLEAR';
                        const isBack = key === 'BACKSPACE';
                        const isQuick = key.startsWith('+');
                        return (
                          <button
                            key={key}
                            type="button"
                            onClick={() => handleKeypadPress(key)}
                            aria-label={
                              isBack
                                ? 'Xóa 1 ký tự điểm TL'
                                : isClear
                                  ? 'Xóa trắng điểm TL'
                                  : isSave
                                    ? 'Lưu điểm TL'
                                    : `Phím ${key}`
                            }
                            className={`h-10 rounded-lg text-sm font-extrabold border transition-colors flex items-center justify-center ${
                              isSave
                                ? 'bg-blue-700 text-white border-blue-700 hover:bg-blue-800'
                                : isQuick
                                  ? 'bg-blue-100 text-blue-900 border-blue-300 hover:bg-blue-200 text-xs font-mono'
                                  : isClear || isBack
                                    ? 'bg-slate-100 text-slate-700 border-slate-300 hover:bg-slate-200 text-xs'
                                    : 'bg-white text-slate-900 border-slate-300 hover:bg-slate-50 font-mono'
                            }`}
                          >
                            {isBack ? (
                              <Delete className="w-4 h-4" aria-hidden="true" />
                            ) : isClear ? (
                              'Xóa'
                            ) : isSave ? (
                              'Lưu TL'
                            ) : (
                              key
                            )}
                          </button>
                        );
                      })}
                    </div>

                    {essaySavedNotice && (
                      <div className="text-xs font-bold text-emerald-700">
                        {essaySavedNotice}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-6 text-center space-y-2">
              <div className="text-sm font-bold text-slate-800">
                Thẻ điểm tức thì sẽ hiện ngay tại đây sau mỗi tờ phiếu
              </div>
              <p className="text-xs text-slate-600 max-w-md mx-auto leading-relaxed">
                Phiếu sạch sẽ phát 1 tiếng bíp gọn và tự đợi nhấc phiếu (hoặc 1,5 giây) trước khi nhận tờ tiếp theo. Phiếu có cảnh báo sẽ phát 2 tiếng bíp, tạm dừng quét và phóng to đúng vùng nghi vấn để sửa 1 chạm.
              </p>
            </div>
          )}

          {/* Danh sách bài đã quét qua Camera trong phiên */}
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800">
                Phiếu vừa quét bằng Camera ({cameraSheets.length})
              </span>
              <span className="text-[11px] text-slate-500">
                Lưu JPEG Blob trong IndexedDB (nhẹ RAM)
              </span>
            </div>

            {cameraSheets.length === 0 ? (
              <div className="px-4 py-5 text-xs text-slate-500 text-center">
                Chưa có phiếu nào được quét bằng Camera trong phiên này.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 max-h-60 overflow-y-auto">
                {cameraSheets.map((item) => {
                  const sc = scoreStudentSheet(item, config, answerKeys);
                  const isActive = item.id === activeResultSheetId;
                  const hasWarn = item.warnings.length > 0 || sc.hasMissingKey;
                  return (
                    <div
                      key={item.id}
                      className={`px-4 py-2.5 flex items-center justify-between gap-3 text-xs ${
                        isActive ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setActiveResultSheetId(item.id);
                          setEssayKeypadText(
                            item.essayScore !== null
                              ? formatVnDecimal(item.essayScore)
                              : ''
                          );
                          setEssaySavedNotice(null);
                        }}
                        className="flex-1 text-left min-w-0"
                      >
                        <div className="font-bold text-slate-900 truncate tabular-nums">
                          #{item.orderIndex + 1} · MĐ{' '}
                          <span className="font-mono">{item.detectedExamCode || '----'}</span> · SBD{' '}
                          <span className="font-mono">{item.detectedSbd || '---'}</span>
                        </div>
                        <div className="text-[11px] text-slate-500 tabular-nums">
                          Tổng: <strong className="text-slate-900">{formatVnDecimal(sc.grandTotalScore)} đ</strong>
                          {hasWarn ? ' · Có cảnh báo' : ' · Phiếu sạch'}
                        </div>
                      </button>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            const cls = classifyLiveScanResult(item, config, answerKeys);
                            setWarningModal({
                              sheetId: item.id,
                              reasons: cls.reasons,
                              actionableWarnings: cls.actionableWarnings,
                              mode: 'edit',
                            });
                          }}
                          aria-label={`Sửa phiếu số ${item.orderIndex + 1}`}
                          className="p-1.5 text-slate-600 hover:text-blue-700 hover:bg-blue-50 rounded-md"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDiscardSheet(item.id)}
                          aria-label={`Hủy phiếu số ${item.orderIndex + 1}`}
                          className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-md"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Popup cảnh báo tạm dừng quét / sửa nhanh với ảnh cắt phóng to */}
      {warningModal && modalSheet && (
        <LiveWarningFixModal
          sheet={modalSheet}
          reasons={warningModal.reasons}
          actionableWarnings={warningModal.actionableWarnings}
          config={config}
          answerKeys={answerKeys}
          mode={warningModal.mode}
          onUpdateSheet={(updater) =>
            onChangeSheets((prev) =>
              prev.map((s) => (s.id === modalSheet.id ? updater(s) : s))
            )
          }
          onDiscardSheet={() => void handleDiscardSheet(modalSheet.id)}
          onResumeScanning={handleResumeFromModal}
        />
      )}
    </section>
  );
};
