import {
  comparePart3Answers,
  formatPart3InputDisplay,
  formatVnDecimal,
  scoreStudentSheet,
} from '../scoring';
import { TEMPLATE_CV1239 } from '../omr/templateCV1239';
import type {
  AnswerKey,
  DiagnosticBubblePoint,
  ExamConfig,
  OmrDiagnostics,
  Part1Choice,
  SheetRotation,
  StudentSheet,
  TrueFalseChoice,
} from '../types';
import {
  RENDER_25X_HEIGHT,
  RENDER_25X_WIDTH,
  alignPart3StringToColumns,
  computeBubbleScaleFactor,
  computeSummaryBoxLayout,
  formatCompactMaxScore,
  formatPart2SubCountsText,
  getDetectedSheetBoundsNorm,
  type Rect2D,
} from './layoutMath';
import { resolveSheetImageUrl } from '../utils/sheetImageResolver';

// Quy chuẩn màu RGB tuyệt đối (HTML5 Canvas sử dụng RGB, KHÔNG dùng BGR)
const COLOR_GREEN_MARK = 'rgb(35, 185, 35)';
const COLOR_RED_MARK = 'rgb(225, 25, 25)';
const COLOR_P3_OK_BG = 'rgb(232, 250, 236)';
const COLOR_P3_OK_BORDER = 'rgb(35, 185, 35)';
const COLOR_P3_OK_TEXT = 'rgb(15, 128, 55)';
const COLOR_P3_ERR_BG = 'rgb(236, 244, 255)';
const COLOR_P3_ERR_BORDER = 'rgb(138, 162, 198)';
const COLOR_P3_ERR_TEXT = 'rgb(0, 38, 175)';
const COLOR_SCORE_BOX_RED = 'rgb(205, 20, 20)';
const COLOR_TOTAL_BG = 'rgb(255, 245, 245)';
const COLOR_TOTAL_BORDER = 'rgb(200, 28, 28)';
const COLOR_TOTAL_TITLE = 'rgb(185, 18, 18)';
const COLOR_TOTAL_SUB = 'rgb(45, 55, 72)';
const COLOR_TABLE_NAVY = 'rgb(28, 56, 98)';
const COLOR_TABLE_ALT_ROW = 'rgb(244, 247, 252)';
const COLOR_TABLE_TN_BG = 'rgb(232, 240, 254)';
const COLOR_TABLE_TN_TEXT = 'rgb(20, 52, 115)';

let fontsLoadedPromise: Promise<void> | null = null;

/**
 * Bắt buộc chờ nạp đầy đủ Google Font "Noto Sans" (400/600/700/800) trước khi vẽ chữ tiếng Việt lên Canvas
 */
export async function ensureCanvasFontsReady(): Promise<void> {
  if (typeof document === 'undefined' || !('fonts' in document)) return;
  if (!fontsLoadedPromise) {
    fontsLoadedPromise = (async () => {
      try {
        await Promise.all([
          document.fonts.load('400 20px "Noto Sans"'),
          document.fonts.load('600 22px "Noto Sans"'),
          document.fonts.load('700 24px "Noto Sans"'),
          document.fonts.load('800 32px "Noto Sans"'),
        ]);
      } catch {
        // Bỏ qua nếu môi trường chặn font load chủ động, vẫn chờ document.fonts.ready bên dưới
      }
      await document.fonts.ready;
    })();
  }
  await fontsLoadedPromise;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Không thể tải ảnh phiếu để kết xuất 2.5x.'));
    img.src = src;
  });
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

/**
 * Tự động hạ cỡ chữ vừa khít maxWidth nhưng không bao giờ nhỏ hơn minSize
 */
function fitFontSize(
  ctx: CanvasRenderingContext2D,
  text: string,
  weight: number,
  preferredSize: number,
  minSize: number,
  maxWidth: number
): number {
  let size = preferredSize;
  while (size > minSize) {
    ctx.font = `${weight} ${size}px "Noto Sans", sans-serif`;
    if (ctx.measureText(text).width <= maxWidth) break;
    size -= 0.5;
  }
  return Math.max(minSize, size);
}

/**
 * Xây dựng bản đồ tra cứu nhanh tâm ô đã khóa từ lõi OMR 3 tầng (theo nhãn chuẩn)
 */
function buildBubbleLookup(
  diagnostics?: OmrDiagnostics
): Map<string, DiagnosticBubblePoint> {
  const map = new Map<string, DiagnosticBubblePoint>();
  if (!diagnostics?.bubbles) return map;
  for (const b of diagnostics.bubbles) {
    map.set(b.label, b);
  }
  return map;
}

function getBubbleCanvasPoint(
  label: string,
  fallbackNormX: number,
  fallbackNormY: number,
  lookup: Map<string, DiagnosticBubblePoint>,
  drawnRect: Rect2D,
  paperRect: Rect2D
): { x: number; y: number } {
  const found = lookup.get(label);
  if (found) {
    return {
      x: drawnRect.x + found.normX * drawnRect.w,
      y: drawnRect.y + found.normY * drawnRect.h,
    };
  }
  return {
    x: paperRect.x + fallbackNormX * paperRect.w,
    y: paperRect.y + fallbackNormY * paperRect.h,
  };
}

function strokeBubbleCircle(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  color: string,
  lineWidth: number
) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.stroke();
  ctx.restore();
}

function fillSmallDot(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  color: string
) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

/**
 * Vẽ vòng tròn chấm đúng tâm cho Mã đề, Phần I, Phần II, Phần III và nhãn ĐA:<đáp số> Phần III
 */
function drawGradingMarksOnSheet(
  ctx: CanvasRenderingContext2D,
  sheet: StudentSheet,
  config: ExamConfig,
  answerKey: AnswerKey | undefined,
  drawnRect: Rect2D,
  paperRect: Rect2D
) {
  const diagnostics = sheet.omrMeta?.diagnostics;
  const lookup = buildBubbleLookup(diagnostics);
  const bubbleScale = computeBubbleScaleFactor(diagnostics, drawnRect);

  const mainR = 9 * bubbleScale;
  const codeR = 8 * bubbleScale;
  const strokeW = Math.max(1.8, 2 * bubbleScale);
  const wrongDotR = Math.max(3.2, 3.6 * bubbleScale);

  // --- 1. MÃ ĐỀ THI (4 cột x 10 số, R = 8 px) ---
  const finalCode = sheet.detectedExamCode.trim();
  const isCodeValid = config.examCodes.includes(finalCode) && /^\d{4}$/.test(finalCode);

  for (let col = 0; col < 4; col++) {
    // Tìm ô học sinh tô theo OMR ở cột này
    let omrShadedDigit: number | null = null;
    for (let d = 0; d <= 9; d++) {
      const b = lookup.get(`MD[${col + 1}]=${d}`);
      if (b?.selected) {
        omrShadedDigit = d;
        break;
      }
    }

    const expectedDigit =
      finalCode.length === 4 && /\d/.test(finalCode[col]) ? Number(finalCode[col]) : null;
    const colX = TEMPLATE_CV1239.grid.examCode.colX[col];

    if (!isCodeValid) {
      // Mã đề lỗi / chưa hợp lệ -> khoanh đỏ & chấm đỏ nhỏ tại ô đang tô
      if (omrShadedDigit !== null) {
        const pt = getBubbleCanvasPoint(
          `MD[${col + 1}]=${omrShadedDigit}`,
          colX,
          TEMPLATE_CV1239.grid.examCode.rowY[omrShadedDigit],
          lookup,
          drawnRect,
          paperRect
        );
        strokeBubbleCircle(ctx, pt.x, pt.y, codeR, COLOR_RED_MARK, strokeW);
        fillSmallDot(ctx, pt.x, pt.y, wrongDotR, COLOR_RED_MARK);
      } else if (expectedDigit !== null) {
        const pt = getBubbleCanvasPoint(
          `MD[${col + 1}]=${expectedDigit}`,
          colX,
          TEMPLATE_CV1239.grid.examCode.rowY[expectedDigit],
          lookup,
          drawnRect,
          paperRect
        );
        strokeBubbleCircle(ctx, pt.x, pt.y, codeR, COLOR_RED_MARK, strokeW);
      }
    } else if (expectedDigit !== null) {
      const targetPt = getBubbleCanvasPoint(
        `MD[${col + 1}]=${expectedDigit}`,
        colX,
        TEMPLATE_CV1239.grid.examCode.rowY[expectedDigit],
        lookup,
        drawnRect,
        paperRect
      );
      if (omrShadedDigit === null || omrShadedDigit === expectedDigit) {
        // Tô đúng mã đề hợp lệ
        strokeBubbleCircle(ctx, targetPt.x, targetPt.y, codeR, COLOR_GREEN_MARK, strokeW);
      } else {
        // Học sinh tô sai cột mã đề (giáo viên đã sửa) -> vòng đỏ ở số đúng + chấm đỏ nhỏ ở ô tô nhầm
        strokeBubbleCircle(ctx, targetPt.x, targetPt.y, codeR, COLOR_RED_MARK, strokeW);
        const wrongPt = getBubbleCanvasPoint(
          `MD[${col + 1}]=${omrShadedDigit}`,
          colX,
          TEMPLATE_CV1239.grid.examCode.rowY[omrShadedDigit],
          lookup,
          drawnRect,
          paperRect
        );
        fillSmallDot(ctx, wrongPt.x, wrongPt.y, wrongDotR, COLOR_RED_MARK);
      }
    }
  }

  if (!answerKey) return;

  // --- 2. PHẦN I (R = 9 px, nét 2 px) ---
  const p1Opts: Part1Choice[] = ['A', 'B', 'C', 'D'];
  for (let q = 1; q <= Math.min(40, config.part1Count); q++) {
    const exp = (answerKey.part1[q] || '').trim().toUpperCase() as Part1Choice;
    if (!exp) continue;
    const stu = (sheet.answers.part1[q] || '').trim().toUpperCase() as Part1Choice;
    const optIdx = p1Opts.indexOf(exp);
    if (optIdx < 0) continue;

    const blockIdx = Math.floor((q - 1) / 10);
    const rowIdx = (q - 1) % 10;
    const pt = getBubbleCanvasPoint(
      `P1-C${q}-${exp}`,
      TEMPLATE_CV1239.grid.part1.blocksColX[blockIdx][optIdx],
      TEMPLATE_CV1239.grid.part1.rowY[rowIdx],
      lookup,
      drawnRect,
      paperRect
    );

    const isCorrect = stu === exp;
    strokeBubbleCircle(
      ctx,
      pt.x,
      pt.y,
      mainR,
      isCorrect ? COLOR_GREEN_MARK : COLOR_RED_MARK,
      strokeW
    );
  }

  // --- 3. PHẦN II (R = 9 px, nét 2 px) ---
  const subKeys: Array<'a' | 'b' | 'c' | 'd'> = ['a', 'b', 'c', 'd'];
  for (let q = 1; q <= Math.min(8, config.part2Count); q++) {
    const keyQ = answerKey.part2[q];
    const stuQ = sheet.answers.part2[q];
    if (!keyQ) continue;
    const [xDung, xSai] = TEMPLATE_CV1239.grid.part2.questionColX[q - 1];

    subKeys.forEach((sub, subIdx) => {
      const exp = (keyQ[sub] || '') as TrueFalseChoice;
      if (!exp) return;
      const stu = (stuQ?.[sub] || '') as TrueFalseChoice;
      const fx = exp === 'Đ' ? xDung : xSai;
      const fy = TEMPLATE_CV1239.grid.part2.rowY[subIdx];

      const pt = getBubbleCanvasPoint(
        `P2-C${q}${sub}-${exp}`,
        fx,
        fy,
        lookup,
        drawnRect,
        paperRect
      );
      const isCorrect = stu === exp;
      strokeBubbleCircle(
        ctx,
        pt.x,
        pt.y,
        mainR,
        isCorrect ? COLOR_GREEN_MARK : COLOR_RED_MARK,
        strokeW
      );
    });
  }

  // --- 4. PHẦN III: Vòng tròn chấm đúng tâm + Nhãn ĐA:<đáp số> ngay cạnh "Câu 1".."Câu 6" ---
  const p3SymToY = (sym: string): number | null => {
    if (sym === '-') return TEMPLATE_CV1239.grid.part3.minusY;
    if (sym === ',') return TEMPLATE_CV1239.grid.part3.commaY;
    if (/^\d$/.test(sym)) return TEMPLATE_CV1239.grid.part3.digitY[Number(sym)];
    return null;
  };

  for (let q = 1; q <= Math.min(6, config.part3Count); q++) {
    const keyRaw = answerKey.part3[q] || '';
    const stuRaw = sheet.answers.part3[q] || '';
    const keyDisplay = formatPart3InputDisplay(keyRaw);
    if (!keyDisplay) continue;

    const isCorrect = comparePart3Answers(stuRaw, keyRaw);
    const colXs = TEMPLATE_CV1239.grid.part3.questionColX[q - 1];

    if (isCorrect) {
      // Tô đúng -> khoanh xanh lá các ô học sinh tô (ưu tiên các ô đã khóa tâm từ OMR)
      let drewAny = false;
      for (let col = 0; col < 4; col++) {
        // Tìm ô selected trong cột này từ diagnostics
        for (const [label, b] of lookup.entries()) {
          if (b.selected && label.startsWith(`P3-C${q}[${col + 1}]=`)) {
            const px = drawnRect.x + b.normX * drawnRect.w;
            const py = drawnRect.y + b.normY * drawnRect.h;
            strokeBubbleCircle(ctx, px, py, mainR, COLOR_GREEN_MARK, strokeW);
            drewAny = true;
            break;
          }
        }
      }
      if (!drewAny) {
        const aligned = alignPart3StringToColumns(stuRaw || keyRaw);
        aligned.forEach((sym, col) => {
          if (!sym) return;
          const fy = p3SymToY(sym);
          if (fy === null) return;
          const pt = getBubbleCanvasPoint(
            `P3-C${q}[${col + 1}]=${sym}`,
            colXs[col],
            fy,
            lookup,
            drawnRect,
            paperRect
          );
          strokeBubbleCircle(ctx, pt.x, pt.y, mainR, COLOR_GREEN_MARK, strokeW);
        });
      }
    } else {
      // Sai hoặc bỏ trống -> khoanh đỏ vị trí các ô của đáp án đúng
      const alignedKey = alignPart3StringToColumns(keyRaw);
      alignedKey.forEach((sym, col) => {
        if (!sym) return;
        const fy = p3SymToY(sym);
        if (fy === null) return;
        const pt = getBubbleCanvasPoint(
          `P3-C${q}[${col + 1}]=${sym}`,
          colXs[col],
          fy,
          lookup,
          drawnRect,
          paperRect
        );
        strokeBubbleCircle(ctx, pt.x, pt.y, mainR, COLOR_RED_MARK, strokeW);
      });
    }

    // Nhãn đáp số Phần III: ĐA:<đáp số> đặt ngay bên phải chữ "Câu k", cao hơn hẳn hàng dấu '-' và ','
    const badgeText = `ĐA:${keyDisplay}`;
    const s = paperRect.w / RENDER_25X_WIDTH;
    const labelStartX = paperRect.x + (colXs[1] + 0.004) * paperRect.w;
    const boxRightLimitX = paperRect.x + (colXs[3] + 0.017) * paperRect.w;
    const maxBadgeW = Math.max(54 * s, boxRightLimitX - labelStartX);
    const badgeCenterY = paperRect.y + 0.7135 * paperRect.h;

    const fontSize = fitFontSize(ctx, badgeText, 700, 14 * s, 10.5 * s, maxBadgeW - 10 * s);
    ctx.save();
    ctx.font = `700 ${fontSize}px "Noto Sans", sans-serif`;
    const textW = ctx.measureText(badgeText).width;
    const badgeW = Math.min(maxBadgeW, textW + 10 * s);
    const badgeH = Math.max(19 * s, fontSize + 7 * s);
    const badgeX = labelStartX;
    const badgeY = badgeCenterY - badgeH / 2;

    drawRoundedRectPath(ctx, badgeX, badgeY, badgeW, badgeH, 4 * s);
    ctx.fillStyle = isCorrect ? COLOR_P3_OK_BG : COLOR_P3_ERR_BG;
    ctx.fill();
    ctx.strokeStyle = isCorrect ? COLOR_P3_OK_BORDER : COLOR_P3_ERR_BORDER;
    ctx.lineWidth = Math.max(1, 1.2 * s);
    ctx.stroke();

    ctx.fillStyle = isCorrect ? COLOR_P3_OK_TEXT : COLOR_P3_ERR_TEXT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(badgeText, badgeX + badgeW / 2, badgeY + badgeH / 2 + 0.5 * s);
    ctx.restore();
  }
}

/**
 * Vẽ ô "Điểm" chính thức ở góc trên trái phiếu CV 1239:
 * - Mặc định: ghi TỔNG BÀI (hoặc Tổng TN) chữ đậm màu đỏ rgb(205, 20, 20) chính giữa ô.
 * - Khi giáo viên tick "Phiếu đã có điểm viết tay": đặt nhãn nhỏ gọn bo góc nền trắng viền đỏ
 *   ở góc trên phải ô (VD: TN:3,75/7) để không đè lên chữ viết tay.
 */
function drawOfficialScoreCell(
  ctx: CanvasRenderingContext2D,
  sheet: StudentSheet,
  config: ExamConfig,
  mcTotalScore: number,
  maxMcScore: number,
  grandTotalScore: number,
  drawnRect: Rect2D
) {
  const s = drawnRect.w / RENDER_25X_WIDTH;
  const cellX = drawnRect.x + drawnRect.w * 0.052;
  const cellY = drawnRect.y + drawnRect.h * 0.126;
  const cellW = drawnRect.w * (0.256 - 0.052);
  const cellH = drawnRect.h * (0.174 - 0.126);

  ctx.save();
  if (sheet.hasHandwrittenScore) {
    // Nhãn nhỏ gọn bo góc nền trắng viền đỏ ở góc trên phải ô Điểm
    const tagText = `TN:${formatVnDecimal(mcTotalScore)}/${formatCompactMaxScore(maxMcScore)}`;
    const fontSize = fitFontSize(ctx, tagText, 700, 15 * s, 11 * s, cellW * 0.68);
    ctx.font = `700 ${fontSize}px "Noto Sans", sans-serif`;
    const tw = ctx.measureText(tagText).width;
    const padX = 8 * s;
    const badgeW = Math.min(cellW - 8 * s, tw + padX * 2);
    const badgeH = fontSize + 9 * s;
    const bx = cellX + cellW - badgeW - 5 * s;
    const by = cellY + 4 * s;

    drawRoundedRectPath(ctx, bx, by, badgeW, badgeH, 5 * s);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = COLOR_SCORE_BOX_RED;
    ctx.lineWidth = Math.max(1.5, 1.8 * s);
    ctx.stroke();

    ctx.fillStyle = COLOR_SCORE_BOX_RED;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(tagText, bx + badgeW / 2, by + badgeH / 2 + 0.5 * s);
  } else {
    // Chế độ mặc định: ghi TỔNG BÀI (hoặc Tổng TN) chữ đậm đỏ chính giữa ô Điểm
    const displayScore = config.hasEssay ? grandTotalScore : mcTotalScore;
    const scoreText = formatVnDecimal(displayScore);
    const fontSize = fitFontSize(ctx, scoreText, 800, 48 * s, 28 * s, cellW - 18 * s);

    ctx.font = `800 ${fontSize}px "Noto Sans", sans-serif`;
    ctx.fillStyle = COLOR_SCORE_BOX_RED;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(scoreText, cellX + cellW / 2, cellY + cellH / 2 + 1 * s);
  }
  ctx.restore();
}

/**
 * Vẽ cụm khối TỔNG BÀI (phía trên) + bảng THỐNG KÊ ĐIỂM (phía dưới) cỡ lớn, rõ nét trên cả điện thoại
 */
function drawTotalAndStatsCluster(
  ctx: CanvasRenderingContext2D,
  sheet: StudentSheet,
  config: ExamConfig,
  answerKeys: Record<string, AnswerKey>,
  clusterRect: Rect2D,
  drawnRect: Rect2D
) {
  const breakdown = scoreStudentSheet(sheet, config, answerKeys);
  const s = drawnRect.w / RENDER_25X_WIDTH;
  const { x, y, w, h } = clusterRect;

  const gap = Math.round(12 * s);
  const topH = Math.round(h * 0.27);
  const tableY = y + topH + gap;
  const tableH = Math.max(240 * s, h - topH - gap);

  // --- PHẦN TRÊN: KHỐI TỔNG BÀI (~27% chiều cao cụm) ---
  ctx.save();
  ctx.shadowColor = 'rgba(15, 23, 42, 0.16)';
  ctx.shadowBlur = 12 * s;
  ctx.shadowOffsetX = 5 * s;
  ctx.shadowOffsetY = 6 * s;

  drawRoundedRectPath(ctx, x, y, w, topH, 10 * s);
  ctx.fillStyle = COLOR_TOTAL_BG;
  ctx.fill();
  ctx.restore();

  // Thanh nhấn dọc đỏ bên trái rộng 12 px (cắt bo theo góc trái của khối)
  ctx.save();
  drawRoundedRectPath(ctx, x, y, w, topH, 10 * s);
  ctx.clip();
  ctx.fillStyle = COLOR_TOTAL_BORDER;
  ctx.fillRect(x, y, 12 * s, topH);
  ctx.restore();

  // Viền khối TỔNG BÀI nét 3 px
  ctx.save();
  drawRoundedRectPath(ctx, x, y, w, topH, 10 * s);
  ctx.strokeStyle = COLOR_TOTAL_BORDER;
  ctx.lineWidth = Math.max(2.2, 3 * s);
  ctx.stroke();

  const innerX = x + 22 * s;
  const innerW = w - 34 * s;
  const totalMainText = `TỔNG BÀI: ${formatVnDecimal(breakdown.grandTotalScore)} / ${formatCompactMaxScore(breakdown.maxGrandScore)}`;
  const line1Size = fitFontSize(ctx, totalMainText, 800, 32 * s, 24 * s, innerW);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const centerX = innerX + innerW / 2;

  if (config.hasEssay) {
    // Dòng 1: TỔNG BÀI (ExtraBold 30–34pt, min 24pt)
    ctx.font = `800 ${line1Size}px "Noto Sans", sans-serif`;
    ctx.fillStyle = COLOR_TOTAL_TITLE;
    ctx.fillText(totalMainText, centerX, y + topH * 0.38);

    // Dòng 2: TN + TL (SemiBold 22–23pt, min 18pt)
    const subText = `TN: ${formatVnDecimal(breakdown.mcTotalScore)} + TL: ${formatVnDecimal(breakdown.essayScore)}`;
    const line2Size = fitFontSize(ctx, subText, 600, 22.5 * s, 18 * s, innerW);
    ctx.font = `600 ${line2Size}px "Noto Sans", sans-serif`;
    ctx.fillStyle = COLOR_TOTAL_SUB;
    ctx.fillText(subText, centerX, y + topH * 0.75);
  } else {
    // Chỉ có Trắc nghiệm -> căn giữa dọc thật thoáng & nổi bật
    ctx.font = `800 ${line1Size}px "Noto Sans", sans-serif`;
    ctx.fillStyle = COLOR_TOTAL_TITLE;
    ctx.fillText(totalMainText, centerX, y + topH * 0.52);
  }
  ctx.restore();

  // --- PHẦN DƯỚI: BẢNG THỐNG KÊ ĐIỂM ---
  ctx.save();
  ctx.shadowColor = 'rgba(15, 23, 42, 0.16)';
  ctx.shadowBlur = 12 * s;
  ctx.shadowOffsetX = 5 * s;
  ctx.shadowOffsetY = 6 * s;

  drawRoundedRectPath(ctx, x, tableY, w, tableH, 8 * s);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.restore();

  const headerH = Math.round(tableH * 0.17);
  const bodyH = tableH - headerH;
  const rowH = bodyH / 5;
  const padX = 14 * s;

  // Clip nội dung bảng bên trong bo góc 8 px
  ctx.save();
  drawRoundedRectPath(ctx, x, tableY, w, tableH, 8 * s);
  ctx.clip();

  // Thanh tiêu đề ~17% chiều cao bảng
  ctx.fillStyle = COLOR_TABLE_NAVY;
  ctx.fillRect(x, tableY, w, headerH);

  const headerTitle = 'THỐNG KÊ ĐIỂM';
  const headerFontSize = fitFontSize(ctx, headerTitle, 700, 23 * s, 18 * s, w - padX * 2);
  ctx.font = `700 ${headerFontSize}px "Noto Sans", sans-serif`;
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(headerTitle, x + w / 2, tableY + headerH / 2 + 1 * s);

  // Dữ liệu 5 dòng bảng thống kê
  const isClipped =
    sheet.omrMeta?.diagnostics?.clippedEdge ||
    sheet.warnings.some((warn) => warn.code === 'CLIPPED');
  const codeTrim = sheet.detectedExamCode.trim();
  const isCodeOk = !breakdown.hasMissingKey && config.examCodes.includes(codeTrim);
  const codeStatusLabel = isCodeOk
    ? `${codeTrim} (OK)`
    : isClipped
      ? `${codeTrim || '----'} (Cắt mép)`
      : `${codeTrim || '----'} (Lỗi)`;

  const p1Max = config.part1Count * config.part1Point;
  const p2Max = config.part2Count * 1.0;
  const p3Max = config.part3Count * config.part3Point;
  const p2SubText = formatPart2SubCountsText(breakdown.part2Breakdown);

  const rows: Array<{
    label: string;
    value: string;
    valueColor: string;
    bg: string;
    isTotalTn?: boolean;
  }> = [
    {
      label: 'Mã đề:',
      value: codeStatusLabel,
      valueColor: isCodeOk ? COLOR_P3_OK_TEXT : COLOR_SCORE_BOX_RED,
      bg: '#ffffff',
    },
    {
      label: 'Phần I:',
      value: `${formatVnDecimal(breakdown.part1Score)} / ${formatCompactMaxScore(p1Max)} (${breakdown.part1Correct}/${config.part1Count})`,
      valueColor: '#0f172a',
      bg: COLOR_TABLE_ALT_ROW,
    },
    {
      label: 'Phần II:',
      value: `${formatVnDecimal(breakdown.part2Score)} / ${formatCompactMaxScore(p2Max)} (${p2SubText})`,
      valueColor: '#0f172a',
      bg: '#ffffff',
    },
    {
      label: 'Phần III:',
      value: `${formatVnDecimal(breakdown.part3Score)} / ${formatCompactMaxScore(p3Max)} (${breakdown.part3Correct}/${config.part3Count})`,
      valueColor: '#0f172a',
      bg: COLOR_TABLE_ALT_ROW,
    },
    {
      label: 'Tổng TN:',
      value: `${formatVnDecimal(breakdown.mcTotalScore)} / ${formatCompactMaxScore(breakdown.maxMcScore)}`,
      valueColor: COLOR_TABLE_TN_TEXT,
      bg: COLOR_TABLE_TN_BG,
      isTotalTn: true,
    },
  ];

  rows.forEach((row, idx) => {
    const ry = tableY + headerH + idx * rowH;
    ctx.fillStyle = row.bg;
    ctx.fillRect(x, ry, w, rowH + 1);

    if (row.isTotalTn) {
      ctx.beginPath();
      ctx.moveTo(x, ry);
      ctx.lineTo(x + w, ry);
      ctx.strokeStyle = COLOR_TABLE_NAVY;
      ctx.lineWidth = Math.max(1.8, 2 * s);
      ctx.stroke();
    } else if (idx > 0) {
      ctx.beginPath();
      ctx.moveTo(x, ry);
      ctx.lineTo(x + w, ry);
      ctx.strokeStyle = 'rgb(226, 232, 240)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    const preferredLabelSize = row.isTotalTn ? 24 * s : 22 * s;
    const preferredValSize = row.isTotalTn ? 24.5 * s : 22.5 * s;
    const minFontSize = 18 * s;

    // Đo nhãn trái
    const labelWeight = row.isTotalTn ? 800 : 600;
    ctx.font = `${labelWeight} ${preferredLabelSize}px "Noto Sans", sans-serif`;
    const labelW = ctx.measureText(row.label).width;
    const maxValW = Math.max(120 * s, w - padX * 2 - labelW - 10 * s);

    const valWeight = row.isTotalTn ? 800 : 700;
    const valSize = fitFontSize(ctx, row.value, valWeight, preferredValSize, minFontSize, maxValW);
    const labelSize = Math.min(preferredLabelSize, Math.max(minFontSize, valSize));

    const cy = ry + rowH / 2 + 0.5 * s;

    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.font = `${labelWeight} ${labelSize}px "Noto Sans", sans-serif`;
    ctx.fillStyle = row.isTotalTn ? COLOR_TABLE_TN_TEXT : 'rgb(51, 65, 85)';
    ctx.fillText(row.label, x + padX, cy);

    ctx.textAlign = 'right';
    ctx.font = `${valWeight} ${valSize}px "Noto Sans", sans-serif`;
    ctx.fillStyle = row.valueColor;
    ctx.fillText(row.value, x + w - padX, cy);
  });

  ctx.restore();

  // Viền ngoài bảng THỐNG KÊ ĐIỂM nét 3 px màu xanh navy
  ctx.save();
  drawRoundedRectPath(ctx, x, tableY, w, tableH, 8 * s);
  ctx.strokeStyle = COLOR_TABLE_NAVY;
  ctx.lineWidth = Math.max(2.2, 3 * s);
  ctx.stroke();
  ctx.restore();
}

/**
 * Vẽ lớp chẩn đoán OMR 3 tầng (mốc phát hiện, sai số tái chiếu, tâm ô đã khóa) khi bật công tắc
 */
function drawDiagnosticOverlayOnCanvas(
  ctx: CanvasRenderingContext2D,
  diagnostics: OmrDiagnostics,
  drawnRect: Rect2D
) {
  const mapPt = (nx: number, ny: number) => ({
    x: drawnRect.x + nx * drawnRect.w,
    y: drawnRect.y + ny * drawnRect.h,
  });

  // 1. Các tâm ô đã khóa (tầng 3)
  for (const b of diagnostics.bubbles) {
    const p = mapPt(b.normX, b.normY);
    const r = Math.max(3, drawnRect.w * (b.section === 'sbd' || b.section === 'examCode' ? 0.0068 : 0.0076));
    ctx.save();
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    if (b.flagged === 'WARN_DOUBLE') {
      ctx.strokeStyle = 'rgb(217, 119, 6)';
      ctx.lineWidth = 2;
    } else if (b.selected) {
      ctx.strokeStyle = 'rgb(14, 165, 233)';
      ctx.lineWidth = 1.6;
    } else {
      ctx.strokeStyle = 'rgba(14, 116, 144, 0.35)';
      ctx.lineWidth = 0.9;
    }
    ctx.stroke();

    if (b.shiftPx2x > 0.8) {
      const prior = mapPt(b.priorNormX, b.priorNormY);
      ctx.beginPath();
      ctx.moveTo(prior.x, prior.y);
      ctx.lineTo(p.x, p.y);
      ctx.strokeStyle = 'rgba(249, 115, 22, 0.7)';
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }
    ctx.restore();
  }

  // 2. Các mốc đen định vị (tầng 1 & 2)
  for (const m of diagnostics.markers) {
    const p = mapPt(m.detectedNormX, m.detectedNormY);
    const boxSize = m.group === 'large' ? drawnRect.w * 0.025 : drawnRect.w * 0.015;
    ctx.save();
    if (m.found) {
      ctx.strokeStyle = m.errorPx1x >= 2.0 ? 'rgb(245, 158, 11)' : 'rgb(220, 38, 38)';
      ctx.lineWidth = m.group === 'large' ? 2.4 : 1.7;
      ctx.strokeRect(p.x - boxSize / 2, p.y - boxSize / 2, boxSize, boxSize);

      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(2.5, drawnRect.w * 0.0028), 0, Math.PI * 2);
      ctx.fillStyle = 'rgb(6, 182, 212)';
      ctx.fill();

      if (m.group === 'large' || m.errorPx1x > 0.8) {
        const fontSize = Math.max(10, Math.round(drawnRect.w * 0.0105));
        ctx.font = `700 ${fontSize}px "IBM Plex Mono", monospace`;
        const txt = `${m.id} (${formatVnDecimal(m.errorPx1x, 1)}px)`;
        const tw = ctx.measureText(txt).width;
        const tx = Math.min(
          drawnRect.x + drawnRect.w - tw - 6,
          Math.max(drawnRect.x + 4, p.x + boxSize / 2 + 3)
        );
        const ty = Math.max(drawnRect.y + fontSize + 4, p.y - 2);
        ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
        ctx.fillRect(tx - 3, ty - fontSize, tw + 6, fontSize + 4);
        ctx.fillStyle = m.errorPx1x >= 2.0 ? 'rgb(253, 224, 71)' : 'rgb(103, 232, 249)';
        ctx.fillText(txt, tx, ty - 1);
      }
    } else {
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = 'rgb(239, 68, 68)';
      ctx.lineWidth = 2;
      ctx.strokeRect(p.x - boxSize / 2, p.y - boxSize / 2, boxSize, boxSize);
    }
    ctx.restore();
  }

  // 3. Dải chẩn đoán gọn ở lề trên giữa mốc L_TL và L_TM
  const hudX = drawnRect.x + drawnRect.w * 0.075;
  const hudY = drawnRect.y + drawnRect.h * 0.004;
  const hudW = drawnRect.w * 0.555;
  const hudH = Math.max(26, drawnRect.h * 0.02);

  ctx.save();
  ctx.fillStyle = 'rgba(15, 23, 42, 0.90)';
  ctx.fillRect(hudX, hudY, hudW, hudH);
  ctx.strokeStyle = diagnostics.reprojectionErrorPx >= 2.0 ? 'rgb(245, 158, 11)' : 'rgb(34, 197, 94)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(hudX, hudY, hudW, hudH);

  const fHud = Math.max(10, Math.round(drawnRect.w * 0.011));
  ctx.fillStyle = '#ffffff';
  ctx.font = `700 ${fHud}px "IBM Plex Mono", monospace`;
  ctx.textBaseline = 'middle';
  ctx.fillText(
    `OMR 3 TẦNG · RMS ${formatVnDecimal(diagnostics.reprojectionErrorPx, 2)}px · Mốc ${diagnostics.globalMarkersFound}/${diagnostics.globalMarkersTotal} · P1:${formatVnDecimal(diagnostics.regionalErrorsPx.part1, 2)} P2:${formatVnDecimal(diagnostics.regionalErrorsPx.part2, 2)} P3:${formatVnDecimal(diagnostics.regionalErrorsPx.part3, 2)} (${diagnostics.durationMs}ms)`,
    hudX + 10,
    hudY + hudH / 2
  );
  ctx.restore();
}

export interface RenderSheet25xParams {
  sheet: StudentSheet;
  config: ExamConfig;
  answerKeys: Record<string, AnswerKey>;
  showDiagnostics?: boolean;
  /** Mặc định 1152 px (độ phân giải 2.5x chuẩn CHẤM TN TOÁN PRO) */
  targetWidth?: number;
}

/**
 * Bộ kết xuất đồ họa chuẩn CHẤM TN TOÁN PRO ở độ phân giải 2.5x (chiều ngang 1152 px, cao tối đa 2500 px):
 * - Chờ nạp đủ font Noto Sans 400/600/700/800 trước khi vẽ chữ tiếng Việt.
 * - Vòng tròn đúng tâm (R=9px, Mã đề R=8px, nét 2px), nhãn ĐA Phần III, ô Điểm, cụm TỔNG BÀI + THỐNG KÊ ĐIỂM.
 */
export async function renderSheet25xToCanvas(
  params: RenderSheet25xParams
): Promise<HTMLCanvasElement> {
  await ensureCanvasFontsReady();

  const targetW = params.targetWidth ?? RENDER_25X_WIDTH;
  const maxCanvasH = Math.round((RENDER_25X_HEIGHT / RENDER_25X_WIDTH) * targetW);

  let img: HTMLImageElement | null = null;
  const resolved = await resolveSheetImageUrl(params.sheet);
  try {
    if (resolved.url) {
      try {
        img = await loadImage(resolved.url);
      } catch {
        img = null;
      }
    }
  } finally {
    resolved.revoke();
  }

  const isRotated90 = params.sheet.rotation === 90 || params.sheet.rotation === 270;
  const srcRotW = img ? (isRotated90 ? img.naturalHeight || img.height : img.naturalWidth || img.width) : 1164;
  const srcRotH = img ? (isRotated90 ? img.naturalWidth || img.width : img.naturalHeight || img.height) : 1691;

  // Bảo toàn tỷ lệ ảnh gốc ở bề rộng 2.5x (1152 px), chiều cao tối đa 2500 px
  const fitScale = Math.min(targetW / Math.max(1, srcRotW), maxCanvasH / Math.max(1, srcRotH));
  const sheetDrawW = Math.round(srcRotW * fitScale);
  const sheetDrawH = Math.round(srcRotH * fitScale);
  const baseCanvasH = Math.min(maxCanvasH, Math.max(sheetDrawH, Math.round(targetW / TEMPLATE_CV1239.aspectRatio)));

  const initialDrawnRect: Rect2D = {
    x: Math.floor((targetW - sheetDrawW) / 2),
    y: 0,
    w: sheetDrawW,
    h: sheetDrawH,
  };

  const sheetBoundsNorm = getDetectedSheetBoundsNorm(params.sheet.omrMeta?.diagnostics);
  const paperDrawnRect: Rect2D = {
    x: initialDrawnRect.x + sheetBoundsNorm.x * initialDrawnRect.w,
    y: initialDrawnRect.y + sheetBoundsNorm.y * initialDrawnRect.h,
    w: sheetBoundsNorm.w * initialDrawnRect.w,
    h: sheetBoundsNorm.h * initialDrawnRect.h,
  };

  // Tính vị trí cụm TỔNG BÀI + THỐNG KÊ ĐIỂM (tự động dự phòng nếu P.I > 20 hoặc P.II > 4)
  const summaryLayout = computeSummaryBoxLayout(params.config, paperDrawnRect, baseCanvasH);
  const finalCanvasH = Math.min(maxCanvasH, baseCanvasH + summaryLayout.extraBottomPx);

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = finalCanvasH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  // Nền trắng tinh
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, targetW, finalCanvasH);

  // Vẽ ảnh bài làm đã xoay sắc nét (làm sáng nhẹ + tăng tương phản nhẹ cho ảnh sạch đẹp)
  if (img) {
    ctx.save();
    ctx.translate(
      initialDrawnRect.x + initialDrawnRect.w / 2,
      initialDrawnRect.y + initialDrawnRect.h / 2
    );
    ctx.rotate((params.sheet.rotation * Math.PI) / 180);
    const drawW = isRotated90 ? initialDrawnRect.h : initialDrawnRect.w;
    const drawH = isRotated90 ? initialDrawnRect.w : initialDrawnRect.h;
    ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();
  }

  // Lớp chẩn đoán OMR 3 tầng (nếu giáo viên bật)
  if (params.showDiagnostics && params.sheet.omrMeta?.diagnostics) {
    drawDiagnosticOverlayOnCanvas(ctx, params.sheet.omrMeta.diagnostics, initialDrawnRect);
  }

  const answerKey = params.answerKeys[params.sheet.detectedExamCode.trim()];
  const breakdown = scoreStudentSheet(params.sheet, params.config, params.answerKeys);

  // 1. Vẽ vòng tròn chấm đúng tâm (Mã đề, P.I, P.II, P.III) + nhãn ĐA:<đáp số> Phần III
  drawGradingMarksOnSheet(
    ctx,
    params.sheet,
    params.config,
    answerKey,
    initialDrawnRect,
    paperDrawnRect
  );

  // 2. Vẽ điểm vào ô "Điểm" chính thức trên phiếu (mặc định giữa ô hoặc nhãn góc trên phải nếu có điểm viết tay)
  drawOfficialScoreCell(
    ctx,
    params.sheet,
    params.config,
    breakdown.mcTotalScore,
    breakdown.maxMcScore,
    breakdown.grandTotalScore,
    paperDrawnRect
  );

  // 3. Vẽ cụm khối TỔNG BÀI + bảng THỐNG KÊ ĐIỂM cỡ lớn sắc nét
  drawTotalAndStatsCluster(
    ctx,
    params.sheet,
    params.config,
    params.answerKeys,
    summaryLayout.rect,
    paperDrawnRect
  );

  return canvas;
}

/**
 * Cắt ảnh phóng to một vùng chuẩn hóa [0..1] từ ảnh phiếu gốc (đã áp dụng góc xoay)
 * Dùng cho màn hình Hậu kiểm nhanh Bước 4 (vùng nghi vấn, ô Điểm/TL, ô Họ tên)
 */
export async function extractRegionCropDataUrl(
  imageDataUrl: string,
  rotation: SheetRotation,
  normRect: Rect2D,
  maxOutputWidth = 420
): Promise<string> {
  if (!imageDataUrl) return '';
  const img = await loadImage(imageDataUrl);
  const isRotated90 = rotation === 90 || rotation === 270;
  const rotW = isRotated90 ? img.naturalHeight || img.height : img.naturalWidth || img.width;
  const rotH = isRotated90 ? img.naturalWidth || img.width : img.naturalHeight || img.height;

  // Vẽ lên canvas trung gian đã xoay
  const fullCanvas = document.createElement('canvas');
  fullCanvas.width = rotW;
  fullCanvas.height = rotH;
  const fctx = fullCanvas.getContext('2d');
  if (!fctx) return '';

  fctx.fillStyle = '#ffffff';
  fctx.fillRect(0, 0, rotW, rotH);
  fctx.save();
  fctx.translate(rotW / 2, rotH / 2);
  fctx.rotate((rotation * Math.PI) / 180);
  fctx.drawImage(
    img,
    -(img.naturalWidth || img.width) / 2,
    -(img.naturalHeight || img.height) / 2
  );
  fctx.restore();

  const sx = Math.max(0, Math.round(normRect.x * rotW));
  const sy = Math.max(0, Math.round(normRect.y * rotH));
  const sw = Math.max(16, Math.min(rotW - sx, Math.round(normRect.w * rotW)));
  const sh = Math.max(16, Math.min(rotH - sy, Math.round(normRect.h * rotH)));

  const scale = maxOutputWidth / sw;
  const outW = Math.max(40, Math.round(sw * scale));
  const outH = Math.max(28, Math.round(sh * scale));

  const cropCanvas = document.createElement('canvas');
  cropCanvas.width = outW;
  cropCanvas.height = outH;
  const cctx = cropCanvas.getContext('2d');
  if (!cctx) {
    fullCanvas.width = 0;
    fullCanvas.height = 0;
    return '';
  }

  cctx.fillStyle = '#ffffff';
  cctx.fillRect(0, 0, outW, outH);
  cctx.drawImage(fullCanvas, sx, sy, sw, sh, 0, 0, outW, outH);

  const dataUrl = cropCanvas.toDataURL('image/jpeg', 0.92);

  // Giải phóng bộ nhớ canvas tạm
  fullCanvas.width = 0;
  fullCanvas.height = 0;
  cropCanvas.width = 0;
  cropCanvas.height = 0;

  return dataUrl;
}
