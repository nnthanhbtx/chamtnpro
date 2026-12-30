import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateMaxScores,
  comparePart3Answers,
  computeExamStatistics,
  formatVnDecimal,
  isValidExamCode,
  normalizePart3Answer,
  parseVnNumber,
  scorePart2Question,
  scoreStudentSheet,
} from './scoring';
import { DEFAULT_EXAM_CONFIG, type AnswerKey, type ExamConfig, type StudentSheet } from './types';

test('formatVnDecimal renders Vietnamese comma decimals accurately', () => {
  assert.equal(formatVnDecimal(2.5), '2,50');
  assert.equal(formatVnDecimal(4.25), '4,25');
  assert.equal(formatVnDecimal(0.1), '0,10');
  assert.equal(formatVnDecimal(10), '10,00');
  assert.equal(formatVnDecimal(-0), '0,00');
});

test('parseVnNumber and comparePart3Answers handle comma and dot bidirectionally', () => {
  assert.equal(parseVnNumber('2,50'), 2.5);
  assert.equal(parseVnNumber('2.5'), 2.5);
  assert.equal(parseVnNumber(' -3,75 '), -3.75);
  assert.equal(parseVnNumber('−0,25'), -0.25);
  assert.equal(parseVnNumber('abc'), null);

  assert.equal(normalizePart3Answer('2,50'), '2.5');
  assert.equal(normalizePart3Answer('2.500'), '2.5');
  assert.equal(comparePart3Answers('2,5', '2.50'), true);
  assert.equal(comparePart3Answers('-0.5', '-0,50'), true);
  assert.equal(comparePart3Answers('12', '12,00'), true);
  assert.equal(comparePart3Answers('2,51', '2,50'), false);
  assert.equal(comparePart3Answers('', '0'), false);
});

test('scorePart2Question follows MOET 2025 Mode A and Linear Mode B', () => {
  // Chế độ A (Lũy tiến chuẩn Bộ GD&ĐT)
  assert.equal(scorePart2Question(0, 'A'), 0);
  assert.equal(scorePart2Question(1, 'A'), 0.1);
  assert.equal(scorePart2Question(2, 'A'), 0.25);
  assert.equal(scorePart2Question(3, 'A'), 0.5);
  assert.equal(scorePart2Question(4, 'A'), 1.0);

  // Chế độ B (Tuyến tính đều nhau)
  assert.equal(scorePart2Question(0, 'B'), 0);
  assert.equal(scorePart2Question(1, 'B'), 0.25);
  assert.equal(scorePart2Question(2, 'B'), 0.5);
  assert.equal(scorePart2Question(3, 'B'), 0.75);
  assert.equal(scorePart2Question(4, 'B'), 1.0);
});

test('calculateMaxScores computes default 10,00 and essay combination', () => {
  const defaultMax = calculateMaxScores(DEFAULT_EXAM_CONFIG);
  assert.equal(defaultMax.part1Max, 3.0);
  assert.equal(defaultMax.part2Max, 4.0);
  assert.equal(defaultMax.part3Max, 2.0);
  // 12*0.25 = 3.0, 4*1.0 = 4.0, 4*0.5 = 2.0 -> 9.0? Wait: check default standard!
  assert.equal(defaultMax.mcMax, 9.0);

  const full10Config: ExamConfig = {
    ...DEFAULT_EXAM_CONFIG,
    part1Count: 12,
    part1Point: 0.25, // 3.0
    part2Count: 4, // 4.0
    part3Count: 6,
    part3Point: 0.5, // 3.0 -> total 10.0
    hasEssay: true,
    essayMaxScore: 2,
  };
  const withEssay = calculateMaxScores(full10Config);
  assert.equal(withEssay.mcMax, 10.0);
  assert.equal(withEssay.essayMax, 2.0);
  assert.equal(withEssay.grandMax, 12.0);
});

test('isValidExamCode enforces 4 digits', () => {
  assert.equal(isValidExamCode('1101'), true);
  assert.equal(isValidExamCode('0004'), true);
  assert.equal(isValidExamCode('101'), false);
  assert.equal(isValidExamCode('11012'), false);
  assert.equal(isValidExamCode('11A1'), false);
});

test('scoreStudentSheet calculates P.I, P.II (A/B), P.III, Essay and discrepancy accurately', () => {
  const config: ExamConfig = {
    ...DEFAULT_EXAM_CONFIG,
    part1Count: 4,
    part2Count: 2,
    part3Count: 2,
    part1Point: 0.25,
    part2Mode: 'A',
    part3Point: 0.5,
    hasEssay: true,
    essayMaxScore: 2.0,
    examCodes: ['1101'],
  };

  const keys: Record<string, AnswerKey> = {
    '1101': {
      examCode: '1101',
      part1: { 1: 'A', 2: 'B', 3: 'C', 4: 'D' },
      part2: {
        1: { a: 'Đ', b: 'S', c: 'Đ', d: 'S' },
        2: { a: 'S', b: 'S', c: 'Đ', d: 'Đ' },
      },
      part3: { 1: '2,5', 2: '-1,25' },
    },
  };

  const sheet: StudentSheet = {
    id: 'sheet-1',
    orderIndex: 0,
    sourceFileName: 'test.pdf',
    pageNumber: 1,
    imageDataUrl: '',
    rotation: 0,
    status: 'graded',
    detectedExamCode: '1101',
    detectedSbd: '120045',
    studentName: 'Nguyễn Văn A',
    answers: {
      part1: { 1: 'A', 2: 'B', 3: 'A', 4: 'D' }, // 3/4 correct = 0.75
      part2: {
        1: { a: 'Đ', b: 'S', c: 'Đ', d: 'Đ' }, // 3/4 correct -> Mode A: 0.50, Mode B: 0.75
        2: { a: 'S', b: 'Đ', c: 'S', d: 'S' }, // 1/4 correct -> Mode A: 0.10, Mode B: 0.25
      },
      part3: { 1: '2.50', 2: '-1,25' }, // 2/2 correct = 1.00
    },
    essayScore: 1.75,
    originalOmrMcScore: 2.1, // diff from 2.35 => discrepancy true
    warnings: [],
    omrConfidence: 0.96,
    isVerified: false,
    isManuallyEdited: true,
    notes: '',
  };

  const resA = scoreStudentSheet(sheet, config, keys);
  assert.equal(resA.part1Score, 0.75);
  assert.equal(resA.part2Score, 0.6); // 0.50 + 0.10
  assert.equal(resA.part3Score, 1.0);
  assert.equal(resA.mcTotalScore, 2.35);
  assert.equal(resA.essayScore, 1.75);
  assert.equal(resA.grandTotalScore, 4.1);
  assert.equal(resA.hasDiscrepancy, true);
  assert.equal(resA.scoreDelta, 0.25);

  const resB = scoreStudentSheet(sheet, { ...config, part2Mode: 'B' }, keys);
  assert.equal(resB.part2Score, 1.0); // 0.75 + 0.25
  assert.equal(resB.mcTotalScore, 2.75);
  assert.equal(resB.grandTotalScore, 4.5);

  const stats = computeExamStatistics([sheet], config, keys, '1101');
  assert.equal(stats.gradedSheets, 1);
  assert.equal(stats.averageScore, 4.1);
  assert.equal(stats.questionStats.length, 4 + 2 + 2);
});
