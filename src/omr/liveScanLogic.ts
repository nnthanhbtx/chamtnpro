import { formatVnDecimal, parseVnNumber } from '../scoring';
import type { AnswerKey, ExamConfig, OmrWarning, StudentSheet } from '../types';

export const VIEWFINDER_ASPECT_RATIO = 461 / 1000;
export const PREVIEW_LOOP_INTERVAL_MS = 180;
export const ANTI_DUPLICATE_COOLDOWN_MS = 1500;
export const SHARPNESS_LAPLACIAN_MIN = 55;
export const REQUIRED_STABLE_FRAMES = 3;
export const MAX_MARKER_DRIFT_NORM = 0.022;
export const NEW_SHEET_FINGERPRINT_DIFF_MIN = 6.5;

export type LiveCaptureMode = 'auto' | 'manual';

export type LiveViewfinderPhase =
  | 'searching'
  | 'blurry'
  | 'locking'
  | 'locked'
  | 'cooldown';

export interface VideoCropRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

/**
 * Tính vùng cắt nguồn trên luồng <video> khớp đúng tỷ lệ khung ngắm phiếu CV 1239 (461 : 1000).
 * Giữ tối đa chiều cao khi quay ngang (webcam desktop) hoặc tối đa chiều rộng khi cầm dọc (điện thoại).
 */
export function computeVideoViewfinderCrop(
  videoW: number,
  videoH: number,
  targetAspect = VIEWFINDER_ASPECT_RATIO
): VideoCropRect {
  const safeW = Math.max(1, videoW);
  const safeH = Math.max(1, videoH);
  const videoAspect = safeW / safeH;

  if (videoAspect > targetAspect) {
    // Video rộng hơn khung dọc 461:1000 -> lấy trọn chiều cao, cắt giữa theo chiều ngang
    const sh = safeH;
    const sw = Math.min(safeW, Math.round(sh * targetAspect));
    const sx = Math.floor((safeW - sw) / 2);
    return { sx, sy: 0, sw, sh };
  }

  // Video cao hơn khung 461:1000 -> lấy trọn chiều ngang, cắt giữa theo chiều dọc
  const sw = safeW;
  const sh = Math.min(safeH, Math.round(sw / targetAspect));
  const sy = Math.floor((safeH - sh) / 2);
  return { sx: 0, sy, sw, sh };
}

export interface MarkerBBoxSignature {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  centroidX: number;
  centroidY: number;
}

export interface LiveViewfinderObservation {
  markersFound: number;
  hasRequiredCluster: boolean;
  laplacianVariance: number;
  signature: MarkerBBoxSignature | null;
  /** Chữ ký độ sáng lưới 4x4 (16 số 0..255) để phân biệt tờ phiếu mới đặt đè lên tờ cũ */
  frameFingerprint?: number[];
  timestampMs: number;
}

export interface AutoCaptureTrackerState {
  phase: LiveViewfinderPhase;
  stableFrameCount: number;
  lastSignature: MarkerBBoxSignature | null;
  inCooldown: boolean;
  cooldownStartMs: number;
  sheetRemovedSinceCapture: boolean;
  capturedFingerprint: number[] | null;
}

export interface AutoCaptureStepResult {
  nextState: AutoCaptureTrackerState;
  shouldTriggerCapture: boolean;
  cooldownRemainingMs: number;
}

export function createInitialAutoCaptureState(): AutoCaptureTrackerState {
  return {
    phase: 'searching',
    stableFrameCount: 0,
    lastSignature: null,
    inCooldown: false,
    cooldownStartMs: 0,
    sheetRemovedSinceCapture: false,
    capturedFingerprint: null,
  };
}

export function enterAutoCaptureCooldown(
  nowMs: number,
  capturedFingerprint: number[] | null = null
): AutoCaptureTrackerState {
  return {
    phase: 'cooldown',
    stableFrameCount: 0,
    lastSignature: null,
    inCooldown: true,
    cooldownStartMs: nowMs,
    sheetRemovedSinceCapture: false,
    capturedFingerprint,
  };
}

export function computeFingerprintDiff(a: number[] | null, b: number[] | undefined): number {
  if (!a || !b || a.length === 0 || a.length !== b.length) return Infinity;
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    sum += Math.abs(a[i] - b[i]);
  }
  return sum / a.length;
}

export function computeSignatureDrift(
  a: MarkerBBoxSignature,
  b: MarkerBBoxSignature
): number {
  return Math.max(
    Math.abs(a.minX - b.minX),
    Math.abs(a.minY - b.minY),
    Math.abs(a.maxX - b.maxX),
    Math.abs(a.maxY - b.maxY),
    Math.hypot(a.centroidX - b.centroidX, a.centroidY - b.centroidY)
  );
}

/**
 * Máy trạng thái thuần (pure state machine) cho nhịp ngắm Auto-Capture:
 * - Chống quét trùng: khi đang ở cooldown, đợi khung hình mất mốc (đã nhấc phiếu cũ)
 *   HOẶC hết cooldown 1,5 giây mới mở lại chế độ nhận tờ tiếp theo.
 * - Khóa nét 3 điều kiện: (a) đủ cụm mốc chính, (b) phương sai Laplacian vượt ngưỡng,
 *   (c) vị trí mốc ổn định qua 2–3 frame liên tiếp -> kích hoạt tự chụp!
 */
export function stepAutoCaptureState(
  prev: AutoCaptureTrackerState,
  obs: LiveViewfinderObservation,
  options?: {
    sharpnessThreshold?: number;
    requiredStableFrames?: number;
    maxDriftNorm?: number;
    cooldownMs?: number;
  }
): AutoCaptureStepResult {
  const sharpnessMin = options?.sharpnessThreshold ?? SHARPNESS_LAPLACIAN_MIN;
  const requiredFrames = options?.requiredStableFrames ?? REQUIRED_STABLE_FRAMES;
  const maxDrift = options?.maxDriftNorm ?? MAX_MARKER_DRIFT_NORM;
  const cooldownMs = options?.cooldownMs ?? ANTI_DUPLICATE_COOLDOWN_MS;

  // 1. Giai đoạn chống quét trùng sau khi vừa chấm xong 1 phiếu sạch
  if (prev.inCooldown) {
    const elapsed = Math.max(0, obs.timestampMs - prev.cooldownStartMs);
    const removedNow = prev.sheetRemovedSinceCapture || obs.markersFound < 3;
    const cooldownDone = elapsed >= cooldownMs;
    const sheetChangedVisually =
      prev.capturedFingerprint === null ||
      computeFingerprintDiff(prev.capturedFingerprint, obs.frameFingerprint) >=
        NEW_SHEET_FINGERPRINT_DIFF_MIN;

    // Thoát cooldown khi đã nhấc phiếu cũ (mất mốc) sau >= 300ms,
    // HOẶC đã hết cooldown 1,5 giây và nội dung phiếu đã thay đổi (tránh quét lặp vô hạn cùng 1 tờ khi nhập TL)
    if ((removedNow && elapsed >= 300) || (cooldownDone && sheetChangedVisually)) {
      const resetState: AutoCaptureTrackerState = {
        phase: 'searching',
        stableFrameCount: 0,
        lastSignature: null,
        inCooldown: false,
        cooldownStartMs: 0,
        sheetRemovedSinceCapture: false,
        capturedFingerprint: null,
      };
      if (!obs.hasRequiredCluster || !obs.signature) {
        return {
          nextState: resetState,
          shouldTriggerCapture: false,
          cooldownRemainingMs: 0,
        };
      }
      if (obs.laplacianVariance < sharpnessMin) {
        return {
          nextState: { ...resetState, phase: 'blurry' },
          shouldTriggerCapture: false,
          cooldownRemainingMs: 0,
        };
      }
      return {
        nextState: {
          ...resetState,
          phase: 'locking',
          stableFrameCount: 1,
          lastSignature: obs.signature,
        },
        shouldTriggerCapture: false,
        cooldownRemainingMs: 0,
      };
    }

    return {
      nextState: {
        ...prev,
        phase: 'cooldown',
        sheetRemovedSinceCapture: removedNow,
      },
      shouldTriggerCapture: false,
      cooldownRemainingMs: Math.max(0, cooldownMs - elapsed),
    };
  }

  // 2. Kiểm tra điều kiện (a): thấy đủ cụm mốc định vị chính
  if (!obs.hasRequiredCluster || !obs.signature) {
    return {
      nextState: {
        ...prev,
        phase: 'searching',
        stableFrameCount: 0,
        lastSignature: null,
      },
      shouldTriggerCapture: false,
      cooldownRemainingMs: 0,
    };
  }

  // 3. Kiểm tra điều kiện (b): độ nét ảnh qua phương sai Laplacian vượt ngưỡng
  if (obs.laplacianVariance < sharpnessMin) {
    return {
      nextState: {
        ...prev,
        phase: 'blurry',
        stableFrameCount: 0,
        lastSignature: obs.signature,
      },
      shouldTriggerCapture: false,
      cooldownRemainingMs: 0,
    };
  }

  // 4. Kiểm tra điều kiện (c): vị trí mốc ổn định qua 2–3 frame liên tiếp
  const isStableFromPrev =
    prev.lastSignature !== null &&
    computeSignatureDrift(prev.lastSignature, obs.signature) <= maxDrift;

  const nextStableCount = isStableFromPrev ? prev.stableFrameCount + 1 : 1;

  if (nextStableCount >= requiredFrames) {
    return {
      nextState: {
        ...prev,
        phase: 'locked',
        stableFrameCount: nextStableCount,
        lastSignature: obs.signature,
      },
      shouldTriggerCapture: true,
      cooldownRemainingMs: 0,
    };
  }

  return {
    nextState: {
      ...prev,
      phase: 'locking',
      stableFrameCount: nextStableCount,
      lastSignature: obs.signature,
    },
    shouldTriggerCapture: false,
    cooldownRemainingMs: 0,
  };
}

export interface LiveScanClassification {
  isClean: boolean;
  reasons: string[];
  actionableWarnings: OmrWarning[];
}

/**
 * Kiểm tra chuỗi đáp án Phần III có dấu hiệu tô sai cấu trúc / nghi ngờ hay không
 */
function isSuspiciousPart3Raw(raw: string): boolean {
  const s = raw.trim();
  if (!s) return false;
  if (s === '-' || s === ',' || s.startsWith(',') || s.endsWith(',') || s.endsWith('-')) {
    return true;
  }
  const commaCount = (s.match(/[.,]/g) || []).length;
  const minusCount = (s.match(/-/g) || []).length;
  if (commaCount > 1 || minusCount > 1) return true;
  if (s.includes('-') && !s.startsWith('-')) return true;
  return false;
}

/**
 * Phân loại phiếu vừa quét bằng Live Camera thành Phiếu sạch hoặc Phiếu có cảnh báo cần dừng quét & xử lý ngay:
 * Cảnh báo gồm: sai/thiếu mã đề, tô đúp mờ, mất góc/cắt mép, sai số tái chiếu >= 2,0 px, nét Phần III nghi ngờ.
 */
export function classifyLiveScanResult(
  sheet: StudentSheet,
  config: ExamConfig,
  answerKeys: Record<string, AnswerKey>
): LiveScanClassification {
  const reasons: string[] = [];
  const actionableWarnings: OmrWarning[] = [];

  const pushWarningOnce = (w: OmrWarning) => {
    const exists = actionableWarnings.some(
      (item) =>
        item.code === w.code &&
        item.section === w.section &&
        item.questionNumber === w.questionNumber &&
        item.subItem === w.subItem
    );
    if (!exists) actionableWarnings.push(w);
  };

  // 1. Sai/thiếu mã đề
  const codeTrim = sheet.detectedExamCode.trim();
  const hasValidCode =
    /^\d{4}$/.test(codeTrim) &&
    config.examCodes.includes(codeTrim) &&
    Boolean(answerKeys[codeTrim]);

  if (!hasValidCode) {
    const msg = codeTrim
      ? `Mã đề "${codeTrim}" không hợp lệ hoặc chưa có đáp án.`
      : 'Không đọc được Mã đề thi (4 số).';
    reasons.push(msg);
    pushWarningOnce({ code: 'ERR_CODE', message: msg, section: 'meta' });
  }

  // 2. Mất góc / cắt mép phiếu
  const diag = sheet.omrMeta?.diagnostics;
  if (diag?.clippedEdge || sheet.warnings.some((w) => w.code === 'CLIPPED')) {
    const msg = 'Ảnh phiếu bị mất góc hoặc cắt mép viền ngoài.';
    reasons.push(msg);
    pushWarningOnce({ code: 'CLIPPED', message: msg, section: 'meta' });
  }

  // 3. Sai số tái chiếu >= 2,0 px
  if (diag && diag.reprojectionErrorPx >= 2.0) {
    const msg = `Sai số tái chiếu ${formatVnDecimal(diag.reprojectionErrorPx, 2)} px (≥ 2,00 px) — ảnh có thể bị cong/mờ.`;
    reasons.push(msg);
    pushWarningOnce({ code: 'LOW_CONFIDENCE', message: msg, section: 'meta' });
  }

  // 4. Các cảnh báo từ lõi OMR (tô đúp mờ, mã đề lỗi, Phần III nghi ngờ)
  for (const w of sheet.warnings) {
    if (
      w.code === 'WARN_DOUBLE' ||
      w.code === 'AMBIGUOUS_BUBBLE' ||
      w.code === 'ERR_CODE' ||
      w.code === 'INVALID_EXAM_CODE'
    ) {
      if (!reasons.includes(w.message)) reasons.push(w.message);
      pushWarningOnce(w);
    } else if (w.section === 'part3') {
      if (!reasons.includes(w.message)) reasons.push(w.message);
      pushWarningOnce(w);
    }
  }

  // 5. Nét Phần III nghi ngờ (format bất thường hoặc độ tin cậy thấp)
  for (let q = 1; q <= Math.min(6, config.part3Count); q++) {
    const val = sheet.answers.part3[q] || '';
    const det = sheet.omrMeta?.bubbleDetections?.find(
      (b) => b.section === 'part3' && b.questionNumber === q
    );
    if (isSuspiciousPart3Raw(val) || (det && (det.ambiguous || det.confidence < 0.7))) {
      const msg = `Phần III – Câu ${q}: nét tô nghi ngờ ("${val || 'trống'}"), cần đối chiếu ảnh phóng to.`;
      if (!reasons.includes(msg)) reasons.push(msg);
      pushWarningOnce({
        code: 'AMBIGUOUS_BUBBLE',
        message: msg,
        section: 'part3',
        questionNumber: q,
      });
    }
  }

  return {
    isClean: reasons.length === 0,
    reasons,
    actionableWarnings,
  };
}

/**
 * Xử lý thao tác bấm phím trên bàn phím số gọn nhập điểm Tự luận (TL)
 */
export function applyEssayKeypadKey(
  currentText: string,
  key: string,
  maxScore: number
): string {
  if (key === 'CLEAR') return '';
  if (key === 'BACKSPACE') return currentText.slice(0, -1);

  if (key === '+0,25' || key === '+0,5') {
    const delta = key === '+0,25' ? 0.25 : 0.5;
    const base = parseVnNumber(currentText) ?? 0;
    const nextVal = Math.min(maxScore, Math.round((base + delta) * 100) / 100);
    return formatVnDecimal(nextVal, nextVal % 1 === 0 ? 0 : 2).replace(/,(\d)0$/, ',$1');
  }

  if (key === ',' || key === '.') {
    if (currentText.includes(',') || currentText.includes('.')) return currentText;
    return currentText === '' ? '0,' : `${currentText},`;
  }

  if (/^\d$/.test(key)) {
    const next = currentText === '0' ? key : `${currentText}${key}`;
    if (next.length > 5) return currentText;
    const parsed = parseVnNumber(next);
    if (parsed !== null && parsed > maxScore) {
      return currentText;
    }
    return next;
  }

  return currentText;
}
