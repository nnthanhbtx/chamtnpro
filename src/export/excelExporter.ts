import * as XLSX from 'xlsx';
import {
  calculateMaxScores,
  computeExamStatistics,
  formatVnDecimal,
  scoreStudentSheet,
} from '../scoring';
import { detectSheetAnomalies } from '../render/layoutMath';
import type { AnswerKey, ExamConfig, StudentSheet } from '../types';

export const EXCEL_SHEET_NAMES = {
  GRADEBOOK: 'Bảng điểm',
  QUESTION_STATS: 'Thống kê câu',
  CONFIG_AND_KEYS: 'Cấu hình & Đáp án',
} as const;

/**
 * Xây dựng Workbook Excel (.xlsx) chuẩn CHẤM TN TOÁN PRO gồm đúng 3 trang tính:
 * 1. "Bảng điểm": STT/Trang, Họ tên, Lớp, SBD, Mã đề, chi tiết từng câu, điểm P.I/P.II/P.III, Tổng TN, Điểm TL, Tổng bài, Ghi chú bất thường
 * 2. "Thống kê câu": Tỷ lệ đúng và điểm trung bình từng câu hỏi
 * 3. "Cấu hình & Đáp án": Thông số cấu hình kỳ thi + bảng đáp án toàn bộ mã đề
 */
export function buildGradebookWorkbook(
  sheets: StudentSheet[],
  config: ExamConfig,
  answerKeys: Record<string, AnswerKey>
): XLSX.WorkBook {
  const ordered = sheets
    .filter((s) => s.status === 'graded')
    .slice()
    .sort((a, b) => a.orderIndex - b.orderIndex);

  const anomalies = detectSheetAnomalies(ordered, config, answerKeys);
  const maxScores = calculateMaxScores(config);
  const wb = XLSX.utils.book_new();

  // --- SHEET 1: Bảng điểm ---
  const p1Headers = Array.from({ length: config.part1Count }, (_, i) => `P1-C${i + 1}`);
  const p2Headers = Array.from({ length: config.part2Count }, (_, i) => `P2-C${i + 1}`);
  const p3Headers = Array.from({ length: config.part3Count }, (_, i) => `P3-C${i + 1}`);

  const gradeHeader: string[] = [
    'STT/Trang',
    'Họ tên',
    'Lớp',
    'SBD',
    'Mã đề',
    ...p1Headers,
    ...p2Headers,
    ...p3Headers,
    'Điểm P.I',
    'Điểm P.II',
    'Điểm P.III',
    'Tổng TN',
    'Điểm TL',
    'Tổng bài',
    'Ghi chú bất thường',
  ];

  const gradeRows: Array<Array<string | number>> = [gradeHeader];

  ordered.forEach((sheet, idx) => {
    const score = scoreStudentSheet(sheet, config, answerKeys);
    const p1Vals = Array.from(
      { length: config.part1Count },
      (_, i) => sheet.answers.part1[i + 1] || ''
    );
    const p2Vals = Array.from({ length: config.part2Count }, (_, i) => {
      const a = sheet.answers.part2[i + 1];
      return a ? `${a.a || '-'}${a.b || '-'}${a.c || '-'}${a.d || '-'}` : '----';
    });
    const p3Vals = Array.from(
      { length: config.part3Count },
      (_, i) => sheet.answers.part3[i + 1] || ''
    );

    const anomalyList = [...(anomalies.sheetAnomalyNotes[sheet.id] ?? [])];
    if (sheet.notes.trim()) {
      anomalyList.push(sheet.notes.trim());
    }

    gradeRows.push([
      `${idx + 1} (Tr.${sheet.pageNumber})`,
      sheet.studentName || '',
      sheet.studentClass || config.subjectClass || '',
      sheet.detectedSbd || '',
      sheet.detectedExamCode || '',
      ...p1Vals,
      ...p2Vals,
      ...p3Vals,
      formatVnDecimal(score.part1Score),
      formatVnDecimal(score.part2Score),
      formatVnDecimal(score.part3Score),
      formatVnDecimal(score.mcTotalScore),
      formatVnDecimal(score.essayScore),
      formatVnDecimal(score.grandTotalScore),
      anomalyList.join('; '),
    ]);
  });

  const wsGrades = XLSX.utils.aoa_to_sheet(gradeRows);
  wsGrades['!cols'] = [
    { wch: 12 }, // STT/Trang
    { wch: 24 }, // Họ tên
    { wch: 12 }, // Lớp
    { wch: 13 }, // SBD
    { wch: 9 }, // Mã đề
    ...p1Headers.map(() => ({ wch: 7 })),
    ...p2Headers.map(() => ({ wch: 8 })),
    ...p3Headers.map(() => ({ wch: 9 })),
    { wch: 10 }, // Điểm P.I
    { wch: 10 }, // Điểm P.II
    { wch: 10 }, // Điểm P.III
    { wch: 10 }, // Tổng TN
    { wch: 10 }, // Điểm TL
    { wch: 11 }, // Tổng bài
    { wch: 36 }, // Ghi chú bất thường
  ];
  XLSX.utils.book_append_sheet(wb, wsGrades, EXCEL_SHEET_NAMES.GRADEBOOK);

  // --- SHEET 2: Thống kê câu ---
  const stats = computeExamStatistics(ordered, config, answerKeys, 'ALL');
  const statHeader = [
    'Phần',
    'Câu hỏi',
    'Số bài chấm',
    'Số bài đúng tối đa',
    'Tỷ lệ đúng (%)',
    'Điểm TB câu',
    'Điểm tối đa',
  ];
  const statRows: Array<Array<string | number>> = [statHeader];

  for (const q of stats.questionStats) {
    const partLabel =
      q.section === 'part1' ? 'Phần I' : q.section === 'part2' ? 'Phần II' : 'Phần III';
    statRows.push([
      partLabel,
      q.label,
      q.totalAttempted,
      q.correctCount,
      formatVnDecimal(q.accuracyPercent, 1),
      formatVnDecimal(q.avgPointEarned, 2),
      formatVnDecimal(q.maxPoint, 2),
    ]);
  }

  const wsStat = XLSX.utils.aoa_to_sheet(statRows);
  wsStat['!cols'] = [
    { wch: 12 },
    { wch: 16 },
    { wch: 14 },
    { wch: 20 },
    { wch: 16 },
    { wch: 14 },
    { wch: 14 },
  ];
  XLSX.utils.book_append_sheet(wb, wsStat, EXCEL_SHEET_NAMES.QUESTION_STATS);

  // --- SHEET 3: Cấu hình & Đáp án ---
  const codes = config.examCodes.length > 0 ? config.examCodes : Object.keys(answerKeys);
  const configAndKeyRows: Array<Array<string | number>> = [
    ['CẤU HÌNH BÀI THI CHAMTN PRO (CHUẨN BỘ GD&ĐT 2025 — CV 1239)'],
    ['Tên kỳ thi', config.examName || ''],
    ['Môn / Lớp', config.subjectClass || ''],
    ['Ngày thi', config.examDate || ''],
    [
      'Phần I (Trắc nghiệm 4 lựa chọn)',
      `${config.part1Count} câu × ${formatVnDecimal(config.part1Point)}đ = ${formatVnDecimal(maxScores.part1Max)}đ`,
    ],
    [
      'Phần II (Đúng / Sai — 4 ý/câu)',
      `${config.part2Count} câu × 1,00đ = ${formatVnDecimal(maxScores.part2Max)}đ (Chế độ ${config.part2Mode}: ${
        config.part2Mode === 'A'
          ? 'Lũy tiến 0,10 / 0,25 / 0,50 / 1,00'
          : 'Tuyến tính 0,25 / 0,50 / 0,75 / 1,00'
      })`,
    ],
    [
      'Phần III (Trả lời ngắn)',
      `${config.part3Count} câu × ${formatVnDecimal(config.part3Point)}đ = ${formatVnDecimal(maxScores.part3Max)}đ`,
    ],
    [
      'Phần Tự luận (TL)',
      config.hasEssay ? `Có (tối đa ${formatVnDecimal(maxScores.essayMax)}đ)` : 'Không',
    ],
    ['Tổng Trắc nghiệm (TN)', `${formatVnDecimal(maxScores.mcMax)}đ`],
    ['Tổng bài tối đa', `${formatVnDecimal(maxScores.grandMax)}đ`],
    ['Danh sách mã đề hợp lệ', codes.join(', ')],
    [],
    ['BẢNG ĐÁP ÁN CÁC MÃ ĐỀ'],
    ['Phần', 'Câu / Ý', ...codes],
  ];

  for (let q = 1; q <= config.part1Count; q++) {
    configAndKeyRows.push([
      'Phần I',
      `Câu ${q}`,
      ...codes.map((code) => answerKeys[code]?.part1[q] || ''),
    ]);
  }
  const subs: Array<'a' | 'b' | 'c' | 'd'> = ['a', 'b', 'c', 'd'];
  for (let q = 1; q <= config.part2Count; q++) {
    for (const sub of subs) {
      configAndKeyRows.push([
        'Phần II',
        `Câu ${q}${sub}`,
        ...codes.map((code) => answerKeys[code]?.part2[q]?.[sub] || ''),
      ]);
    }
  }
  for (let q = 1; q <= config.part3Count; q++) {
    configAndKeyRows.push([
      'Phần III',
      `Câu ${q}`,
      ...codes.map((code) => answerKeys[code]?.part3[q] || ''),
    ]);
  }

  const wsConfigKeys = XLSX.utils.aoa_to_sheet(configAndKeyRows);
  wsConfigKeys['!cols'] = [
    { wch: 30 },
    { wch: 46 },
    ...codes.map(() => ({ wch: 12 })),
  ];
  XLSX.utils.book_append_sheet(wb, wsConfigKeys, EXCEL_SHEET_NAMES.CONFIG_AND_KEYS);

  return wb;
}

/**
 * Xuất file Excel (.xlsx) gồm 3 trang tính chuẩn CHẤM TN TOÁN PRO
 */
export function exportGradebookXlsx(
  sheets: StudentSheet[],
  config: ExamConfig,
  answerKeys: Record<string, AnswerKey>
): string {
  const wb = buildGradebookWorkbook(sheets, config, answerKeys);
  const safeSlug = (config.examName || 'BangDiem')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9-_]+/g, '_')
    .slice(0, 40);
  const fileName = `BangDiem_${safeSlug || 'CHAMTN'}.xlsx`;
  XLSX.writeFile(wb, fileName);
  return fileName;
}
