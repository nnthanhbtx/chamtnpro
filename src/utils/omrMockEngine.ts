import {
  ATTACHED_BLANK_CV1239_PDF_URL,
  TEMPLATE_CV1239,
} from '../omr/templateCV1239';
import {
  comparePart3Answers,
  formatVnDecimal,
  scoreStudentSheet,
} from '../scoring';
import {
  createEmptyAnswerKey,
  createEmptyPart2Answer,
  type AnswerKey,
  type ExamConfig,
  type OmrDiagnostics,
  type Part1Choice,
  type StudentAnswers,
  type StudentSheet,
  type TrueFalseChoice,
} from '../types';
import { renderPdfUrlFirstPageToDataUrl } from './pdfUtils';

const PART1_OPTIONS: Part1Choice[] = ['A', 'B', 'C', 'D'];
const TF_OPTIONS: TrueFalseChoice[] = ['Đ', 'S'];
const SAMPLE_PART3_VALUES = [
  '2,5',
  '-1,5',
  '12',
  '0,75',
  '4,5',
  '18',
  '-3,5',
  '6,25',
  '15',
  '0,5',
];

function seededRandom(seed: number): () => number {
  let state = (seed * 9301 + 49297) % 233280;
  return () => {
    state = (state * 9301 + 49297) % 233280;
    return state / 233280;
  };
}

/**
 * Tạo đáp án mẫu đầy đủ cho danh sách mã đề để giáo viên dùng thử hoặc kiểm thử nhanh
 */
export function createSampleAnswerKeys(config: ExamConfig): Record<string, AnswerKey> {
  const result: Record<string, AnswerKey> = {};
  config.examCodes.forEach((code, codeIdx) => {
    const key = createEmptyAnswerKey(code, config);
    const rand = seededRandom(Number(code) || 1101 + codeIdx * 37);

    for (let q = 1; q <= config.part1Count; q++) {
      key.part1[q] = PART1_OPTIONS[Math.floor(rand() * 4)];
    }
    for (let q = 1; q <= config.part2Count; q++) {
      key.part2[q] = {
        a: TF_OPTIONS[Math.floor(rand() * 2)],
        b: TF_OPTIONS[Math.floor(rand() * 2)],
        c: TF_OPTIONS[Math.floor(rand() * 2)],
        d: TF_OPTIONS[Math.floor(rand() * 2)],
      };
    }
    for (let q = 1; q <= config.part3Count; q++) {
      key.part3[q] = SAMPLE_PART3_VALUES[(q + codeIdx * 2) % SAMPLE_PART3_VALUES.length];
    }
    result[code] = key;
  });
  return result;
}

function loadImg(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Không thể tải ảnh phiếu mẫu CV 1239.'));
    img.src = src;
  });
}

/**
 * Tô bút chì thực tế trực tiếp lên ảnh phiếu mẫu chính thức CV 1239 (từ file PDF đính kèm)
 * để kiểm chứng lõi OMR OpenCV.js 3 tầng thật 100% (không giả lập kết quả!).
 */
async function paintFilledOfficialCv1239Sheet(params: {
  blankSheetImg: HTMLImageElement;
  sbd: string;
  examCode: string;
  studentName: string;
  answers: StudentAnswers;
  config: ExamConfig;
  doubleFillP1Question?: number;
  blankP1Question?: number;
  tiltDegrees?: number;
}): Promise<string> {
  const W = params.blankSheetImg.naturalWidth || 1164;
  const H = params.blankSheetImg.naturalHeight || 1691;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);

  ctx.save();
  if (params.tiltDegrees) {
    ctx.translate(W / 2, H / 2);
    ctx.rotate((params.tiltDegrees * Math.PI) / 180);
    ctx.scale(0.97, 0.97);
    ctx.translate(-W / 2, -H / 2);
  }

  ctx.drawImage(params.blankSheetImg, 0, 0, W, H);

  // Ghi tên thí sinh vào dòng "4. Họ và tên thí sinh"
  if (params.studentName) {
    ctx.fillStyle = '#1e293b';
    ctx.font = `600 ${Math.round(H * 0.0145)}px "Noto Sans", sans-serif`;
    ctx.fillText(params.studentName, W * 0.435, H * 0.215);
  }

  // Hàm tô bút chì đen chân thực vào đúng tọa độ chuẩn hóa của PDF CV 1239
  const fillPencilBubble = (nx: number, ny: number, radiusNormW = 0.0074, darkness = 0.88) => {
    const cx = nx * W;
    const cy = ny * H;
    const r = radiusNormW * W;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(22, 26, 33, ${darkness})`;
    ctx.fill();
  };

  // 1. Tô Số báo danh (8 cột: canh phải hoặc canh trái 6-8 chữ số)
  const sbdChars = params.sbd.slice(0, 8).split('');
  sbdChars.forEach((ch, col) => {
    const digit = Number(ch);
    if (ch >= '0' && ch <= '9' && col < TEMPLATE_CV1239.grid.sbd.colX.length) {
      fillPencilBubble(
        TEMPLATE_CV1239.grid.sbd.colX[col],
        TEMPLATE_CV1239.grid.sbd.rowY[digit],
        0.0076
      );
    }
  });

  // 2. Tô Mã đề (4 cột)
  const mdChars = params.examCode.slice(0, 4).split('');
  mdChars.forEach((ch, col) => {
    const digit = Number(ch);
    if (ch >= '0' && ch <= '9' && col < TEMPLATE_CV1239.grid.examCode.colX.length) {
      fillPencilBubble(
        TEMPLATE_CV1239.grid.examCode.colX[col],
        TEMPLATE_CV1239.grid.examCode.rowY[digit],
        0.0076
      );
    }
  });

  // 3. Tô Phần I
  for (let q = 1; q <= Math.min(40, params.config.part1Count); q++) {
    if (params.blankP1Question === q) continue;
    const blockIdx = Math.floor((q - 1) / 10);
    const rowIdx = (q - 1) % 10;
    const cy = TEMPLATE_CV1239.grid.part1.rowY[rowIdx];
    const colXs = TEMPLATE_CV1239.grid.part1.blocksColX[blockIdx];
    const ans = params.answers.part1[q];
    const optIdx = PART1_OPTIONS.indexOf(ans);
    if (optIdx >= 0) {
      fillPencilBubble(colXs[optIdx], cy, 0.0074);
      if (params.doubleFillP1Question === q) {
        const altIdx = (optIdx + 1) % 4;
        fillPencilBubble(colXs[altIdx], cy, 0.0074, 0.86);
      }
    }
  }

  // 4. Tô Phần II
  const subs: Array<'a' | 'b' | 'c' | 'd'> = ['a', 'b', 'c', 'd'];
  for (let q = 1; q <= Math.min(8, params.config.part2Count); q++) {
    const [xDung, xSai] = TEMPLATE_CV1239.grid.part2.questionColX[q - 1];
    subs.forEach((sub, subIdx) => {
      const val = params.answers.part2[q]?.[sub];
      const cy = TEMPLATE_CV1239.grid.part2.rowY[subIdx];
      if (val === 'Đ') fillPencilBubble(xDung, cy, 0.0074);
      else if (val === 'S') fillPencilBubble(xSai, cy, 0.0074);
    });
  }

  // 5. Tô Phần III
  for (let q = 1; q <= Math.min(6, params.config.part3Count); q++) {
    const raw = (params.answers.part3[q] || '').replace('.', ',').slice(0, 4);
    const colXs = TEMPLATE_CV1239.grid.part3.questionColX[q - 1];
    raw.split('').forEach((ch, col) => {
      if (col >= 4) return;
      const cx = colXs[col];
      if (ch === '-' && col === 0) {
        fillPencilBubble(cx, TEMPLATE_CV1239.grid.part3.minusY, 0.0072);
      } else if (ch === ',' && (col === 1 || col === 2)) {
        fillPencilBubble(cx, TEMPLATE_CV1239.grid.part3.commaY, 0.0072);
      } else if (ch >= '0' && ch <= '9') {
        fillPencilBubble(cx, TEMPLATE_CV1239.grid.part3.digitY[Number(ch)], 0.0072);
      }
    });
  }

  ctx.restore();
  return canvas.toDataURL('image/jpeg', 0.9);
}

const DEMO_STUDENTS = [
  { name: 'Nguyễn Minh Anh', sbd: '01200001', skill: 0.95, essay: 1.75, scenario: 'clean', tilt: 0 },
  { name: 'Trần Quốc Bảo', sbd: '01200002', skill: 0.8, essay: 1.5, scenario: 'double_fill', tilt: 1.2 },
  { name: 'Lê Thảo Chi', sbd: '01200003', skill: 0.85, essay: 2.0, scenario: 'tilted', tilt: -1.6 },
  { name: 'Phạm Gia Huy', sbd: '01200004', skill: 0.62, essay: 1.0, scenario: 'blank_q', tilt: 0.5 },
  { name: 'Vũ Ngọc Khánh', sbd: '01200005', skill: 0.75, essay: 0, scenario: 'clean', tilt: -0.8 },
  { name: 'Đặng Hoàng Long', sbd: '01200006', skill: 0.9, essay: 1.25, scenario: 'bad_code', tilt: 0.4 },
] as const;

/**
 * Tạo bộ 6 phiếu làm bài mẫu dựng TRỰC TIẾP trên nền file PDF chính thức CV 1239 đính kèm
 * (tô bút chì thật, không gán sẵn đáp án chấm -> lõi OpenCV.js 3 tầng sẽ tự nhận diện từ pixel!)
 */
export async function generateDemoStudentSheets(
  config: ExamConfig,
  answerKeys: Record<string, AnswerKey>
): Promise<StudentSheet[]> {
  const blankUrl = await renderPdfUrlFirstPageToDataUrl(ATTACHED_BLANK_CV1239_PDF_URL, 1.9);
  const blankImg = await loadImg(blankUrl);
  const validCodes = config.examCodes.length > 0 ? config.examCodes : ['1101'];

  const sheets: StudentSheet[] = [];

  for (let idx = 0; idx < DEMO_STUDENTS.length; idx++) {
    const stu = DEMO_STUDENTS[idx];
    const rand = seededRandom((idx + 1) * 97);
    const assignedCode =
      stu.scenario === 'bad_code' ? '9999' : validCodes[idx % validCodes.length];
    const key = answerKeys[assignedCode] || answerKeys[validCodes[0]];

    const intendedAnswers: StudentAnswers = { part1: {}, part2: {}, part3: {} };
    for (let q = 1; q <= config.part1Count; q++) {
      const exp = key?.part1[q] || 'A';
      intendedAnswers.part1[q] =
        rand() < stu.skill
          ? exp
          : PART1_OPTIONS[(PART1_OPTIONS.indexOf(exp as Part1Choice) + 1) % 4];
    }
    for (let q = 1; q <= config.part2Count; q++) {
      const p2 = createEmptyPart2Answer();
      (['a', 'b', 'c', 'd'] as const).forEach((sub) => {
        const exp = key?.part2[q]?.[sub] || 'Đ';
        p2[sub] = rand() < stu.skill ? exp : exp === 'Đ' ? 'S' : 'Đ';
      });
      intendedAnswers.part2[q] = p2;
    }
    for (let q = 1; q <= config.part3Count; q++) {
      const exp = key?.part3[q] || '2,5';
      intendedAnswers.part3[q] =
        rand() < stu.skill - 0.05
          ? exp
          : SAMPLE_PART3_VALUES[(q + idx * 3) % SAMPLE_PART3_VALUES.length];
    }

    const imageDataUrl = await paintFilledOfficialCv1239Sheet({
      blankSheetImg: blankImg,
      sbd: stu.sbd,
      examCode: assignedCode,
      studentName: stu.name,
      answers: intendedAnswers,
      config,
      doubleFillP1Question: stu.scenario === 'double_fill' ? Math.min(3, config.part1Count) : undefined,
      blankP1Question: stu.scenario === 'blank_q' ? Math.min(5, config.part1Count) : undefined,
      tiltDegrees: stu.tilt,
    });

    // Chú ý: Để trống detectedExamCode, detectedSbd, answers để lõi OpenCV.js 3 tầng THẬT tự đọc toàn bộ từ pixel!
    sheets.push({
      id: `cv1239-demo-${idx + 1}-${Date.now()}`,
      orderIndex: idx,
      sourceFileName: `Phieu_CV1239_Mau_${idx + 1}_${stu.name.split(' ').pop()}.jpg`,
      pageNumber: idx + 1,
      imageDataUrl,
      rotation: 0,
      status: 'pending',
      detectedExamCode: '',
      detectedSbd: '',
      studentName: stu.name,
      answers: { part1: {}, part2: {}, part3: {} },
      essayScore: config.hasEssay ? Math.min(config.essayMaxScore, stu.essay) : null,
      originalOmrMcScore: null,
      warnings: [],
      omrConfidence: 0,
      isVerified: false,
      isManuallyEdited: false,
      notes: '',
    });
  }

  return sheets;
}

/**
 * Vẽ lớp chẩn đoán OMR (mốc phát hiện, sai số tái chiếu px và tâm ô đã khóa) lên canvas
 */
function drawDiagnosticOverlay(
  ctx: CanvasRenderingContext2D,
  diagnostics: OmrDiagnostics,
  drawRect: { x: number; y: number; w: number; h: number }
) {
  const toCanvas = (nx: number, ny: number) => ({
    x: drawRect.x + nx * drawRect.w,
    y: drawRect.y + ny * drawRect.h,
  });

  // 1. Vẽ toàn bộ tâm ô đã khóa (Tầng 3)
  const bubbleR = Math.max(4, drawRect.w * 0.0082);
  for (const b of diagnostics.bubbles) {
    const p = toCanvas(b.normX, b.normY);
    const prior = toCanvas(b.priorNormX, b.priorNormY);

    ctx.save();
    // Vẽ đường dịch chuyển nhỏ từ tâm lý thuyết -> tâm đã khóa (nếu dịch > 1.2 px ở 2x)
    if (b.shiftPx2x > 1.2) {
      ctx.beginPath();
      ctx.moveTo(prior.x, prior.y);
      ctx.lineTo(p.x, p.y);
      ctx.strokeStyle = 'rgba(14, 165, 233, 0.7)';
      ctx.lineWidth = Math.max(1, drawRect.w * 0.0012);
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.arc(p.x, p.y, bubbleR, 0, Math.PI * 2);
    if (b.flagged === 'WARN_DOUBLE') {
      ctx.strokeStyle = '#d97706';
      ctx.fillStyle = 'rgba(245, 158, 11, 0.25)';
      ctx.lineWidth = Math.max(2, drawRect.w * 0.0022);
      ctx.fill();
      ctx.stroke();
    } else if (b.selected) {
      ctx.strokeStyle = '#16a34a';
      ctx.fillStyle = 'rgba(22, 163, 74, 0.22)';
      ctx.lineWidth = Math.max(2, drawRect.w * 0.0022);
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.strokeStyle = 'rgba(2, 132, 199, 0.55)';
      ctx.lineWidth = Math.max(1, drawRect.w * 0.0011);
      ctx.stroke();
    }

    // Dấu cộng (+) siêu mảnh ngay tâm đã khóa
    const cross = Math.max(2, drawRect.w * 0.0024);
    ctx.beginPath();
    ctx.moveTo(p.x - cross, p.y);
    ctx.lineTo(p.x + cross, p.y);
    ctx.moveTo(p.x, p.y - cross);
    ctx.lineTo(p.x, p.y + cross);
    ctx.strokeStyle = b.selected ? '#15803d' : '#0284c7';
    ctx.lineWidth = Math.max(1, drawRect.w * 0.0011);
    ctx.stroke();
    ctx.restore();
  }

  // 2. Vẽ các mốc định vị phát hiện (Tầng 1 & Tầng 2)
  for (const m of diagnostics.markers) {
    const p = toCanvas(m.detectedNormX, m.detectedNormY);
    const boxSize = m.group === 'large' ? drawRect.w * 0.028 : drawRect.w * 0.017;
    ctx.save();
    if (m.found) {
      ctx.strokeStyle = m.errorPx1x >= 2.0 ? '#d97706' : '#dc2626';
      ctx.lineWidth = Math.max(2, drawRect.w * 0.0024);
      ctx.strokeRect(p.x - boxSize / 2, p.y - boxSize / 2, boxSize, boxSize);

      // Chấm tâm mốc xanh ngọc
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(2.5, drawRect.w * 0.003), 0, Math.PI * 2);
      ctx.fillStyle = '#06b6d4';
      ctx.fill();

      // Nhãn sai số px trên mốc lớn hoặc mốc có lỗi > 0.8 px
      if (m.group === 'large' || m.errorPx1x > 0.8) {
        const fontSize = Math.max(10, Math.round(drawRect.w * 0.011));
        ctx.font = `700 ${fontSize}px "IBM Plex Mono", monospace`;
        const txt = `${m.id} (${formatVnDecimal(m.errorPx1x, 1)}px)`;
        const tw = ctx.measureText(txt).width;
        const tx = Math.min(drawRect.x + drawRect.w - tw - 6, Math.max(drawRect.x + 4, p.x + boxSize / 2 + 3));
        const ty = Math.max(drawRect.y + fontSize + 4, p.y - 2);
        ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
        ctx.fillRect(tx - 3, ty - fontSize, tw + 6, fontSize + 4);
        ctx.fillStyle = m.errorPx1x >= 2.0 ? '#fde047' : '#67e8f9';
        ctx.fillText(txt, tx, ty - 1);
      }
    } else {
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = Math.max(2, drawRect.w * 0.0022);
      ctx.strokeRect(p.x - boxSize / 2, p.y - boxSize / 2, boxSize, boxSize);
    }
    ctx.restore();
  }

  // 3. Dải chẩn đoán OMR gọn ở lề trên giữa mốc L_TL và L_TM (không che mốc hay chữ)
  const hudX = drawRect.x + drawRect.w * 0.075;
  const hudY = drawRect.y + drawRect.h * 0.004;
  const hudW = drawRect.w * 0.555;
  const hudH = Math.max(28, drawRect.h * 0.022);

  ctx.save();
  ctx.fillStyle = 'rgba(15, 23, 42, 0.90)';
  ctx.fillRect(hudX, hudY, hudW, hudH);
  ctx.strokeStyle = diagnostics.reprojectionErrorPx >= 2.0 ? '#f59e0b' : '#22c55e';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(hudX, hudY, hudW, hudH);

  const fHud = Math.max(10, Math.round(drawRect.w * 0.0115));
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

/**
 * Vẽ ảnh phiếu đã chấm có đóng dấu đỏ điểm số trong khung Điểm, tóm tắt đúng/sai ở lề đáy
 * và (tùy chọn) lớp chẩn đoán OMR 3 tầng (mốc phát hiện, sai số tái chiếu, tâm ô đã khóa).
 */
export async function renderAnnotatedSheetToCanvas(params: {
  sheet: StudentSheet;
  config: ExamConfig;
  answerKeys: Record<string, AnswerKey>;
  targetWidth?: number;
  targetHeight?: number;
  showDiagnostics?: boolean;
}): Promise<HTMLCanvasElement> {
  const W = params.targetWidth ?? 1240;
  const H = params.targetHeight ?? 1754;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);

  let drawnRect = { x: 0, y: 0, w: W, h: H };

  // Vẽ ảnh gốc (có áp dụng góc xoay rotation)
  if (params.sheet.imageDataUrl) {
    await new Promise<void>((resolve) => {
      const img = new Image();
      img.onload = () => {
        ctx.save();
        ctx.translate(W / 2, H / 2);
        ctx.rotate((params.sheet.rotation * Math.PI) / 180);

        const isRotated90 = params.sheet.rotation === 90 || params.sheet.rotation === 270;
        const availW = isRotated90 ? H : W;
        const availH = isRotated90 ? W : H;
        const ratio = Math.min(availW / img.width, availH / img.height);
        const drawW = img.width * ratio;
        const drawH = img.height * ratio;

        ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
        ctx.restore();

        // Lưu vùng hiển thị thực tế của ảnh đã xoay để khớp tuyệt đối lớp chẩn đoán OMR
        const finalW = isRotated90 ? drawH : drawW;
        const finalH = isRotated90 ? drawW : drawH;
        drawnRect = {
          x: (W - finalW) / 2,
          y: (H - finalH) / 2,
          w: finalW,
          h: finalH,
        };
        resolve();
      };
      img.onerror = () => resolve();
      img.src = params.sheet.imageDataUrl;
    });
  }

  // Vẽ lớp chẩn đoán OMR 3 tầng nếu giáo viên bật công tắc
  if (params.showDiagnostics && params.sheet.omrMeta?.diagnostics) {
    drawDiagnosticOverlay(ctx, params.sheet.omrMeta.diagnostics, drawnRect);
  }

  const breakdown = scoreStudentSheet(params.sheet, params.config, params.answerKeys);
  const key = params.answerKeys[params.sheet.detectedExamCode.trim()];

  // Dấu đỏ tổng điểm đặt ngay trong ô "Điểm" chính thức bên trái phiếu CV 1239 (không che SBD/Mã đề)
  ctx.save();
  const stampX = drawnRect.x + drawnRect.w * 0.056;
  const stampY = drawnRect.y + drawnRect.h * 0.121;
  const stampW = drawnRect.w * 0.196;
  const stampH = drawnRect.h * 0.051;

  ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
  ctx.fillRect(stampX, stampY, stampW, stampH);
  ctx.strokeStyle = '#dc2626';
  ctx.lineWidth = Math.max(2, drawnRect.w * 0.0024);
  ctx.strokeRect(stampX, stampY, stampW, stampH);

  const fScore = Math.max(20, Math.round(drawnRect.w * 0.028));
  const fSub = Math.max(10, Math.round(drawnRect.w * 0.0105));
  const fMono = Math.max(9, Math.round(drawnRect.w * 0.0096));

  ctx.fillStyle = '#dc2626';
  ctx.font = `800 ${fScore}px "Noto Sans", sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText(
    `${formatVnDecimal(breakdown.grandTotalScore)} đ`,
    stampX + stampW / 2,
    stampY + stampH * 0.46
  );

  ctx.font = `600 ${fSub}px "Noto Sans", sans-serif`;
  ctx.fillStyle = '#991b1b';
  ctx.fillText(
    `TN: ${formatVnDecimal(breakdown.mcTotalScore)}/${formatVnDecimal(breakdown.maxMcScore)}` +
      (params.config.hasEssay
        ? ` | TL: ${formatVnDecimal(breakdown.essayScore)}`
        : ''),
    stampX + stampW / 2,
    stampY + stampH * 0.72
  );
  ctx.fillStyle = '#334155';
  ctx.font = `600 ${fMono}px "IBM Plex Mono", monospace`;
  ctx.fillText(
    `SBD:${params.sheet.detectedSbd || '---'} · MĐ:${params.sheet.detectedExamCode || '----'}`,
    stampX + stampW / 2,
    stampY + stampH * 0.92
  );

  // Dải tổng hợp gọn ở lề đáy giữa mốc L_BL và L_BR (dưới hẳn các mốc P.III)
  const footerX = drawnRect.x + drawnRect.w * 0.082;
  const footerY = drawnRect.y + drawnRect.h * 0.961;
  const footerW = drawnRect.w * 0.836;
  const footerH = drawnRect.h * 0.034;

  ctx.fillStyle = 'rgba(248, 250, 252, 0.96)';
  ctx.fillRect(footerX, footerY, footerW, footerH);
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(footerX, footerY, footerW, footerH);

  const fFoot1 = Math.max(10, Math.round(drawnRect.w * 0.0108));
  const fFoot2 = Math.max(9, Math.round(drawnRect.w * 0.0098));
  ctx.fillStyle = '#0f172a';
  ctx.font = `700 ${fFoot1}px "Noto Sans", sans-serif`;
  ctx.textAlign = 'left';
  const p1Summary = `P.I: ${breakdown.part1Correct}/${params.config.part1Count} (${formatVnDecimal(breakdown.part1Score)}đ)`;
  const p2Summary = `P.II: ${formatVnDecimal(breakdown.part2Score)}/${formatVnDecimal(params.config.part2Count)}đ`;
  const p3Summary = `P.III: ${breakdown.part3Correct}/${params.config.part3Count} (${formatVnDecimal(breakdown.part3Score)}đ)`;
  ctx.fillText(
    `KẾT QUẢ CHAMTN PRO · ${p1Summary} · ${p2Summary} · ${p3Summary}`,
    footerX + 12,
    footerY + footerH * 0.42
  );

  const wrongP1: number[] = [];
  if (key) {
    for (let q = 1; q <= params.config.part1Count; q++) {
      if ((params.sheet.answers.part1[q] || '') !== (key.part1[q] || '')) {
        wrongP1.push(q);
      }
    }
  }
  const wrongP3: number[] = [];
  if (key) {
    for (let q = 1; q <= params.config.part3Count; q++) {
      if (!comparePart3Answers(params.sheet.answers.part3[q] || '', key.part3[q] || '')) {
        wrongP3.push(q);
      }
    }
  }

  ctx.font = `600 ${fFoot2}px "Noto Sans", sans-serif`;
  ctx.fillStyle = breakdown.hasMissingKey ? '#b91c1c' : '#475569';
  const rmsText = params.sheet.omrMeta?.diagnostics
    ? ` | RMS OMR: ${formatVnDecimal(params.sheet.omrMeta.diagnostics.reprojectionErrorPx, 2)} px`
    : '';
  const detailLine = breakdown.hasMissingKey
    ? `Cảnh báo: Chưa có đáp án cho mã đề ${params.sheet.detectedExamCode || '(trống)'}${rmsText}`
    : `Câu sai P.I: ${wrongP1.length ? wrongP1.join(', ') : 'Không'} | Câu sai P.III: ${wrongP3.length ? wrongP3.join(', ') : 'Không'}${rmsText}`;
  ctx.fillText(detailLine.slice(0, 128), footerX + 12, footerY + footerH * 0.80);

  ctx.restore();
  return canvas;
}
