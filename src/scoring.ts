import type {
  AnswerKey,
  ExamConfig,
  ExamStatistics,
  Part2Mode,
  Part2QuestionBreakdown,
  QuestionAccuracyStat,
  ScoreDistributionBucket,
  SheetScoreBreakdown,
  StudentSheet,
} from './types';

const EPSILON = 1e-9;

/**
 * Làm tròn an toàn 2 chữ số thập phân tránh sai số dấu phẩy động IEEE 754
 */
export function roundScore(value: number, decimals = 2): number {
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

/**
 * Định dạng số thập phân chuẩn Việt Nam (dùng dấu phẩy: 2,50; 4,25; 0,10)
 */
export function formatVnDecimal(value: number, decimals = 2): string {
  if (!Number.isFinite(value)) return (0).toFixed(decimals).replace('.', ',');
  const safe = Math.abs(value) < EPSILON ? 0 : roundScore(value, decimals);
  return safe.toFixed(decimals).replace('.', ',');
}

/**
 * Phân tích chuỗi số Việt Nam hoặc quốc tế (hỗ trợ cả dấu phẩy và dấu chấm, dấu trừ unicode)
 */
export function parseVnNumber(raw: string): number | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw
    .trim()
    .replace(/\s+/g, '')
    .replace(/[−–—]/g, '-')
    .replace(/,/g, '.');

  if (!cleaned || cleaned === '-' || cleaned === '.' || cleaned === '-.') {
    return null;
  }

  // Cho phép định dạng số nguyên, thập phân âm/dương
  if (!/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(cleaned)) {
    return null;
  }

  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Chuẩn hóa chuỗi hiển thị Phần III theo chuẩn Việt Nam (giữ dấu phẩy, bỏ khoảng trắng)
 */
export function formatPart3InputDisplay(raw: string): string {
  const trimmed = raw.trim().replace(/\s+/g, '').replace(/[−–—]/g, '-');
  if (!trimmed) return '';
  return trimmed.replace(/\./g, ',');
}

/**
 * Chuẩn hóa đáp án Phần III về dạng so khớp hai chiều (dấu phẩy/chấm, số 0 thừa)
 * Ví dụ: "2,50", "2.5", "+2,500" -> "2.5"; "-0,50" -> "-0.5"
 */
export function normalizePart3Answer(raw: string): string {
  const trimmed = raw.trim().replace(/\s+/g, '').replace(/[−–—]/g, '-');
  if (!trimmed) return '';

  const num = parseVnNumber(trimmed);
  if (num !== null) {
    const safe = Math.abs(num) < EPSILON ? 0 : roundScore(num, 6);
    return String(safe);
  }
  return trimmed.toLowerCase().replace(/,/g, '.');
}

/**
 * So khớp hai chiều đáp án Phần III (trả lời ngắn)
 */
export function comparePart3Answers(studentRaw: string, keyRaw: string): boolean {
  const studentNorm = normalizePart3Answer(studentRaw);
  const keyNorm = normalizePart3Answer(keyRaw);
  if (!studentNorm || !keyNorm) return false;
  return studentNorm === keyNorm;
}

/**
 * Tính điểm 1 câu Phần II (Đúng/Sai gồm 4 ý a, b, c, d — tối đa 1,00đ)
 * - Chế độ A (Lũy tiến chuẩn Bộ GD&ĐT 2025): 1ý = 0,10 | 2ý = 0,25 | 3ý = 0,50 | 4ý = 1,00
 * - Chế độ B (Tuyến tính đều nhau):         1ý = 0,25 | 2ý = 0,50 | 3ý = 0,75 | 4ý = 1,00
 */
export function scorePart2Question(correctSubCount: number, mode: Part2Mode): number {
  const clamped = Math.max(0, Math.min(4, Math.floor(correctSubCount)));
  if (mode === 'A') {
    const table = [0, 0.1, 0.25, 0.5, 1.0];
    return table[clamped];
  }
  const linear = [0, 0.25, 0.5, 0.75, 1.0];
  return linear[clamped];
}

/**
 * Tính tổng điểm tối đa theo cấu hình bài thi
 */
export function calculateMaxScores(config: ExamConfig): {
  part1Max: number;
  part2Max: number;
  part3Max: number;
  mcMax: number;
  essayMax: number;
  grandMax: number;
} {
  const part1Max = roundScore(config.part1Count * config.part1Point);
  const part2Max = roundScore(config.part2Count * 1.0);
  const part3Max = roundScore(config.part3Count * config.part3Point);
  const mcMax = roundScore(part1Max + part2Max + part3Max);
  const essayMax = config.hasEssay ? roundScore(Math.max(0, config.essayMaxScore)) : 0;
  const grandMax = roundScore(mcMax + essayMax);
  return { part1Max, part2Max, part3Max, mcMax, essayMax, grandMax };
}

/**
 * Kiểm tra mã đề 4 chữ số hợp lệ
 */
export function isValidExamCode(code: string): boolean {
  return /^\d{4}$/.test(code.trim());
}

/**
 * Chấm điểm chi tiết 1 phiếu trả lời học sinh
 */
export function scoreStudentSheet(
  sheet: StudentSheet,
  config: ExamConfig,
  answerKeys: Record<string, AnswerKey>
): SheetScoreBreakdown {
  const maxScores = calculateMaxScores(config);
  const key = answerKeys[sheet.detectedExamCode.trim()];
  const essayScore =
    config.hasEssay && sheet.essayScore !== null && Number.isFinite(sheet.essayScore)
      ? roundScore(Math.max(0, Math.min(maxScores.essayMax, sheet.essayScore)))
      : 0;

  const computeHandwrittenCheck = (grandTotal: number) => {
    const hw = sheet.handwrittenTotalScore;
    if (hw === undefined || hw === null || !Number.isFinite(hw)) {
      return { handwrittenMismatch: false, handwrittenDelta: null as number | null };
    }
    const delta = roundScore(grandTotal - hw);
    return {
      handwrittenMismatch: Math.abs(delta) + EPSILON >= 0.25,
      handwrittenDelta: delta,
    };
  };

  if (!key) {
    const scoreDelta =
      sheet.originalOmrMcScore !== null ? roundScore(0 - sheet.originalOmrMcScore) : 0;
    const hwCheck = computeHandwrittenCheck(essayScore);
    return {
      part1Score: 0,
      part1Correct: 0,
      part2Score: 0,
      part2Breakdown: [],
      part3Score: 0,
      part3Correct: 0,
      mcTotalScore: 0,
      essayScore,
      grandTotalScore: essayScore,
      maxMcScore: maxScores.mcMax,
      maxGrandScore: maxScores.grandMax,
      hasMissingKey: true,
      hasDiscrepancy: Math.abs(scoreDelta) > EPSILON || hwCheck.handwrittenMismatch,
      scoreDelta,
      handwrittenMismatch: hwCheck.handwrittenMismatch,
      handwrittenDelta: hwCheck.handwrittenDelta,
    };
  }

  // Phần I
  let part1Correct = 0;
  for (let q = 1; q <= config.part1Count; q++) {
    const expected = (key.part1[q] || '').trim().toUpperCase();
    const actual = (sheet.answers.part1[q] || '').trim().toUpperCase();
    if (expected && actual && expected === actual) {
      part1Correct++;
    }
  }
  const part1Score = roundScore(part1Correct * config.part1Point);

  // Phần II
  let part2ScoreRaw = 0;
  const part2Breakdown: Part2QuestionBreakdown[] = [];
  const subKeys: Array<'a' | 'b' | 'c' | 'd'> = ['a', 'b', 'c', 'd'];

  for (let q = 1; q <= config.part2Count; q++) {
    const keyQ = key.part2[q];
    const stuQ = sheet.answers.part2[q];
    const subResults: Record<'a' | 'b' | 'c' | 'd', boolean> = {
      a: false,
      b: false,
      c: false,
      d: false,
    };
    let correctSubCount = 0;

    for (const sub of subKeys) {
      const exp = keyQ?.[sub] || '';
      const act = stuQ?.[sub] || '';
      if (exp && act && exp === act) {
        subResults[sub] = true;
        correctSubCount++;
      }
    }

    const qScore = scorePart2Question(correctSubCount, config.part2Mode);
    part2ScoreRaw += qScore;
    part2Breakdown.push({
      questionNumber: q,
      correctSubCount,
      score: qScore,
      subResults,
    });
  }
  const part2Score = roundScore(part2ScoreRaw);

  // Phần III
  let part3Correct = 0;
  for (let q = 1; q <= config.part3Count; q++) {
    const exp = key.part3[q] || '';
    const act = sheet.answers.part3[q] || '';
    if (comparePart3Answers(act, exp)) {
      part3Correct++;
    }
  }
  const part3Score = roundScore(part3Correct * config.part3Point);

  const mcTotalScore = roundScore(part1Score + part2Score + part3Score);
  const grandTotalScore = roundScore(mcTotalScore + essayScore);
  const scoreDelta =
    sheet.originalOmrMcScore !== null ? roundScore(mcTotalScore - sheet.originalOmrMcScore) : 0;
  const hwCheck = computeHandwrittenCheck(grandTotalScore);
  const hasDiscrepancy =
    Math.abs(scoreDelta) > EPSILON ||
    hwCheck.handwrittenMismatch ||
    sheet.warnings.some((w) => w.code === 'SCORE_DISCREPANCY' || w.code === 'HANDWRITTEN_MISMATCH');

  return {
    part1Score,
    part1Correct,
    part2Score,
    part2Breakdown,
    part3Score,
    part3Correct,
    mcTotalScore,
    essayScore,
    grandTotalScore,
    maxMcScore: maxScores.mcMax,
    maxGrandScore: maxScores.grandMax,
    hasMissingKey: false,
    hasDiscrepancy,
    scoreDelta,
    handwrittenMismatch: hwCheck.handwrittenMismatch,
    handwrittenDelta: hwCheck.handwrittenDelta,
  };
}

/**
 * Thống kê tổng quan điểm số, phân phối điểm và tỷ lệ đúng từng câu theo mã đề
 */
export function computeExamStatistics(
  sheets: StudentSheet[],
  config: ExamConfig,
  answerKeys: Record<string, AnswerKey>,
  filterExamCode = 'ALL'
): ExamStatistics {
  const maxScores = calculateMaxScores(config);
  const gradedAll = sheets.filter((s) => s.status === 'graded');
  const targetSheets =
    filterExamCode === 'ALL'
      ? gradedAll
      : gradedAll.filter((s) => s.detectedExamCode.trim() === filterExamCode);

  const breakdowns = targetSheets.map((s) => ({
    sheet: s,
    score: scoreStudentSheet(s, config, answerKeys),
  }));

  const totals = breakdowns.map((b) => b.score.grandTotalScore).sort((a, b) => a - b);
  const count = totals.length;

  const averageScore =
    count > 0 ? roundScore(totals.reduce((sum, v) => sum + v, 0) / count) : 0;
  const highestScore = count > 0 ? totals[count - 1] : 0;
  const lowestScore = count > 0 ? totals[0] : 0;
  const medianScore =
    count === 0
      ? 0
      : count % 2 === 1
        ? totals[Math.floor(count / 2)]
        : roundScore((totals[count / 2 - 1] + totals[count / 2]) / 2);

  const passThreshold = roundScore(maxScores.grandMax * 0.5);
  const passCount = totals.filter((v) => v + EPSILON >= passThreshold).length;
  const passRatePercent = count > 0 ? roundScore((passCount / count) * 100, 1) : 0;

  const warningCount = targetSheets.filter(
    (s) => s.warnings.length > 0 || !answerKeys[s.detectedExamCode.trim()]
  ).length;
  const verifiedCount = targetSheets.filter((s) => s.isVerified).length;

  // Xây dựng các khoảng phân phối điểm (10 khoảng chia đều theo tổng điểm tối đa, mặc định 0-1..9-10)
  const ceiling = Math.max(1, Math.ceil(maxScores.grandMax));
  const bucketCount = Math.min(10, Math.max(5, ceiling));
  const step = ceiling / bucketCount;
  const distribution: ScoreDistributionBucket[] = [];

  for (let i = 0; i < bucketCount; i++) {
    const min = roundScore(i * step, 2);
    const max = roundScore((i + 1) * step, 2);
    const isLast = i === bucketCount - 1;
    const label = `${formatVnDecimal(min, min % 1 === 0 ? 0 : 1)}–${formatVnDecimal(max, max % 1 === 0 ? 0 : 1)}`;
    const bucketTotal = totals.filter((v) =>
      isLast ? v + EPSILON >= min && v <= max + EPSILON : v + EPSILON >= min && v < max - EPSILON
    ).length;
    distribution.push({ label, min, max, count: bucketTotal });
  }

  // Thống kê tỷ lệ đúng từng câu
  const questionStats: QuestionAccuracyStat[] = [];

  // Phần I
  for (let q = 1; q <= config.part1Count; q++) {
    let correct = 0;
    let attempted = 0;
    for (const { sheet } of breakdowns) {
      const key = answerKeys[sheet.detectedExamCode.trim()];
      if (!key) continue;
      attempted++;
      const exp = (key.part1[q] || '').trim().toUpperCase();
      const act = (sheet.answers.part1[q] || '').trim().toUpperCase();
      if (exp && act && exp === act) correct++;
    }
    questionStats.push({
      section: 'part1',
      questionNumber: q,
      label: `P.I - Câu ${q}`,
      totalAttempted: attempted,
      correctCount: correct,
      accuracyPercent: attempted > 0 ? roundScore((correct / attempted) * 100, 1) : 0,
      avgPointEarned:
        attempted > 0 ? roundScore((correct * config.part1Point) / attempted, 2) : 0,
      maxPoint: config.part1Point,
    });
  }

  // Phần II (tính tỷ lệ % đạt điểm trên tối đa 1,00đ và số bài đúng trọn vẹn 4 ý)
  for (let q = 1; q <= config.part2Count; q++) {
    let fullCorrect = 0;
    let attempted = 0;
    let totalPoints = 0;
    for (const { sheet, score } of breakdowns) {
      const key = answerKeys[sheet.detectedExamCode.trim()];
      if (!key) continue;
      attempted++;
      const qBreakdown = score.part2Breakdown.find((item) => item.questionNumber === q);
      if (qBreakdown) {
        totalPoints += qBreakdown.score;
        if (qBreakdown.correctSubCount === 4) fullCorrect++;
      }
    }
    questionStats.push({
      section: 'part2',
      questionNumber: q,
      label: `P.II - Câu ${q}`,
      totalAttempted: attempted,
      correctCount: fullCorrect,
      accuracyPercent: attempted > 0 ? roundScore((totalPoints / attempted) * 100, 1) : 0,
      avgPointEarned: attempted > 0 ? roundScore(totalPoints / attempted, 2) : 0,
      maxPoint: 1.0,
    });
  }

  // Phần III
  for (let q = 1; q <= config.part3Count; q++) {
    let correct = 0;
    let attempted = 0;
    for (const { sheet } of breakdowns) {
      const key = answerKeys[sheet.detectedExamCode.trim()];
      if (!key) continue;
      attempted++;
      if (comparePart3Answers(sheet.answers.part3[q] || '', key.part3[q] || '')) {
        correct++;
      }
    }
    questionStats.push({
      section: 'part3',
      questionNumber: q,
      label: `P.III - Câu ${q}`,
      totalAttempted: attempted,
      correctCount: correct,
      accuracyPercent: attempted > 0 ? roundScore((correct / attempted) * 100, 1) : 0,
      avgPointEarned:
        attempted > 0 ? roundScore((correct * config.part3Point) / attempted, 2) : 0,
      maxPoint: config.part3Point,
    });
  }

  return {
    totalSheets: sheets.length,
    gradedSheets: count,
    averageScore,
    highestScore,
    lowestScore,
    medianScore,
    passCount,
    passRatePercent,
    warningCount,
    verifiedCount,
    distribution,
    questionStats,
  };
}
