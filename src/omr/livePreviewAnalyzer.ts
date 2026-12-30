import { loadOpenCv, safeDelete, type CvInstance } from './opencvLoader';
import {
  computeVideoViewfinderCrop,
  VIEWFINDER_ASPECT_RATIO,
  type LiveViewfinderObservation,
  type MarkerBBoxSignature,
} from './liveScanLogic';

const PREVIEW_W = 276;
const PREVIEW_H = Math.round(PREVIEW_W / VIEWFINDER_ASPECT_RATIO); // 599 -> 600 px (461:1000)

interface QuickSquare {
  nx: number;
  ny: number;
  area: number;
}

/**
 * Bộ phân tích nhịp ngắm nhẹ (~180ms) trên bản thu nhỏ từ thẻ <video> dùng OpenCV.js:
 * - Kiểm tra (a) cụm mốc định vị chính (các ô vuông đen ở viền ngoài phiếu CV 1239)
 * - Kiểm tra (b) độ nét ảnh qua phương sai Laplacian (cv.Laplacian -> cv.meanStdDev)
 * - Trả về chữ ký vị trí mốc để theo dõi ổn định qua 2–3 frame liên tiếp
 * - BẮT BUỘC giải phóng mọi cv.Mat & cv.MatVector bằng safeDelete() trong finally sau mỗi frame!
 */
export class LiveViewfinderAnalyzer {
  private previewCanvas: HTMLCanvasElement | null = null;
  private previewCtx: CanvasRenderingContext2D | null = null;
  private cv: CvInstance | null = null;

  async init(): Promise<CvInstance> {
    if (!this.cv) {
      this.cv = await loadOpenCv();
    }
    if (!this.previewCanvas) {
      this.previewCanvas = document.createElement('canvas');
      this.previewCanvas.width = PREVIEW_W;
      this.previewCanvas.height = PREVIEW_H;
      this.previewCtx = this.previewCanvas.getContext('2d', {
        willReadFrequently: true,
      });
    }
    return this.cv;
  }

  analyzeVideoFrame(video: HTMLVideoElement, timestampMs: number): LiveViewfinderObservation {
    if (
      !this.cv ||
      !this.previewCanvas ||
      !this.previewCtx ||
      video.readyState < 2 ||
      video.videoWidth < 64 ||
      video.videoHeight < 64
    ) {
      return {
        markersFound: 0,
        hasRequiredCluster: false,
        laplacianVariance: 0,
        signature: null,
        timestampMs,
      };
    }

    const cv = this.cv;
    const crop = computeVideoViewfinderCrop(
      video.videoWidth,
      video.videoHeight,
      VIEWFINDER_ASPECT_RATIO
    );

    this.previewCtx.drawImage(
      video,
      crop.sx,
      crop.sy,
      crop.sw,
      crop.sh,
      0,
      0,
      PREVIEW_W,
      PREVIEW_H
    );

    let rgba: CvInstance | null = null;
    let gray: CvInstance | null = null;
    let lap: CvInstance | null = null;
    let mean: CvInstance | null = null;
    let stddev: CvInstance | null = null;
    let blur: CvInstance | null = null;
    let localDiff: CvInstance | null = null;
    let binary: CvInstance | null = null;
    let contours: CvInstance | null = null;
    let hierarchy: CvInstance | null = null;

    try {
      rgba = cv.imread(this.previewCanvas);
      gray = new cv.Mat();
      cv.cvtColor(rgba, gray, cv.COLOR_RGBA2GRAY);

      // (b) Đo độ nét ảnh qua phương sai Laplacian trên bản thu nhỏ
      lap = new cv.Mat();
      mean = new cv.Mat();
      stddev = new cv.Mat();
      cv.Laplacian(gray, lap, cv.CV_64F);
      cv.meanStdDev(lap, mean, stddev);
      const stdVal = Number((stddev.data64F as Float64Array)?.[0] ?? 0);
      const laplacianVariance = Number.isFinite(stdVal) ? stdVal * stdVal : 0;

      // (a) Phát hiện nhanh các ô vuông đen định vị lớn bằng lọc tương phản cục bộ chống bóng đổ
      blur = new cv.Mat();
      cv.GaussianBlur(gray, blur, new cv.Size(15, 15), 0, 0, cv.BORDER_REPLICATE);

      localDiff = new cv.Mat();
      cv.subtract(blur, gray, localDiff);

      const extractLargeSquares = (threshVal: number): QuickSquare[] => {
        let binLocal: CvInstance | null = null;
        let cntLocal: CvInstance | null = null;
        let hierLocal: CvInstance | null = null;
        const found: QuickSquare[] = [];
        try {
          binLocal = new cv.Mat();
          cv.threshold(localDiff, binLocal, threshVal, 255, cv.THRESH_BINARY);

          cntLocal = new cv.MatVector();
          hierLocal = new cv.Mat();
          cv.findContours(
            binLocal,
            cntLocal,
            hierLocal,
            cv.RETR_LIST,
            cv.CHAIN_APPROX_SIMPLE
          );

          const totalContours = cntLocal.size();
          const diffData = localDiff.data as Uint8Array;
          for (let i = 0; i < totalContours; i++) {
            const contour = cntLocal.get(i);
            let hull: CvInstance | null = null;
            try {
              const area = cv.contourArea(contour);
              if (area < 10 || area > 380) continue;

              const rect = cv.boundingRect(contour);
              if (rect.width < 3 || rect.height < 3) continue;
              const aspect = rect.width / rect.height;
              if (aspect < 0.6 || aspect > 1.65) continue;

              const fillRatio = area / (rect.width * rect.height);
              if (fillRatio < 0.48) continue;

              // Đảm bảo tâm ô thực sự là vùng đen đặc (loại trừ lỗ trắng bên trong khung tối)
              const cxi = Math.min(PREVIEW_W - 1, Math.max(0, Math.round(rect.x + rect.width / 2)));
              const cyi = Math.min(PREVIEW_H - 1, Math.max(0, Math.round(rect.y + rect.height / 2)));
              if (diffData[cyi * PREVIEW_W + cxi] < threshVal) continue;

              hull = new cv.Mat();
              cv.convexHull(contour, hull);
              const hullArea = cv.contourArea(hull);
              const solidity = hullArea > 0 ? area / hullArea : 0;
              if (solidity < 0.68) continue;

              const nx = (rect.x + rect.width / 2) / PREVIEW_W;
              const ny = (rect.y + rect.height / 2) / PREVIEW_H;

              const onOuterBand =
                nx < 0.28 || nx > 0.72 || (nx > 0.50 && nx < 0.78 && ny < 0.58);
              if (!onOuterBand) continue;

              found.push({ nx, ny, area });
            } finally {
              safeDelete(hull, contour);
            }
          }
        } finally {
          safeDelete(hierLocal, cntLocal, binLocal);
        }
        return found;
      };

      let largeSquares = extractLargeSquares(34);
      if (largeSquares.length < 4) {
        const soft = extractLargeSquares(22);
        if (soft.length > largeSquares.length) {
          largeSquares = soft;
        }
      }

      // Đánh giá cụm mốc định vị chính: cần >= 4 mốc lớn trải đủ ngang & dọc
      let hasRequiredCluster = false;
      let signature: MarkerBBoxSignature | null = null;

      if (largeSquares.length >= 4) {
        const minX = Math.min(...largeSquares.map((s) => s.nx));
        const maxX = Math.max(...largeSquares.map((s) => s.nx));
        const minY = Math.min(...largeSquares.map((s) => s.ny));
        const maxY = Math.max(...largeSquares.map((s) => s.ny));
        const spanX = maxX - minX;
        const spanY = maxY - minY;

        const hasLeft = largeSquares.some((s) => s.nx < 0.28);
        const hasRight = largeSquares.some((s) => s.nx > 0.72);
        const hasTop = largeSquares.some((s) => s.ny < 0.48);
        const hasBottom = largeSquares.some((s) => s.ny > 0.58);

        if (spanX >= 0.45 && spanY >= 0.42 && hasLeft && hasRight && hasTop && hasBottom) {
          hasRequiredCluster = true;
          const sumX = largeSquares.reduce((acc, s) => acc + s.nx, 0);
          const sumY = largeSquares.reduce((acc, s) => acc + s.ny, 0);
          signature = {
            minX,
            minY,
            maxX,
            maxY,
            centroidX: sumX / largeSquares.length,
            centroidY: sumY / largeSquares.length,
          };
        }
      }

      // Tính chữ ký độ sáng lưới 4x4 (16 ô, 0 extra cv.Mat) giúp phân biệt khi đặt tờ mới đè tờ cũ
      const grayData = gray.data as Uint8Array;
      const frameFingerprint: number[] = [];
      const cellW = Math.floor(PREVIEW_W / 4);
      const cellH = Math.floor(PREVIEW_H / 4);
      for (let gy = 0; gy < 4; gy++) {
        for (let gx = 0; gx < 4; gx++) {
          let sum = 0;
          let cnt = 0;
          const y0 = gy * cellH;
          const x0 = gx * cellW;
          for (let y = y0; y < y0 + cellH; y += 6) {
            const rowOff = y * PREVIEW_W;
            for (let x = x0; x < x0 + cellW; x += 6) {
              sum += grayData[rowOff + x];
              cnt++;
            }
          }
          frameFingerprint.push(cnt > 0 ? Math.round(sum / cnt) : 255);
        }
      }

      return {
        markersFound: Math.min(8, largeSquares.length),
        hasRequiredCluster,
        laplacianVariance,
        signature,
        frameFingerprint,
        timestampMs,
      };
    } finally {
      // BẮT BUỘC giải phóng mọi cv.Mat sau mỗi frame để không tràn RAM WASM trên điện thoại
      safeDelete(
        hierarchy,
        contours,
        binary,
        localDiff,
        blur,
        stddev,
        mean,
        lap,
        gray,
        rgba
      );
    }
  }

  dispose(): void {
    if (this.previewCanvas) {
      this.previewCanvas.width = 0;
      this.previewCanvas.height = 0;
      this.previewCanvas = null;
      this.previewCtx = null;
    }
  }
}

/**
 * Chụp 1 khung hình độ phân giải cao từ thẻ <video> đúng theo vùng khung ngắm 461:1000,
 * nén thành JPEG Blob (lưu thẳng vào IndexedDB, không tạo base64 lớn trong React state)
 * và giải phóng canvas tạm ngay lập tức.
 */
export async function captureHighResViewfinderBlob(
  video: HTMLVideoElement,
  quality = 0.92
): Promise<Blob> {
  if (video.readyState < 2 || video.videoWidth < 64 || video.videoHeight < 64) {
    throw new Error('Luồng camera chưa sẵn sàng khung hình hợp lệ.');
  }

  const crop = computeVideoViewfinderCrop(
    video.videoWidth,
    video.videoHeight,
    VIEWFINDER_ASPECT_RATIO
  );

  // Giới hạn chiều cao tối đa 2200px để sắc nét cho bản 2x/2.5x mà vẫn nhẹ RAM trên iPhone/Android
  const maxHeight = 2200;
  const scale = crop.sh > maxHeight ? maxHeight / crop.sh : 1;
  const outW = Math.max(1, Math.round(crop.sw * scale));
  const outH = Math.max(1, Math.round(crop.sh * scale));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    canvas.width = 0;
    canvas.height = 0;
    throw new Error('Trình duyệt không hỗ trợ Canvas 2D để chụp khung hình.');
  }

  try {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, outW, outH);
    ctx.drawImage(video, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, outW, outH);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', quality)
    );
    if (!blob) {
      throw new Error('Không thể mã hóa khung hình camera thành JPEG Blob.');
    }
    return blob;
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}
