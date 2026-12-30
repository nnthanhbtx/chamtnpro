import type { SheetRotation } from '../types';
import { safeDelete, type CvInstance } from './opencvLoader';

export const RES_1X = { width: 461, height: 1000 } as const;
export const RES_2X = { width: 922, height: 2000 } as const;
export const RES_25X = { width: 1152, height: 2500 } as const;

export interface ContentRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MultiResPyramid {
  /** Bản 1x: 461 x 1000 px (INTER_AREA, grayscale) dùng tìm mốc & tính biến đổi */
  mat1x: CvInstance;
  /** Bản 2x: 922 x 2000 px (INTER_CUBIC, grayscale, alpha=1.20, beta=12) dùng khóa tâm & đo tô */
  mat2x: CvInstance;
  /** Bản 2.5x: 1152 x 2500 px (INTER_CUBIC, RGBA, alpha=1.20, beta=12) làm nền vẽ kết quả sắc nét */
  mat25x: CvInstance;
  /** Vùng nội dung ảnh gốc nằm trong khung chuẩn 461 x 1000 (bảo toàn tỷ lệ hình tròn) */
  contentRect1x: ContentRect;
  sourceWidth: number;
  sourceHeight: number;
  /** Giải phóng toàn bộ cv.Mat của cả 3 tầng độ phân giải */
  dispose: () => void;
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Không thể tải dữ liệu ảnh phiếu bài làm.'));
    img.src = src;
  });
}

/**
 * Vẽ ảnh nguồn (đã xoay 0/90/180/270 độ) vào canvas trung gian với tỷ lệ gốc sắc nét
 */
function renderRotatedSourceCanvas(
  img: HTMLImageElement,
  rotation: SheetRotation
): HTMLCanvasElement {
  const isSwap = rotation === 90 || rotation === 270;
  const rotW = isSwap ? img.naturalHeight || img.height : img.naturalWidth || img.width;
  const rotH = isSwap ? img.naturalWidth || img.width : img.naturalHeight || img.height;

  // Giữ độ phân giải nguồn đủ cao (tối đa 2500px chiều cao để không tốn RAM thừa)
  const capScale = rotH > 2500 ? 2500 / rotH : 1;
  const outW = Math.max(1, Math.round(rotW * capScale));
  const outH = Math.max(1, Math.round(rotH * capScale));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Trình duyệt không hỗ trợ Canvas 2D.');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, outW, outH);
  ctx.save();
  ctx.translate(outW / 2, outH / 2);
  ctx.rotate((rotation * Math.PI) / 180);

  const drawW = (img.naturalWidth || img.width) * capScale;
  const drawH = (img.naturalHeight || img.height) * capScale;
  ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();

  return canvas;
}

/**
 * Đưa ảnh đã xoay vào khung chuẩn tỷ lệ 461:1000 mà KHÔNG làm méo hình tròn thành elip
 * (ảnh điện thoại 9:19.5 phủ kín 100%; phiếu scan A4/PDF căn giữa vừa khít chiều ngang)
 */
function createFittedBaseMat(
  cv: CvInstance,
  srcCanvas: HTMLCanvasElement,
  targetW: number,
  targetH: number,
  interpolation: number
): { matRgba: CvInstance; rect: ContentRect } {
  const srcMat = cv.imread(srcCanvas);
  const scale = Math.min(targetW / srcCanvas.width, targetH / srcCanvas.height);
  const scaledW = Math.max(1, Math.round(srcCanvas.width * scale));
  const scaledH = Math.max(1, Math.round(srcCanvas.height * scale));
  const offsetX = Math.floor((targetW - scaledW) / 2);
  const offsetY = Math.floor((targetH - scaledH) / 2);

  let resized: CvInstance | null = null;
  let canvasMat: CvInstance | null = null;
  let roi: CvInstance | null = null;

  try {
    resized = new cv.Mat();
    cv.resize(srcMat, resized, new cv.Size(scaledW, scaledH), 0, 0, interpolation);

    // Khung nền trắng chuẩn (255, 255, 255, 255)
    canvasMat = new cv.Mat(
      targetH,
      targetW,
      cv.CV_8UC4,
      new cv.Scalar(255, 255, 255, 255)
    );
    roi = canvasMat.roi(new cv.Rect(offsetX, offsetY, scaledW, scaledH));
    resized.copyTo(roi);

    return {
      matRgba: canvasMat,
      rect: { x: offsetX, y: offsetY, width: scaledW, height: scaledH },
    };
  } catch (err) {
    safeDelete(canvasMat);
    throw err;
  } finally {
    safeDelete(roi, resized, srcMat);
  }
}

/**
 * Tiền xử lý đa độ phân giải 3 tầng:
 * - 1x: 461 x 1000 px (INTER_AREA, grayscale)
 * - 2x: 922 x 2000 px (INTER_CUBIC, grayscale, alpha=1.20, beta=12)
 * - 2.5x: 1152 x 2500 px (INTER_CUBIC, RGBA, alpha=1.20, beta=12)
 */
export async function buildMultiResPyramid(
  cv: CvInstance,
  imageDataUrl: string,
  rotation: SheetRotation
): Promise<MultiResPyramid> {
  const img = await loadImageElement(imageDataUrl);
  const srcCanvas = renderRotatedSourceCanvas(img, rotation);

  let rgba1x: CvInstance | null = null;
  let mat1x: CvInstance | null = null;
  let rgba2x: CvInstance | null = null;
  let gray2xRaw: CvInstance | null = null;
  let mat2x: CvInstance | null = null;
  let rgba25xRaw: CvInstance | null = null;
  let mat25x: CvInstance | null = null;

  try {
    // 1x: 461 x 1000 (INTER_AREA)
    const fit1 = createFittedBaseMat(
      cv,
      srcCanvas,
      RES_1X.width,
      RES_1X.height,
      cv.INTER_AREA
    );
    rgba1x = fit1.matRgba;
    mat1x = new cv.Mat();
    cv.cvtColor(rgba1x, mat1x, cv.COLOR_RGBA2GRAY);

    // 2x: 922 x 2000 (INTER_CUBIC, alpha=1.20, beta=12)
    const fit2 = createFittedBaseMat(
      cv,
      srcCanvas,
      RES_2X.width,
      RES_2X.height,
      cv.INTER_CUBIC
    );
    rgba2x = fit2.matRgba;
    gray2xRaw = new cv.Mat();
    cv.cvtColor(rgba2x, gray2xRaw, cv.COLOR_RGBA2GRAY);
    mat2x = new cv.Mat();
    gray2xRaw.convertTo(mat2x, -1, 1.2, 12);

    // 2.5x: 1152 x 2500 (INTER_CUBIC, alpha=1.20, beta=12)
    const fit25 = createFittedBaseMat(
      cv,
      srcCanvas,
      RES_25X.width,
      RES_25X.height,
      cv.INTER_CUBIC
    );
    rgba25xRaw = fit25.matRgba;
    mat25x = new cv.Mat();
    rgba25xRaw.convertTo(mat25x, -1, 1.2, 12);

    const disposed = { value: false };
    const final1x = mat1x;
    const final2x = mat2x;
    const final25x = mat25x;

    // Đánh dấu đã chuyển quyền sở hữu để finally không xóa
    mat1x = null;
    mat2x = null;
    mat25x = null;

    return {
      mat1x: final1x,
      mat2x: final2x,
      mat25x: final25x,
      contentRect1x: fit1.rect,
      sourceWidth: srcCanvas.width,
      sourceHeight: srcCanvas.height,
      dispose: () => {
        if (disposed.value) return;
        disposed.value = true;
        safeDelete(final1x, final2x, final25x);
      },
    };
  } catch (err) {
    safeDelete(mat1x, mat2x, mat25x);
    throw err;
  } finally {
    safeDelete(rgba1x, rgba2x, gray2xRaw, rgba25xRaw);
    srcCanvas.width = 0;
    srcCanvas.height = 0;
  }
}

/**
 * Kết xuất ảnh nền 2.5x sắc nét (đã cắt đúng vùng nội dung phiếu) thành DataURL
 */
export function extractEnhancedDataUrlFrom25x(
  cv: CvInstance,
  pyramid: MultiResPyramid
): string {
  const scale25 = RES_25X.width / RES_1X.width;
  const rx = Math.max(0, Math.round(pyramid.contentRect1x.x * scale25));
  const ry = Math.max(0, Math.round(pyramid.contentRect1x.y * scale25));
  const rw = Math.min(
    RES_25X.width - rx,
    Math.max(1, Math.round(pyramid.contentRect1x.width * scale25))
  );
  const rh = Math.min(
    RES_25X.height - ry,
    Math.max(1, Math.round(pyramid.contentRect1x.height * scale25))
  );

  let roi: CvInstance | null = null;
  try {
    roi = pyramid.mat25x.roi(new cv.Rect(rx, ry, rw, rh));
    const canvas = document.createElement('canvas');
    canvas.width = rw;
    canvas.height = rh;
    cv.imshow(canvas, roi);
    return canvas.toDataURL('image/jpeg', 0.9);
  } finally {
    safeDelete(roi);
  }
}
