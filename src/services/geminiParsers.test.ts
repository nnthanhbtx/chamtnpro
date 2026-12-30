import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEFAULT_EXAM_CONFIG, type ExamConfig } from '../types';
import {
  DEFAULT_GEMINI_MODEL,
  FAST_GEMINI_MODEL,
  formatGeminiErrorMessage,
  isDeprecatedGeminiModel,
  parseExtractedAnswerKeysJson,
  parseHandwrittenSuggestionJson,
  sanitizeAiModelName,
} from './geminiParsers';

const SAMPLE_CONFIG: ExamConfig = {
  ...DEFAULT_EXAM_CONFIG,
  part1Count: 4,
  part2Count: 2,
  part3Count: 2,
  hasEssay: true,
  essayMaxScore: 2,
  examCodes: ['1101', '1102'],
};

describe('sanitizeAiModelName', () => {
  it('defaults to gemini-3.8-flash when empty or deprecated (including gemini-2.5-flash)', () => {
    assert.equal(sanitizeAiModelName(''), DEFAULT_GEMINI_MODEL);
    assert.equal(sanitizeAiModelName('   '), DEFAULT_GEMINI_MODEL);
    assert.equal(sanitizeAiModelName('gemini-2.5-flash'), DEFAULT_GEMINI_MODEL);
    assert.equal(sanitizeAiModelName('gemini-2.0-flash'), DEFAULT_GEMINI_MODEL);
    assert.equal(sanitizeAiModelName('gemini-1.5-pro'), DEFAULT_GEMINI_MODEL);
    assert.equal(isDeprecatedGeminiModel('gemini-2.5-flash'), true);
  });

  it('preserves gemini-3.5-flash-lite and custom modern model names', () => {
    assert.equal(sanitizeAiModelName(FAST_GEMINI_MODEL), 'gemini-3.5-flash-lite');
    assert.equal(sanitizeAiModelName('gemini-4-neon'), 'gemini-4-neon');
    assert.equal(sanitizeAiModelName('  gemini-helium  '), 'gemini-helium');
  });
});

describe('parseExtractedAnswerKeysJson', () => {
  it('parses fenced JSON with multiple exam codes and normalizes Part I, II (Đ/S/T/F), III (comma)', () => {
    const raw = `\`\`\`json
{
  "examKeys": [
    {
      "examCode": "1101",
      "part1": [
        { "question": 1, "answer": "a" },
        { "question": 2, "answer": "B" },
        { "question": 3, "answer": "C" },
        { "question": 4, "answer": "d" }
      ],
      "part2": [
        { "question": 1, "a": "D", "b": "S", "c": "True", "d": "False" },
        { "question": 2, "a": "Đúng", "b": "Sai", "c": "Đ", "d": "S" }
      ],
      "part3": [
        { "question": 1, "answer": "2.5" },
        { "question": 2, "answer": "-1,25" }
      ]
    },
    {
      "examCode": "1103",
      "part1": { "1": "D", "2": "C", "3": "B", "4": "A" },
      "part2": { "1": "ĐSSĐ", "2": { "a": "S", "b": "Đ", "c": "S", "d": "Đ" } },
      "part3": { "1": "12", "2": "0.75" }
    }
  ],
  "note": "Trích từ bảng đáp án chuẩn."
}
\`\`\``;

    const result = parseExtractedAnswerKeysJson(raw, SAMPLE_CONFIG);
    assert.deepEqual(result.codes, ['1101', '1103']);
    assert.equal(result.keys['1101'].part1[1], 'A');
    assert.equal(result.keys['1101'].part1[4], 'D');
    assert.deepEqual(result.keys['1101'].part2[1], { a: 'Đ', b: 'S', c: 'Đ', d: 'S' });
    assert.deepEqual(result.keys['1101'].part2[2], { a: 'Đ', b: 'S', c: 'Đ', d: 'S' });
    assert.equal(result.keys['1101'].part3[1], '2,5');
    assert.equal(result.keys['1101'].part3[2], '-1,25');

    assert.deepEqual(result.keys['1103'].part2[1], { a: 'Đ', b: 'S', c: 'S', d: 'Đ' });
    assert.equal(result.keys['1103'].part3[2], '0,75');
    assert.equal(result.totalFilledCells, 28);
    assert.equal(result.notes[0], 'Trích từ bảng đáp án chuẩn.');
  });

  it('throws friendly error when JSON contains no extractable answers', () => {
    assert.throws(
      () => parseExtractedAnswerKeysJson('{"examKeys":[]}', SAMPLE_CONFIG),
      /không tìm thấy bảng đáp án/i
    );
  });
});

describe('parseHandwrittenSuggestionJson', () => {
  it('parses Vietnamese decimal essay score, handwritten total, and student name with bounds check', () => {
    const raw = JSON.stringify({
      studentName: 'Nguyễn Minh Khôi',
      essayScore: '1,75',
      handwrittenTotalScore: '8,5',
      confidenceNote: 'Chữ viết rõ ràng.',
    });
    const res = parseHandwrittenSuggestionJson(raw, SAMPLE_CONFIG, 10);
    assert.equal(res.studentName, 'Nguyễn Minh Khôi');
    assert.equal(res.essayScore, 1.75);
    assert.equal(res.handwrittenTotalScore, 8.5);
    assert.equal(res.confidenceNote, 'Chữ viết rõ ràng.');
  });

  it('ignores out-of-range essay score and placeholder names', () => {
    const raw = JSON.stringify({
      studentName: 'không rõ',
      essayScore: '5,0', // exceeds essayMaxScore=2
      handwrittenTotalScore: null,
    });
    const res = parseHandwrittenSuggestionJson(raw, SAMPLE_CONFIG, 10);
    assert.equal(res.studentName, null);
    assert.equal(res.essayScore, null);
    assert.equal(res.handwrittenTotalScore, null);
  });
});

describe('formatGeminiErrorMessage', () => {
  it('includes 1-minute activation note for AQ. auth keys on 401/403 errors', () => {
    const msg = formatGeminiErrorMessage(new Error('403 PERMISSION_DENIED'), 'AQ.Ab8RN6test');
    assert.match(msg, /AQ\./);
    assert.match(msg, /1 phút/);
  });

  it('suggests checking model on 404 errors', () => {
    const msg = formatGeminiErrorMessage(new Error('404 NOT_FOUND'), 'AIzaSyTest');
    assert.match(msg, /gemini-3\.8-flash/);
  });
});
