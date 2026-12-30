import { formatVnDecimal } from '../scoring';
import {
  createEmptyPart2Answer,
  type DiagnosticBubblePoint,
  type DiagnosticMarkerPoint,
  type ExamConfig,
  type OmrBubbleDetection,
  type OmrDiagnostics,
  type OmrEngineResult,
  type OmrWarning,
  type Part1Choice,
  type SheetRotation,
  type StudentAnswers,
  type TrueFalseChoice,
} from '../types';
import {
  affineToMatrix3x3,
  applyAffine,
  applyHomography,
  computeReprojectionError,
  decideChoiceSelection,
  decideColumnAdaptiveSelection,
  dist2D,
  estimateAffine2DRansacTS,
  fitHomographyDLT,
  type Affine2x3,
  type Matrix3x3,
  type Point2D,
} from './geometryMath';
import { loadOpenCv, safeDelete, type CvInstance } from './opencvLoader';
import {
  buildMultiResPyramid,
  extractEnhancedDataUrlFrom25x,
  RES_1X,
  RES_2X,
  type ContentRect,
} from './preprocessor';
import {
  applyCalibrationToPoint,
  TEMPLATE_CV1239,
  type TemplateCalibration,
  type TemplateMarker,
} from './templateCV1239';

interface SquareCandidate {
  x: number;
  y: number;
  w: number;
  h: number;
  area: number;
  solidity: number;
  fillRatio: number;
  contrastStrength: number;
  isLarge: boolean;
}

interface CorrelationKernel {
  size: number;
  half: number;
  weights: Float32Array;
  norm: number;
}

/**
 * Tạo kernel vành khuyên (Ring) bắt tâm ô trống hoặc đĩa đặc (Disk) bắt tâm ô tô kín
 */
function buildCircleKernel(
  size: number,
  radius: number,
  kind: 'ring' | 'disk'
): CorrelationKernel {
  const oddSize = size % 2 === 1 ? size : size + 1;
  const half = Math.floor(oddSize / 2);
  const weights = new Float32Array(oddSize * oddSize);

  let sum = 0;
  let count = 0;
  for (let dy = -half; dy <= half; dy++) {
    for (let dx = -half; dx <= half; dx++) {
      const d = Math.hypot(dx, dy);
      let w = 0;
      if (kind === 'ring') {
        // Vành dương quanh bán kính r (±1.2 px), âm ở lõi bên trong & rìa ngoài
        const delta = Math.abs(d - radius);
        if (delta <= 1.25) {
          w = 1.0 - (delta / 1.4) * 0.3;
        } else if (d < radius - 1.4) {
          w = -0.45;
        } else if (d <= radius + 2.6) {
          w = -0.35;
        }
      } else {
        // Đĩa dương bên trong bán kính r, âm ở vành ngoài để khóa tâm ô tô đặc
        if (d <= radius) {
          w = 1.0;
        } else if (d <= radius + 2.5) {
          w = -0.75;
        }
      }
      weights[(dy + half) * oddSize + (dx + half)] = w;
      sum += w;
      count++;
    }
  }

  // Zero-mean và chuẩn hóa L2 để tương quan bất biến với độ sáng nền
  const mean = sum / Math.max(1, count);
  let sqSum = 0;
  for (let i = 0; i < weights.length; i++) {
    weights[i] -= mean;
    sqSum += weights[i] * weights[i];
  }
  const norm = Math.sqrt(sqSum) || 1;
  for (let i = 0; i < weights.length; i++) {
    weights[i] /= norm;
  }

  return { size: oddSize, half, weights, norm: 1 };
}

/**
 * Tính tương quan chuẩn hóa giữa ảnh xám nghịch đảo (255 - gray) và kernel tại tâm (cx, cy)
 */
function correlateAt(
  grayData: Uint8Array,
  imgW: number,
  imgH: number,
  cx: number,
  cy: number,
  kernel: CorrelationKernel
): number {
  const { size, half, weights } = kernel;
  if (cx - half < 0 || cy - half < 0 || cx + half >= imgW || cy + half >= imgH) {
    return -Infinity;
  }

  let dot = 0;
  let patchSum = 0;
  let patchSq = 0;
  const total = size * size;

  let kIdx = 0;
  for (let dy = -half; dy <= half; dy++) {
    const rowOff = (cy + dy) * imgW + (cx - half);
    for (let dx = 0; dx < size; dx++) {
      const invVal = 255 - grayData[rowOff + dx];
      dot += invVal * weights[kIdx++];
      patchSum += invVal;
      patchSq += invVal * invVal;
    }
  }

  const patchMean = patchSum / total;
  const variance = Math.max(1e-3, patchSq - total * patchMean * patchMean);
  // Tương quan kết hợp độ lớn tín hiệu nhẹ để tránh bắt nhiễu nền trắng phẳng
  const std = Math.sqrt(variance / total);
  const strengthGate = Math.min(1, std / 12);
  return (dot / Math.sqrt(variance)) * strengthGate;
}

/**
 * Tầng 3: Khóa tâm 1 ô tròn ở bản 2x (922 x 2000) bằng Ring kernel + Disk kernel (trọng số 0.85)
 * Giới hạn dịch chuyển hẹp maxShift (6 px cho Phần III, 6-7 px cho các phần khác)
 */
function snapBubbleCenter2x(
  gray2xData: Uint8Array,
  w2x: number,
  h2x: number,
  priorX: number,
  priorY: number,
  ringKernel: CorrelationKernel,
  diskKernel: CorrelationKernel,
  maxShift: number
): { x: number; y: number; shiftPx: number; score: number } {
  const baseX = Math.round(priorX);
  const baseY = Math.round(priorY);

  let bestX = baseX;
  let bestY = baseY;
  let bestScore = -Infinity;

  for (let dy = -maxShift; dy <= maxShift; dy++) {
    const cy = baseY + dy;
    for (let dx = -maxShift; dx <= maxShift; dx++) {
      if (dx * dx + dy * dy > maxShift * maxShift + 1) continue;
      const cx = baseX + dx;
      const ringScore = correlateAt(gray2xData, w2x, h2x, cx, cy, ringKernel);
      const diskScore = correlateAt(gray2xData, w2x, h2x, cx, cy, diskKernel) * 0.85;
      // Ưu tiên rất nhẹ vị trí gần tâm lý thuyết khi điểm tương quan hòa nhau
      const priorPenalty = (dx * dx + dy * dy) * 0.0015;
      const combined = Math.max(ringScore, diskScore) - priorPenalty;

      if (combined > bestScore) {
        bestScore = combined;
        bestX = cx;
        bestY = cy;
      }
    }
  }

  return {
    x: bestX,
    y: bestY,
    shiftPx: Math.hypot(bestX - priorX, bestY - priorY),
    score: bestScore,
  };
}

/**
 * Đo mức xám trung bình trong hình tròn bán kính r (px) tại tâm đã khóa trên ảnh 2x
 */
function sampleCircularMeanGray(
  grayData: Uint8Array,
  w: number,
  h: number,
  cx: number,
  cy: number,
  radiusPx: number
): number {
  const rInt = Math.ceil(radiusPx);
  const rSq = radiusPx * radiusPx;
  const x0 = Math.max(0, Math.round(cx) - rInt);
  const x1 = Math.min(w - 1, Math.round(cx) + rInt);
  const y0 = Math.max(0, Math.round(cy) - rInt);
  const y1 = Math.min(h - 1, Math.round(cy) + rInt);

  let sum = 0;
  let count = 0;
  for (let y = y0; y <= y1; y++) {
    const dy = y - cy;
    const rowOff = y * w;
    for (let x = x0; x <= x1; x++) {
      const dx = x - cx;
      if (dx * dx + dy * dy <= rSq) {
        sum += grayData[rowOff + x];
        count++;
      }
    }
  }
  return count > 0 ? sum / count : 255;
}

/**
 * Phát hiện tất cả các ô vuông đen định vị (lớn & nhỏ) trên bản 1x bằng lọc tương phản cục bộ
 * GaussianBlur(31, 31) chống bóng đổ + lọc diện tích, solidity, tỷ lệ cạnh.
 */
function detectSquareCandidates1x(
  cv: CvInstance,
  mat1x: CvInstance,
  contentRect: ContentRect
): {
  candidates: SquareCandidate[];
  localDiffData: Uint8Array;
} {
  let blur: CvInstance | null = null;
  let localDiff: CvInstance | null = null;
  let binary: CvInstance | null = null;
  let contours: CvInstance | null = null;
  let hierarchy: CvInstance | null = null;

  try {
    blur = new cv.Mat();
    cv.GaussianBlur(mat1x, blur, new cv.Size(31, 31), 0, 0, cv.BORDER_REPLICATE);

    // localDiff = blur - mat1x (điểm đen hơn nền cục bộ sẽ sáng cao -> miễn nhiễm bóng đổ)
    localDiff = new cv.Mat();
    cv.subtract(blur, mat1x, localDiff);

    const localDiffCopy = new Uint8Array(localDiff.data);

    // Kích thước kỳ vọng của mốc lớn (~31px @1164w -> ~12.3px @461w, area ~150px2)
    // và mốc nhỏ (~15.5px @1164w -> ~6.1px @461w, area ~37px2)
    const widthScale = contentRect.width / 461;
    const areaScale = widthScale * widthScale;
    const minSmallArea = Math.max(12, Math.round(16 * areaScale));
    const maxLargeArea = Math.round(520 * areaScale);
    const largeThresholdArea = Math.round(85 * areaScale);

    const extractAtThreshold = (threshVal: number): SquareCandidate[] => {
      const found: SquareCandidate[] = [];
      let binLocal: CvInstance | null = null;
      let cntLocal: CvInstance | null = null;
      let hierLocal: CvInstance | null = null;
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

        const diffData = localDiff.data as Uint8Array;
        const diffCols = localDiff.cols as number;
        const diffRows = localDiff.rows as number;

        for (let i = 0; i < cntLocal.size(); i++) {
          const contour = cntLocal.get(i);
          let hull: CvInstance | null = null;
          try {
            const area = cv.contourArea(contour);
            if (area < minSmallArea || area > maxLargeArea) continue;

            const rect = cv.boundingRect(contour);
            if (rect.width < 3 || rect.height < 3) continue;
            const aspect = rect.width / rect.height;
            if (aspect < 0.62 || aspect > 1.6) continue;

            const fillRatio = area / (rect.width * rect.height);
            if (fillRatio < 0.56) continue;

            // Đảm bảo tâm ô thực sự là mốc đen đặc (tránh lỗ trắng bên trong viền bàn tối)
            const cxi = Math.min(diffCols - 1, Math.max(0, Math.round(rect.x + rect.width / 2)));
            const cyi = Math.min(diffRows - 1, Math.max(0, Math.round(rect.y + rect.height / 2)));
            if (diffData[cyi * diffCols + cxi] < threshVal) continue;

            hull = new cv.Mat();
            cv.convexHull(contour, hull);
            const hullArea = cv.contourArea(hull);
            const solidity = hullArea > 0 ? area / hullArea : 0;
            if (solidity < 0.72) continue;

            // Tính tâm chính xác có trọng số theo độ tương phản cục bộ trong bounding box
            let sumW = 0;
            let sumX = 0;
            let sumY = 0;
            const xEnd = Math.min(RES_1X.width - 1, rect.x + rect.width);
            const yEnd = Math.min(RES_1X.height - 1, rect.y + rect.height);
            for (let y = Math.max(0, rect.y); y <= yEnd; y++) {
              const ro = y * RES_1X.width;
              for (let x = Math.max(0, rect.x); x <= xEnd; x++) {
                const v = localDiffCopy[ro + x];
                if (v >= threshVal) {
                  sumW += v;
                  sumX += x * v;
                  sumY += y * v;
                }
              }
            }
            const cx = sumW > 0 ? sumX / sumW : rect.x + rect.width / 2;
            const cy = sumW > 0 ? sumY / sumW : rect.y + rect.height / 2;
            const contrastStrength = sumW / Math.max(1, area);

            found.push({
              x: cx,
              y: cy,
              w: rect.width,
              h: rect.height,
              area,
              solidity,
              fillRatio,
              contrastStrength,
              isLarge: area >= largeThresholdArea && Math.min(rect.width, rect.height) >= 8 * widthScale,
            });
          } finally {
            safeDelete(hull, contour);
          }
        }
      } finally {
        safeDelete(hierLocal, cntLocal, binLocal);
      }
      return found;
    };

    let candidates = extractAtThreshold(36);
    if (candidates.filter((c) => c.isLarge).length < 4) {
      // Thử ngưỡng thấp hơn nếu ảnh chụp mờ hoặc thiếu tương phản
      const soft = extractAtThreshold(22);
      if (soft.length > candidates.length) {
        candidates = soft;
      }
    }

    return { candidates, localDiffData: localDiffCopy };
  } finally {
    safeDelete(hierarchy, contours, binary, localDiff, blur);
  }
}

/**
 * Tính Homography bằng OpenCV RANSAC (hoặc fallback DLT nếu < 4 inliers)
 */
function solveHomographyCv(
  cv: CvInstance,
  srcPts: Point2D[],
  dstPts: Point2D[],
  ransacReprojThresh = 4.0
): Matrix3x3 | null {
  const n = Math.min(srcPts.length, dstPts.length);
  if (n < 4) return null;

  let srcMat: CvInstance | null = null;
  let dstMat: CvInstance | null = null;
  let mask: CvInstance | null = null;
  let Hmat: CvInstance | null = null;

  try {
    const srcFlat: number[] = [];
    const dstFlat: number[] = [];
    for (let i = 0; i < n; i++) {
      srcFlat.push(srcPts[i].x, srcPts[i].y);
      dstFlat.push(dstPts[i].x, dstPts[i].y);
    }

    srcMat = cv.matFromArray(n, 1, cv.CV_32FC2, srcFlat);
    dstMat = cv.matFromArray(n, 1, cv.CV_32FC2, dstFlat);
    mask = new cv.Mat();
    Hmat = cv.findHomography(srcMat, dstMat, cv.RANSAC, ransacReprojThresh, mask);

    if (Hmat && !Hmat.empty() && Hmat.rows === 3 && Hmat.cols === 3) {
      const d = Hmat.data64F as Float64Array;
      const arr: Matrix3x3 = [
        d[0], d[1], d[2],
        d[3], d[4], d[5],
        d[6], d[7], d[8],
      ];
      if (arr.every((v) => Number.isFinite(v))) {
        return arr;
      }
    }
    return fitHomographyDLT(srcPts, dstPts);
  } catch {
    return fitHomographyDLT(srcPts, dstPts);
  } finally {
    safeDelete(Hmat, mask, dstMat, srcMat);
  }
}

/**
 * Tính phép biến đổi Affine 2D có RANSAC cho Phần III:
 * Tự động kiểm tra runtime `cv.estimateAffine2D`, nếu thiếu sẽ dùng bộ giải 3 điểm RANSAC thuần TypeScript!
 */
function solveAffine2DRansac(
  cv: CvInstance,
  srcPts: Point2D[],
  dstPts: Point2D[],
  ransacThreshPx = 3.0
): { matrix: Affine2x3; usedTsFallback: boolean } | null {
  const n = Math.min(srcPts.length, dstPts.length);
  if (n < 3) return null;

  if (typeof cv.estimateAffine2D === 'function') {
    let srcMat: CvInstance | null = null;
    let dstMat: CvInstance | null = null;
    let inliers: CvInstance | null = null;
    let Mmat: CvInstance | null = null;
    try {
      const srcFlat: number[] = [];
      const dstFlat: number[] = [];
      for (let i = 0; i < n; i++) {
        srcFlat.push(srcPts[i].x, srcPts[i].y);
        dstFlat.push(dstPts[i].x, dstPts[i].y);
      }
      srcMat = cv.matFromArray(n, 1, cv.CV_32FC2, srcFlat);
      dstMat = cv.matFromArray(n, 1, cv.CV_32FC2, dstFlat);
      inliers = new cv.Mat();
      Mmat = cv.estimateAffine2D(
        srcMat,
        dstMat,
        inliers,
        cv.RANSAC,
        ransacThreshPx
      );

      if (Mmat && !Mmat.empty() && Mmat.rows === 2 && Mmat.cols === 3) {
        const d = Mmat.data64F as Float64Array;
        const arr: Affine2x3 = [d[0], d[1], d[2], d[3], d[4], d[5]];
        if (arr.every((v) => Number.isFinite(v))) {
          return { matrix: arr, usedTsFallback: false };
        }
      }
    } catch {
      // Rơi xuống bộ giải TS thuần bên dưới
    } finally {
      safeDelete(Mmat, inliers, dstMat, srcMat);
    }
  }

  const tsRes = estimateAffine2DRansacTS(srcPts, dstPts, ransacThreshPx);
  if (!tsRes) return null;
  return { matrix: tsRes.matrix, usedTsFallback: true };
}

/**
 * Tìm ứng viên mốc gần nhất trong cửa sổ tìm kiếm (hỗ trợ bán kính bất đối xứng rx, ry)
 */
function findNearestCandidate(
  expected: Point2D,
  candidates: SquareCandidate[],
  rx: number,
  ry: number,
  preferLarge?: boolean
): SquareCandidate | null {
  let best: SquareCandidate | null = null;
  let bestNormDist = Infinity;

  for (const c of candidates) {
    if (preferLarge !== undefined && c.isLarge !== preferLarge) continue;
    const dx = Math.abs(c.x - expected.x);
    const dy = Math.abs(c.y - expected.y);
    if (dx > rx || dy > ry) continue;

    const normDist = Math.hypot(dx / Math.max(1, rx), dy / Math.max(1, ry));
    if (normDist < bestNormDist) {
      bestNormDist = normDist;
      best = c;
    }
  }

  return best;
}

/**
 * Tầng 1: Khớp các mốc đen lớn toàn cục (kèm cơ chế fallback dùng mốc trong khi mất mép hoặc bị bóng che)
 */
function registerGlobalHomography(
  cv: CvInstance,
  candidates: SquareCandidate[],
  contentRect: ContentRect
): {
  H: Matrix3x3;
  matchedLarge: Array<{ marker: TemplateMarker; detected: Point2D }>;
  usedFallback: boolean;
  clippedEdge: boolean;
} {
  const largeCands = candidates.filter((c) => c.isLarge);

  // Ánh xạ khởi tạo từ tọa độ mẫu [0..1] sang vùng nội dung ảnh 1x
  const initMap = (pt: Point2D): Point2D => ({
    x: contentRect.x + pt.x * contentRect.width,
    y: contentRect.y + pt.y * contentRect.height,
  });

  // Nếu ảnh chụp nghiêng/thu nhỏ có đủ mốc lớn -> ước lượng bbox của cụm mốc lớn để tăng khả năng bắt
  let bboxMap = initMap;
  if (largeCands.length >= 4) {
    const minX = Math.min(...largeCands.map((c) => c.x));
    const maxX = Math.max(...largeCands.map((c) => c.x));
    const minY = Math.min(...largeCands.map((c) => c.y));
    const maxY = Math.max(...largeCands.map((c) => c.y));
    const spanX = maxX - minX;
    const spanY = maxY - minY;
    // Chỉ dùng bbox cụm mốc khi cụm mốc chiếm tỷ lệ hợp lý (>= 55% chiều rộng & >= 55% chiều cao nội dung)
    if (spanX > contentRect.width * 0.55 && spanY > contentRect.height * 0.55) {
      const tplMinX = 0.03222;
      const tplMaxX = 0.96392;
      const tplMinY = 0.0272;
      const tplMaxY = 0.97457;
      bboxMap = (pt: Point2D): Point2D => ({
        x: minX + ((pt.x - tplMinX) / (tplMaxX - tplMinX)) * spanX,
        y: minY + ((pt.y - tplMinY) / (tplMaxY - tplMinY)) * spanY,
      });
    }
  }

  const matchLargeWithMapper = (mapper: (p: Point2D) => Point2D, rx: number, ry: number) => {
    const pairs: Array<{ marker: TemplateMarker; detected: Point2D }> = [];
    const used = new Set<SquareCandidate>();
    for (const m of TEMPLATE_CV1239.largeMarkers) {
      const exp = mapper(m);
      const pool = largeCands.filter((c) => !used.has(c));
      const hit = findNearestCandidate(exp, pool, rx, ry, true);
      if (hit) {
        used.add(hit);
        pairs.push({ marker: m, detected: { x: hit.x, y: hit.y } });
      }
    }
    return pairs;
  };

  let matchedLarge = matchLargeWithMapper(bboxMap, 34, 42);
  if (matchedLarge.length < 4) {
    const alt = matchLargeWithMapper(initMap, 44, 52);
    if (alt.length > matchedLarge.length) matchedLarge = alt;
  }

  let usedFallback = false;
  let H: Matrix3x3 | null = null;

  if (matchedLarge.length >= 4) {
    H = solveHomographyCv(
      cv,
      matchedLarge.map((p) => ({ x: p.marker.x, y: p.marker.y })),
      matchedLarge.map((p) => p.detected),
      4.5
    );
  }

  // Kiểm tra thiếu mép (ví dụ mất cột Mã đề bên phải: thiếu cả L_TR, L_MR, L_BR)
  const foundIds = new Set(matchedLarge.map((m) => m.marker.id));
  const missingRightEdge =
    !foundIds.has('L_TR') && !foundIds.has('L_MR') && !foundIds.has('L_BR');
  const missingLeftEdge =
    !foundIds.has('L_TL') && !foundIds.has('L_ML') && !foundIds.has('L_BL');
  const clippedEdge = missingRightEdge || missingLeftEdge;

  // Fallback: Nếu mất >= 2 mốc lớn, mất mép hoặc sai số toàn cục cao -> đăng ký lại kết hợp mốc trong!
  const currentErr =
    H && matchedLarge.length >= 4
      ? computeReprojectionError(
          matchedLarge.map((p) => ({ x: p.marker.x, y: p.marker.y })),
          matchedLarge.map((p) => p.detected),
          (pt) => applyHomography(H!, pt)
        ).rmsPx
      : 99;

  if (!H || matchedLarge.length < 6 || clippedEdge || currentErr > 3.5) {
    const roughMapper = H ? (pt: Point2D) => applyHomography(H!, pt) : initMap;
    const innerPool = [
      ...TEMPLATE_CV1239.sbdMdInnerMarkers,
      ...TEMPLATE_CV1239.part1Markers,
      ...TEMPLATE_CV1239.part2Markers,
      ...TEMPLATE_CV1239.part3Markers,
    ];
    const combinedSrc: Point2D[] = matchedLarge.map((p) => ({
      x: p.marker.x,
      y: p.marker.y,
    }));
    const combinedDst: Point2D[] = matchedLarge.map((p) => p.detected);

    for (const im of innerPool) {
      const exp = roughMapper(im);
      const hit = findNearestCandidate(exp, candidates, 18, 16, false);
      if (hit) {
        combinedSrc.push({ x: im.x, y: im.y });
        combinedDst.push({ x: hit.x, y: hit.y });
      }
    }

    if (combinedSrc.length >= 4) {
      const Hfallback = solveHomographyCv(cv, combinedSrc, combinedDst, 3.5);
      if (Hfallback) {
        H = Hfallback;
        if (matchedLarge.length < 6 || clippedEdge) {
          usedFallback = true;
        }
      }
    }
  }

  // Fallback cuối cùng: ma trận chiếu thẳng vào contentRect nếu ảnh hoàn toàn không có mốc
  if (!H) {
    usedFallback = true;
    H = [
      contentRect.width, 0, contentRect.x,
      0, contentRect.height, contentRect.y,
      0, 0, 1,
    ];
  }

  return { H, matchedLarge, usedFallback, clippedEdge };
}

/**
 * Chuyển tọa độ pixel bản 1x (461x1000) sang tọa độ chuẩn hóa [0..1] của ảnh gốc
 */
function toImageNorm(pt1x: Point2D, contentRect: ContentRect): Point2D {
  return {
    x: (pt1x.x - contentRect.x) / Math.max(1, contentRect.width),
    y: (pt1x.y - contentRect.y) / Math.max(1, contentRect.height),
  };
}

/**
 * Chạy toàn bộ lõi nhận diện OMR 3 tầng OpenCV.js trên 1 trang phiếu trả lời CV 1239
 */
export async function scanSheetWithOpenCv(params: {
  imageDataUrl: string;
  rotation: SheetRotation;
  config: ExamConfig;
  calibration?: TemplateCalibration;
  includeEnhancedImage?: boolean;
}): Promise<OmrEngineResult> {
  const startTime = performance.now();
  const cv = await loadOpenCv();
  const pyramid = await buildMultiResPyramid(cv, params.imageDataUrl, params.rotation);

  try {
    const { mat1x, mat2x, contentRect1x } = pyramid;
    const gray2xData = new Uint8Array(mat2x.data);
    const w2x = RES_2X.width;
    const h2x = RES_2X.height;

    // Bước 1: Lọc tương phản cục bộ tìm toàn bộ ứng viên mốc đen
    const { candidates } = detectSquareCandidates1x(cv, mat1x, contentRect1x);

    // Tầng 1: Global Homography (+ fallback khi mất mép hoặc che bóng)
    const tier1 = registerGlobalHomography(cv, candidates, contentRect1x);
    const H_global = tier1.H;

    // Danh sách diagnostic markers (ghi nhận toàn bộ 31 mốc)
    const diagMarkers: DiagnosticMarkerPoint[] = [];
    const matchedLargeMap = new Map<string, Point2D>();
    for (const pair of tier1.matchedLarge) {
      matchedLargeMap.set(pair.marker.id, pair.detected);
    }

    for (const m of TEMPLATE_CV1239.largeMarkers) {
      const exp1x = applyHomography(H_global, m);
      const det1x = matchedLargeMap.get(m.id);
      const errPx = det1x ? dist2D(exp1x, det1x) : 0;
      const detNorm = toImageNorm(det1x ?? exp1x, contentRect1x);
      const expNorm = toImageNorm(exp1x, contentRect1x);
      diagMarkers.push({
        id: m.id,
        group: 'large',
        detectedNormX: detNorm.x,
        detectedNormY: detNorm.y,
        expectedNormX: expNorm.x,
        expectedNormY: expNorm.y,
        errorPx1x: errPx,
        found: Boolean(det1x),
      });
    }

    // Helper tìm mốc vùng và cập nhật diagMarkers
    const matchRegionalMarkers = (
      markers: TemplateMarker[],
      radiusForMarker: (m: TemplateMarker) => { rx: number; ry: number }
    ) => {
      const src: Point2D[] = [];
      const dst: Point2D[] = [];
      const foundList: Array<{ marker: TemplateMarker; detected: Point2D; expected: Point2D }> = [];

      for (const m of markers) {
        const exp1x = applyHomography(H_global, m);
        const { rx, ry } = radiusForMarker(m);
        const hit = findNearestCandidate(exp1x, candidates, rx, ry, false);
        if (hit) {
          const det = { x: hit.x, y: hit.y };
          src.push({ x: m.x, y: m.y });
          dst.push(det);
          foundList.push({ marker: m, detected: det, expected: exp1x });
        } else {
          const expNorm = toImageNorm(exp1x, contentRect1x);
          diagMarkers.push({
            id: m.id,
            group: m.group,
            detectedNormX: expNorm.x,
            detectedNormY: expNorm.y,
            expectedNormX: expNorm.x,
            expectedNormY: expNorm.y,
            errorPx1x: 0,
            found: false,
          });
        }
      }
      return { src, dst, foundList };
    };

    // === TẦNG 2: REGIONAL ALIGNMENT ===

    // 2A. Vùng SBD & Mã đề (H_md): 4 mốc lớn bao quanh + 2 mốc dọc giữa SBD và Mã đề
    const smMatch = matchRegionalMarkers(TEMPLATE_CV1239.sbdMdInnerMarkers, () => ({
      rx: 10,
      ry: 8,
    }));
    const mdSrc: Point2D[] = [...smMatch.src];
    const mdDst: Point2D[] = [...smMatch.dst];
    for (const id of ['L_TM', 'L_TR', 'L_MM', 'L_MR']) {
      const det = matchedLargeMap.get(id);
      const tpl = TEMPLATE_CV1239.largeMarkers.find((m) => m.id === id);
      if (det && tpl) {
        mdSrc.push({ x: tpl.x, y: tpl.y });
        mdDst.push(det);
      }
    }
    const H_md =
      (mdSrc.length >= 4 ? solveHomographyCv(cv, mdSrc, mdDst, 3.0) : null) ?? H_global;
    const metaErr = computeReprojectionError(mdSrc, mdDst, (p) => applyHomography(H_md, p));
    for (const item of smMatch.foundList) {
      const proj = applyHomography(H_md, item.marker);
      const detNorm = toImageNorm(item.detected, contentRect1x);
      const expNorm = toImageNorm(proj, contentRect1x);
      diagMarkers.push({
        id: item.marker.id,
        group: 'sbd_md',
        detectedNormX: detNorm.x,
        detectedNormY: detNorm.y,
        expectedNormX: expNorm.x,
        expectedNormY: expNorm.y,
        errorPx1x: dist2D(proj, item.detected),
        found: true,
      });
    }

    // 2B. Vùng Phần I (H_p1): 6 mốc nhỏ kẹp trên/dưới
    const p1Match = matchRegionalMarkers(TEMPLATE_CV1239.part1Markers, () => ({
      rx: 10,
      ry: 8,
    }));
    const p1Src = [...p1Match.src];
    const p1Dst = [...p1Match.dst];
    // Nếu tìm được đủ 6 mốc nhỏ, ưu tiên dùng 6 mốc nhỏ; nếu thiếu bổ sung thêm L_ML, L_MR
    if (p1Src.length < 4) {
      for (const id of ['L_ML', 'L_MR', 'L_BL', 'L_BR']) {
        const det = matchedLargeMap.get(id);
        const tpl = TEMPLATE_CV1239.largeMarkers.find((m) => m.id === id);
        if (det && tpl) {
          p1Src.push({ x: tpl.x, y: tpl.y });
          p1Dst.push(det);
        }
      }
    }
    const H_p1 =
      (p1Src.length >= 4 ? solveHomographyCv(cv, p1Src, p1Dst, 3.0) : null) ?? H_global;
    const p1Err = computeReprojectionError(p1Src, p1Dst, (p) => applyHomography(H_p1, p));
    for (const item of p1Match.foundList) {
      const proj = applyHomography(H_p1, item.marker);
      const detNorm = toImageNorm(item.detected, contentRect1x);
      const expNorm = toImageNorm(proj, contentRect1x);
      diagMarkers.push({
        id: item.marker.id,
        group: 'part1',
        detectedNormX: detNorm.x,
        detectedNormY: detNorm.y,
        expectedNormX: expNorm.x,
        expectedNormY: expNorm.y,
        errorPx1x: dist2D(proj, item.detected),
        found: true,
      });
    }

    // 2C. Vùng Phần II (H_p2): 6 mốc nhỏ kẹp trên/dưới
    const p2Match = matchRegionalMarkers(TEMPLATE_CV1239.part2Markers, () => ({
      rx: 10,
      ry: 5,
    }));
    const p2Src = [...p2Match.src];
    const p2Dst = [...p2Match.dst];
    if (p2Src.length < 4) {
      for (const id of ['L_ML', 'L_MR', 'L_BL', 'L_BR']) {
        const det = matchedLargeMap.get(id);
        const tpl = TEMPLATE_CV1239.largeMarkers.find((m) => m.id === id);
        if (det && tpl) {
          p2Src.push({ x: tpl.x, y: tpl.y });
          p2Dst.push(det);
        }
      }
    }
    const H_p2 =
      (p2Src.length >= 4 ? solveHomographyCv(cv, p2Src, p2Dst, 3.0) : null) ?? H_global;
    const p2Err = computeReprojectionError(p2Src, p2Dst, (p) => applyHomography(H_p2, p));
    for (const item of p2Match.foundList) {
      const proj = applyHomography(H_p2, item.marker);
      const detNorm = toImageNorm(item.detected, contentRect1x);
      const expNorm = toImageNorm(proj, contentRect1x);
      diagMarkers.push({
        id: item.marker.id,
        group: 'part2',
        detectedNormX: detNorm.x,
        detectedNormY: detNorm.y,
        expectedNormX: expNorm.x,
        expectedNormY: expNorm.y,
        errorPx1x: dist2D(proj, item.detected),
        found: true,
      });
    }

    // 2D. Vùng Phần III (M_p3): BẮT BUỘC Affine 2D có RANSAC + bán kính tìm kiếm bất đối xứng!
    // Hàng mốc trên: rx_s = 9, ry_s = 3 (hẹp chiều dọc để tuyệt đối không nhảy lên mốc dưới Phần II)
    // Hàng mốc dưới: rx_s = 10, ry_s = 10
    const p3Match = matchRegionalMarkers(TEMPLATE_CV1239.part3Markers, (m) =>
      m.row === 'top' ? { rx: 9, ry: 3 } : { rx: 10, ry: 10 }
    );
    const p3AffineRes = solveAffine2DRansac(cv, p3Match.src, p3Match.dst, 3.0);
    let M_p3: Affine2x3 | null = p3AffineRes?.matrix ?? null;
    let usedTsAffineRansac = p3AffineRes?.usedTsFallback ?? false;

    if (!M_p3 && p3Match.src.length < 3) {
      // Bổ sung mốc góc dưới nếu mốc nhỏ P.III bị mờ nặng
      const extSrc = [...p3Match.src];
      const extDst = [...p3Match.dst];
      for (const id of ['L_BL', 'L_BR', 'L_ML', 'L_MR']) {
        const det = matchedLargeMap.get(id);
        const tpl = TEMPLATE_CV1239.largeMarkers.find((m) => m.id === id);
        if (det && tpl) {
          extSrc.push({ x: tpl.x, y: tpl.y });
          extDst.push(det);
        }
      }
      const fallbackAff = solveAffine2DRansac(cv, extSrc, extDst, 3.5);
      if (fallbackAff) {
        M_p3 = fallbackAff.matrix;
        usedTsAffineRansac = fallbackAff.usedTsFallback;
      }
    }

    const H_p3: Matrix3x3 = M_p3 ? affineToMatrix3x3(M_p3) : H_global;
    const p3Err = computeReprojectionError(p3Match.src, p3Match.dst, (p) =>
      M_p3 ? applyAffine(M_p3, p) : applyHomography(H_global, p)
    );
    for (const item of p3Match.foundList) {
      const proj = M_p3 ? applyAffine(M_p3, item.marker) : applyHomography(H_global, item.marker);
      const detNorm = toImageNorm(item.detected, contentRect1x);
      const expNorm = toImageNorm(proj, contentRect1x);
      diagMarkers.push({
        id: item.marker.id,
        group: 'part3',
        detectedNormX: detNorm.x,
        detectedNormY: detNorm.y,
        expectedNormX: expNorm.x,
        expectedNormY: expNorm.y,
        errorPx1x: dist2D(proj, item.detected),
        found: true,
      });
    }

    // Tổng hợp sai số tái chiếu toàn phiếu trên bản 1x (mục tiêu < 2,0 px)
    const foundDiagMarkers = diagMarkers.filter((m) => m.found);
    const overallRmsPx =
      foundDiagMarkers.length > 0
        ? Math.sqrt(
            foundDiagMarkers.reduce((s, m) => s + m.errorPx1x * m.errorPx1x, 0) /
              foundDiagMarkers.length
          )
        : 9.9;
    const maxMarkerErrorPx =
      foundDiagMarkers.length > 0
        ? Math.max(...foundDiagMarkers.map((m) => m.errorPx1x))
        : 9.9;

    // === TẦNG 3: PER-BUBBLE CENTER SNAPPING TRÊN BẢN 2X (922 x 2000) ===

    // Ước lượng tỷ lệ chiều ngang phiếu trên bản 2x để tự nhân tỷ lệ kernel nếu chụp cận
    const pLeft1x = applyHomography(H_global, { x: 0.03222, y: 0.5 });
    const pRight1x = applyHomography(H_global, { x: 0.96392, y: 0.5 });
    const detectedSheetWidth2x = (dist2D(pLeft1x, pRight1x) / (0.96392 - 0.03222)) * 2;
    const kernelScale = Math.max(0.72, Math.min(1.8, detectedSheetWidth2x / 922));

    const mainSize = Math.max(15, Math.round(21 * kernelScale) | 1);
    const metaSize = Math.max(13, Math.round(17 * kernelScale) | 1);

    const ringMain = buildCircleKernel(mainSize, 7.0 * kernelScale, 'ring');
    const diskMain = buildCircleKernel(mainSize, 6.5 * kernelScale, 'disk');
    const ringMeta = buildCircleKernel(metaSize, 5.5 * kernelScale, 'ring');
    const diskMeta = buildCircleKernel(metaSize, 5.0 * kernelScale, 'disk');

    const radiusSampleMain = Math.max(3.5, 5.0 * kernelScale);
    const radiusSampleCol = Math.max(3.0, 4.0 * kernelScale);

    const warnings: OmrWarning[] = [];
    const bubbleDetections: OmrBubbleDetection[] = [];
    const diagBubbles: DiagnosticBubblePoint[] = [];

    if (tier1.clippedEdge) {
      warnings.push({
        code: 'CLIPPED',
        message: 'Ảnh phiếu bị mất mép hoặc khuất mốc định vị viền ngoài, cần đối chiếu lại.',
        section: 'meta',
        confidence: 0.5,
      });
    }

    if (overallRmsPx >= 2.0) {
      warnings.push({
        code: 'LOW_CONFIDENCE',
        message: `Sai số tái chiếu ${formatVnDecimal(overallRmsPx, 2)} px (≥ 2,00 px) — Cần kiểm tra lại ảnh phiếu.`,
        section: 'meta',
        confidence: 0.55,
      });
    }

    // Helper chiếu & khóa tâm 1 ô tròn ở bản 2x
    const readSnappedBubble = (
      tplPt: Point2D,
      region: 'meta' | 'part1' | 'part2' | 'part3',
      Hreg: Matrix3x3,
      ringK: CorrelationKernel,
      diskK: CorrelationKernel,
      maxShift2x: number,
      sampleR: number
    ) => {
      const calPt = applyCalibrationToPoint(tplPt, region, params.calibration);
      const pt1x = applyHomography(Hreg, calPt);
      const prior2x = { x: pt1x.x * 2, y: pt1x.y * 2 };
      const snapped = snapBubbleCenter2x(
        gray2xData,
        w2x,
        h2x,
        prior2x.x,
        prior2x.y,
        ringK,
        diskK,
        maxShift2x
      );
      const meanGray = sampleCircularMeanGray(
        gray2xData,
        w2x,
        h2x,
        snapped.x,
        snapped.y,
        sampleR
      );
      const normSnapped = toImageNorm({ x: snapped.x / 2, y: snapped.y / 2 }, contentRect1x);
      const normPrior = toImageNorm(pt1x, contentRect1x);
      return {
        meanGray,
        normSnapped,
        normPrior,
        shiftPx2x: snapped.shiftPx,
      };
    };

    // --- 1. ĐỌC SỐ BÁO DANH (8 cột x 10 số 0..9) ---
    const sbdDigits: string[] = [];
    let sbdDoubleCount = 0;
    for (let col = 0; col < TEMPLATE_CV1239.grid.sbd.colX.length; col++) {
      const cx = TEMPLATE_CV1239.grid.sbd.colX[col];
      const samples = TEMPLATE_CV1239.grid.sbd.rowY.map((cy) =>
        readSnappedBubble({ x: cx, y: cy }, 'meta', H_md, ringMeta, diskMeta, 6, radiusSampleCol)
      );
      const decision = decideColumnAdaptiveSelection(
        samples.map((s) => s.meanGray),
        10,
        6
      );
      if (decision.status === 'OK' && decision.selectedIndex >= 0) {
        sbdDigits.push(String(decision.selectedIndex));
      } else if (decision.status === 'WARN_DOUBLE') {
        sbdDoubleCount++;
        sbdDigits.push(String(decision.selectedIndex));
      } else {
        sbdDigits.push('');
      }

      samples.forEach((s, digitIdx) => {
        diagBubbles.push({
          section: 'sbd',
          label: `SBD[${col + 1}]=${digitIdx}`,
          normX: s.normSnapped.x,
          normY: s.normSnapped.y,
          priorNormX: s.normPrior.x,
          priorNormY: s.normPrior.y,
          shiftPx2x: s.shiftPx2x,
          meanGray: s.meanGray,
          selected: decision.selectedIndex === digitIdx,
          flagged:
            decision.status === 'WARN_DOUBLE' && decision.selectedIndex === digitIdx
              ? 'WARN_DOUBLE'
              : undefined,
        });
      });
    }
    const detectedSbd = sbdDigits.join('');
    if (detectedSbd.length === 0) {
      warnings.push({
        code: 'MISSING_SBD',
        message: 'Chưa nhận diện được Số báo danh trên phiếu.',
        section: 'meta',
      });
    } else if (sbdDoubleCount > 0) {
      warnings.push({
        code: 'WARN_DOUBLE',
        message: `Số báo danh có ${sbdDoubleCount} cột tô đúp hoặc tô mờ, cần kiểm tra.`,
        section: 'meta',
      });
    }

    // --- 2. ĐỌC MÃ ĐỀ THI (4 cột x 10 số 0..9) ---
    const mdDigits: string[] = [];
    let mdMissingCols = 0;
    let mdDoubleCols = 0;
    for (let col = 0; col < TEMPLATE_CV1239.grid.examCode.colX.length; col++) {
      const cx = TEMPLATE_CV1239.grid.examCode.colX[col];
      const samples = TEMPLATE_CV1239.grid.examCode.rowY.map((cy) =>
        readSnappedBubble({ x: cx, y: cy }, 'meta', H_md, ringMeta, diskMeta, 6, radiusSampleCol)
      );
      const decision = decideColumnAdaptiveSelection(
        samples.map((s) => s.meanGray),
        10,
        6
      );
      if (decision.status === 'OK' && decision.selectedIndex >= 0) {
        mdDigits.push(String(decision.selectedIndex));
      } else if (decision.status === 'WARN_DOUBLE') {
        mdDoubleCols++;
        mdDigits.push(String(decision.selectedIndex));
      } else {
        mdMissingCols++;
        mdDigits.push('');
      }

      samples.forEach((s, digitIdx) => {
        diagBubbles.push({
          section: 'examCode',
          label: `MD[${col + 1}]=${digitIdx}`,
          normX: s.normSnapped.x,
          normY: s.normSnapped.y,
          priorNormX: s.normPrior.x,
          priorNormY: s.normPrior.y,
          shiftPx2x: s.shiftPx2x,
          meanGray: s.meanGray,
          selected: decision.selectedIndex === digitIdx,
          flagged:
            decision.status === 'WARN_DOUBLE' && decision.selectedIndex === digitIdx
              ? 'WARN_DOUBLE'
              : undefined,
        });
      });
    }
    const detectedExamCode = mdDigits.join('');
    if (mdMissingCols > 0 || mdDoubleCols > 0 || !params.config.examCodes.includes(detectedExamCode)) {
      warnings.push({
        code: 'ERR_CODE',
        message:
          mdMissingCols > 0
            ? `Mã đề đọc được "${detectedExamCode || '(trống)'}" bị thiếu ${mdMissingCols} cột.`
            : mdDoubleCols > 0
              ? `Mã đề "${detectedExamCode}" có ${mdDoubleCols} cột tô đúp, cần kiểm tra.`
              : `Mã đề "${detectedExamCode}" không nằm trong danh sách mã đề hợp lệ (${params.config.examCodes.join(', ')}).`,
        section: 'meta',
      });
    }

    // --- 3. ĐỌC PHẦN I (1..part1Count x A/B/C/D) ---
    const answers: StudentAnswers = { part1: {}, part2: {}, part3: {} };
    const p1Opts: Part1Choice[] = ['A', 'B', 'C', 'D'];
    let confidenceSum = 0;
    let confidenceCount = 0;

    for (let q = 1; q <= Math.min(40, params.config.part1Count); q++) {
      const blockIdx = Math.floor((q - 1) / 10);
      const rowIdx = (q - 1) % 10;
      const cy = TEMPLATE_CV1239.grid.part1.rowY[rowIdx];
      const colXs = TEMPLATE_CV1239.grid.part1.blocksColX[blockIdx];

      const samples = colXs.map((cx) =>
        readSnappedBubble({ x: cx, y: cy }, 'part1', H_p1, ringMain, diskMain, 7, radiusSampleMain)
      );
      const decision = decideChoiceSelection(
        samples.map((s) => s.meanGray),
        10,
        14
      );

      const picked: Part1Choice =
        decision.status === 'OK' && decision.selectedIndex >= 0
          ? p1Opts[decision.selectedIndex]
          : '';
      answers.part1[q] = picked;
      confidenceSum += decision.confidence;
      confidenceCount++;

      if (decision.status === 'WARN_DOUBLE') {
        warnings.push({
          code: 'WARN_DOUBLE',
          message: `Phần I – Câu ${q}: phát hiện tô đúp (chênh lệch ${formatVnDecimal(decision.gapToSecond, 1)} mức xám < 10).`,
          section: 'part1',
          questionNumber: q,
          confidence: decision.confidence,
        });
      } else if (decision.status === 'BLANK') {
        warnings.push({
          code: 'BLANK',
          message: `Phần I – Câu ${q}: bỏ trống chưa tô.`,
          section: 'part1',
          questionNumber: q,
          confidence: decision.confidence,
        });
      }

      bubbleDetections.push({
        section: 'part1',
        questionNumber: q,
        detectedValue: picked,
        confidence: decision.confidence,
        fillRatio: Math.max(0, Math.min(1, (255 - decision.minGray) / 255)),
        ambiguous: decision.status === 'WARN_DOUBLE',
      });

      samples.forEach((s, optIdx) => {
        diagBubbles.push({
          section: 'part1',
          label: `P1-C${q}-${p1Opts[optIdx]}`,
          normX: s.normSnapped.x,
          normY: s.normSnapped.y,
          priorNormX: s.normPrior.x,
          priorNormY: s.normPrior.y,
          shiftPx2x: s.shiftPx2x,
          meanGray: s.meanGray,
          selected: decision.status === 'OK' && decision.selectedIndex === optIdx,
          flagged:
            decision.status === 'WARN_DOUBLE' && decision.selectedIndex === optIdx
              ? 'WARN_DOUBLE'
              : decision.status === 'BLANK' && optIdx === 0
                ? 'BLANK'
                : undefined,
        });
      });
    }

    // --- 4. ĐỌC PHẦN II (1..part2Count x a,b,c,d x Đ/S) ---
    const subKeys: Array<'a' | 'b' | 'c' | 'd'> = ['a', 'b', 'c', 'd'];
    const tfOpts: TrueFalseChoice[] = ['Đ', 'S'];

    for (let q = 1; q <= Math.min(8, params.config.part2Count); q++) {
      const p2Ans = createEmptyPart2Answer();
      const [xDung, xSai] = TEMPLATE_CV1239.grid.part2.questionColX[q - 1];

      subKeys.forEach((sub, subIdx) => {
        const cy = TEMPLATE_CV1239.grid.part2.rowY[subIdx];
        const samples = [xDung, xSai].map((cx) =>
          readSnappedBubble({ x: cx, y: cy }, 'part2', H_p2, ringMain, diskMain, 7, radiusSampleMain)
        );
        const decision = decideChoiceSelection(
          samples.map((s) => s.meanGray),
          10,
          14
        );
        const picked: TrueFalseChoice =
          decision.status === 'OK' && decision.selectedIndex >= 0
            ? tfOpts[decision.selectedIndex]
            : '';
        p2Ans[sub] = picked;
        confidenceSum += decision.confidence;
        confidenceCount++;

        if (decision.status === 'WARN_DOUBLE') {
          warnings.push({
            code: 'WARN_DOUBLE',
            message: `Phần II – Câu ${q}${sub}: phát hiện tô cả hai ô Đúng và Sai.`,
            section: 'part2',
            questionNumber: q,
            subItem: sub,
            confidence: decision.confidence,
          });
        }

        bubbleDetections.push({
          section: 'part2',
          questionNumber: q,
          subItem: sub,
          detectedValue: picked,
          confidence: decision.confidence,
          fillRatio: Math.max(0, Math.min(1, (255 - decision.minGray) / 255)),
          ambiguous: decision.status === 'WARN_DOUBLE',
        });

        samples.forEach((s, tfIdx) => {
          diagBubbles.push({
            section: 'part2',
            label: `P2-C${q}${sub}-${tfOpts[tfIdx]}`,
            normX: s.normSnapped.x,
            normY: s.normSnapped.y,
            priorNormX: s.normPrior.x,
            priorNormY: s.normPrior.y,
            shiftPx2x: s.shiftPx2x,
            meanGray: s.meanGray,
            selected: decision.status === 'OK' && decision.selectedIndex === tfIdx,
            flagged:
              decision.status === 'WARN_DOUBLE' && decision.selectedIndex === tfIdx
                ? 'WARN_DOUBLE'
                : undefined,
          });
        });
      });

      answers.part2[q] = p2Ans;
    }

    // --- 5. ĐỌC PHẦN III (1..part3Count x 4 cột, Column-Median Adaptive Rule, r=4px, max_shift=6px) ---
    for (let q = 1; q <= Math.min(6, params.config.part3Count); q++) {
      const colXs = TEMPLATE_CV1239.grid.part3.questionColX[q - 1];
      const chars: string[] = [];
      let qHasDouble = false;

      for (let col = 0; col < 4; col++) {
        const cx = colXs[col];
        const rowDefs: Array<{ sym: string; y: number }> = [];
        if (col === 0) {
          rowDefs.push({ sym: '-', y: TEMPLATE_CV1239.grid.part3.minusY });
        }
        if (col === 1 || col === 2) {
          rowDefs.push({ sym: ',', y: TEMPLATE_CV1239.grid.part3.commaY });
        }
        TEMPLATE_CV1239.grid.part3.digitY.forEach((y, d) => {
          rowDefs.push({ sym: String(d), y });
        });

        const samples = rowDefs.map((rd) =>
          readSnappedBubble({ x: cx, y: rd.y }, 'part3', H_p3, ringMain, diskMain, 6, radiusSampleCol)
        );
        const decision = decideColumnAdaptiveSelection(
          samples.map((s) => s.meanGray),
          10,
          6
        );
        confidenceSum += decision.confidence;
        confidenceCount++;

        if (decision.status === 'OK' && decision.selectedIndex >= 0) {
          chars.push(rowDefs[decision.selectedIndex].sym);
        } else if (decision.status === 'WARN_DOUBLE') {
          qHasDouble = true;
          chars.push(rowDefs[decision.selectedIndex].sym);
        }

        samples.forEach((s, rIdx) => {
          diagBubbles.push({
            section: 'part3',
            label: `P3-C${q}[${col + 1}]=${rowDefs[rIdx].sym}`,
            normX: s.normSnapped.x,
            normY: s.normSnapped.y,
            priorNormX: s.normPrior.x,
            priorNormY: s.normPrior.y,
            shiftPx2x: s.shiftPx2x,
            meanGray: s.meanGray,
            selected: decision.status === 'OK' && decision.selectedIndex === rIdx,
            flagged:
              decision.status === 'WARN_DOUBLE' && decision.selectedIndex === rIdx
                ? 'WARN_DOUBLE'
                : undefined,
          });
        });
      }

      const assembled = chars.join('');
      answers.part3[q] = assembled;

      if (qHasDouble) {
        warnings.push({
          code: 'WARN_DOUBLE',
          message: `Phần III – Câu ${q}: có cột tô đúp 2 ký tự (đọc tạm "${assembled}").`,
          section: 'part3',
          questionNumber: q,
        });
      }

      bubbleDetections.push({
        section: 'part3',
        questionNumber: q,
        detectedValue: assembled,
        confidence: qHasDouble ? 0.5 : 0.94,
        fillRatio: assembled ? 0.8 : 0.05,
        ambiguous: qHasDouble,
      });
    }

    const overallConfidence =
      confidenceCount > 0 ? confidenceSum / confidenceCount : 0.5;
    const processedAt = new Date().toISOString();
    const durationMs = Math.round(performance.now() - startTime);

    const diagnostics: OmrDiagnostics = {
      engineName: 'opencv-js-3tier',
      processedAt,
      durationMs,
      reprojectionErrorPx: overallRmsPx,
      maxMarkerErrorPx,
      globalMarkersFound: tier1.matchedLarge.length,
      globalMarkersTotal: TEMPLATE_CV1239.largeMarkers.length,
      usedFallbackRegistration: tier1.usedFallback,
      usedTsAffineRansac,
      clippedEdge: tier1.clippedEdge,
      regionalErrorsPx: {
        meta: metaErr.rmsPx,
        part1: p1Err.rmsPx,
        part2: p2Err.rmsPx,
        part3: p3Err.rmsPx,
      },
      markers: diagMarkers,
      bubbles: diagBubbles,
    };

    const enhancedImageDataUrl = params.includeEnhancedImage
      ? extractEnhancedDataUrlFrom25x(cv, pyramid)
      : undefined;

    return {
      engineName: 'opencv-js-3tier',
      processedAt,
      examCode: detectedExamCode,
      sbd: detectedSbd,
      answers,
      warnings,
      overallConfidence,
      bubbleDetections,
      diagnostics,
      enhancedImageDataUrl,
    };
  } finally {
    // BẮT BUỘC giải phóng toàn bộ cv.Mat sau mỗi trang để chấm mượt 50–100+ bài không tràn RAM
    pyramid.dispose();
  }
}
