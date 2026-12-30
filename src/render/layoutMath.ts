import {
  formatPart3InputDisplay,
  formatVnDecimal,
  scoreStudentSheet,
} from '../scoring';
import { TEMPLATE_CV1239 } from '../omr/templateCV1239';
import type {
  AnswerKey,
  ExamConfig,
  OmrDiagnostics,
  OmrWarning,
  Part2QuestionBreakdown,
  StudentSheet,
} from '../types';

export const RENDER_25X_WIDTH = 1152;
export const RENDER_25X_HEIGHT = 2500;

export interface Rect2D {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SummaryBoxLayout {
  placement: 'right_empty_zone' | 'part3_right_fallback' | 'bottom_margin_fallback';
  rect: Rect2D;
  /** Chiều cao vùng trắng bổ sung dưới phiếu nếu cần chừa chỗ cho bảng thống kê ở chế độ dự phòng */
  extraBottomPx: number;
}

export interface DuplicateGroup {
  reason: 'sbd' | 'name';
  value: string;
  sheetIds: string[];
}

export interface SheetAnomalyReport {
  duplicateGroups: DuplicateGroup[];
  duplicateSheetIds: string[];
  clippedSheetIds: string[];
  invalidExamCodeSheetIds: string[];
  essayPositiveSheetIds: string[];
  handwrittenMismatchSheetIds: string[];
  sheetAnomalyNotes: Record<string, string[]>;
}

/**
 * Định dạng thang điểm tối đa gọn đẹp chuẩn Việt Nam: 10.00 -> "10", 7.50 -> "7,5", 7.25 -> "7,25"
 */
export function formatCompactMaxScore(value: number): string {
  const fixed2 = formatVnDecimal(value, 2);
  if (fixed2.endsWith(',00')) return fixed2.slice(0, -3);
  if (fixed2.endsWith('0')) return fixed2.slice(0, -1);
  return fixed2;
}

/**
 * Định dạng tóm tắt số ý đúng Phần II theo quy chuẩn CHẤM TN TOÁN PRO: ví dụ "4ý+3ý+4ý+2ý"
 */
export function formatPart2SubCountsText(breakdown: Part2QuestionBreakdown[]): string {
  if (!breakdown || breakdown.length === 0) return '0ý';
  return breakdown.map((q) => `${q.correctSubCount}ý`).join('+');
}

/**
 * Sắp xếp chuỗi đáp số Phần III (tối đa 4 ký tự) vào đúng 4 cột CV 1239:
 * - Cột 0: có thể chứa '-' hoặc chữ số 0..9
 * - Cột 1 & 2: có thể chứa ',' hoặc chữ số 0..9
 * - Cột 3: chỉ chứa chữ số 0..9
 */
export function alignPart3StringToColumns(raw: string): Array<string | null> {
  const cleaned = formatPart3InputDisplay(raw)
    .replace(/[^0-9,-]/g, '')
    .slice(0, 4);
  if (!cleaned) return [null, null, null, null];

  const chars = cleaned.split('');
  const cols: Array<string | null> = [null, null, null, null];

  // Nếu có dấu phẩy và dấu phẩy ở vị trí 0 (ví dụ ",5"), dịch sang cột 1
  if (chars[0] === ',') {
    chars.unshift('0');
  }

  // Đặt tuần tự từ trái sang phải (chuẩn tô Phần III CV 1239 Bộ GD&ĐT)
  let cIdx = 0;
  for (const ch of chars) {
    if (cIdx > 3) break;
    if (ch === '-' && cIdx > 0) continue;
    if (ch === ',' && cIdx === 0) {
      cIdx = 1;
    }
    if (ch === ',' && cIdx > 2) continue;
    cols[cIdx] = ch;
    cIdx++;
  }
  return cols;
}

/**
 * Tính hệ số phóng bán kính vòng tròn chấm (tự phóng tỷ lệ nếu ảnh chụp cận)
 * Chuẩn nền 2.5x: chiều ngang nội dung phiếu ~ 1152 px -> scale = 1.0 (R = 9px, Mã đề R = 8px)
 */
export function computeBubbleScaleFactor(
  diagnostics: OmrDiagnostics | undefined,
  drawnRect: Rect2D
): number {
  const baseWidthScale = drawnRect.w / RENDER_25X_WIDTH;
  if (!diagnostics || diagnostics.markers.length < 2) {
    return Math.max(0.7, Math.min(2.0, baseWidthScale));
  }

  const leftTop = diagnostics.markers.find((m) => m.id === 'L_TL' && m.found);
  const rightTop = diagnostics.markers.find((m) => m.id === 'L_TR' && m.found);
  const leftMid = diagnostics.markers.find((m) => m.id === 'L_ML' && m.found);
  const rightMid = diagnostics.markers.find((m) => m.id === 'L_MR' && m.found);

  const pair =
    leftTop && rightTop
      ? [leftTop, rightTop]
      : leftMid && rightMid
        ? [leftMid, rightMid]
        : null;

  if (!pair) {
    return Math.max(0.7, Math.min(2.0, baseWidthScale));
  }

  const detectedSpanPx = Math.hypot(
    (pair[1].detectedNormX - pair[0].detectedNormX) * drawnRect.w,
    (pair[1].detectedNormY - pair[0].detectedNormY) * drawnRect.h
  );
  // Khoảng cách lý thuyết giữa cột trái (0.03222) và cột phải (0.96392) trên nền 1152 px
  const expectedSpanAt25x = (0.96392 - 0.03222) * RENDER_25X_WIDTH;
  const ratio = detectedSpanPx / Math.max(1, expectedSpanAt25x);
  return Math.max(0.72, Math.min(2.0, ratio));
}

/**
 * Tính vị trí cụm khối TỔNG BÀI + bảng THỐNG KÊ ĐIỂM trên ảnh 2.5x:
 * - Mặc định (P.I <= 20 và P.II <= 4): đặt trọn cụm ở vùng trống bên phải phiếu
 *   x ∈ [0.514; 0.962], y ∈ [0.342; 0.668], kích thước 400–470 px × 425–500 px (theo thang 2.5x).
 * - Dự phòng (P.I > 20 hoặc P.II > 4):
 *   + Nếu P.III <= 3: đặt ở khoảng trống phải Phần III (Câu 4–6).
 *   + Ngược lại: đặt ở dải lề trắng rộng phía dưới Phần III (tự mở rộng lề đáy để giữ cỡ chữ >= 18pt).
 */
export function computeSummaryBoxLayout(
  config: ExamConfig,
  drawnRect: Rect2D,
  currentCanvasHeight: number
): SummaryBoxLayout {
  const s = drawnRect.w / RENDER_25X_WIDTH;
  const canUseRightEmptyZone = config.part1Count <= 20 && config.part2Count <= 4;

  if (canUseRightEmptyZone) {
    const zoneX = drawnRect.x + drawnRect.w * 0.514;
    const zoneY = drawnRect.y + drawnRect.h * 0.342;
    const zoneW = drawnRect.w * (0.962 - 0.514);
    const zoneH = drawnRect.h * (0.668 - 0.342);

    const minW = 400 * s;
    const maxW = 470 * s;
    const minH = 425 * s;
    const maxH = 500 * s;

    const w = Math.max(minW, Math.min(maxW, zoneW - 24 * s));
    const h = Math.max(minH, Math.min(maxH, zoneH - 20 * s));

    // Căn giữa trong khoảng trống bên phải, chừa lề cho bóng đổ (5, 6)
    const x = zoneX + (zoneW - w) / 2;
    const y = zoneY + (zoneH - h) / 2;

    return {
      placement: 'right_empty_zone',
      rect: { x, y, w, h },
      extraBottomPx: 0,
    };
  }

  // Dự phòng 1: Phần III <= 3 câu -> khoảng trống bên phải Phần III (Câu 4–6) đủ rộng >= 450px
  if (config.part3Count <= 3) {
    const zoneX = drawnRect.x + drawnRect.w * 0.514;
    const zoneY = drawnRect.y + drawnRect.h * 0.688;
    const zoneW = drawnRect.w * (0.962 - 0.514);
    const zoneH = drawnRect.h * (0.946 - 0.688);

    const w = Math.max(400 * s, Math.min(470 * s, zoneW - 18 * s));
    const h = Math.min(495 * s, Math.max(415 * s, zoneH - 10 * s));
    const x = zoneX + (zoneW - w) / 2;
    const y = zoneY + Math.max(0, (zoneH - h) / 2);

    return {
      placement: 'part3_right_fallback',
      rect: { x, y, w, h },
      extraBottomPx: 0,
    };
  }

  // Dự phòng 2: Đặt trọn cụm ở lề trắng phía dưới Phần III (không che bất kỳ ô tô nào)
  const w = 468 * s;
  const h = 472 * s;
  const availableBelowSheet = currentCanvasHeight - (drawnRect.y + drawnRect.h);
  const neededBelow = h + 32 * s;
  const extraBottomPx =
    availableBelowSheet >= neededBelow ? 0 : Math.ceil(neededBelow - availableBelowSheet);

  const x = drawnRect.x + (drawnRect.w - w) / 2;
  const y = drawnRect.y + drawnRect.h + 14 * s;

  return {
    placement: 'bottom_margin_fallback',
    rect: { x, y, w, h },
    extraBottomPx,
  };
}

function normalizeNameKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

/**
 * Tổng hợp danh sách bất thường toàn bộ lô phiếu cho Bước 4 & xuất Excel:
 * - Trùng bài (trùng SBD hoặc trùng Họ tên)
 * - Cắt mép (CLIPPED)
 * - Sai mã đề / thiếu đáp án (ERR_CODE / INVALID_EXAM_CODE)
 * - Có điểm Tự luận TL > 0
 * - Chênh lệch điểm viết tay (>= 0,25đ)
 */
export function detectSheetAnomalies(
  sheets: StudentSheet[],
  config: ExamConfig,
  answerKeys: Record<string, AnswerKey>
): SheetAnomalyReport {
  const graded = sheets.filter((s) => s.status === 'graded');
  const sbdMap = new Map<string, string[]>();
  const nameMap = new Map<string, string[]>();
  const notesMap: Record<string, string[]> = {};

  const addNote = (id: string, note: string) => {
    if (!notesMap[id]) notesMap[id] = [];
    if (!notesMap[id].includes(note)) notesMap[id].push(note);
  };

  const clippedSheetIds: string[] = [];
  const invalidExamCodeSheetIds: string[] = [];
  const essayPositiveSheetIds: string[] = [];
  const handwrittenMismatchSheetIds: string[] = [];

  for (const sheet of graded) {
    const score = scoreStudentSheet(sheet, config, answerKeys);

    // 1. Gom nhóm SBD & Họ tên để phát hiện trùng bài
    const sbdClean = sheet.detectedSbd.trim();
    if (sbdClean.length >= 4) {
      const list = sbdMap.get(sbdClean) ?? [];
      list.push(sheet.id);
      sbdMap.set(sbdClean, list);
    }
    const nameClean = normalizeNameKey(sheet.studentName);
    if (nameClean.length >= 3) {
      const list = nameMap.get(nameClean) ?? [];
      list.push(sheet.id);
      nameMap.set(nameClean, list);
    }

    // 2. Cắt mép
    const isClipped =
      sheet.omrMeta?.diagnostics?.clippedEdge ||
      sheet.warnings.some((w) => w.code === 'CLIPPED');
    if (isClipped) {
      clippedSheetIds.push(sheet.id);
      addNote(sheet.id, 'Cắt mép phiếu');
    }

    // 3. Sai mã đề / thiếu mã đề
    const isInvalidCode =
      score.hasMissingKey ||
      !config.examCodes.includes(sheet.detectedExamCode.trim()) ||
      sheet.warnings.some((w) => w.code === 'ERR_CODE' || w.code === 'INVALID_EXAM_CODE');
    if (isInvalidCode) {
      invalidExamCodeSheetIds.push(sheet.id);
      addNote(sheet.id, `Sai mã đề (${sheet.detectedExamCode || 'trống'})`);
    }

    // 4. Có Tự luận TL > 0
    if (config.hasEssay && score.essayScore > 0) {
      essayPositiveSheetIds.push(sheet.id);
    }

    // 5. Lệch điểm viết tay >= 0,25đ
    if (score.handwrittenMismatch && score.handwrittenDelta !== null) {
      handwrittenMismatchSheetIds.push(sheet.id);
      const sign = score.handwrittenDelta >= 0 ? '+' : '';
      addNote(
        sheet.id,
        `Lệch điểm viết tay ${sign}${formatVnDecimal(score.handwrittenDelta)}đ`
      );
    }

    // 6. Ghi chú tô đúp / bỏ trống / sai số OMR cao
    const doubleWarnings = sheet.warnings.filter((w) => w.code === 'WARN_DOUBLE');
    if (doubleWarnings.length > 0) {
      addNote(sheet.id, `Tô đúp (${doubleWarnings.length})`);
    }
    const blankWarnings = sheet.warnings.filter((w) => w.code === 'BLANK');
    if (blankWarnings.length > 0) {
      addNote(sheet.id, `Bỏ trống (${blankWarnings.length})`);
    }
    if (
      sheet.omrMeta?.diagnostics &&
      sheet.omrMeta.diagnostics.reprojectionErrorPx >= 2.0
    ) {
      addNote(
        sheet.id,
        `Sai số OMR ${formatVnDecimal(sheet.omrMeta.diagnostics.reprojectionErrorPx, 2)}px`
      );
    }
  }

  const duplicateGroups: DuplicateGroup[] = [];
  const dupSet = new Set<string>();

  for (const [sbd, ids] of sbdMap.entries()) {
    if (ids.length > 1) {
      duplicateGroups.push({ reason: 'sbd', value: sbd, sheetIds: ids });
      ids.forEach((id) => {
        dupSet.add(id);
        addNote(id, `Trùng SBD ${sbd}`);
      });
    }
  }
  for (const [normName, ids] of nameMap.entries()) {
    if (ids.length > 1) {
      // Nếu cặp phiếu chưa trùng SBD thì ghi nhận trùng tên
      const alreadySameGroup = duplicateGroups.some(
        (g) => g.sheetIds.length === ids.length && ids.every((id) => g.sheetIds.includes(id))
      );
      if (!alreadySameGroup) {
        const display =
          graded.find((s) => s.id === ids[0])?.studentName.trim() || normName;
        duplicateGroups.push({ reason: 'name', value: display, sheetIds: ids });
        ids.forEach((id) => {
          dupSet.add(id);
          addNote(id, `Trùng họ tên (${display})`);
        });
      }
    }
  }

  return {
    duplicateGroups,
    duplicateSheetIds: Array.from(dupSet),
    clippedSheetIds,
    invalidExamCodeSheetIds,
    essayPositiveSheetIds,
    handwrittenMismatchSheetIds,
    sheetAnomalyNotes: notesMap,
  };
}

/**
 * Xác định khung chuẩn hóa [0..1] mà tờ phiếu CV 1239 thực sự chiếm trong ảnh nguồn
 * dựa trên tập mốc đen lớn đã nhận diện (hỗ trợ cả ảnh chụp dọc 461:1000 hoặc ảnh chụp xa có lề rộng).
 */
export function getDetectedSheetBoundsNorm(diagnostics?: OmrDiagnostics): Rect2D {
  const full: Rect2D = { x: 0, y: 0, w: 1, h: 1 };
  if (!diagnostics || !diagnostics.markers || diagnostics.markers.length < 4) {
    return full;
  }

  const foundLarge = diagnostics.markers.filter((m) => m.group === 'large' && m.found);
  if (foundLarge.length < 4) return full;

  const tplMap = new Map(TEMPLATE_CV1239.largeMarkers.map((m) => [m.id, m]));

  const leftPts: Array<{ det: number; exp: number }> = [];
  const rightPts: Array<{ det: number; exp: number }> = [];
  const topPts: Array<{ det: number; exp: number }> = [];
  const midPts: Array<{ det: number; exp: number }> = [];
  const botPts: Array<{ det: number; exp: number }> = [];

  for (const m of foundLarge) {
    const tpl = tplMap.get(m.id);
    if (!tpl) continue;
    if (tpl.x < 0.2) leftPts.push({ det: m.detectedNormX, exp: tpl.x });
    if (tpl.x > 0.8) rightPts.push({ det: m.detectedNormX, exp: tpl.x });
    if (tpl.row === 'top') topPts.push({ det: m.detectedNormY, exp: tpl.y });
    if (tpl.row === 'middle') midPts.push({ det: m.detectedNormY, exp: tpl.y });
    if (tpl.row === 'bottom') botPts.push({ det: m.detectedNormY, exp: tpl.y });
  }

  const avg = (arr: number[]) => arr.reduce((s, v) => s + v, 0) / arr.length;

  let originX = 0;
  let scaleX = 1;
  if (leftPts.length > 0 && rightPts.length > 0) {
    const loDet = avg(leftPts.map((p) => p.det));
    const loExp = avg(leftPts.map((p) => p.exp));
    const hiDet = avg(rightPts.map((p) => p.det));
    const hiExp = avg(rightPts.map((p) => p.exp));
    const sx = (hiDet - loDet) / Math.max(0.001, hiExp - loExp);
    if (sx > 0.25 && sx < 1.35) {
      scaleX = sx;
      originX = loDet - loExp * sx;
    }
  }

  let originY = 0;
  let scaleY = 1;
  const yPair =
    topPts.length > 0 && botPts.length > 0
      ? [topPts, botPts]
      : topPts.length > 0 && midPts.length > 0
        ? [topPts, midPts]
        : midPts.length > 0 && botPts.length > 0
          ? [midPts, botPts]
          : null;

  if (yPair) {
    const loDet = avg(yPair[0].map((p) => p.det));
    const loExp = avg(yPair[0].map((p) => p.exp));
    const hiDet = avg(yPair[1].map((p) => p.det));
    const hiExp = avg(yPair[1].map((p) => p.exp));
    const sy = (hiDet - loDet) / Math.max(0.001, hiExp - loExp);
    if (sy > 0.25 && sy < 1.35) {
      scaleY = sy;
      originY = loDet - loExp * sy;
    }
  }

  return { x: originX, y: originY, w: scaleX, h: scaleY };
}

/**
 * Ánh xạ một khung chuẩn hóa [0..1] trên mẫu phiếu CV 1239 sang tọa độ chuẩn hóa [0..1] trên ảnh gốc
 * (giữ nguyên độ chính xác cho cả ảnh scan A4 chuẩn lẫn ảnh chụp Camera dọc có lề trên/dưới).
 */
export function mapTemplateRectToImageRect(
  tplRect: Rect2D,
  diagnostics?: OmrDiagnostics
): Rect2D {
  const bounds = getDetectedSheetBoundsNorm(diagnostics);
  const rawX = bounds.x + tplRect.x * bounds.w;
  const rawY = bounds.y + tplRect.y * bounds.h;
  const rawW = tplRect.w * bounds.w;
  const rawH = tplRect.h * bounds.h;

  const x = Math.max(0, Math.min(0.98, rawX));
  const y = Math.max(0, Math.min(0.98, rawY));
  const w = Math.max(0.01, Math.min(1 - x, rawW));
  const h = Math.max(0.01, Math.min(1 - y, rawH));
  return { x, y, w, h };
}

/**
 * Vùng cắt chuẩn hóa [0..1] cho ô Điểm / TL và ô Họ tên thí sinh trên phiếu CV 1239
 */
export const CROP_RECT_SCORE_BOX: Rect2D = { x: 0.042, y: 0.094, w: 0.222, h: 0.092 };
export const CROP_RECT_STUDENT_NAME: Rect2D = { x: 0.262, y: 0.165, w: 0.376, h: 0.082 };
export const CROP_RECT_EXAM_CODE: Rect2D = { x: 0.848, y: 0.046, w: 0.128, h: 0.256 };
export const CROP_RECT_SBD: Rect2D = { x: 0.662, y: 0.046, w: 0.194, h: 0.256 };

/**
 * Tính khung cắt phóng to [0..1] đúng vùng nghi vấn của một cảnh báo OMR
 */
export function getNormalizedCropRectForWarning(warning: OmrWarning): Rect2D {
  if (warning.section === 'meta') {
    if (warning.code === 'MISSING_SBD') return CROP_RECT_SBD;
    return CROP_RECT_EXAM_CODE;
  }

  if (warning.section === 'part1' && warning.questionNumber) {
    const q = Math.max(1, Math.min(40, warning.questionNumber));
    const blockIdx = Math.floor((q - 1) / 10);
    const rowIdx = (q - 1) % 10;
    const cols = TEMPLATE_CV1239.grid.part1.blocksColX[blockIdx];
    const cy = TEMPLATE_CV1239.grid.part1.rowY[rowIdx];
    return {
      x: Math.max(0, cols[0] - 0.046),
      y: Math.max(0, cy - 0.024),
      w: Math.min(1, cols[3] - cols[0] + 0.072),
      h: 0.048,
    };
  }

  if (warning.section === 'part2' && warning.questionNumber) {
    const q = Math.max(1, Math.min(8, warning.questionNumber));
    const [xDung, xSai] = TEMPLATE_CV1239.grid.part2.questionColX[q - 1];
    return {
      x: Math.max(0, xDung - 0.045),
      y: 0.562,
      w: Math.min(1, xSai - xDung + 0.076),
      h: 0.106,
    };
  }

  if (warning.section === 'part3' && warning.questionNumber) {
    const q = Math.max(1, Math.min(6, warning.questionNumber));
    const cols = TEMPLATE_CV1239.grid.part3.questionColX[q - 1];
    return {
      x: Math.max(0, cols[0] - 0.036),
      y: 0.696,
      w: Math.min(1, cols[3] - cols[0] + 0.056),
      h: 0.244,
    };
  }

  return CROP_RECT_EXAM_CODE;
}
