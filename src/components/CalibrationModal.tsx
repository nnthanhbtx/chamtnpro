import React, { useEffect, useRef, useState } from 'react';
import {
  Crosshair,
  Download,
  FileUp,
  Loader2,
  RotateCcw,
  Sliders,
  Upload,
  X,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import { scanSheetWithOpenCv } from '../omr/omrEngine';
import {
  ATTACHED_BLANK_CV1239_PDF_URL,
  createDefaultCalibration,
  exportCalibrationJson,
  parseCalibrationJson,
  type RegionCalibrationOffset,
  type TemplateCalibration,
} from '../omr/templateCV1239';
import { formatVnDecimal } from '../scoring';
import type { ExamConfig, OmrDiagnostics } from '../types';
import {
  extractPdfPagesToImages,
  readImageFileAsDataUrl,
  renderPdfUrlFirstPageToDataUrl,
} from '../utils/pdfUtils';

interface CalibrationModalProps {
  isOpen: boolean;
  config: ExamConfig;
  calibration: TemplateCalibration;
  onSaveCalibration: (next: TemplateCalibration) => void;
  onClose: () => void;
}

type RegionKey = 'global' | 'meta' | 'part1' | 'part2' | 'part3';

const REGION_TABS: Array<{ id: RegionKey; label: string }> = [
  { id: 'global', label: 'Toàn phiếu' },
  { id: 'meta', label: 'SBD & Mã đề' },
  { id: 'part1', label: 'Phần I' },
  { id: 'part2', label: 'Phần II' },
  { id: 'part3', label: 'Phần III' },
];

export const CalibrationModal: React.FC<CalibrationModalProps> = ({
  isOpen,
  config,
  calibration,
  onSaveCalibration,
  onClose,
}) => {
  const [draft, setDraft] = useState<TemplateCalibration>(calibration);
  const [activeRegion, setActiveRegion] = useState<RegionKey>('global');
  const [sheetImageUrl, setSheetImageUrl] = useState<string>('');
  const [diagnostics, setDiagnostics] = useState<OmrDiagnostics | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [showMarkers, setShowMarkers] = useState(true);
  const [showBubbles, setShowBubbles] = useState(true);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const blankInputRef = useRef<HTMLInputElement>(null);
  const jsonInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setDraft(calibration);
      setErrorMessage(null);
      setStatusMessage(null);
    }
  }, [isOpen, calibration]);

  // Chạy phân tích OpenCV 3 tầng khi có ảnh phiếu trắng và mỗi khi thay đổi tinh chỉnh
  const runCalibrationScan = async (imgUrl: string, cal: TemplateCalibration) => {
    if (!imgUrl) return;
    setIsProcessing(true);
    setErrorMessage(null);
    setStatusMessage('Đang khởi tạo nhân OMR & quét lưới mốc hiệu chuẩn...');
    try {
      const res = await scanSheetWithOpenCv({
        imageDataUrl: imgUrl,
        rotation: 0,
        config: {
          ...config,
          part1Count: 40,
          part2Count: 8,
          part3Count: 6,
        },
        calibration: cal,
      });
      setDiagnostics(res.diagnostics ?? null);
      setStatusMessage(
        res.diagnostics
          ? `Đã phát hiện ${res.diagnostics.globalMarkersFound}/${res.diagnostics.globalMarkersTotal} mốc lớn · Sai số tái chiếu RMS: ${formatVnDecimal(res.diagnostics.reprojectionErrorPx, 2)} px (${res.diagnostics.durationMs} ms)`
          : 'Đã quét xong phiếu mẫu.'
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Không thể phân tích phiếu mẫu bằng OpenCV.js.'
      );
      setStatusMessage(null);
    } finally {
      setIsProcessing(false);
    }
  };

  // Tự động nạp file PDF phiếu trắng CV 1239 đính kèm ngay lần đầu mở Hiệu chuẩn
  useEffect(() => {
    if (!isOpen || sheetImageUrl) return;
    let active = true;
    void (async () => {
      setIsProcessing(true);
      setStatusMessage('Đang nạp phiếu trắng chuẩn CV 1239 (PDF đính kèm)...');
      try {
        const url = await renderPdfUrlFirstPageToDataUrl(ATTACHED_BLANK_CV1239_PDF_URL, 1.8);
        if (!active) return;
        setSheetImageUrl(url);
        await runCalibrationScan(url, calibration);
      } catch (err) {
        if (!active) return;
        setErrorMessage(
          err instanceof Error ? err.message : 'Không thể nạp file PDF mẫu CV 1239.'
        );
        setIsProcessing(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [isOpen]);

  // Vẽ ảnh phiếu trắng + lớp mốc phát hiện & lưới tâm ô tròn lên canvas hiệu chuẩn
  useEffect(() => {
    if (!isOpen || !sheetImageUrl || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const img = new Image();
    img.onload = () => {
      const W = 920;
      const H = Math.round((img.height / img.width) * W);
      canvas.width = W;
      canvas.height = H;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, W, H);
      ctx.drawImage(img, 0, 0, W, H);

      if (!diagnostics) return;

      // Vẽ lưới tâm ô tròn đã khóa
      if (showBubbles) {
        const r = Math.max(4, W * 0.0082);
        for (const b of diagnostics.bubbles) {
          const px = b.normX * W;
          const py = b.normY * H;
          ctx.beginPath();
          ctx.arc(px, py, r, 0, Math.PI * 2);
          ctx.strokeStyle =
            b.section === 'part3'
              ? 'rgba(37, 99, 235, 0.72)'
              : b.section === 'part2'
                ? 'rgba(13, 148, 136, 0.75)'
                : b.section === 'part1'
                  ? 'rgba(22, 163, 74, 0.75)'
                  : 'rgba(147, 51, 234, 0.72)';
          ctx.lineWidth = 1.25;
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(px, py, 1.4, 0, Math.PI * 2);
          ctx.fillStyle = '#0f172a';
          ctx.fill();
        }
      }

      // Vẽ mốc định vị phát hiện
      if (showMarkers) {
        for (const m of diagnostics.markers) {
          const px = m.detectedNormX * W;
          const py = m.detectedNormY * H;
          const size = m.group === 'large' ? W * 0.03 : W * 0.018;
          ctx.save();
          ctx.strokeStyle = m.found
            ? m.errorPx1x >= 2.0
              ? '#d97706'
              : '#dc2626'
            : '#ef4444';
          if (!m.found) ctx.setLineDash([4, 3]);
          ctx.lineWidth = 2;
          ctx.strokeRect(px - size / 2, py - size / 2, size, size);

          if (m.found) {
            ctx.beginPath();
            ctx.arc(px, py, 2.5, 0, Math.PI * 2);
            ctx.fillStyle = '#06b6d4';
            ctx.fill();
          }
          ctx.restore();
        }
      }
    };
    img.src = sheetImageUrl;
  }, [isOpen, sheetImageUrl, diagnostics, showMarkers, showBubbles]);

  if (!isOpen) return null;

  const currentOffset = draft[activeRegion];

  const updateOffset = (field: keyof RegionCalibrationOffset, value: number) => {
    setDraft((prev) => ({
      ...prev,
      [activeRegion]: {
        ...prev[activeRegion],
        [field]: value,
      },
      updatedAt: new Date().toISOString(),
    }));
  };

  const handleUploadBlankSheet = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMessage(null);
    setIsProcessing(true);
    try {
      let url = '';
      if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
        const pages = await extractPdfPagesToImages(file);
        if (!pages[0]) throw new Error('File PDF không có trang nào.');
        url = pages[0].imageDataUrl;
      } else {
        url = await readImageFileAsDataUrl(file);
      }
      setSheetImageUrl(url);
      await runCalibrationScan(url, draft);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Không thể đọc ảnh phiếu trắng.');
      setIsProcessing(false);
    } finally {
      e.target.value = '';
    }
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseCalibrationJson(text);
      setDraft(parsed);
      setStatusMessage('Đã nạp cấu hình tọa độ hiệu chuẩn từ file JSON.');
      if (sheetImageUrl) {
        await runCalibrationScan(sheetImageUrl, parsed);
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'File JSON hiệu chuẩn không hợp lệ.');
    } finally {
      e.target.value = '';
    }
  };

  const handleResetDefault = () => {
    const def = createDefaultCalibration();
    setDraft(def);
    if (sheetImageUrl) {
      void runCalibrationScan(sheetImageUrl, def);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="calibration-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl shadow-2xl w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Sliders className="w-5 h-5 text-blue-700 shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h2
                id="calibration-modal-title"
                className="text-base font-bold text-slate-900 truncate"
              >
                Hiệu chuẩn mẫu phiếu CV 1239 (Calibration Overlay)
              </h2>
              <p className="text-xs text-slate-500 truncate">
                Kiểm tra mốc định vị OpenCV.js, lưới tâm 602 ô tròn và tinh chỉnh co giãn giấy máy photocopy
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng cửa sổ hiệu chuẩn mẫu phiếu"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 hover:text-slate-900 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left 7 cols: Calibration Canvas Overlay */}
          <div className="lg:col-span-7 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={() => blankInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50"
                >
                  <FileUp className="w-3.5 h-3.5" aria-hidden="true" />
                  Tải ảnh / PDF phiếu trắng
                </button>
                <button
                  type="button"
                  disabled={isProcessing || !sheetImageUrl}
                  onClick={() => void runCalibrationScan(sheetImageUrl, draft)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-800 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 disabled:opacity-50"
                >
                  {isProcessing ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Crosshair className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  Quét lại lưới mốc
                </button>
              </div>

              <div className="flex items-center gap-3 text-xs font-semibold text-slate-700">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showMarkers}
                    onChange={(e) => setShowMarkers(e.target.checked)}
                    className="accent-red-600"
                  />
                  Mốc đen
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showBubbles}
                    onChange={(e) => setShowBubbles(e.target.checked)}
                    className="accent-blue-700"
                  />
                  Lưới tâm ô
                </label>
              </div>
            </div>

            <input
              ref={blankInputRef}
              type="file"
              accept=".pdf,application/pdf,image/jpeg,image/png,image/webp"
              onChange={(e) => void handleUploadBlankSheet(e)}
              className="hidden"
              aria-label="Chọn ảnh hoặc PDF phiếu trắng để hiệu chuẩn"
            />

            <div className="border border-slate-200 rounded-xl bg-slate-100 p-2 overflow-auto max-h-[64vh] flex items-start justify-center">
              {sheetImageUrl ? (
                <canvas
                  ref={canvasRef}
                  data-testid="calibration-overlay-canvas"
                  className="max-w-full h-auto bg-white shadow-sm"
                />
              ) : (
                <div className="py-24 text-sm text-slate-500 flex items-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  Đang tải phiếu mẫu CV 1239...
                </div>
              )}
            </div>
          </div>

          {/* Right 5 cols: Metrics & Fine-Tuning Sliders */}
          <div className="lg:col-span-5 space-y-4">
            {/* Diagnostics Summary */}
            {diagnostics && (
              <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-900">
                    Kết quả đo sai số tái chiếu (bản 1x)
                  </span>
                  {diagnostics.reprojectionErrorPx < 2.0 ? (
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700">
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      Đạt chuẩn (&lt; 2,00 px)
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-amber-800">
                      <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                      Cần kiểm tra (≥ 2,00 px)
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs tabular-nums">
                  <div className="bg-white border border-slate-200 rounded-lg px-3 py-2">
                    <div className="text-slate-500">RMS toàn phiếu</div>
                    <div className="text-base font-extrabold text-blue-700">
                      {formatVnDecimal(diagnostics.reprojectionErrorPx, 2)} px
                    </div>
                  </div>
                  <div className="bg-white border border-slate-200 rounded-lg px-3 py-2">
                    <div className="text-slate-500">Mốc lớn phát hiện</div>
                    <div className="text-base font-extrabold text-slate-900">
                      {diagnostics.globalMarkersFound}/{diagnostics.globalMarkersTotal} mốc
                    </div>
                  </div>
                </div>

                <div className="text-[11px] font-mono text-slate-600 flex flex-wrap gap-x-3 gap-y-1 tabular-nums">
                  <span>SBD/MĐ: {formatVnDecimal(diagnostics.regionalErrorsPx.meta, 2)}px</span>
                  <span>P.I: {formatVnDecimal(diagnostics.regionalErrorsPx.part1, 2)}px</span>
                  <span>P.II: {formatVnDecimal(diagnostics.regionalErrorsPx.part2, 2)}px</span>
                  <span>
                    P.III ({diagnostics.usedTsAffineRansac ? 'TS Affine' : 'CV Affine'}):{' '}
                    {formatVnDecimal(diagnostics.regionalErrorsPx.part3, 2)}px
                  </span>
                </div>
              </div>
            )}

            {statusMessage && !errorMessage && (
              <p className="text-xs font-semibold text-blue-900 bg-blue-50 border border-blue-200 rounded-lg px-3 py-2">
                {statusMessage}
              </p>
            )}

            {errorMessage && (
              <p role="alert" className="text-xs font-semibold text-red-900 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {errorMessage}
              </p>
            )}

            {/* Region Selector */}
            <div className="space-y-3 border border-slate-200 rounded-xl p-4 bg-white">
              <div className="text-xs font-bold text-slate-900">
                Tinh chỉnh độ lệch / tỷ lệ co giãn giấy photocopy
              </div>

              <div className="flex flex-wrap gap-1 p-1 bg-slate-100 rounded-lg">
                {REGION_TABS.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveRegion(tab.id)}
                    className={`px-2.5 py-1.5 text-xs font-bold rounded-md transition-colors ${
                      activeRegion === tab.id
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="space-y-3 pt-1">
                <div>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <label htmlFor="cal-dx" className="font-semibold text-slate-700">
                      Dịch ngang (ΔX)
                    </label>
                    <span className="font-mono font-bold text-slate-900 tabular-nums">
                      {formatVnDecimal(currentOffset.dx * 100, 2)}%
                    </span>
                  </div>
                  <input
                    id="cal-dx"
                    type="range"
                    min={-0.02}
                    max={0.02}
                    step={0.0005}
                    value={currentOffset.dx}
                    onChange={(e) => updateOffset('dx', Number(e.target.value))}
                    className="w-full accent-blue-700"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <label htmlFor="cal-dy" className="font-semibold text-slate-700">
                      Dịch dọc (ΔY)
                    </label>
                    <span className="font-mono font-bold text-slate-900 tabular-nums">
                      {formatVnDecimal(currentOffset.dy * 100, 2)}%
                    </span>
                  </div>
                  <input
                    id="cal-dy"
                    type="range"
                    min={-0.02}
                    max={0.02}
                    step={0.0005}
                    value={currentOffset.dy}
                    onChange={(e) => updateOffset('dy', Number(e.target.value))}
                    className="w-full accent-blue-700"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <label htmlFor="cal-sx" className="font-semibold text-slate-700">
                      Tỷ lệ ngang (Scale X)
                    </label>
                    <span className="font-mono font-bold text-slate-900 tabular-nums">
                      {formatVnDecimal(currentOffset.scaleX * 100, 1)}%
                    </span>
                  </div>
                  <input
                    id="cal-sx"
                    type="range"
                    min={0.96}
                    max={1.04}
                    step={0.001}
                    value={currentOffset.scaleX}
                    onChange={(e) => updateOffset('scaleX', Number(e.target.value))}
                    className="w-full accent-blue-700"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <label htmlFor="cal-sy" className="font-semibold text-slate-700">
                      Tỷ lệ dọc (Scale Y)
                    </label>
                    <span className="font-mono font-bold text-slate-900 tabular-nums">
                      {formatVnDecimal(currentOffset.scaleY * 100, 1)}%
                    </span>
                  </div>
                  <input
                    id="cal-sy"
                    type="range"
                    min={0.96}
                    max={1.04}
                    step={0.001}
                    value={currentOffset.scaleY}
                    onChange={(e) => updateOffset('scaleY', Number(e.target.value))}
                    className="w-full accent-blue-700"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={isProcessing || !sheetImageUrl}
                  onClick={() => void runCalibrationScan(sheetImageUrl, draft)}
                  className="px-3 py-1.5 text-xs font-bold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50"
                >
                  Cập nhật xem trước
                </button>
                <button
                  type="button"
                  onClick={handleResetDefault}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  Mặc định gốc PDF
                </button>
              </div>
            </div>

            {/* Export / Import Calibration JSON */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => exportCalibrationJson(draft)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                Xuất JSON tọa độ
              </button>
              <button
                type="button"
                onClick={() => jsonInputRef.current?.click()}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                Nạp JSON tọa độ
              </button>
              <input
                ref={jsonInputRef}
                type="file"
                accept=".json,application/json"
                onChange={(e) => void handleImportJson(e)}
                className="hidden"
                aria-label="Nạp file JSON hiệu chuẩn tọa độ"
              />
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 px-5 py-3.5 bg-slate-50 border-t border-slate-200 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
          >
            Hủy bỏ
          </button>
          <button
            type="button"
            onClick={() => {
              onSaveCalibration(draft);
              onClose();
            }}
            className="px-5 py-2 text-sm font-bold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors"
          >
            Lưu & Áp dụng hiệu chuẩn
          </button>
        </div>
      </div>
    </div>
  );
};
