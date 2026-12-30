import * as XLSX from 'xlsx';
import {
  computeExamStatistics,
  formatPart3InputDisplay,
  formatVnDecimal,
  isValidExamCode,
  scoreStudentSheet,
} from '../scoring';
import {
  createEmptyAnswerKey,
  type AnswerKey,
  type ExamConfig,
  type Part1Choice,
  type StudentSheet,
  type TrueFalseChoice,
} from '../types';

/**
 * Tải xuống file Excel mẫu nhập đáp án nhiều mã đề (.xlsx)
 * Định dạng bảng chuẩn giáo viên dễ điền: Cột [Phần, Câu/Ý, 1101, 1102, ...]
 */
export function downloadAnswerKeyTemplate(
  config: ExamConfig,
  answerKeys: Record<string, AnswerKey>
): void {
  const codes = config.examCodes.length > 0 ? config.examCodes : ['1101', '1102'];
  const header = ['Phần', 'Câu / Ý', ...codes];
  const rows: Array<Array<string>> = [header];

  // Phần I
  for (let q = 1; q <= config.part1Count; q++) {
    rows.push([
      'P1',
      `Câu ${q}`,
      ...codes.map((code) => answerKeys[code]?.part1[q] || ''),
    ]);
  }

  // Phần II
  const subs: Array<'a' | 'b' | 'c' | 'd'> = ['a', 'b', 'c', 'd'];
  for (let q = 1; q <= config.part2Count; q++) {
    for (const sub of subs) {
      rows.push([
        'P2',
        `Câu ${q}${sub}`,
        ...codes.map((code) => answerKeys[code]?.part2[q]?.[sub] || ''),
      ]);
    }
  }

  // Phần III
  for (let q = 1; q <= config.part3Count; q++) {
    rows.push([
      'P3',
      `Câu ${q}`,
      ...codes.map((code) => answerKeys[code]?.part3[q] || ''),
    ]);
  }

  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = [{ wch: 8 }, { wch: 12 }, ...codes.map(() => ({ wch: 12 }))];

  const guideRows = [
    ['HƯỚNG DẪN NHẬP ĐÁP ÁN CHAMTN PRO (CHUẨN BỘ GD&ĐT 2025)'],
    ['1. Giữ nguyên hai cột đầu "Phần" (P1, P2, P3) và "Câu / Ý".'],
    ['2. Dòng tiêu đề từ cột C trở đi là các Mã đề 4 chữ số (ví dụ: 1101, 1102, 1103, 1104).'],
    ['3. Phần I (P1): nhập A, B, C hoặc D.'],
    ['4. Phần II (P2): nhập Đ (hoặc D) cho Đúng, S cho Sai ở từng ý a, b, c, d.'],
    ['5. Phần III (P3): nhập số nguyên hoặc số thập phân (dùng dấu phẩy "," hoặc chấm "." đều được tự động chuẩn hóa).'],
  ];
  const wsGuide = XLSX.utils.aoa_to_sheet(guideRows);
  wsGuide['!cols'] = [{ wch: 88 }];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'DapAn');
  XLSX.utils.book_append_sheet(wb, wsGuide, 'HuongDan');
  XLSX.writeFile(wb, `Mau_DapAn_CHAMTN_${codes.join('_')}.xlsx`);
}

function normalizePart1Cell(val: unknown): Part1Choice {
  const s = String(val ?? '').trim().toUpperCase();
  if (s === 'A' || s === 'B' || s === 'C' || s === 'D') return s;
  return '';
}

function normalizeTfCell(val: unknown): TrueFalseChoice {
  const s = String(val ?? '').trim().toUpperCase();
  if (s === 'Đ' || s === 'D' || s === 'TRUE' || s === 'T' || s === '1') return 'Đ';
  if (s === 'S' || s === 'FALSE' || s === 'F' || s === '0') return 'S';
  return '';
}

/**
 * Đọc đáp án nhiều mã đề từ file Excel (.xlsx) hoặc CSV (.csv)
 */
export async function importAnswerKeysFromExcel(
  file: File,
  config: ExamConfig,
  existingKeys: Record<string, AnswerKey>
): Promise<{
  answerKeys: Record<string, AnswerKey>;
  importedCodes: string[];
  importedCells: number;
}> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheetName =
    workbook.SheetNames.find((n) => n.toLowerCase().includes('dapan')) ||
    workbook.SheetNames[0];

  if (!firstSheetName) {
    throw new Error('File Excel không có trang tính nào.');
  }

  const sheet = workbook.Sheets[firstSheetName];
  const matrix = XLSX.utils.sheet_to_json<Array<unknown>>(sheet, { header: 1, defval: '' });
  if (matrix.length < 2) {
    throw new Error('File đáp án trống hoặc thiếu dòng dữ liệu.');
  }

  const headerRow = matrix[0].map((c) => String(c ?? '').trim());
  const codeColumns: Array<{ colIndex: number; code: string }> = [];

  for (let c = 2; c < headerRow.length; c++) {
    const rawCode = headerRow[c].replace(/^MD[_\s-]*/i, '').trim();
    if (isValidExamCode(rawCode)) {
      codeColumns.push({ colIndex: c, code: rawCode });
    }
  }

  if (codeColumns.length === 0) {
    throw new Error(
      'Không tìm thấy cột mã đề 4 chữ số hợp lệ ở dòng tiêu đề (ví dụ: 1101, 1102).'
    );
  }

  const nextKeys: Record<string, AnswerKey> = { ...existingKeys };
  for (const { code } of codeColumns) {
    nextKeys[code] = existingKeys[code]
      ? {
          examCode: code,
          part1: { ...existingKeys[code].part1 },
          part2: { ...existingKeys[code].part2 },
          part3: { ...existingKeys[code].part3 },
        }
      : createEmptyAnswerKey(code, config);
  }

  let importedCells = 0;

  for (let r = 1; r < matrix.length; r++) {
    const row = matrix[r];
    const partRaw = String(row[0] ?? '').trim().toUpperCase();
    const itemRaw = String(row[1] ?? '').trim();
    if (!partRaw && !itemRaw) continue;

    if (partRaw === 'P1' || partRaw === 'PHẦN I' || partRaw === 'I') {
      const qMatch = itemRaw.match(/(\d+)/);
      const qNum = qMatch ? Number(qMatch[1]) : 0;
      if (qNum >= 1 && qNum <= config.part1Count) {
        for (const { colIndex, code } of codeColumns) {
          const val = normalizePart1Cell(row[colIndex]);
          if (val) {
            nextKeys[code].part1[qNum] = val;
            importedCells++;
          }
        }
      }
    } else if (partRaw === 'P2' || partRaw === 'PHẦN II' || partRaw === 'II') {
      const qMatch = itemRaw.match(/(\d+)\s*([a-dA-D])/);
      if (qMatch) {
        const qNum = Number(qMatch[1]);
        const sub = qMatch[2].toLowerCase() as 'a' | 'b' | 'c' | 'd';
        if (qNum >= 1 && qNum <= config.part2Count) {
          for (const { colIndex, code } of codeColumns) {
            const val = normalizeTfCell(row[colIndex]);
            if (val) {
              const cur = nextKeys[code].part2[qNum] || { a: '', b: '', c: '', d: '' };
              nextKeys[code].part2[qNum] = { ...cur, [sub]: val };
              importedCells++;
            }
          }
        }
      }
    } else if (partRaw === 'P3' || partRaw === 'PHẦN III' || partRaw === 'III') {
      const qMatch = itemRaw.match(/(\d+)/);
      const qNum = qMatch ? Number(qMatch[1]) : 0;
      if (qNum >= 1 && qNum <= config.part3Count) {
        for (const { colIndex, code } of codeColumns) {
          const val = formatPart3InputDisplay(String(row[colIndex] ?? ''));
          if (val) {
            nextKeys[code].part3[qNum] = val;
            importedCells++;
          }
        }
      }
    }
  }

  return {
    answerKeys: nextKeys,
    importedCodes: codeColumns.map((c) => c.code),
    importedCells,
  };
}

/**
 * Xuất bảng điểm Excel (.xlsx) gồm 3 sheet: BangDiem, ChiTietBaiLam, ThongKeCauHoi
 */
export function exportGradebookExcel(
  sheets: StudentSheet[],
  config: ExamConfig,
  answerKeys: Record<string, AnswerKey>
): void {
  const graded = sheets.filter((s) => s.status === 'graded');
  const wb = XLSX.utils.book_new();

  // Sheet 1: BangDiem
  const gradeHeader = [
    'STT',
    'Số báo danh',
    'Họ và tên',
    'Mã đề',
    `Đúng P.I (/${config.part1Count})`,
    'Điểm P.I',
    'Điểm P.II',
    `Đúng P.III (/${config.part3Count})`,
    'Điểm P.III',
    'Tổng TN',
    ...(config.hasEssay ? [`Điểm TL (/${formatVnDecimal(config.essayMaxScore)})`] : []),
    'Tổng điểm',
    'Trạng thái',
    'Ghi chú / File nguồn',
  ];

  const gradeRows: Array<Array<string | number>> = [gradeHeader];
  graded.forEach((sheet, idx) => {
    const score = scoreStudentSheet(sheet, config, answerKeys);
    const statusLabel = score.hasMissingKey
      ? 'Thiếu mã đề'
      : sheet.warnings.length > 0
        ? 'Cần kiểm tra'
        : sheet.isVerified
          ? 'Đã duyệt'
          : 'Đã chấm';

    gradeRows.push([
      idx + 1,
      sheet.detectedSbd || '',
      sheet.studentName || '',
      sheet.detectedExamCode || '',
      score.part1Correct,
      formatVnDecimal(score.part1Score),
      formatVnDecimal(score.part2Score),
      score.part3Correct,
      formatVnDecimal(score.part3Score),
      formatVnDecimal(score.mcTotalScore),
      ...(config.hasEssay ? [formatVnDecimal(score.essayScore)] : []),
      formatVnDecimal(score.grandTotalScore),
      statusLabel,
      sheet.notes || sheet.sourceFileName,
    ]);
  });

  const wsGrades = XLSX.utils.aoa_to_sheet(gradeRows);
  wsGrades['!cols'] = [
    { wch: 6 },
    { wch: 14 },
    { wch: 24 },
    { wch: 10 },
    { wch: 12 },
    { wch: 10 },
    { wch: 10 },
    { wch: 12 },
    { wch: 10 },
    { wch: 10 },
    ...(config.hasEssay ? [{ wch: 12 }] : []),
    { wch: 12 },
    { wch: 14 },
    { wch: 26 },
  ];
  XLSX.utils.book_append_sheet(wb, wsGrades, 'BangDiem');

  // Sheet 2: ChiTietBaiLam
  const detailHeader = [
    'SBD',
    'Mã đề',
    ...Array.from({ length: config.part1Count }, (_, i) => `P1-C${i + 1}`),
    ...Array.from({ length: config.part2Count }, (_, i) => `P2-C${i + 1}`),
    ...Array.from({ length: config.part3Count }, (_, i) => `P3-C${i + 1}`),
  ];
  const detailRows: Array<Array<string>> = [detailHeader];
  graded.forEach((sheet) => {
    const p1 = Array.from({ length: config.part1Count }, (_, i) => sheet.answers.part1[i + 1] || '');
    const p2 = Array.from({ length: config.part2Count }, (_, i) => {
      const a = sheet.answers.part2[i + 1];
      return a ? `${a.a || '-'}${a.b || '-'}${a.c || '-'}${a.d || '-'}` : '----';
    });
    const p3 = Array.from({ length: config.part3Count }, (_, i) => sheet.answers.part3[i + 1] || '');
    detailRows.push([sheet.detectedSbd || '', sheet.detectedExamCode || '', ...p1, ...p2, ...p3]);
  });
  const wsDetail = XLSX.utils.aoa_to_sheet(detailRows);
  XLSX.utils.book_append_sheet(wb, wsDetail, 'ChiTietBaiLam');

  // Sheet 3: ThongKeCauHoi
  const stats = computeExamStatistics(sheets, config, answerKeys, 'ALL');
  const statRows: Array<Array<string | number>> = [
    ['Câu hỏi', 'Số bài chấm', 'Số bài đúng tối đa', 'Tỷ lệ đúng (%)', 'Điểm TB câu', 'Điểm tối đa'],
    ...stats.questionStats.map((q) => [
      q.label,
      q.totalAttempted,
      q.correctCount,
      formatVnDecimal(q.accuracyPercent, 1),
      formatVnDecimal(q.avgPointEarned, 2),
      formatVnDecimal(q.maxPoint, 2),
    ]),
  ];
  const wsStat = XLSX.utils.aoa_to_sheet(statRows);
  wsStat['!cols'] = [{ wch: 16 }, { wch: 14 }, { wch: 18 }, { wch: 16 }, { wch: 14 }, { wch: 14 }];
  XLSX.utils.book_append_sheet(wb, wsStat, 'ThongKeCauHoi');

  const safeSlug = (config.examName || 'BangDiem')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9-_]+/g, '_')
    .slice(0, 40);
  XLSX.writeFile(wb, `BangDiem_${safeSlug || 'CHAMTN'}.xlsx`);
}
