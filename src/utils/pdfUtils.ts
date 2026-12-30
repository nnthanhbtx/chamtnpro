import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { AnswerKey, ExamConfig, StudentSheet } from '../types';
import { exportGradedPdfWithPdfLib } from '../export/pdfExporter';

// Cấu hình PDF.js worker cục bộ từ bundle Vite (chạy 100% client-side, không cần CDN)
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface ExtractedPdfPage {
  pageNumber: number;
  imageDataUrl: string;
}

/**
 * Đọc file PDF nhiều trang bằng pdfjs-dist, giữ đúng thứ tự gốc từng trang
 */
export async function extractPdfPagesToImages(
  file: File,
  onProgress?: (current: number, total: number) => void
): Promise<ExtractedPdfPage[]> {
  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
  const pdf = await loadingTask.promise;
  const totalPages = pdf.numPages;
  const pages: ExtractedPdfPage[] = [];

  for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    // Render ở độ phân giải đủ sắc nét cho OMR và hậu kiểm
    const viewport = page.getViewport({ scale: 1.8 });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d');
    if (ctx) {
      await page.render({ canvasContext: ctx, viewport, canvas }).promise;
      pages.push({
        pageNumber: pageNum,
        imageDataUrl: canvas.toDataURL('image/jpeg', 0.9),
      });
    }
    canvas.width = 0;
    canvas.height = 0;
    onProgress?.(pageNum, totalPages);
  }

  return pages;
}

let cachedBlankCv1239Url: string | null = null;

/**
 * Kết xuất trang đầu tiên của một file PDF nội bộ (ví dụ phiếu mẫu CV 1239 đính kèm) sang DataURL sắc nét
 */
export async function renderPdfUrlFirstPageToDataUrl(
  pdfUrl: string,
  scale = 1.9
): Promise<string> {
  if (cachedBlankCv1239Url && pdfUrl.includes('Phie__u_TLTN_2025')) {
    return cachedBlankCv1239Url;
  }
  const resp = await fetch(pdfUrl);
  if (!resp.ok) {
    throw new Error(`Không thể tải file PDF mẫu (${resp.status}).`);
  }
  const arrayBuffer = await resp.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  const page = await pdf.getPage(1);
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Không thể khởi tạo Canvas 2D để đọc PDF mẫu.');
  await page.render({ canvasContext: ctx, viewport, canvas }).promise;
  const dataUrl = canvas.toDataURL('image/jpeg', 0.94);
  canvas.width = 0;
  canvas.height = 0;
  if (pdfUrl.includes('Phie__u_TLTN_2025')) {
    cachedBlankCv1239Url = dataUrl;
  }
  return dataUrl;
}

/**
 * Chuyển đổi file ảnh JPG/PNG sang DataURL giữ nguyên chất lượng
 */
export function readImageFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`Không thể đọc ảnh ${file.name}`));
    reader.readAsDataURL(file);
  });
}

/**
 * Wrapper tương thích ngược — ủy quyền hoàn toàn cho bộ xuất PDF cuốn chiếu pdf-lib 250 DPI
 */
export async function exportGradedPdf250Dpi(
  sheets: StudentSheet[],
  config: ExamConfig,
  answerKeys: Record<string, AnswerKey>,
  onProgress?: (current: number, total: number) => void
): Promise<void> {
  await exportGradedPdfWithPdfLib({
    sheets,
    config,
    answerKeys,
    onProgress,
  });
}
