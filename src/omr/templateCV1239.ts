import type { Point2D } from './geometryMath';

/**
 * Đường dẫn trực tiếp tới file PDF phiếu mẫu chuẩn Bộ GD&ĐT 2025 (CV 1239, mã đề 4 số) đính kèm
 */
export const ATTACHED_BLANK_CV1239_PDF_URL =
  '/assets/aistudio/Phie__u_TLTN_2025_ma___e___4_so____en_tra__ng_c3e1f9ec.pdf';

export interface TemplateMarker {
  id: string;
  group: 'large' | 'sbd_md' | 'part1' | 'part2' | 'part3';
  label: string;
  x: number; // Tọa độ chuẩn hóa [0..1] theo chiều rộng trang PDF mẫu (1164 px @ 150 DPI)
  y: number; // Tọa độ chuẩn hóa [0..1] theo chiều cao trang PDF mẫu (1691 px @ 150 DPI)
  row?: 'top' | 'middle' | 'bottom';
  colIndex?: number;
}

export interface RegionCalibrationOffset {
  dx: number; // dịch chuẩn hóa (-0.03 .. +0.03)
  dy: number;
  scaleX: number; // tỷ lệ tinh chỉnh (0.95 .. 1.05)
  scaleY: number;
}

export interface TemplateCalibration {
  version: string;
  templateId: 'CV1239_2025_4DIGIT';
  global: RegionCalibrationOffset;
  meta: RegionCalibrationOffset;
  part1: RegionCalibrationOffset;
  part2: RegionCalibrationOffset;
  part3: RegionCalibrationOffset;
  updatedAt: string;
}

export const CALIBRATION_STORAGE_KEY = 'chamtn_pro_cv1239_calibration_v1';

export const DEFAULT_REGION_OFFSET: RegionCalibrationOffset = {
  dx: 0,
  dy: 0,
  scaleX: 1,
  scaleY: 1,
};

export function createDefaultCalibration(): TemplateCalibration {
  return {
    version: '1.0.0',
    templateId: 'CV1239_2025_4DIGIT',
    global: { ...DEFAULT_REGION_OFFSET },
    meta: { ...DEFAULT_REGION_OFFSET },
    part1: { ...DEFAULT_REGION_OFFSET },
    part2: { ...DEFAULT_REGION_OFFSET },
    part3: { ...DEFAULT_REGION_OFFSET },
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Tọa độ chuẩn hóa [0..1] đo trực tiếp từ file PDF đính kèm:
 * "Phiếu TLTN 2025 mã đề 4 số đen trắng.pdf" (kích thước raster 1164 x 1691 @ 150 DPI)
 */
export const TEMPLATE_CV1239 = {
  id: 'CV1239_2025_4DIGIT' as const,
  name: 'Phiếu TLTN 2025 CV 1239 — Mã đề 4 số',
  aspectRatio: 1164 / 1691, // ~0.68835

  // 8 ô vuông đen định vị lớn ở viền ngoài phiếu
  largeMarkers: [
    { id: 'L_TL', group: 'large', label: 'Góc trên trái', x: 0.03222, y: 0.0272, row: 'top', colIndex: 0 },
    { id: 'L_TM', group: 'large', label: 'Trên giữa (SBD)', x: 0.66237, y: 0.0272, row: 'top', colIndex: 1 },
    { id: 'L_TR', group: 'large', label: 'Góc trên phải', x: 0.96392, y: 0.0272, row: 'top', colIndex: 2 },
    { id: 'L_ML', group: 'large', label: 'Giữa trái', x: 0.03222, y: 0.3081, row: 'middle', colIndex: 0 },
    { id: 'L_MM', group: 'large', label: 'Giữa (dưới SBD)', x: 0.65808, y: 0.30781, row: 'middle', colIndex: 1 },
    { id: 'L_MR', group: 'large', label: 'Giữa phải', x: 0.96392, y: 0.30781, row: 'middle', colIndex: 2 },
    { id: 'L_BL', group: 'large', label: 'Góc dưới trái', x: 0.03222, y: 0.97457, row: 'bottom', colIndex: 0 },
    { id: 'L_BR', group: 'large', label: 'Góc dưới phải', x: 0.96392, y: 0.97457, row: 'bottom', colIndex: 2 },
  ] as TemplateMarker[],

  // 2 mốc nhỏ dọc giữa cột 7. Số báo danh và 8. Mã đề thi
  sbdMdInnerMarkers: [
    { id: 'SM_TOP', group: 'sbd_md', label: 'Giữa SBD–MĐ trên', x: 0.8518, y: 0.18835, row: 'top' },
    { id: 'SM_BOT', group: 'sbd_md', label: 'Giữa SBD–MĐ dưới', x: 0.8518, y: 0.28888, row: 'bottom' },
  ] as TemplateMarker[],

  // 6 mốc nhỏ kẹp trên/dưới giữa các cụm 1–10 | 11–20 | 21–30 | 31–40 của Phần I
  part1Markers: [
    { id: 'P1_T1', group: 'part1', label: 'P.I trên 1', x: 0.27878, y: 0.35364, row: 'top', colIndex: 0 },
    { id: 'P1_T2', group: 'part1', label: 'P.I trên 2', x: 0.49828, y: 0.35364, row: 'top', colIndex: 1 },
    { id: 'P1_T3', group: 'part1', label: 'P.I trên 3', x: 0.71735, y: 0.35364, row: 'top', colIndex: 2 },
    { id: 'P1_B1', group: 'part1', label: 'P.I dưới 1', x: 0.27921, y: 0.53341, row: 'bottom', colIndex: 0 },
    { id: 'P1_B2', group: 'part1', label: 'P.I dưới 2', x: 0.49828, y: 0.53341, row: 'bottom', colIndex: 1 },
    { id: 'P1_B3', group: 'part1', label: 'P.I dưới 3', x: 0.71735, y: 0.53341, row: 'bottom', colIndex: 2 },
  ] as TemplateMarker[],

  // 6 mốc nhỏ kẹp trên/dưới giữa các cụm Câu 1–2 | 3–4 | 5–6 | 7–8 của Phần II
  part2Markers: [
    { id: 'P2_T1', group: 'part2', label: 'P.II trên 1', x: 0.27921, y: 0.55914, row: 'top', colIndex: 0 },
    { id: 'P2_T2', group: 'part2', label: 'P.II trên 2', x: 0.49828, y: 0.55914, row: 'top', colIndex: 1 },
    { id: 'P2_T3', group: 'part2', label: 'P.II trên 3', x: 0.71735, y: 0.55914, row: 'top', colIndex: 2 },
    { id: 'P2_B1', group: 'part2', label: 'P.II dưới 1', x: 0.27921, y: 0.66529, row: 'bottom', colIndex: 0 },
    { id: 'P2_B2', group: 'part2', label: 'P.II dưới 2', x: 0.49788, y: 0.66501, row: 'bottom', colIndex: 1 },
    { id: 'P2_B3', group: 'part2', label: 'P.II dưới 3', x: 0.71735, y: 0.66529, row: 'bottom', colIndex: 2 },
  ] as TemplateMarker[],

  // 9 mốc nhỏ kẹp trên (4 mốc) & dưới (5 mốc) các đường chia giữa Câu 1–6 của Phần III
  part3Markers: [
    { id: 'P3_T1', group: 'part3', label: 'P.III trên 1-2', x: 0.21735, y: 0.678, row: 'top', colIndex: 0 },
    { id: 'P3_T2', group: 'part3', label: 'P.III trên 2-3', x: 0.35739, y: 0.678, row: 'top', colIndex: 1 },
    { id: 'P3_T4', group: 'part3', label: 'P.III trên 4-5', x: 0.63794, y: 0.678, row: 'top', colIndex: 3 },
    { id: 'P3_T5', group: 'part3', label: 'P.III trên 5-6', x: 0.77792, y: 0.678, row: 'top', colIndex: 4 },
    { id: 'P3_B1', group: 'part3', label: 'P.III dưới 1-2', x: 0.21735, y: 0.95033, row: 'bottom', colIndex: 0 },
    { id: 'P3_B2', group: 'part3', label: 'P.III dưới 2-3', x: 0.35739, y: 0.95033, row: 'bottom', colIndex: 1 },
    { id: 'P3_B3', group: 'part3', label: 'P.III dưới 3-4', x: 0.49742, y: 0.95033, row: 'bottom', colIndex: 2 },
    { id: 'P3_B4', group: 'part3', label: 'P.III dưới 4-5', x: 0.63832, y: 0.95033, row: 'bottom', colIndex: 3 },
    { id: 'P3_B5', group: 'part3', label: 'P.III dưới 5-6', x: 0.77792, y: 0.95033, row: 'bottom', colIndex: 4 },
  ] as TemplateMarker[],

  // Lưới tâm lý thuyết của các ô tô (chuẩn hóa [0..1] đo trực tiếp từ file PDF)
  grid: {
    // 7. Số báo danh: 8 cột x 10 hàng (0..9)
    sbd: {
      colX: [0.68428, 0.7049, 0.72552, 0.74575, 0.76589, 0.78608, 0.80627, 0.82646],
      rowY: [0.09787, 0.11798, 0.13808, 0.15819, 0.1783, 0.1984, 0.21851, 0.23862, 0.25872, 0.27883],
    },
    // 8. Mã đề thi: 4 cột x 10 hàng (0..9)
    examCode: {
      colX: [0.87715, 0.89777, 0.91796, 0.93814],
      rowY: [0.09787, 0.11798, 0.13808, 0.15819, 0.1783, 0.1984, 0.21851, 0.23862, 0.25872, 0.27883],
    },
    // Phần I: 4 cụm (mỗi cụm 10 câu x 4 đáp án A, B, C, D)
    part1: {
      rowY: [0.37847, 0.39385, 0.40935, 0.4249, 0.44029, 0.45653, 0.47221, 0.48736, 0.50296, 0.51863],
      blocksColX: [
        [0.11469, 0.15851, 0.20232, 0.2457], // Câu 1–10
        [0.33359, 0.37758, 0.42139, 0.46478], // Câu 11–20
        [0.55241, 0.59622, 0.64003, 0.68342], // Câu 21–30
        [0.77148, 0.81529, 0.85911, 0.90206], // Câu 31–40
      ],
    },
    // Phần II: 8 câu x 4 ý (a, b, c, d) x 2 cột (Đúng, Sai)
    part2: {
      rowY: [0.60378, 0.61916, 0.63455, 0.65021], // a, b, c, d
      // Mỗi phần tử là [xĐúng, xSai] cho Câu 1..8
      questionColX: [
        [0.11426, 0.15851], // Câu 1
        [0.20318, 0.2457], // Câu 2
        [0.33419, 0.37801], // Câu 3
        [0.42182, 0.46564], // Câu 4
        [0.55241, 0.59633], // Câu 5
        [0.64175, 0.68514], // Câu 6
        [0.77234, 0.81615], // Câu 7
        [0.85997, 0.90378], // Câu 8
      ] as Array<[number, number]>,
    },
    // Phần III: 6 câu x 4 cột (cột 1 có '-', cột 2 & 3 có ',', cả 4 cột có 0–9)
    part3: {
      minusY: 0.74216,
      commaY: 0.75784,
      digitY: [
        0.77499, // 0
        0.79064, // 1
        0.80662, // 2
        0.82318, // 3
        0.83856, // 4
        0.85393, // 5
        0.87049, // 6
        0.88587, // 7
        0.90213, // 8
        0.91839, // 9
      ],
      questionColX: [
        [0.10739, 0.13746, 0.16792, 0.19845], // Câu 1
        [0.24742, 0.27749, 0.30756, 0.33806], // Câu 2
        [0.38746, 0.41725, 0.44756, 0.47766], // Câu 3
        [0.52706, 0.55842, 0.58849, 0.61899], // Câu 4
        [0.66838, 0.69838, 0.72848, 0.75859], // Câu 5
        [0.80799, 0.83806, 0.86852, 0.89863], // Câu 6
      ] as Array<[number, number, number, number]>,
    },
  },
};

export const ALL_TEMPLATE_MARKERS: TemplateMarker[] = [
  ...TEMPLATE_CV1239.largeMarkers,
  ...TEMPLATE_CV1239.sbdMdInnerMarkers,
  ...TEMPLATE_CV1239.part1Markers,
  ...TEMPLATE_CV1239.part2Markers,
  ...TEMPLATE_CV1239.part3Markers,
];

const REGION_ANCHORS: Record<'global' | 'meta' | 'part1' | 'part2' | 'part3', Point2D> = {
  global: { x: 0.5, y: 0.5 },
  meta: { x: 0.81, y: 0.19 },
  part1: { x: 0.5, y: 0.45 },
  part2: { x: 0.5, y: 0.62 },
  part3: { x: 0.5, y: 0.83 },
};

/**
 * Áp dụng tinh chỉnh hiệu chuẩn (co giãn máy photocopy, dịch trục) vào một điểm tọa độ mẫu [0..1]
 */
export function applyCalibrationToPoint(
  pt: Point2D,
  region: 'meta' | 'part1' | 'part2' | 'part3',
  calibration?: TemplateCalibration
): Point2D {
  if (!calibration) return pt;
  const g = calibration.global;
  const r = calibration[region];
  const anchorG = REGION_ANCHORS.global;
  const anchorR = REGION_ANCHORS[region];

  // Áp dụng tỷ lệ toàn cục trước
  let x = anchorG.x + (pt.x - anchorG.x) * g.scaleX + g.dx;
  let y = anchorG.y + (pt.y - anchorG.y) * g.scaleY + g.dy;

  // Áp dụng tinh chỉnh riêng từng vùng
  x = anchorR.x + (x - anchorR.x) * r.scaleX + r.dx;
  y = anchorR.y + (y - anchorR.y) * r.scaleY + r.dy;

  return { x, y };
}

export function loadStoredCalibration(): TemplateCalibration {
  try {
    const raw = localStorage.getItem(CALIBRATION_STORAGE_KEY);
    if (!raw) return createDefaultCalibration();
    return parseCalibrationJson(raw);
  } catch {
    return createDefaultCalibration();
  }
}

export function saveStoredCalibration(cal: TemplateCalibration): void {
  try {
    localStorage.setItem(CALIBRATION_STORAGE_KEY, JSON.stringify(cal));
  } catch {
    // ignore storage errors
  }
}

export function exportCalibrationJson(cal: TemplateCalibration): void {
  const payload = {
    ...cal,
    updatedAt: new Date().toISOString(),
    template: TEMPLATE_CV1239,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `HieuChuan_CV1239_${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function sanitizeOffset(raw: unknown): RegionCalibrationOffset {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Partial<RegionCalibrationOffset>;
  const clamp = (v: unknown, def: number, min: number, max: number) => {
    const n = typeof v === 'number' && Number.isFinite(v) ? v : def;
    return Math.max(min, Math.min(max, n));
  };
  return {
    dx: clamp(obj.dx, 0, -0.05, 0.05),
    dy: clamp(obj.dy, 0, -0.05, 0.05),
    scaleX: clamp(obj.scaleX, 1, 0.9, 1.1),
    scaleY: clamp(obj.scaleY, 1, 0.9, 1.1),
  };
}

export function parseCalibrationJson(rawText: string): TemplateCalibration {
  const parsed = JSON.parse(rawText) as Partial<TemplateCalibration>;
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('File JSON hiệu chuẩn không hợp lệ.');
  }
  return {
    version: parsed.version || '1.0.0',
    templateId: 'CV1239_2025_4DIGIT',
    global: sanitizeOffset(parsed.global),
    meta: sanitizeOffset(parsed.meta),
    part1: sanitizeOffset(parsed.part1),
    part2: sanitizeOffset(parsed.part2),
    part3: sanitizeOffset(parsed.part3),
    updatedAt: parsed.updatedAt || new Date().toISOString(),
  };
}
