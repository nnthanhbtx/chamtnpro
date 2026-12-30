import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Download,
  FileSpreadsheet,
  FileText,
  AlertTriangle,
  CheckCircle2,
} from 'lucide-react';
import {
  calculateMaxScores,
  computeExamStatistics,
  formatVnDecimal,
  scoreStudentSheet,
} from '../scoring';
import type { AnswerKey, ExamConfig, StudentSheet } from '../types';
import { EXCEL_SHEET_NAMES, exportGradebookXlsx } from '../export/excelExporter';
import { exportGradedPdfWithPdfLib } from '../export/pdfExporter';

interface Step5ExportStatsProps {
  config: ExamConfig;
  answerKeys: Record<string, AnswerKey>;
  sheets: StudentSheet[];
  onPrev: () => void;
  onJumpToReview: () => void;
}

export const Step5ExportStats: React.FC<Step5ExportStatsProps> = ({
  config,
  answerKeys,
  sheets,
  onPrev,
  onJumpToReview,
}) => {
  const [selectedExamCode, setSelectedExamCode] = useState<string>('ALL');
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [pdfProgress, setPdfProgress] = useState<{ current: number; total: number } | null>(null);
  const [exportMessage, setExportMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const maxScores = useMemo(() => calculateMaxScores(config), [config]);

  const stats = useMemo(
    () => computeExamStatistics(sheets, config, answerKeys, selectedExamCode),
    [sheets, config, answerKeys, selectedExamCode]
  );

  const filteredGradedRows = useMemo(() => {
    const graded = sheets.filter((s) => s.status === 'graded');
    const scoped =
      selectedExamCode === 'ALL'
        ? graded
        : graded.filter((s) => s.detectedExamCode.trim() === selectedExamCode);
    return scoped.map((sheet) => ({
      sheet,
      score: scoreStudentSheet(sheet, config, answerKeys),
    }));
  }, [sheets, config, answerKeys, selectedExamCode]);

  const maxBucketCount = useMemo(() => {
    return Math.max(1, ...stats.distribution.map((b) => b.count));
  }, [stats.distribution]);

  const handleExportExcel = () => {
    try {
      const fileName = exportGradebookXlsx(sheets, config, answerKeys);
      setExportMessage({
        type: 'success',
        text: `Đã xuất ${fileName} gồm 3 sheet: "${EXCEL_SHEET_NAMES.GRADEBOOK}", "${EXCEL_SHEET_NAMES.QUESTION_STATS}", "${EXCEL_SHEET_NAMES.CONFIG_AND_KEYS}".`,
      });
    } catch (err) {
      setExportMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Không thể xuất file Excel.',
      });
    }
  };

  const handleExportPdf = async () => {
    setIsExportingPdf(true);
    setExportMessage(null);
    const totalGraded = sheets.filter((s) => s.status === 'graded').length;
    setPdfProgress({ current: 0, total: totalGraded });
    try {
      const res = await exportGradedPdfWithPdfLib({
        sheets,
        config,
        answerKeys,
        onProgress: (current, total) => {
          setPdfProgress({ current, total });
        },
      });
      setExportMessage({
        type: 'success',
        text: `Đã xuất thành công ${res.fileName} (${res.pageCount} trang · chuẩn 250 DPI · JPEG 0,95 bằng pdf-lib).`,
      });
    } catch (err) {
      setExportMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Không thể xuất file PDF.',
      });
    } finally {
      setIsExportingPdf(false);
      setPdfProgress(null);
    }
  };

  if (stats.gradedSheets === 0 && selectedExamCode === 'ALL') {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-4">
        <h1 className="text-xl font-bold text-slate-900">
          Chưa có dữ liệu bài đã chấm để thống kê &amp; xuất file
        </h1>
        <p className="text-sm text-slate-600 max-w-md mx-auto">
          Hãy nạp và chấm ít nhất 1 phiếu bài làm ở Bước 3 trước khi xem phân phối điểm và xuất
          file PDF / Excel.
        </p>
        <button
          type="button"
          onClick={onPrev}
          className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-bold text-white bg-blue-700 rounded-lg hover:bg-blue-800"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          Quay lại Kết quả &amp; Hậu kiểm
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Export Actions */}
      <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
            Xuất file &amp; Thống kê kết quả
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            {config.examName} · {config.subjectClass || 'Toán THPT'} · Tổng điểm tối đa{' '}
            <strong className="tabular-nums text-slate-900">
              {formatVnDecimal(maxScores.grandMax)} đ
            </strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={isExportingPdf || stats.gradedSheets === 0}
            onClick={() => void handleExportPdf()}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-bold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            <FileText className="w-4 h-4" aria-hidden="true" />
            {isExportingPdf && pdfProgress
              ? `Đang xuất PDF cuốn chiếu (${pdfProgress.current}/${pdfProgress.total})...`
              : 'Xuất PDF bài đã chấm (250 DPI)'}
          </button>

          <button
            type="button"
            disabled={stats.gradedSheets === 0}
            onClick={handleExportExcel}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-bold text-emerald-900 bg-emerald-50 border border-emerald-300 rounded-lg hover:bg-emerald-100 disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-700" aria-hidden="true" />
            Xuất bảng điểm Excel (.xlsx)
          </button>
        </div>
      </div>

      {/* Thanh tiến độ xuất PDF cuốn chiếu */}
      {isExportingPdf && pdfProgress && pdfProgress.total > 0 && (
        <div
          role="progressbar"
          aria-valuenow={pdfProgress.current}
          aria-valuemin={0}
          aria-valuemax={pdfProgress.total}
          className="bg-blue-50 border border-blue-200 rounded-xl p-4 space-y-2"
        >
          <div className="flex items-center justify-between text-xs font-bold text-blue-950 tabular-nums">
            <span>
              Đang kết xuất ảnh 2.5x → JPEG 0,95 → nhúng trang PDF 250 DPI (tự giải phóng RAM)...
            </span>
            <span>
              {pdfProgress.current} / {pdfProgress.total} trang (
              {Math.round((pdfProgress.current / pdfProgress.total) * 100)}%)
            </span>
          </div>
          <div className="w-full h-2.5 bg-blue-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-blue-700 transition-all duration-150"
              style={{
                width: `${Math.min(100, Math.round((pdfProgress.current / pdfProgress.total) * 100))}%`,
              }}
            />
          </div>
        </div>
      )}

      {exportMessage && (
        <div
          role="status"
          className={`px-4 py-3 rounded-lg border text-sm font-semibold flex items-center justify-between gap-3 ${
            exportMessage.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          <span className="inline-flex items-center gap-2">
            <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
            {exportMessage.text}
          </span>
          <button
            type="button"
            onClick={() => setExportMessage(null)}
            className="text-xs underline shrink-0"
          >
            Đóng
          </button>
        </div>
      )}

      {/* Exam Code Scope Filter */}
      <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <label
            htmlFor="stats-exam-code-filter"
            className="text-sm font-bold text-slate-800 whitespace-nowrap"
          >
            Lọc thống kê theo mã đề:
          </label>
          <select
            id="stats-exam-code-filter"
            value={selectedExamCode}
            onChange={(e) => setSelectedExamCode(e.target.value)}
            className="px-3 py-1.5 text-sm font-semibold bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            <option value="ALL">Tất cả mã đề ({sheets.filter((s) => s.status === 'graded').length} bài)</option>
            {config.examCodes.map((code) => {
              const count = sheets.filter(
                (s) => s.status === 'graded' && s.detectedExamCode.trim() === code
              ).length;
              return (
                <option key={code} value={code}>
                  Mã đề {code} ({count} bài)
                </option>
              );
            })}
          </select>
        </div>

        <div className="text-xs text-slate-600 tabular-nums">
          Đã duyệt hậu kiểm:{' '}
          <strong className="text-slate-900">
            {stats.verifiedCount}/{stats.gradedSheets}
          </strong>
          {stats.warningCount > 0 && (
            <>
              <span className="mx-2" aria-hidden="true">·</span>
              <button
                type="button"
                onClick={onJumpToReview}
                className="font-bold text-amber-800 hover:underline"
              >
                Còn {stats.warningCount} bài có cảnh báo
              </button>
            </>
          )}
        </div>
      </div>

      {/* 4 KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <div className="text-xs font-semibold text-slate-500">Điểm trung bình</div>
          <div className="text-2xl sm:text-3xl font-extrabold text-blue-700 mt-1 tabular-nums">
            {formatVnDecimal(stats.averageScore)}
          </div>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            Trung vị: {formatVnDecimal(stats.medianScore)} đ
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <div className="text-xs font-semibold text-slate-500">Điểm cao nhất</div>
          <div className="text-2xl sm:text-3xl font-extrabold text-emerald-700 mt-1 tabular-nums">
            {formatVnDecimal(stats.highestScore)}
          </div>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            Thang tối đa: {formatVnDecimal(maxScores.grandMax)} đ
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <div className="text-xs font-semibold text-slate-500">Điểm thấp nhất</div>
          <div className="text-2xl sm:text-3xl font-extrabold text-red-700 mt-1 tabular-nums">
            {formatVnDecimal(stats.lowestScore)}
          </div>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            Trên {stats.gradedSheets} bài đã chấm
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <div className="text-xs font-semibold text-slate-500">
            Tỷ lệ đạt (≥ {formatVnDecimal(maxScores.grandMax * 0.5)} đ)
          </div>
          <div className="text-2xl sm:text-3xl font-extrabold text-slate-900 mt-1 tabular-nums">
            {formatVnDecimal(stats.passRatePercent, 1)}%
          </div>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            {stats.passCount} / {stats.gradedSheets} học sinh
          </div>
        </div>
      </div>

      {/* Distribution Chart & Question Accuracy */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Score Distribution Chart */}
        <section className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">Biểu đồ phân phối điểm</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Số lượng bài làm theo từng khoảng điểm ({selectedExamCode === 'ALL' ? 'tất cả mã đề' : `mã đề ${selectedExamCode}`})
            </p>
          </div>

          <div className="w-full overflow-x-auto">
            <svg
              viewBox="0 0 560 240"
              role="img"
              aria-label="Biểu đồ cột phân phối điểm số học sinh"
              className="w-full min-w-[440px] h-auto"
            >
              {/* Horizontal baseline & guide lines */}
              {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
                const y = 195 - ratio * 155;
                return (
                  <g key={ratio}>
                    <line
                      x1={34}
                      y1={y}
                      x2={546}
                      y2={y}
                      stroke="#e2e8f0"
                      strokeWidth={1}
                    />
                  </g>
                );
              })}

              {stats.distribution.map((bucket, idx) => {
                const totalCols = stats.distribution.length;
                const plotW = 508;
                const slotW = plotW / totalCols;
                const barW = Math.min(36, slotW - 10);
                const x = 36 + idx * slotW + (slotW - barW) / 2;
                const barH =
                  bucket.count > 0 ? Math.max(8, (bucket.count / maxBucketCount) * 152) : 0;
                const y = 195 - barH;

                return (
                  <g key={bucket.label}>
                    <rect
                      x={x}
                      y={y}
                      width={barW}
                      height={barH}
                      rx={4}
                      fill={bucket.count > 0 ? '#1d4ed8' : '#e2e8f0'}
                    />
                    {bucket.count > 0 && (
                      <text
                        x={x + barW / 2}
                        y={y - 6}
                        textAnchor="middle"
                        fontSize={12}
                        fontWeight={700}
                        fill="#0f172a"
                      >
                        {bucket.count}
                      </text>
                    )}
                    <text
                      x={x + barW / 2}
                      y={216}
                      textAnchor="middle"
                      fontSize={10}
                      fontWeight={600}
                      fill="#475569"
                    >
                      {bucket.label}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </section>

        {/* Per-Question Accuracy Breakdown */}
        <section className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
          <div className="flex items-baseline justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Tỷ lệ đúng từng câu hỏi
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Phân tích độ khó câu hỏi cho{' '}
                {selectedExamCode === 'ALL' ? 'toàn bộ bài thi' : `mã đề ${selectedExamCode}`}
              </p>
            </div>
            <span className="text-xs text-slate-500 tabular-nums">
              {stats.questionStats.length} câu
            </span>
          </div>

          <div className="max-h-[300px] overflow-y-auto divide-y divide-slate-100 pr-1">
            {stats.questionStats.map((q) => {
              const barColor =
                q.accuracyPercent >= 75
                  ? 'bg-emerald-600'
                  : q.accuracyPercent >= 45
                    ? 'bg-blue-600'
                    : 'bg-red-600';
              return (
                <div
                  key={`${q.section}-${q.questionNumber}`}
                  className="py-2 flex items-center gap-3 text-xs"
                >
                  <span className="font-mono font-bold text-slate-800 w-24 shrink-0">
                    {q.label}
                  </span>
                  <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full ${barColor}`}
                      style={{ width: `${Math.min(100, q.accuracyPercent)}%` }}
                    />
                  </div>
                  <span className="font-mono font-bold text-slate-900 w-14 text-right tabular-nums">
                    {formatVnDecimal(q.accuracyPercent, 1)}%
                  </span>
                  <span className="text-slate-500 w-24 text-right tabular-nums hidden sm:inline">
                    TB {formatVnDecimal(q.avgPointEarned)}/{formatVnDecimal(q.maxPoint)}đ
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Summary Gradebook Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
          <h2 className="text-base font-bold text-slate-900">
            Bảng điểm chi tiết ({filteredGradedRows.length} học sinh)
          </h2>
          <span className="text-xs text-slate-500">
            Số thập phân hiển thị chuẩn Việt Nam (dấu phẩy)
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-600">
                <th className="py-3 px-4">STT</th>
                <th className="py-3 px-4">SBD</th>
                <th className="py-3 px-4">Họ và tên</th>
                <th className="py-3 px-4">Mã đề</th>
                <th className="py-3 px-4 text-right">P.I</th>
                <th className="py-3 px-4 text-right">P.II</th>
                <th className="py-3 px-4 text-right">P.III</th>
                <th className="py-3 px-4 text-right">Tổng TN</th>
                {config.hasEssay && <th className="py-3 px-4 text-right">Điểm TL</th>}
                <th className="py-3 px-4 text-right">Tổng điểm</th>
                <th className="py-3 px-4">Trạng thái</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums">
              {filteredGradedRows.map(({ sheet, score }, idx) => {
                const hasWarn = sheet.warnings.length > 0 || score.hasMissingKey;
                return (
                  <tr key={sheet.id} className="hover:bg-slate-50/80">
                    <td className="py-2.5 px-4 text-slate-500">{idx + 1}</td>
                    <td className="py-2.5 px-4 font-mono font-bold text-slate-900">
                      {sheet.detectedSbd || '---'}
                    </td>
                    <td className="py-2.5 px-4 text-slate-800">
                      {sheet.studentName || <span className="text-slate-400">—</span>}
                    </td>
                    <td className="py-2.5 px-4 font-mono font-semibold text-slate-700">
                      {sheet.detectedExamCode || '----'}
                    </td>
                    <td className="py-2.5 px-4 text-right text-slate-700">
                      {formatVnDecimal(score.part1Score)}
                    </td>
                    <td className="py-2.5 px-4 text-right text-slate-700">
                      {formatVnDecimal(score.part2Score)}
                    </td>
                    <td className="py-2.5 px-4 text-right text-slate-700">
                      {formatVnDecimal(score.part3Score)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-semibold text-slate-900">
                      {formatVnDecimal(score.mcTotalScore)}
                    </td>
                    {config.hasEssay && (
                      <td className="py-2.5 px-4 text-right text-slate-700">
                        {formatVnDecimal(score.essayScore)}
                      </td>
                    )}
                    <td className="py-2.5 px-4 text-right font-extrabold text-blue-700">
                      {formatVnDecimal(score.grandTotalScore)}
                    </td>
                    <td className="py-2.5 px-4 text-xs whitespace-nowrap">
                      {hasWarn ? (
                        <span className="inline-flex items-center gap-1 font-bold text-amber-800">
                          <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                          Cần kiểm tra
                        </span>
                      ) : sheet.isVerified ? (
                        <span className="inline-flex items-center gap-1 font-bold text-emerald-700">
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                          Đã duyệt
                        </span>
                      ) : (
                        <span className="text-slate-600 font-semibold">Đã chấm</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Footer Navigation */}
      <div className="flex items-center justify-between gap-4 pt-2">
        <button
          type="button"
          onClick={onPrev}
          className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          Quay lại Hậu kiểm
        </button>
      </div>
    </div>
  );
};
