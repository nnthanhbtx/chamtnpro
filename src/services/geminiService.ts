import { GoogleGenAI } from '@google/genai';
import mammoth from 'mammoth';
import type { ExamConfig } from '../types';
import {
  formatGeminiErrorMessage,
  parseExtractedAnswerKeysJson,
  parseHandwrittenSuggestionJson,
  sanitizeAiModelName,
  type ExtractedAnswerKeysResult,
  type HandwrittenAiSuggestion,
} from './geminiParsers';

export interface GeminiConnectionTestResult {
  ok: true;
  model: string;
  reply: string;
  latencyMs: number;
}

function createBrowserGeminiClient(apiKey: string): GoogleGenAI {
  const trimmed = apiKey.trim();
  if (!trimmed) {
    throw new Error('Vui lòng nhập Gemini API Key cá nhân trước khi sử dụng tính năng AI.');
  }
  return new GoogleGenAI({ apiKey: trimmed });
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error(`Không thể đọc file "${file.name}".`));
    reader.readAsDataURL(file);
  });
}

function dataUrlToInlineBase64(dataUrl: string): { mimeType: string; data: string } | null {
  if (!dataUrl || !dataUrl.startsWith('data:')) return null;
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) return null;
  return { mimeType: match[1], data: match[2] };
}

/**
 * Kiểm tra kết nối API Key cá nhân (BYOK) bằng 1 yêu cầu văn bản rất ngắn.
 */
export async function testGeminiConnection(
  apiKey: string,
  modelInput: string
): Promise<GeminiConnectionTestResult> {
  const model = sanitizeAiModelName(modelInput);
  const ai = createBrowserGeminiClient(apiKey);
  const startedAt = performance.now();

  try {
    const interaction = await ai.interactions.create({
      model,
      input: 'Trả lời đúng một từ duy nhất: OK',
      store: false,
    });
    const latencyMs = Math.max(1, Math.round(performance.now() - startedAt));
    const reply = (interaction.output_text || '').trim() || 'OK';
    return { ok: true, model, reply, latencyMs };
  } catch (err) {
    throw new Error(formatGeminiErrorMessage(err, apiKey));
  }
}

const ANSWER_KEYS_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    examKeys: {
      type: 'array',
      description: 'Danh sách bảng đáp án cho từng mã đề tìm thấy trong tài liệu.',
      items: {
        type: 'object',
        properties: {
          examCode: {
            type: 'string',
            description: 'Mã đề gồm 4 chữ số (ví dụ: 1101, 1102).',
          },
          part1: {
            type: 'array',
            description: 'Đáp án Phần I (trắc nghiệm 4 lựa chọn A/B/C/D).',
            items: {
              type: 'object',
              properties: {
                question: { type: 'integer' },
                answer: { type: 'string', description: 'Một chữ cái A, B, C hoặc D' },
              },
              required: ['question', 'answer'],
            },
          },
          part2: {
            type: 'array',
            description: 'Đáp án Phần II (Đúng/Sai gồm 4 ý a, b, c, d với giá trị Đ hoặc S).',
            items: {
              type: 'object',
              properties: {
                question: { type: 'integer' },
                a: { type: 'string' },
                b: { type: 'string' },
                c: { type: 'string' },
                d: { type: 'string' },
              },
              required: ['question', 'a', 'b', 'c', 'd'],
            },
          },
          part3: {
            type: 'array',
            description: 'Đáp án Phần III (trả lời ngắn là số, dùng dấu phẩy cho số thập phân).',
            items: {
              type: 'object',
              properties: {
                question: { type: 'integer' },
                answer: { type: 'string' },
              },
              required: ['question', 'answer'],
            },
          },
        },
        required: ['examCode', 'part1', 'part2', 'part3'],
      },
    },
    note: {
      type: 'string',
      description: 'Ghi chú ngắn nếu có câu mờ hoặc cần giáo viên kiểm tra thêm.',
    },
  },
  required: ['examKeys'],
} as const;

/**
 * Tính năng AI 1 — Bóc đáp án tự động từ PDF, ảnh bảng đáp án hoặc Word (.docx).
 */
export async function extractAnswerKeysWithGemini(params: {
  apiKey: string;
  model: string;
  file: File;
  config: ExamConfig;
}): Promise<ExtractedAnswerKeysResult> {
  const { apiKey, file, config } = params;
  const model = sanitizeAiModelName(params.model);
  const ai = createBrowserGeminiClient(apiKey);

  const lowerName = file.name.toLowerCase();
  const isDocx =
    lowerName.endsWith('.docx') ||
    file.type ===
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  const isPdf = lowerName.endsWith('.pdf') || file.type === 'application/pdf';
  const isImage =
    file.type.startsWith('image/') || /\.(jpg|jpeg|png|webp)$/i.test(lowerName);

  if (!isDocx && !isPdf && !isImage) {
    throw new Error(
      'Định dạng file chưa hỗ trợ. Vui lòng chọn file PDF (.pdf), Word (.docx) hoặc ảnh (.jpg, .png, .webp).'
    );
  }

  const promptText = [
    'Hãy trích xuất chính xác toàn bộ bảng đáp án môn Toán THPT chuẩn Bộ GD&ĐT 2025 từ tài liệu đính kèm.',
    `Cấu hình kỳ thi hiện tại: Phần I có ${config.part1Count} câu (A/B/C/D), Phần II có ${config.part2Count} câu (mỗi câu 4 ý a,b,c,d ghi Đ hoặc S), Phần III có ${config.part3Count} câu (trả lời ngắn dạng số).`,
    `Các mã đề hiện có trong cấu hình: ${config.examCodes.join(', ')}. Nếu tài liệu chứa nhiều mã đề 4 số, hãy trích xuất tất cả mã đề đó.`,
    'Quy tắc bắt buộc:',
    '- Phần I: chỉ trả về A, B, C hoặc D.',
    '- Phần II: chỉ trả về "Đ" (Đúng) hoặc "S" (Sai) cho từng ý a, b, c, d.',
    '- Phần III: giữ nguyên giá trị số (dùng dấu phẩy cho số thập phân, ví dụ 2,5 hoặc -1,25).',
    '- Không bịa đáp án cho câu không có trong tài liệu; nếu câu nào không thấy thì bỏ qua.',
  ].join('\n');

  const systemInstruction =
    'Bạn là trợ lý trích xuất dữ liệu bảng đáp án trắc nghiệm Toán THPT chuẩn Bộ GD&ĐT 2025. Luôn trả về đúng JSON theo schema yêu cầu, chính xác từng mã đề và từng câu hỏi.';

  try {
    let input:
      | string
      | Array<
          | { type: 'text'; text: string }
          | { type: 'image'; mime_type: string; data: string }
          | { type: 'document'; mime_type: string; data: string }
        >;

    if (isDocx) {
      const arrayBuffer = await file.arrayBuffer();
      const [htmlRes, rawRes] = await Promise.all([
        mammoth.convertToHtml({ arrayBuffer }),
        mammoth.extractRawText({ arrayBuffer }),
      ]);
      const extractedContent = (htmlRes.value || rawRes.value || '').trim();
      if (!extractedContent) {
        throw new Error('Không đọc được văn bản hoặc bảng từ file Word (.docx) này.');
      }
      input = `${promptText}\n\n--- NỘI DUNG TRÍCH TỪ FILE WORD (${file.name}) ---\n${extractedContent.slice(0, 60000)}`;
    } else if (isPdf) {
      const base64 = await fileToBase64(file);
      input = [
        { type: 'document', mime_type: 'application/pdf', data: base64 },
        { type: 'text', text: promptText },
      ];
    } else {
      const base64 = await fileToBase64(file);
      const mimeType = file.type || (lowerName.endsWith('.png') ? 'image/png' : 'image/jpeg');
      input = [
        { type: 'image', mime_type: mimeType, data: base64 },
        { type: 'text', text: promptText },
      ];
    }

    const interaction = await ai.interactions.create({
      model,
      input,
      system_instruction: systemInstruction,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: ANSWER_KEYS_RESPONSE_SCHEMA,
      },
      store: false,
    });

    const outputText = interaction.output_text || '';
    return parseExtractedAnswerKeysJson(outputText, config);
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.includes('Không đọc được') ||
        err.message.includes('Không thể phân tích JSON') ||
        err.message.includes('không tìm thấy bảng đáp án') ||
        err.message.includes('không trích xuất được'))
    ) {
      throw err;
    }
    throw new Error(formatGeminiErrorMessage(err, apiKey));
  }
}

const HANDWRITTEN_CROP_SCHEMA = {
  type: 'object',
  properties: {
    studentName: {
      type: 'string',
      description: 'Họ và tên thí sinh viết tay (hoặc chuỗi rỗng nếu không đọc được / bỏ trống).',
    },
    essayScore: {
      type: 'string',
      description:
        'Điểm Tự luận viết tay nếu có ghi rõ (ví dụ "1,50" hoặc chuỗi rỗng nếu không thấy).',
    },
    handwrittenTotalScore: {
      type: 'string',
      description:
        'Điểm tổng viết tay trong ô Điểm nếu có (ví dụ "8,75" hoặc chuỗi rỗng nếu trống).',
    },
    confidenceNote: {
      type: 'string',
      description: 'Ghi chú ngắn về độ rõ của chữ viết tay.',
    },
  },
  required: ['studentName', 'essayScore', 'handwrittenTotalScore', 'confidenceNote'],
} as const;

/**
 * Tính năng AI 2 — Đọc gợi ý điểm TL viết tay / Họ tên ở Bước 4.
 * Chỉ gửi 2 vùng ảnh cắt nhỏ (Ô Điểm và vùng Họ tên) để tiết kiệm token tối đa.
 */
export async function readHandwrittenCropsWithGemini(params: {
  apiKey: string;
  model: string;
  scoreCropDataUrl: string;
  nameCropDataUrl: string;
  config: ExamConfig;
  maxGrandScore: number;
}): Promise<HandwrittenAiSuggestion> {
  const { apiKey, scoreCropDataUrl, nameCropDataUrl, config, maxGrandScore } = params;
  const model = sanitizeAiModelName(params.model);
  const ai = createBrowserGeminiClient(apiKey);

  const scoreImg = dataUrlToInlineBase64(scoreCropDataUrl);
  const nameImg = dataUrlToInlineBase64(nameCropDataUrl);

  if (!scoreImg && !nameImg) {
    throw new Error('Chưa sẵn sàng ảnh cắt Ô Điểm / Họ tên để gửi phân tích.');
  }

  const contentBlocks: Array<
    | { type: 'text'; text: string }
    | { type: 'image'; mime_type: string; data: string }
  > = [];

  if (scoreImg) {
    contentBlocks.push({
      type: 'image',
      mime_type: scoreImg.mimeType,
      data: scoreImg.data,
    });
  }
  if (nameImg) {
    contentBlocks.push({
      type: 'image',
      mime_type: nameImg.mimeType,
      data: nameImg.data,
    });
  }

  contentBlocks.push({
    type: 'text',
    text: [
      'Ảnh cắt 1 là vùng "Ô Điểm" trên phiếu trả lời trắc nghiệm; Ảnh cắt 2 là vùng "Họ và tên thí sinh".',
      config.hasEssay
        ? `Bài thi có phần Tự luận (tối đa ${config.essayMaxScore} điểm), tổng điểm tối đa ${maxGrandScore}.`
        : `Bài thi chỉ có trắc nghiệm (tổng điểm tối đa ${maxGrandScore}).`,
      'Hãy đọc chữ/số viết tay nếu có (không đoán bừa nếu vùng đang để trống):',
      '- studentName: họ tên tiếng Việt đầy đủ có dấu nếu đọc được, ngược lại trả về chuỗi rỗng "".',
      '- essayScore: nếu trong ô Điểm có ghi riêng điểm TL (ví dụ "TL: 1,5") thì trả về số đó; nếu không thấy trả về "".',
      '- handwrittenTotalScore: nếu trong ô Điểm có điểm tổng viết tay (ví dụ "8,5" hoặc "9,25") thì trả về số đó; nếu trống trả về "".',
      '- confidenceNote: 1 câu ngắn mô tả độ rõ của chữ viết tay.',
    ].join('\n'),
  });

  try {
    const interaction = await ai.interactions.create({
      model,
      input: contentBlocks,
      system_instruction:
        'Bạn là trợ lý OCR hỗ trợ giáo viên đọc chữ viết tay tiếng Việt và chữ số điểm trên ảnh cắt nhỏ của phiếu thi. Nếu vùng trống hoặc quá mờ, tuyệt đối không bịa dữ liệu mà trả về chuỗi rỗng.',
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: HANDWRITTEN_CROP_SCHEMA,
      },
      store: false,
    });

    const outputText = interaction.output_text || '';
    return parseHandwrittenSuggestionJson(outputText, config, maxGrandScore);
  } catch (err) {
    if (err instanceof Error && err.message.includes('Không thể đọc kết quả JSON')) {
      throw err;
    }
    throw new Error(formatGeminiErrorMessage(err, apiKey));
  }
}
