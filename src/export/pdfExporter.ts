import { PDFDocument } from 'pdf-lib';
import { renderSheet25xToCanvas } from '../render/sheetRenderer';
import { RENDER_25X_WIDTH } from '../render/layoutMath';
import type { AnswerKey, ExamConfig, StudentSheet } from '../types';

export interface PdfExportResult {
  fileName: string;
  pageCount: number;
  byteLength: number;
}

/**
 * Chuyển HTMLCanvasElement sang mảng byte JPEG (quality = 0.95) và giải phóng bộ nhớ canvas ngay sau đó
 */
async function canvasToJpegBytes(
  canvas: HTMLCanvasElement,
  quality = 0.95
): Promise<Uint8Array> {
  if (typeof canvas.toBlob === 'function') {
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', quality)
    );
    if (blob) {
      const buf = await blob.arrayBuffer();
      return new Uint8Array(buf);
    }
  }
  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  const base64 = dataUrl.split(',')[1] || '';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function triggerBlobDownload(bytes: Uint8Array, fileName: string, mimeType: string): void {
  const safeCopy = new Uint8Array(bytes.byteLength);
  safeCopy.set(bytes);
  const blob = new Blob([safeCopy.buffer], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * Xuất file PDF bài đã chấm bằng pdf-lib theo cơ chế cuốn chiếu từng trang:
 * 1. Render Canvas độ phân giải 2.5x (1152 x tối đa 2500 px)
 * 2. Mã hóa JPEG chất lượng 0.95
 * 3. Nhúng vào trang PDF chuẩn 250 DPI (72 / 250 pt/px), giữ nguyên thứ tự gốc
 * 4. Giải phóng ngay bộ nhớ Canvas tạm sau mỗi trang để xuất mượt 50–100+ bài
 */
export async function exportGradedPdfWithPdfLib(params: {
  sheets: StudentSheet[];
  config: ExamConfig;
  answerKeys: Record<string, AnswerKey>;
  onProgress?: (current: number, total: number) => void;
  skipDownload?: boolean;
}): Promise<PdfExportResult> {
  const ordered = params.sheets
    .filter((s) => s.status === 'graded')
    .slice()
    .sort((a, b) => a.orderIndex - b.orderIndex);

  if (ordered.length === 0) {
    throw new Error('Chưa có bài làm đã chấm để xuất file PDF.');
  }

  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(`${params.config.examName || 'CHAMTN PRO'} — Bài đã chấm`);
  pdfDoc.setCreator('CHAMTN PRO');
  pdfDoc.setProducer('CHAMTN PRO (pdf-lib 250 DPI)');

  const PT_PER_PX_250_DPI = 72 / 250;

  for (let i = 0; i < ordered.length; i++) {
    const sheet = ordered[i];
    const canvas = await renderSheet25xToCanvas({
      sheet,
      config: params.config,
      answerKeys: params.answerKeys,
      targetWidth: RENDER_25X_WIDTH,
      showDiagnostics: false,
    });

    const imgW = canvas.width;
    const imgH = canvas.height;

    try {
      const jpgBytes = await canvasToJpegBytes(canvas, 0.95);
      const jpgImage = await pdfDoc.embedJpg(jpgBytes);

      const pageW = imgW * PT_PER_PX_250_DPI;
      const pageH = imgH * PT_PER_PX_250_DPI;
      const page = pdfDoc.addPage([pageW, pageH]);
      page.drawImage(jpgImage, {
        x: 0,
        y: 0,
        width: pageW,
        height: pageH,
      });
    } finally {
      // Giải phóng bộ nhớ Canvas ngay sau từng trang
      canvas.width = 0;
      canvas.height = 0;
    }

    params.onProgress?.(i + 1, ordered.length);
    // Nhường luồng UI cập nhật thanh tiến độ mượt mà
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  const pdfBytes = await pdfDoc.save({ useObjectStreams: true });
  const safeSlug = (params.config.examName || 'BaiDaCham')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9-_]+/g, '_')
    .slice(0, 40);
  const fileName = `BaiDaCham_250DPI_${safeSlug || 'CHAMTN'}.pdf`;

  if (!params.skipDownload) {
    triggerBlobDownload(pdfBytes, fileName, 'application/pdf');
  }

  return {
    fileName,
    pageCount: ordered.length,
    byteLength: pdfBytes.byteLength,
  };
}
