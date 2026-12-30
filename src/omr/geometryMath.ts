export interface Point2D {
  x: number;
  y: number;
}

/** Ma trận Homography 3x3 lưu dạng mảng 9 phần tử theo hàng */
export type Matrix3x3 = [
  number, number, number,
  number, number, number,
  number, number, number,
];

/** Ma trận Affine 2D (2x3) lưu dạng 6 phần tử: [a, b, tx, c, d, ty] */
export type Affine2x3 = [number, number, number, number, number, number];

export function applyHomography(H: Matrix3x3, pt: Point2D): Point2D {
  const w = H[6] * pt.x + H[7] * pt.y + H[8];
  const safeW = Math.abs(w) < 1e-9 ? 1e-9 : w;
  return {
    x: (H[0] * pt.x + H[1] * pt.y + H[2]) / safeW,
    y: (H[3] * pt.x + H[4] * pt.y + H[5]) / safeW,
  };
}

export function applyAffine(M: Affine2x3, pt: Point2D): Point2D {
  return {
    x: M[0] * pt.x + M[1] * pt.y + M[2],
    y: M[3] * pt.x + M[4] * pt.y + M[5],
  };
}

export function affineToMatrix3x3(M: Affine2x3): Matrix3x3 {
  return [M[0], M[1], M[2], M[3], M[4], M[5], 0, 0, 1];
}

export function dist2D(a: Point2D, b: Point2D): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Giải hệ phương trình tuyến tính Ax = b bằng khử Gauss có chọn trụ phần tử lớn nhất
 */
export function solveLinearSystem(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxAbs = Math.abs(M[col][col]);
    for (let r = col + 1; r < n; r++) {
      const v = Math.abs(M[r][col]);
      if (v > maxAbs) {
        maxAbs = v;
        pivotRow = r;
      }
    }
    if (maxAbs < 1e-11) return null;
    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }

    const pivot = M[col][col];
    for (let c = col; c <= n; c++) {
      M[col][c] /= pivot;
    }

    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      if (Math.abs(factor) < 1e-15) continue;
      for (let c = col; c <= n; c++) {
        M[r][c] -= factor * M[col][c];
      }
    }
  }

  return M.map((row) => row[n]);
}

/**
 * Giải Affine 2D chính xác từ đúng 3 cặp điểm không thẳng hàng
 */
export function solveAffine3Points(
  src: [Point2D, Point2D, Point2D],
  dst: [Point2D, Point2D, Point2D]
): Affine2x3 | null {
  // Kiểm tra 3 điểm nguồn không thẳng hàng (diện tích tam giác > ngưỡng)
  const area2 = Math.abs(
    (src[1].x - src[0].x) * (src[2].y - src[0].y) -
      (src[2].x - src[0].x) * (src[1].y - src[0].y)
  );
  if (area2 < 1e-7) return null;

  const A = [
    [src[0].x, src[0].y, 1],
    [src[1].x, src[1].y, 1],
    [src[2].x, src[2].y, 1],
  ];
  const xParams = solveLinearSystem(
    A,
    [dst[0].x, dst[1].x, dst[2].x]
  );
  const yParams = solveLinearSystem(
    A,
    [dst[0].y, dst[1].y, dst[2].y]
  );
  if (!xParams || !yParams) return null;
  return [xParams[0], xParams[1], xParams[2], yParams[0], yParams[1], yParams[2]];
}

/**
 * Bình phương tối thiểu (Least Squares) cho phép biến đổi Affine 2D từ >= 3 cặp điểm
 */
export function fitAffineLeastSquares(
  src: Point2D[],
  dst: Point2D[]
): Affine2x3 | null {
  const n = Math.min(src.length, dst.length);
  if (n < 3) return null;

  // Normal equations: (X^T X) * params = X^T y
  const XtX = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  const Xtx = [0, 0, 0];
  const Xty = [0, 0, 0];

  for (let i = 0; i < n; i++) {
    const row = [src[i].x, src[i].y, 1];
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        XtX[r][c] += row[r] * row[c];
      }
      Xtx[r] += row[r] * dst[i].x;
      Xty[r] += row[r] * dst[i].y;
    }
  }

  const px = solveLinearSystem(XtX, Xtx);
  const py = solveLinearSystem(XtX, Xty);
  if (!px || !py) return null;
  return [px[0], px[1], px[2], py[0], py[1], py[2]];
}

/**
 * Bộ giải Affine 2D RANSAC thuần TypeScript (tự động dùng khi bản OpenCV.js thiếu cv.estimateAffine2D)
 * Duyệt tất cả tổ hợp 3 điểm khi N <= 12 (tất định 100%, tìm tập inlier tối ưu nhất rồi khớp bình phương tối thiểu)
 */
export function estimateAffine2DRansacTS(
  srcPts: Point2D[],
  dstPts: Point2D[],
  ransacThresholdPx = 3.0
): { matrix: Affine2x3; inlierIndices: number[] } | null {
  const n = Math.min(srcPts.length, dstPts.length);
  if (n < 3) return null;

  let bestInliers: number[] = [];
  let bestErrSum = Infinity;
  let bestModel: Affine2x3 | null = null;

  const evaluateCandidate = (i: number, j: number, k: number) => {
    const model = solveAffine3Points(
      [srcPts[i], srcPts[j], srcPts[k]],
      [dstPts[i], dstPts[j], dstPts[k]]
    );
    if (!model) return;

    const inliers: number[] = [];
    let errSum = 0;
    for (let idx = 0; idx < n; idx++) {
      const pred = applyAffine(model, srcPts[idx]);
      const err = dist2D(pred, dstPts[idx]);
      if (err <= ransacThresholdPx) {
        inliers.push(idx);
        errSum += err;
      }
    }

    if (
      inliers.length > bestInliers.length ||
      (inliers.length === bestInliers.length && errSum < bestErrSum)
    ) {
      bestInliers = inliers;
      bestErrSum = errSum;
      bestModel = model;
    }
  };

  if (n <= 12) {
    for (let i = 0; i < n - 2; i++) {
      for (let j = i + 1; j < n - 1; j++) {
        for (let k = j + 1; k < n; k++) {
          evaluateCandidate(i, j, k);
        }
      }
    }
  } else {
    // Lấy mẫu tất định (deterministic LCG) nếu có quá nhiều điểm
    let seed = 1337;
    const nextInt = (max: number) => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed % max;
    };
    for (let iter = 0; iter < 250; iter++) {
      const i = nextInt(n);
      let j = nextInt(n);
      let k = nextInt(n);
      if (i === j || j === k || i === k) continue;
      evaluateCandidate(i, j, k);
    }
  }

  if (!bestModel) {
    const fallback = fitAffineLeastSquares(srcPts, dstPts);
    if (!fallback) return null;
    return {
      matrix: fallback,
      inlierIndices: Array.from({ length: n }, (_, idx) => idx),
    };
  }

  if (bestInliers.length >= 3) {
    const refined = fitAffineLeastSquares(
      bestInliers.map((idx) => srcPts[idx]),
      bestInliers.map((idx) => dstPts[idx])
    );
    if (refined) {
      return { matrix: refined, inlierIndices: bestInliers };
    }
  }

  return { matrix: bestModel, inlierIndices: bestInliers };
}

/**
 * Giải Homography 3x3 (DLT bình phương tối thiểu) cho >= 4 cặp điểm
 */
export function fitHomographyDLT(
  srcPts: Point2D[],
  dstPts: Point2D[]
): Matrix3x3 | null {
  const n = Math.min(srcPts.length, dstPts.length);
  if (n < 4) return null;

  // Chuẩn hóa tọa độ nguồn & đích về tâm 0, khoảng cách trung bình sqrt(2) để ổn định số học
  const normalize = (pts: Point2D[]) => {
    const mx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
    const my = pts.reduce((s, p) => s + p.y, 0) / pts.length;
    const meanDist =
      pts.reduce((s, p) => s + Math.hypot(p.x - mx, p.y - my), 0) / pts.length;
    const s = meanDist > 1e-9 ? Math.SQRT2 / meanDist : 1;
    const normPts = pts.map((p) => ({ x: (p.x - mx) * s, y: (p.y - my) * s }));
    const T: Matrix3x3 = [s, 0, -s * mx, 0, s, -s * my, 0, 0, 1];
    const Tinv: Matrix3x3 = [1 / s, 0, mx, 0, 1 / s, my, 0, 0, 1];
    return { normPts, T, Tinv };
  };

  const nSrc = normalize(srcPts.slice(0, n));
  const nDst = normalize(dstPts.slice(0, n));

  // Thiết lập hệ phương trình chuẩn 8 ẩn (h8 = 1): A^T A h = A^T b
  const AtA = Array.from({ length: 8 }, () => Array(8).fill(0));
  const Atb = Array(8).fill(0);

  const addEq = (row: number[], rhs: number) => {
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        AtA[r][c] += row[r] * row[c];
      }
      Atb[r] += row[r] * rhs;
    }
  };

  for (let i = 0; i < n; i++) {
    const { x, y } = nSrc.normPts[i];
    const { x: u, y: v } = nDst.normPts[i];
    addEq([x, y, 1, 0, 0, 0, -u * x, -u * y], u);
    addEq([0, 0, 0, x, y, 1, -v * x, -v * y], v);
  }

  const h = solveLinearSystem(AtA, Atb);
  if (!h) return null;

  const Hnorm: Matrix3x3 = [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];

  const mul3 = (A: Matrix3x3, B: Matrix3x3): Matrix3x3 => {
    const out = Array(9).fill(0) as Matrix3x3;
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        out[r * 3 + c] =
          A[r * 3 + 0] * B[0 * 3 + c] +
          A[r * 3 + 1] * B[1 * 3 + c] +
          A[r * 3 + 2] * B[2 * 3 + c];
      }
    }
    return out;
  };

  const H = mul3(mul3(nDst.Tinv, Hnorm), nSrc.T);
  const scale = Math.abs(H[8]) > 1e-9 ? H[8] : 1;
  return H.map((v) => v / scale) as Matrix3x3;
}

/**
 * Đo sai số tái chiếu (RMS và Max px) của phép biến đổi trên bản 1x
 */
export function computeReprojectionError(
  srcPts: Point2D[],
  dstPts: Point2D[],
  transform: (pt: Point2D) => Point2D
): { rmsPx: number; maxPx: number; perPointPx: number[] } {
  const n = Math.min(srcPts.length, dstPts.length);
  if (n === 0) return { rmsPx: 99, maxPx: 99, perPointPx: [] };

  const perPointPx: number[] = [];
  let sumSq = 0;
  let maxPx = 0;
  for (let i = 0; i < n; i++) {
    const pred = transform(srcPts[i]);
    const err = dist2D(pred, dstPts[i]);
    perPointPx.push(err);
    sumSq += err * err;
    if (err > maxPx) maxPx = err;
  }

  return {
    rmsPx: Math.sqrt(sumSq / n),
    maxPx,
    perPointPx,
  };
}

export function medianOf(values: number[]): number {
  if (values.length === 0) return 255;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

export interface BubbleDecision {
  selectedIndex: number; // -1 nếu trống hoặc tô đúp không chắc chắn
  status: 'OK' | 'BLANK' | 'WARN_DOUBLE';
  minGray: number;
  secondMinGray: number;
  gapToSecond: number;
  gapToMedian: number;
  confidence: number;
}

/**
 * Quy tắc nhận diện Phần I & Phần II:
 * - Công nhận ô tô khi chênh tối thiểu >= 10 mức xám so với ô tối thứ hai (và tối hơn mức giấy trắng/median)
 * - Tô đúp ngang nhau (cả 2 ô đều tối hơn nền rõ rệt nhưng chênh nhau < 10) -> WARN_DOUBLE
 * - Không ô nào tối hơn nền đủ ngưỡng -> BLANK
 */
export function decideChoiceSelection(
  intensities: number[],
  minGapToSecond = 10,
  minDropFromBrightest = 14
): BubbleDecision {
  if (intensities.length === 0) {
    return {
      selectedIndex: -1,
      status: 'BLANK',
      minGray: 255,
      secondMinGray: 255,
      gapToSecond: 0,
      gapToMedian: 0,
      confidence: 0,
    };
  }

  const indexed = intensities
    .map((gray, idx) => ({ gray, idx }))
    .sort((a, b) => a.gray - b.gray);

  const minItem = indexed[0];
  const secondItem = indexed[1] ?? { gray: 255, idx: -1 };
  const brightest = indexed[indexed.length - 1].gray;
  const med = medianOf(intensities);

  const gapToSecond = secondItem.gray - minItem.gray;
  const gapToMedian = med - minItem.gray;
  const dropFromBrightest = brightest - minItem.gray;
  const secondDropFromBrightest = brightest - secondItem.gray;

  // Trường hợp tất cả các ô đều sáng gần như nhau -> BLANK (ô trống)
  if (dropFromBrightest < minDropFromBrightest && minItem.gray > 205) {
    return {
      selectedIndex: -1,
      status: 'BLANK',
      minGray: minItem.gray,
      secondMinGray: secondItem.gray,
      gapToSecond,
      gapToMedian,
      confidence: 0.9,
    };
  }

  // Công nhận 1 ô duy nhất tô rõ ràng (chênh >= 10 mức xám so với ô tối thứ 2)
  if (gapToSecond >= minGapToSecond && dropFromBrightest >= minDropFromBrightest) {
    const conf = Math.min(0.99, 0.72 + (gapToSecond / 60) * 0.27);
    return {
      selectedIndex: minItem.idx,
      status: 'OK',
      minGray: minItem.gray,
      secondMinGray: secondItem.gray,
      gapToSecond,
      gapToMedian,
      confidence: conf,
    };
  }

  // Nếu có >= 2 ô tối ngang nhau (chênh < 10 nhưng cả 2 đều tối rõ rệt hơn ô sáng) -> WARN_DOUBLE
  if (
    secondItem.idx >= 0 &&
    (secondDropFromBrightest >= minDropFromBrightest || secondItem.gray < 195)
  ) {
    return {
      selectedIndex: minItem.idx,
      status: 'WARN_DOUBLE',
      minGray: minItem.gray,
      secondMinGray: secondItem.gray,
      gapToSecond,
      gapToMedian,
      confidence: 0.45,
    };
  }

  return {
    selectedIndex: -1,
    status: 'BLANK',
    minGray: minItem.gray,
    secondMinGray: secondItem.gray,
    gapToSecond,
    gapToMedian,
    confidence: 0.7,
  };
}

/**
 * Quy tắc thích nghi theo trung vị cột (Column-Median Adaptive Rule) cho Phần III, SBD & Mã đề:
 * Công nhận tô khi đồng thời: (median_cột - min >= 10) VÀ (ô_tối_thứ_2 - min >= 6)
 */
export function decideColumnAdaptiveSelection(
  intensities: number[],
  minGapToMedian = 10,
  minGapToSecond = 6
): BubbleDecision {
  if (intensities.length === 0) {
    return {
      selectedIndex: -1,
      status: 'BLANK',
      minGray: 255,
      secondMinGray: 255,
      gapToSecond: 0,
      gapToMedian: 0,
      confidence: 0,
    };
  }

  const indexed = intensities
    .map((gray, idx) => ({ gray, idx }))
    .sort((a, b) => a.gray - b.gray);

  const minItem = indexed[0];
  const secondItem = indexed[1] ?? { gray: 255, idx: -1 };
  const med = medianOf(intensities);

  const gapToMedian = med - minItem.gray;
  const gapToSecond = secondItem.gray - minItem.gray;
  const secondGapToMedian = med - secondItem.gray;

  if (gapToMedian >= minGapToMedian && gapToSecond >= minGapToSecond) {
    const conf = Math.min(0.99, 0.75 + (Math.min(gapToMedian, 60) / 60) * 0.24);
    return {
      selectedIndex: minItem.idx,
      status: 'OK',
      minGray: minItem.gray,
      secondMinGray: secondItem.gray,
      gapToSecond,
      gapToMedian,
      confidence: conf,
    };
  }

  // Nếu có 2 ô cùng tối hơn trung vị cột >= 10 nhưng chênh nhau < 6 -> tô đúp
  if (gapToMedian >= minGapToMedian && secondGapToMedian >= minGapToMedian) {
    return {
      selectedIndex: minItem.idx,
      status: 'WARN_DOUBLE',
      minGray: minItem.gray,
      secondMinGray: secondItem.gray,
      gapToSecond,
      gapToMedian,
      confidence: 0.45,
    };
  }

  return {
    selectedIndex: -1,
    status: 'BLANK',
    minGray: minItem.gray,
    secondMinGray: secondItem.gray,
    gapToSecond,
    gapToMedian,
    confidence: 0.85,
  };
}
