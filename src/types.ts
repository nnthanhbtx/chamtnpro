export type StepId = 1 | 2 | 3 | 4 | 5;

export type Part1Choice = 'A' | 'B' | 'C' | 'D' | '';
export type TrueFalseChoice = 'Đ' | 'S' | '';
export type Part2Mode = 'A' | 'B';
export type SheetRotation = 0 | 90 | 180 | 270;
export type SheetStatus = 'pending' | 'grading' | 'graded' | 'error';

export interface Part2Answer {
  a: TrueFalseChoice;
  b: TrueFalseChoice;
  c: TrueFalseChoice;
  d: TrueFalseChoice;
}

export interface ExamConfig {
  examName: string;
  subjectClass: string;
  examDate: string;
  part1Count: number; // default 12, max 40
  part2Count: number; // default 4, max 8
  part3Count: number; // default 4, max 6
  part1Point: number; // default 0.25
  part2Mode: Part2Mode; // 'A' = Lũy tiến Bộ GD&ĐT (0.10/0.25/0.50/1.00), 'B' = Tuyến tính (0.25/0.50/0.75/1.00)
  part3Point: number; // default 0.50
  hasEssay: boolean;
  essayMaxScore: number; // e.g., 0, 1, 2, 3
  examCodes: string[]; // 4-digit strings e.g., ['1101', '1102', '1103', '1104']
}

export interface AnswerKey {
  examCode: string;
  part1: Record<number, Part1Choice>;
  part2: Record<number, Part2Answer>;
  part3: Record<number, string>;
}

export interface StudentAnswers {
  part1: Record<number, Part1Choice>;
  part2: Record<number, Part2Answer>;
  part3: Record<number, string>;
}

export type OmrWarningCode =
  | 'INVALID_EXAM_CODE'
  | 'ERR_CODE'
  | 'MISSING_SBD'
  | 'AMBIGUOUS_BUBBLE'
  | 'WARN_DOUBLE'
  | 'BLANK'
  | 'UNFILLED_QUESTION'
  | 'CLIPPED'
  | 'LOW_CONFIDENCE'
  | 'SCORE_DISCREPANCY'
  | 'HANDWRITTEN_MISMATCH';

export interface OmrWarning {
  code: OmrWarningCode;
  message: string;
  section?: 'meta' | 'part1' | 'part2' | 'part3';
  questionNumber?: number;
  subItem?: 'a' | 'b' | 'c' | 'd';
  confidence?: number;
}

export interface DiagnosticMarkerPoint {
  id: string;
  group: 'large' | 'sbd_md' | 'part1' | 'part2' | 'part3';
  /** Tọa độ chuẩn hóa [0..1] trên ảnh gốc đã chuẩn hóa chiều */
  detectedNormX: number;
  detectedNormY: number;
  expectedNormX: number;
  expectedNormY: number;
  /** Sai số tái chiếu trên bản 1x (461x1000) tính theo pixel */
  errorPx1x: number;
  found: boolean;
}

export interface DiagnosticBubblePoint {
  section: 'sbd' | 'examCode' | 'part1' | 'part2' | 'part3';
  label: string;
  /** Tọa độ tâm ô đã khóa chuẩn hóa [0..1] trên vùng nội dung ảnh */
  normX: number;
  normY: number;
  /** Tọa độ lý thuyết trước khi snap chuẩn hóa [0..1] */
  priorNormX: number;
  priorNormY: number;
  /** Độ dịch chuyển khi khóa tâm ở bản 2x (px) */
  shiftPx2x: number;
  /** Cường độ mức xám trung bình (0 = đen đặc, 255 = trắng) */
  meanGray: number;
  selected: boolean;
  flagged?: 'WARN_DOUBLE' | 'BLANK';
}

export interface OmrDiagnostics {
  engineName: 'opencv-js-3tier' | 'mock-cv1239';
  processedAt: string;
  durationMs: number;
  /** Sai số tái chiếu RMS (px) trên bản 1x (mục tiêu < 2,0 px) */
  reprojectionErrorPx: number;
  maxMarkerErrorPx: number;
  globalMarkersFound: number;
  globalMarkersTotal: number;
  usedFallbackRegistration: boolean;
  usedTsAffineRansac: boolean;
  clippedEdge: boolean;
  regionalErrorsPx: {
    meta: number;
    part1: number;
    part2: number;
    part3: number;
  };
  markers: DiagnosticMarkerPoint[];
  bubbles: DiagnosticBubblePoint[];
}

/**
 * Interface chuẩn cho lõi OMR 3 tầng OpenCV.js
 */
export interface OmrBubbleDetection {
  section: 'sbd' | 'examCode' | 'part1' | 'part2' | 'part3';
  questionNumber?: number;
  subItem?: 'a' | 'b' | 'c' | 'd';
  detectedValue: string;
  confidence: number;
  fillRatio: number;
  ambiguous?: boolean;
}

export interface OmrEngineResult {
  engineName: 'opencv-js-3tier' | 'mock-cv1239';
  processedAt: string;
  examCode: string;
  sbd: string;
  answers: StudentAnswers;
  warnings: OmrWarning[];
  overallConfidence: number;
  bubbleDetections: OmrBubbleDetection[];
  diagnostics?: OmrDiagnostics;
  /** Ảnh nền 2.5x sắc nét đã tăng tương phản nhẹ để vẽ kết quả */
  enhancedImageDataUrl?: string;
}

export interface StudentSheet {
  id: string;
  orderIndex: number;
  sourceFileName: string;
  pageNumber: number;
  imageDataUrl: string;
  /** Khóa lưu trữ ảnh JPEG Blob nén trong IndexedDB (dùng cho Camera Live Scanner để tránh giữ base64 lớn trong React state) */
  imageBlobId?: string;
  rotation: SheetRotation;
  status: SheetStatus;
  detectedExamCode: string;
  detectedSbd: string;
  studentName: string;
  /** Lớp thí sinh (nếu khác lớp mặc định trong cấu hình bài thi) */
  studentClass?: string;
  answers: StudentAnswers;
  essayScore: number | null;
  /** Tick khi phiếu đã có sẵn điểm viết tay trong ô Điểm để tránh đè chữ */
  hasHandwrittenScore?: boolean;
  /** Điểm tổng viết tay giáo viên nhập để đối chiếu chéo (cảnh báo khi lệch >= 0,25đ) */
  handwrittenTotalScore?: number | null;
  /** Điểm TN ban đầu do lõi OMR chấm để theo dõi chênh lệch sau hậu kiểm */
  originalOmrMcScore: number | null;
  warnings: OmrWarning[];
  omrConfidence: number;
  isVerified: boolean;
  isManuallyEdited: boolean;
  notes: string;
  omrMeta?: {
    engineName: 'opencv-js-3tier' | 'mock-cv1239';
    processedAt: string;
    bubbleDetections?: OmrBubbleDetection[];
    diagnostics?: OmrDiagnostics;
  };
}

export interface Part2QuestionBreakdown {
  questionNumber: number;
  correctSubCount: number;
  score: number;
  subResults: Record<'a' | 'b' | 'c' | 'd', boolean>;
}

export interface SheetScoreBreakdown {
  part1Score: number;
  part1Correct: number;
  part2Score: number;
  part2Breakdown: Part2QuestionBreakdown[];
  part3Score: number;
  part3Correct: number;
  mcTotalScore: number;
  essayScore: number;
  grandTotalScore: number;
  maxMcScore: number;
  maxGrandScore: number;
  hasMissingKey: boolean;
  hasDiscrepancy: boolean;
  scoreDelta: number;
  handwrittenMismatch: boolean;
  handwrittenDelta: number | null;
}

export interface QuestionAccuracyStat {
  section: 'part1' | 'part2' | 'part3';
  questionNumber: number;
  label: string;
  totalAttempted: number;
  correctCount: number;
  accuracyPercent: number;
  avgPointEarned: number;
  maxPoint: number;
}

export interface ScoreDistributionBucket {
  label: string;
  min: number;
  max: number;
  count: number;
}

export interface ExamStatistics {
  totalSheets: number;
  gradedSheets: number;
  averageScore: number;
  highestScore: number;
  lowestScore: number;
  medianScore: number;
  passCount: number; // >= 50% tổng điểm tối đa
  passRatePercent: number;
  warningCount: number;
  verifiedCount: number;
  distribution: ScoreDistributionBucket[];
  questionStats: QuestionAccuracyStat[];
}

export interface ChamtnProject {
  version: string;
  appName: 'CHAMTN PRO';
  savedAt: string;
  currentStep: StepId;
  config: ExamConfig;
  answerKeys: Record<string, AnswerKey>;
  sheets: StudentSheet[];
}

export const DEFAULT_EXAM_CONFIG: ExamConfig = {
  examName: 'Kiểm tra giữa kỳ II — Toán 12 (Chuẩn CV 1239)',
  subjectClass: 'Toán 12A1',
  examDate: new Date().toISOString().slice(0, 10),
  part1Count: 12,
  part2Count: 4,
  part3Count: 4,
  part1Point: 0.25,
  part2Mode: 'A',
  part3Point: 0.5,
  hasEssay: false,
  essayMaxScore: 2,
  examCodes: ['1101', '1102', '1103', '1104'],
};

export function createEmptyPart2Answer(): Part2Answer {
  return { a: '', b: '', c: '', d: '' };
}

export function createEmptyAnswerKey(examCode: string, config: ExamConfig): AnswerKey {
  const part1: Record<number, Part1Choice> = {};
  for (let i = 1; i <= config.part1Count; i++) {
    part1[i] = '';
  }
  const part2: Record<number, Part2Answer> = {};
  for (let i = 1; i <= config.part2Count; i++) {
    part2[i] = createEmptyPart2Answer();
  }
  const part3: Record<number, string> = {};
  for (let i = 1; i <= config.part3Count; i++) {
    part3[i] = '';
  }
  return { examCode, part1, part2, part3 };
}
