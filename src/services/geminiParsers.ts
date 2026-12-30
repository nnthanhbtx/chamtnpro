import { formatPart3InputDisplay, parseVnNumber } from '../scoring';
import {
  createEmptyAnswerKey,
  createEmptyPart2Answer,
  type AnswerKey,
  type ExamConfig,
  type Part1Choice,
  type TrueFalseChoice,
} from '../types';

export const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash';
export const FAST_GEMINI_MODEL = 'gemini-3.5-flash-lite';

const DEPRECATED_MODELS = new Set([
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.0-flash',
  'gemini-2.0-pro',
  'gemini-2.0-flash-thinking',
  'gemini-1.5-flash',
  'gemini-1.5-pro',
  'gemini-pro',
]);

export function isDeprecatedGeminiModel(modelName: string): boolean {
  const normalized = modelName.trim().toLowerCase();
  if (!normalized) return false;
  if (DEPRECATED_MODELS.has(normalized)) return true;
  if (
    normalized.startsWith('gemini-1.5-') ||
    normalized.startsWith('gemini-2.0-') ||
    normalized === 'gemini-2.5-flash'
  ) {
    return true;
  }
  return false;
}

export function sanitizeAiModelName(raw: string | null | undefined): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return DEFAULT_GEMINI_MODEL;
  if (isDeprecatedGeminiModel(trimmed)) return DEFAULT_GEMINI_MODEL;
  return trimmed;
}

export function extractJsonPayload(rawText: string): string {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error('Mô hình AI trả về nội dung trống.');
  }

  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    return fenceMatch[1].trim();
  }

  const firstObj = trimmed.indexOf('{');
  const lastObj = trimmed.lastIndexOf('}');
  const firstArr = trimmed.indexOf('[');
  const lastArr = trimmed.lastIndexOf(']');

  if (firstObj !== -1 && lastObj > firstObj && (firstArr === -1 || firstObj < firstArr)) {
    return trimmed.slice(firstObj, lastObj + 1);
  }
  if (firstArr !== -1 && lastArr > firstArr) {
    return trimmed.slice(firstArr, lastArr + 1);
  }

  return trimmed;
}

export function normalizePart1Choice(raw: unknown): Part1Choice {
  const s = String(raw ?? '')
    .trim()
    .toUpperCase();
  if (s === 'A' || s === 'B' || s === 'C' || s === 'D') return s;
  const match = s.match(/\b([ABCD])\b/);
  if (match && (match[1] === 'A' || match[1] === 'B' || match[1] === 'C' || match[1] === 'D')) {
    return match[1];
  }
  return '';
}

export function normalizeTrueFalseChoice(raw: unknown): TrueFalseChoice {
  const s = String(raw ?? '')
    .trim()
    .toUpperCase();
  if (!s) return '';
  if (
    s === 'Đ' ||
    s === 'D' ||
    s === 'T' ||
    s === 'TRUE' ||
    s === 'ĐÚNG' ||
    s === 'DUNG' ||
    s === '1'
  ) {
    return 'Đ';
  }
  if (s === 'S' || s === 'F' || s === 'FALSE' || s === 'SAI' || s === '0') {
    return 'S';
  }
  return '';
}

export function normalizeFourDigitExamCode(raw: unknown): string | null {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (digits.length === 4) return digits;
  if (digits.length === 3) return digits.padStart(4, '0');
  if (digits.length > 4) return digits.slice(0, 4);
  return null;
}

export interface ExtractedAnswerKeysResult {
  keys: Record<string, AnswerKey>;
  codes: string[];
  totalFilledCells: number;
  notes: string[];
}

interface RawExamKeyItem {
  examCode?: unknown;
  code?: unknown;
  maDe?: unknown;
  part1?: unknown;
  part2?: unknown;
  part3?: unknown;
}

function parsePart1Into(
  rawPart1: unknown,
  target: AnswerKey,
  maxCount: number
): number {
  let filled = 0;
  if (!rawPart1) return 0;

  if (Array.isArray(rawPart1)) {
    rawPart1.forEach((item, idx) => {
      if (item && typeof item === 'object') {
        const obj = item as Record<string, unknown>;
        const q = Number(obj.question ?? obj.q ?? obj.cau ?? idx + 1);
        const choice = normalizePart1Choice(obj.answer ?? obj.value ?? obj.choice ?? '');
        if (Number.isInteger(q) && q >= 1 && q <= maxCount && choice) {
          target.part1[q] = choice;
          filled++;
        }
      } else {
        const q = idx + 1;
        const choice = normalizePart1Choice(item);
        if (q >= 1 && q <= maxCount && choice) {
          target.part1[q] = choice;
          filled++;
        }
      }
    });
  } else if (typeof rawPart1 === 'object') {
    for (const [k, v] of Object.entries(rawPart1 as Record<string, unknown>)) {
      const q = Number(k.replace(/\D/g, ''));
      const choice = normalizePart1Choice(v);
      if (Number.isInteger(q) && q >= 1 && q <= maxCount && choice) {
        target.part1[q] = choice;
        filled++;
      }
    }
  }
  return filled;
}

function parsePart2Into(
  rawPart2: unknown,
  target: AnswerKey,
  maxCount: number
): number {
  let filled = 0;
  if (!rawPart2) return 0;

  const assignSub = (q: number, subObj: Record<string, unknown>) => {
    if (!Number.isInteger(q) || q < 1 || q > maxCount) return;
    const cur = target.part2[q] || createEmptyPart2Answer();
    (['a', 'b', 'c', 'd'] as const).forEach((sub) => {
      const rawVal = subObj[sub] ?? subObj[sub.toUpperCase()];
      const norm = normalizeTrueFalseChoice(rawVal);
      if (norm) {
        cur[sub] = norm;
        filled++;
      }
    });
    target.part2[q] = cur;
  };

  if (Array.isArray(rawPart2)) {
    rawPart2.forEach((item, idx) => {
      if (item && typeof item === 'object') {
        const obj = item as Record<string, unknown>;
        const q = Number(obj.question ?? obj.q ?? obj.cau ?? idx + 1);
        if (typeof obj.answers === 'string') {
          const chars = obj.answers.replace(/[^ĐDđdSsTtFf]/g, '').split('');
          assignSub(q, { a: chars[0], b: chars[1], c: chars[2], d: chars[3] });
        } else {
          assignSub(q, obj);
        }
      }
    });
  } else if (typeof rawPart2 === 'object') {
    for (const [k, v] of Object.entries(rawPart2 as Record<string, unknown>)) {
      const q = Number(k.replace(/\D/g, ''));
      if (v && typeof v === 'object') {
        assignSub(q, v as Record<string, unknown>);
      } else if (typeof v === 'string') {
        const chars = v.replace(/[^ĐDđdSsTtFf]/g, '').split('');
        assignSub(q, { a: chars[0], b: chars[1], c: chars[2], d: chars[3] });
      }
    }
  }
  return filled;
}

function parsePart3Into(
  rawPart3: unknown,
  target: AnswerKey,
  maxCount: number
): number {
  let filled = 0;
  if (!rawPart3) return 0;

  const setVal = (q: number, rawVal: unknown) => {
    if (!Number.isInteger(q) || q < 1 || q > maxCount) return;
    const str = String(rawVal ?? '').trim();
    if (!str) return;
    const formatted = formatPart3InputDisplay(str);
    if (formatted) {
      target.part3[q] = formatted;
      filled++;
    }
  };

  if (Array.isArray(rawPart3)) {
    rawPart3.forEach((item, idx) => {
      if (item && typeof item === 'object') {
        const obj = item as Record<string, unknown>;
        const q = Number(obj.question ?? obj.q ?? obj.cau ?? idx + 1);
        setVal(q, obj.answer ?? obj.value ?? '');
      } else {
        setVal(idx + 1, item);
      }
    });
  } else if (typeof rawPart3 === 'object') {
    for (const [k, v] of Object.entries(rawPart3 as Record<string, unknown>)) {
      const q = Number(k.replace(/\D/g, ''));
      setVal(q, v);
    }
  }
  return filled;
}

export function parseExtractedAnswerKeysJson(
  rawText: string,
  config: ExamConfig
): ExtractedAnswerKeysResult {
  const jsonStr = extractJsonPayload(rawText);
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonStr);
  } catch {
    throw new Error('Không thể phân tích JSON bảng đáp án do AI trả về. Vui lòng thử lại với ảnh/file rõ hơn.');
  }

  let rawItems: RawExamKeyItem[] = [];
  const notes: string[] = [];

  if (Array.isArray(parsed)) {
    rawItems = parsed as RawExamKeyItem[];
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.examKeys)) {
      rawItems = obj.examKeys as RawExamKeyItem[];
    } else if (Array.isArray(obj.answerKeys)) {
      rawItems = obj.answerKeys as RawExamKeyItem[];
    } else if (Array.isArray(obj.codes)) {
      rawItems = obj.codes as RawExamKeyItem[];
    } else if (obj.part1 || obj.part2 || obj.part3) {
      rawItems = [obj as RawExamKeyItem];
    }
    if (typeof obj.note === 'string' && obj.note.trim()) {
      notes.push(obj.note.trim());
    }
    if (Array.isArray(obj.notes)) {
      obj.notes.forEach((n) => {
        if (typeof n === 'string' && n.trim()) notes.push(n.trim());
      });
    }
  }

  if (rawItems.length === 0) {
    throw new Error('AI không tìm thấy bảng đáp án hợp lệ nào trong tài liệu đã tải lên.');
  }

  const keys: Record<string, AnswerKey> = {};
  const codes: string[] = [];
  let totalFilledCells = 0;

  rawItems.forEach((item, idx) => {
    const fallbackCode = config.examCodes[idx] || config.examCodes[0] || String(1101 + idx);
    const detectedCode =
      normalizeFourDigitExamCode(item.examCode ?? item.code ?? item.maDe) || fallbackCode;

    const answerKey = keys[detectedCode] || createEmptyAnswerKey(detectedCode, config);
    const c1 = parsePart1Into(item.part1, answerKey, config.part1Count);
    const c2 = parsePart2Into(item.part2, answerKey, config.part2Count);
    const c3 = parsePart3Into(item.part3, answerKey, config.part3Count);
    const count = c1 + c2 + c3;

    if (count > 0 || !keys[detectedCode]) {
      keys[detectedCode] = answerKey;
      if (!codes.includes(detectedCode)) {
        codes.push(detectedCode);
      }
      totalFilledCells += count;
    }
  });

  if (totalFilledCells === 0) {
    throw new Error(
      'AI đã đọc tài liệu nhưng không trích xuất được ô đáp án nào khớp cấu trúc Phần I/II/III.'
    );
  }

  return { keys, codes, totalFilledCells, notes };
}

export interface HandwrittenAiSuggestion {
  studentName: string | null;
  essayScore: number | null;
  handwrittenTotalScore: number | null;
  confidenceNote: string;
}

function parseBoundedScore(raw: unknown, maxScore: number): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = typeof raw === 'number' ? raw : parseVnNumber(String(raw));
  if (num === null || !Number.isFinite(num)) return null;
  if (num < 0 || num > maxScore + 0.001) return null;
  return Math.round(Math.min(maxScore, Math.max(0, num)) * 100) / 100;
}

export function parseHandwrittenSuggestionJson(
  rawText: string,
  config: ExamConfig,
  maxGrandScore: number
): HandwrittenAiSuggestion {
  const jsonStr = extractJsonPayload(rawText);
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonStr);
  } catch {
    throw new Error('Không thể đọc kết quả JSON gợi ý chữ viết tay từ AI.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Kết quả gợi ý chữ viết tay từ AI không hợp lệ.');
  }

  const obj = parsed as Record<string, unknown>;
  const rawName = typeof obj.studentName === 'string' ? obj.studentName.trim() : '';
  const studentName =
    rawName && !/^(null|none|không rõ|trống|n\/a|-)$/i.test(rawName) ? rawName : null;

  const essayMax = config.hasEssay ? Math.max(0, config.essayMaxScore) : 10;
  const essayScore = config.hasEssay
    ? parseBoundedScore(obj.essayScore, essayMax)
    : null;

  const handwrittenTotalScore = parseBoundedScore(
    obj.handwrittenTotalScore,
    Math.max(10, maxGrandScore)
  );

  const confidenceNote =
    typeof obj.confidenceNote === 'string' && obj.confidenceNote.trim()
      ? obj.confidenceNote.trim()
      : 'Gợi ý đọc từ ảnh cắt nhỏ — giáo viên cần đối chiếu lại ảnh gốc trước khi áp dụng.';

  return {
    studentName,
    essayScore,
    handwrittenTotalScore,
    confidenceNote,
  };
}

export function formatGeminiErrorMessage(err: unknown, apiKey: string): string {
  const rawMsg =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : 'Lỗi không xác định khi gọi Gemini API.';
  const lower = rawMsg.toLowerCase();
  const isAqKey = apiKey.trim().startsWith('AQ.');

  if (
    lower.includes('api_key_invalid') ||
    lower.includes('invalid api key') ||
    lower.includes('401') ||
    lower.includes('403') ||
    lower.includes('permission_denied') ||
    lower.includes('unauthenticated')
  ) {
    if (isAqKey) {
      return 'Khóa xác thực (bắt đầu bằng AQ.) chưa được chấp nhận hoặc chưa kích hoạt xong. Lưu ý: khóa mới tạo từ Google AI Studio có thể cần chờ khoảng 1 phút rồi bấm thử lại.';
    }
    return 'API Key không hợp lệ hoặc chưa được cấp quyền. Vui lòng kiểm tra lại khóa trong Google AI Studio (nếu mới tạo khóa AQ., hãy chờ khoảng 1 phút rồi thử lại).';
  }

  if (lower.includes('404') || lower.includes('not_found') || lower.includes('not found')) {
    return 'Không tìm thấy tên model đã chọn. Hãy chuyển sang "gemini-3.8-flash", "gemini-3.5-flash-lite" hoặc kiểm tra lại tên model tự nhập.';
  }

  if (lower.includes('429') || lower.includes('resource_exhausted') || lower.includes('quota')) {
    return 'Khóa API đang chạm hạn mức (429 / hết quota tạm thời). Hãy chờ một lát, chuyển sang model nhẹ "gemini-3.5-flash-lite" hoặc kiểm tra hạn mức tại Google AI Studio.';
  }

  if (
    lower.includes('failed to fetch') ||
    lower.includes('network') ||
    lower.includes('cors')
  ) {
    return 'Không kết nối được tới Gemini API (lỗi mạng hoặc bị tường lửa chặn). Mọi tính năng chấm OMR cục bộ vẫn hoạt động bình thường.';
  }

  return `Không thể gọi Gemini API: ${rawMsg}`;
}
