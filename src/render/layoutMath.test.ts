import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import {
  DEFAULT_EXAM_CONFIG,
  createEmptyPart2Answer,
  type AnswerKey,
  type ExamConfig,
  type StudentSheet,
} from '../types';
import { scoreStudentSheet } from '../scoring';
import {
  CROP_RECT_SCORE_BOX,
  RENDER_25X_WIDTH,
  alignPart3StringToColumns,
  computeSummaryBoxLayout,
  detectSheetAnomalies,
  formatCompactMaxScore,
  formatPart2SubCountsText,
  getDetectedSheetBoundsNorm,
  mapTemplateRectToImageRect,
} from './layoutMath';
import {
  EXCEL_SHEET_NAMES,
  buildGradebookWorkbook,
} from '../export/excelExporter';

function makeSampleKey(code: string): AnswerKey {
  return {
    examCode: code,
    part1: {
      1: 'A', 2: 'B', 3: 'C', 4: 'D',
      5: 'A', 6: 'B', 7: 'C', 8: 'D',
      9: 'A', 10: 'B', 11: 'C', 12: 'D',
    },
    part2: {
      1: { a: 'Đ', b: 'S', c: 'Đ', d: 'S' },
      2: { a: 'S', b: 'Đ', c: 'S', d: 'Đ' },
      3: { a: 'Đ', b: 'Đ', c: 'S', d: 'S' },
      4: { a: 'S', b: 'S', c: 'Đ', d: 'Đ' },
    },
    part3: {
      1: '2,5',
      2: '-1,5',
      3: '12',
      4: '0,75',
    },
  };
}

function makeSheet(overrides: Partial<StudentSheet>): StudentSheet {
  return {
    id: 's1',
    orderIndex: 0,
    sourceFileName: 'test.pdf',
    pageNumber: 1,
    imageDataUrl: '',
    rotation: 0,
    status: 'graded',
    detectedExamCode: '1101',
    detectedSbd: '01200001',
    studentName: 'Nguyễn Văn A',
    answers: {
      part1: {
        1: 'A', 2: 'B', 3: 'C', 4: 'D',
        5: 'A', 6: 'B', 7: 'C', 8: 'D',
        9: 'A', 10: 'B', 11: 'C', 12: 'D',
      },
      part2: {
        1: { a: 'Đ', b: 'S', c: 'Đ', d: 'S' },
        2: { a: 'S', b: 'Đ', c: 'S', d: 'Đ' },
        3: { a: 'Đ', b: 'Đ', c: 'S', d: 'S' },
        4: { a: 'S', b: 'S', c: 'Đ', d: 'Đ' },
      },
      part3: { 1: '2,5', 2: '-1,5', 3: '12', 4: '0,75' },
    },
    essayScore: null,
    originalOmrMcScore: 9,
    warnings: [],
    omrConfidence: 0.96,
    isVerified: false,
    isManuallyEdited: false,
    notes: '',
    ...overrides,
  };
}

test('computeSummaryBoxLayout places cluster inside right empty zone when P.I <= 20 and P.II <= 4', () => {
  const cfg: ExamConfig = { ...DEFAULT_EXAM_CONFIG, part1Count: 12, part2Count: 4, part3Count: 4 };
  const drawnRect = { x: 0, y: 0, w: RENDER_25X_WIDTH, h: 1674 };
  const layout = computeSummaryBoxLayout(cfg, drawnRect, 1674);

  assert.equal(layout.placement, 'right_empty_zone');
  assert.equal(layout.extraBottomPx, 0);
  assert.ok(layout.rect.w >= 400 && layout.rect.w <= 470);
  assert.ok(layout.rect.h >= 425 && layout.rect.h <= 500);
  assert.ok(layout.rect.x >= drawnRect.w * 0.514 - 1);
  assert.ok(layout.rect.x + layout.rect.w <= drawnRect.w * 0.962 + 1);
  assert.ok(layout.rect.y >= drawnRect.h * 0.342 - 1);
  assert.ok(layout.rect.y + layout.rect.h <= drawnRect.h * 0.668 + 1);
});

test('computeSummaryBoxLayout uses fallback placement when P.I > 20 or P.II > 4', () => {
  const drawnRect = { x: 0, y: 0, w: RENDER_25X_WIDTH, h: 1674 };

  const cfgP3Small: ExamConfig = { ...DEFAULT_EXAM_CONFIG, part1Count: 30, part2Count: 4, part3Count: 2 };
  const layoutRightP3 = computeSummaryBoxLayout(cfgP3Small, drawnRect, 1674);
  assert.equal(layoutRightP3.placement, 'part3_right_fallback');

  const cfgFull: ExamConfig = { ...DEFAULT_EXAM_CONFIG, part1Count: 40, part2Count: 8, part3Count: 6 };
  const layoutBottom = computeSummaryBoxLayout(cfgFull, drawnRect, 1674);
  assert.equal(layoutBottom.placement, 'bottom_margin_fallback');
  assert.ok(layoutBottom.extraBottomPx > 0);
  assert.ok(layoutBottom.rect.y >= drawnRect.h);
});

test('alignPart3StringToColumns and formatPart2SubCountsText format CV 1239 values cleanly', () => {
  assert.deepEqual(alignPart3StringToColumns('-1,5'), ['-', '1', ',', '5']);
  assert.deepEqual(alignPart3StringToColumns('2.75'), ['2', ',', '7', '5']);
  assert.deepEqual(alignPart3StringToColumns('12'), ['1', '2', null, null]);
  assert.equal(formatCompactMaxScore(7), '7');
  assert.equal(formatCompactMaxScore(7.5), '7,5');
  assert.equal(formatCompactMaxScore(9.25), '9,25');
  assert.equal(
    formatPart2SubCountsText([
      { questionNumber: 1, correctSubCount: 4, score: 1, subResults: { a: true, b: true, c: true, d: true } },
      { questionNumber: 2, correctSubCount: 2, score: 0.25, subResults: { a: true, b: true, c: false, d: false } },
    ]),
    '4ý+2ý'
  );
});

test('detectSheetAnomalies flags duplicates, clipped edges, invalid codes, TL > 0, and handwritten mismatch >= 0.25', () => {
  const cfg: ExamConfig = { ...DEFAULT_EXAM_CONFIG, hasEssay: true, essayMaxScore: 1 };
  const keys = { '1101': makeSampleKey('1101') };

  const s1 = makeSheet({
    id: 's1',
    detectedSbd: '01200001',
    essayScore: 0.75,
    handwrittenTotalScore: 9.25, // actual = 9.00 + 0.75 = 9.75 -> delta +0.50 >= 0.25!
  });
  const s2 = makeSheet({
    id: 's2',
    orderIndex: 1,
    pageNumber: 2,
    detectedSbd: '01200001', // duplicate SBD with s1!
    studentName: 'Trần Thị B',
    warnings: [{ code: 'CLIPPED', message: 'Cắt mép', section: 'meta' }],
  });
  const s3 = makeSheet({
    id: 's3',
    orderIndex: 2,
    pageNumber: 3,
    detectedSbd: '01200003',
    studentName: 'Lê Văn C',
    detectedExamCode: '9999', // invalid code!
    answers: { part1: {}, part2: { 1: createEmptyPart2Answer() }, part3: {} },
  });

  const score1 = scoreStudentSheet(s1, cfg, keys);
  assert.equal(score1.handwrittenMismatch, true);
  assert.equal(score1.handwrittenDelta, 0.5);

  const report = detectSheetAnomalies([s1, s2, s3], cfg, keys);
  assert.deepEqual(report.duplicateSheetIds.sort(), ['s1', 's2']);
  assert.deepEqual(report.clippedSheetIds, ['s2']);
  assert.deepEqual(report.invalidExamCodeSheetIds, ['s3']);
  assert.deepEqual(report.essayPositiveSheetIds, ['s1']);
  assert.deepEqual(report.handwrittenMismatchSheetIds, ['s1']);
  assert.ok(report.sheetAnomalyNotes['s1'].some((n) => n.includes('Trùng SBD')));
  assert.ok(report.sheetAnomalyNotes['s1'].some((n) => n.includes('Lệch điểm viết tay')));
});

test('buildGradebookWorkbook produces exact 3 sheets (Bảng điểm, Thống kê câu, Cấu hình & Đáp án)', () => {
  const cfg: ExamConfig = { ...DEFAULT_EXAM_CONFIG, hasEssay: true, essayMaxScore: 1 };
  const keys = { '1101': makeSampleKey('1101') };
  const s1 = makeSheet({ id: 's1', essayScore: 0.75 });
  const wb = buildGradebookWorkbook([s1], cfg, keys);

  assert.deepEqual(wb.SheetNames, [
    EXCEL_SHEET_NAMES.GRADEBOOK,
    EXCEL_SHEET_NAMES.QUESTION_STATS,
    EXCEL_SHEET_NAMES.CONFIG_AND_KEYS,
  ]);

  const gradeSheet = wb.Sheets[EXCEL_SHEET_NAMES.GRADEBOOK];
  const gradeRows = XLSX.utils.sheet_to_json<Array<string | number>>(gradeSheet, { header: 1 });
  assert.equal(gradeRows[0][0], 'STT/Trang');
  assert.ok(gradeRows[0].includes('Tổng TN'));
  assert.ok(gradeRows[0].includes('Điểm TL'));
  assert.ok(gradeRows[0].includes('Tổng bài'));
  assert.ok(gradeRows[0].includes('Ghi chú bất thường'));
  assert.equal(gradeRows.length, 2);
});

test('mapTemplateRectToImageRect accurately transforms template rects inside letterboxed 461:1000 camera captures', () => {
  // Simulate a paper occupying x in [0.04, 0.96] (w=0.92), y in [0.16, 0.84] (h=0.68) of a tall camera frame
  const originX = 0.04;
  const originY = 0.16;
  const scaleX = 0.92;
  const scaleY = 0.68;

  const mockDiagnostics = {
    engineName: 'opencv-js-3tier' as const,
    processedAt: new Date().toISOString(),
    durationMs: 100,
    reprojectionErrorPx: 0.1,
    maxMarkerErrorPx: 0.15,
    globalMarkersFound: 8,
    globalMarkersTotal: 8,
    usedFallbackRegistration: false,
    usedTsAffineRansac: true,
    regionalErrorsPx: { meta: 0.1, part1: 0.1, part2: 0.1, part3: 0.1 },
    clippedEdge: false,
    markers: [
      { id: 'L_TL', group: 'large' as const, found: true, expectedNormX: 0.03222, expectedNormY: 0.0272, detectedNormX: originX + 0.03222 * scaleX, detectedNormY: originY + 0.0272 * scaleY, errorPx1x: 0.1 },
      { id: 'L_TR', group: 'large' as const, found: true, expectedNormX: 0.96392, expectedNormY: 0.0272, detectedNormX: originX + 0.96392 * scaleX, detectedNormY: originY + 0.0272 * scaleY, errorPx1x: 0.1 },
      { id: 'L_BL', group: 'large' as const, found: true, expectedNormX: 0.03222, expectedNormY: 0.97457, detectedNormX: originX + 0.03222 * scaleX, detectedNormY: originY + 0.97457 * scaleY, errorPx1x: 0.1 },
      { id: 'L_BR', group: 'large' as const, found: true, expectedNormX: 0.96392, expectedNormY: 0.97457, detectedNormX: originX + 0.96392 * scaleX, detectedNormY: originY + 0.97457 * scaleY, errorPx1x: 0.1 },
    ],
    bubbles: [],
  };

  const bounds = getDetectedSheetBoundsNorm(mockDiagnostics);
  assert.ok(Math.abs(bounds.x - originX) < 1e-4);
  assert.ok(Math.abs(bounds.y - originY) < 1e-4);
  assert.ok(Math.abs(bounds.w - scaleX) < 1e-4);
  assert.ok(Math.abs(bounds.h - scaleY) < 1e-4);

  const mapped = mapTemplateRectToImageRect(CROP_RECT_SCORE_BOX, mockDiagnostics);
  assert.ok(Math.abs(mapped.x - (originX + CROP_RECT_SCORE_BOX.x * scaleX)) < 1e-4);
  assert.ok(Math.abs(mapped.y - (originY + CROP_RECT_SCORE_BOX.y * scaleY)) < 1e-4);
  assert.ok(Math.abs(mapped.w - CROP_RECT_SCORE_BOX.w * scaleX) < 1e-4);
  assert.ok(Math.abs(mapped.h - CROP_RECT_SCORE_BOX.h * scaleY) < 1e-4);
});
