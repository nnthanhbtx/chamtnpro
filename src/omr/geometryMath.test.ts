import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyAffine,
  applyHomography,
  computeReprojectionError,
  decideChoiceSelection,
  decideColumnAdaptiveSelection,
  estimateAffine2DRansacTS,
  fitHomographyDLT,
  type Affine2x3,
  type Point2D,
} from './geometryMath';

test('estimateAffine2DRansacTS recovers exact 2D affine transform despite outliers', () => {
  const trueAffine: Affine2x3 = [455.2, -4.1, 12.5, 3.8, 992.4, -7.2];
  const srcPts: Point2D[] = [
    { x: 0.217, y: 0.678 },
    { x: 0.357, y: 0.678 },
    { x: 0.638, y: 0.678 },
    { x: 0.778, y: 0.678 },
    { x: 0.217, y: 0.95 },
    { x: 0.357, y: 0.95 },
    { x: 0.497, y: 0.95 },
    { x: 0.638, y: 0.95 },
    { x: 0.778, y: 0.95 },
  ];

  // Inject 2 corrupted outlier markers (e.g. smudge or wrong snap by +25 px)
  const dstPts = srcPts.map((p, idx) => {
    const exact = applyAffine(trueAffine, p);
    if (idx === 1) return { x: exact.x + 24, y: exact.y - 18 };
    if (idx === 6) return { x: exact.x - 19, y: exact.y + 21 };
    return exact;
  });

  const res = estimateAffine2DRansacTS(srcPts, dstPts, 2.5);
  assert.ok(res !== null);
  assert.equal(res.inlierIndices.length, 7);
  assert.ok(!res.inlierIndices.includes(1));
  assert.ok(!res.inlierIndices.includes(6));

  const cleanSrc = res.inlierIndices.map((i) => srcPts[i]);
  const cleanDst = res.inlierIndices.map((i) => dstPts[i]);
  const err = computeReprojectionError(cleanSrc, cleanDst, (p) => applyAffine(res.matrix, p));
  assert.ok(err.rmsPx < 0.01, `Expected RMS < 0.01 px, got ${err.rmsPx}`);
});

test('fitHomographyDLT accurately maps perspective-skewed sheet corners', () => {
  const src: Point2D[] = [
    { x: 0.032, y: 0.027 },
    { x: 0.964, y: 0.027 },
    { x: 0.032, y: 0.975 },
    { x: 0.964, y: 0.975 },
    { x: 0.662, y: 0.027 },
    { x: 0.658, y: 0.308 },
  ];
  const trueH = [440, 12, 10, -8, 960, 18, 0.02, -0.01, 1] as const;
  const dst = src.map((p) => applyHomography([...trueH], p));

  const fitted = fitHomographyDLT(src, dst);
  assert.ok(fitted !== null);
  const err = computeReprojectionError(src, dst, (p) => applyHomography(fitted, p));
  assert.ok(err.rmsPx < 0.01, `Expected RMS < 0.01 px, got ${err.rmsPx}`);
});

test('decideChoiceSelection enforces >= 10 gray level gap and flags WARN_DOUBLE / BLANK', () => {
  // Single clearly filled bubble (index 2 = 135 vs others ~238)
  const ok = decideChoiceSelection([238, 240, 135, 236]);
  assert.equal(ok.status, 'OK');
  assert.equal(ok.selectedIndex, 2);

  // Double-filled bubble (both index 0 and index 3 filled ~142 & 147, gap = 5 < 10)
  const dbl = decideChoiceSelection([142, 238, 241, 147]);
  assert.equal(dbl.status, 'WARN_DOUBLE');

  // Blank row (all bright ~236..242)
  const blank = decideChoiceSelection([239, 241, 236, 240]);
  assert.equal(blank.status, 'BLANK');
  assert.equal(blank.selectedIndex, -1);
});

test('decideColumnAdaptiveSelection enforces (median - min >= 10) AND (secondMin - min >= 6)', () => {
  // 10-row column with digit 5 clearly filled (170 vs median 238, secondMin 234)
  const ok = decideColumnAdaptiveSelection([238, 239, 235, 240, 237, 170, 238, 234, 241, 239]);
  assert.equal(ok.status, 'OK');
  assert.equal(ok.selectedIndex, 5);

  // Borderline pass: median=230, min=219 (gap=11 >= 10), second=226 (gap=7 >= 6)
  const borderline = decideColumnAdaptiveSelection([230, 231, 230, 226, 219, 232, 230, 231, 230, 230]);
  assert.equal(borderline.status, 'OK');
  assert.equal(borderline.selectedIndex, 4);

  // Fails secondMin gap: median=235, min=160, second=164 (gap=4 < 6) -> WARN_DOUBLE
  const dbl = decideColumnAdaptiveSelection([235, 160, 236, 234, 164, 235, 236, 235, 234, 237]);
  assert.equal(dbl.status, 'WARN_DOUBLE');

  // Blank column
  const blank = decideColumnAdaptiveSelection([236, 238, 235, 237, 239, 236, 234, 238, 237, 235]);
  assert.equal(blank.status, 'BLANK');
  assert.equal(blank.selectedIndex, -1);
});
