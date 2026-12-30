import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyEssayKeypadKey,
  classifyLiveScanResult,
  computeVideoViewfinderCrop,
  createInitialAutoCaptureState,
  enterAutoCaptureCooldown,
  stepAutoCaptureState,
  VIEWFINDER_ASPECT_RATIO,
  type MarkerBBoxSignature,
} from './liveScanLogic';
import { DEFAULT_EXAM_CONFIG, type AnswerKey, type StudentSheet } from '../types';

const SAMPLE_SIG: MarkerBBoxSignature = {
  minX: 0.04,
  minY: 0.03,
  maxX: 0.96,
  maxY: 0.97,
  centroidX: 0.5,
  centroidY: 0.5,
};

function makeKey(code = '1101'): AnswerKey {
  return {
    examCode: code,
    part1: { 1: 'A', 2: 'B', 3: 'C', 4: 'D' },
    part2: { 1: { a: 'Đ', b: 'S', c: 'Đ', d: 'S' } },
    part3: { 1: '12,5', 2: '-3' },
  };
}

function makeSheet(overrides: Partial<StudentSheet> = {}): StudentSheet {
  return {
    id: 'cam-1',
    orderIndex: 0,
    sourceFileName: 'Camera_001.jpg',
    pageNumber: 1,
    imageDataUrl: '',
    imageBlobId: 'cam-1',
    rotation: 0,
    status: 'graded',
    detectedExamCode: '1101',
    detectedSbd: '012345',
    studentName: '',
    answers: {
      part1: { 1: 'A', 2: 'B', 3: 'C', 4: 'D' },
      part2: { 1: { a: 'Đ', b: 'S', c: 'Đ', d: 'S' } },
      part3: { 1: '12,5', 2: '-3' },
    },
    essayScore: null,
    originalOmrMcScore: 4,
    warnings: [],
    omrConfidence: 0.96,
    isVerified: false,
    isManuallyEdited: false,
    notes: '',
    omrMeta: {
      engineName: 'opencv-js-3tier',
      processedAt: new Date().toISOString(),
      diagnostics: {
        engineName: 'opencv-js-3tier',
        processedAt: new Date().toISOString(),
        durationMs: 420,
        reprojectionErrorPx: 0.85,
        maxMarkerErrorPx: 1.2,
        globalMarkersFound: 8,
        globalMarkersTotal: 8,
        usedFallbackRegistration: false,
        usedTsAffineRansac: false,
        clippedEdge: false,
        regionalErrorsPx: { meta: 0.6, part1: 0.7, part2: 0.8, part3: 0.9 },
        markers: [],
        bubbles: [],
      },
    },
    ...overrides,
  };
}

test('computeVideoViewfinderCrop preserves exact 461:1000 ratio for both landscape and portrait streams', () => {
  const landscape = computeVideoViewfinderCrop(1920, 1080);
  assert.equal(landscape.sh, 1080);
  assert.ok(Math.abs(landscape.sw / landscape.sh - VIEWFINDER_ASPECT_RATIO) < 0.003);
  assert.equal(landscape.sy, 0);
  assert.ok(landscape.sx > 0);

  const portrait = computeVideoViewfinderCrop(1080, 2400);
  assert.equal(portrait.sw, 1080);
  assert.ok(Math.abs(portrait.sw / portrait.sh - VIEWFINDER_ASPECT_RATIO) < 0.003);
});

test('Auto-Capture state machine requires markers, sharpness, and 3 stable consecutive frames before triggering', () => {
  let state = createInitialAutoCaptureState();

  // Blurry frame -> does not lock
  let step = stepAutoCaptureState(state, {
    markersFound: 8,
    hasRequiredCluster: true,
    laplacianVariance: 25,
    signature: SAMPLE_SIG,
    timestampMs: 1000,
  });
  assert.equal(step.nextState.phase, 'blurry');
  assert.equal(step.shouldTriggerCapture, false);
  state = step.nextState;

  // Frame 1 sharp & markers OK -> locking (1)
  step = stepAutoCaptureState(state, {
    markersFound: 8,
    hasRequiredCluster: true,
    laplacianVariance: 120,
    signature: SAMPLE_SIG,
    timestampMs: 1200,
  });
  assert.equal(step.nextState.phase, 'locking');
  assert.equal(step.nextState.stableFrameCount, 1);
  assert.equal(step.shouldTriggerCapture, false);
  state = step.nextState;

  // Frame 2 slight jitter within threshold -> locking (2)
  step = stepAutoCaptureState(state, {
    markersFound: 8,
    hasRequiredCluster: true,
    laplacianVariance: 118,
    signature: { ...SAMPLE_SIG, centroidX: 0.505, centroidY: 0.504 },
    timestampMs: 1400,
  });
  assert.equal(step.nextState.phase, 'locking');
  assert.equal(step.nextState.stableFrameCount, 2);
  assert.equal(step.shouldTriggerCapture, false);
  state = step.nextState;

  // Frame 3 stable -> locked & triggers auto-capture!
  step = stepAutoCaptureState(state, {
    markersFound: 8,
    hasRequiredCluster: true,
    laplacianVariance: 125,
    signature: { ...SAMPLE_SIG, centroidX: 0.507, centroidY: 0.505 },
    timestampMs: 1600,
  });
  assert.equal(step.nextState.phase, 'locked');
  assert.equal(step.shouldTriggerCapture, true);
});

test('Anti-duplicate cooldown waits for markers lost (sheet lifted) or 1.5s cooldown with new sheet before next capture', () => {
  const fpSheet1 = Array(16).fill(210);
  const fpSheet2 = Array(16).fill(180);

  let state = enterAutoCaptureCooldown(5000, fpSheet1);

  // At 5400ms with same sheet still present -> stays in cooldown
  let step = stepAutoCaptureState(state, {
    markersFound: 8,
    hasRequiredCluster: true,
    laplacianVariance: 130,
    signature: SAMPLE_SIG,
    frameFingerprint: fpSheet1,
    timestampMs: 5400,
  });
  assert.equal(step.nextState.phase, 'cooldown');
  assert.equal(step.shouldTriggerCapture, false);
  assert.equal(step.cooldownRemainingMs, 1100);
  state = step.nextState;

  // Even after 1500ms, the EXACT same motionless sheet must NOT trigger duplicate re-scan!
  step = stepAutoCaptureState(state, {
    markersFound: 8,
    hasRequiredCluster: true,
    laplacianVariance: 130,
    signature: SAMPLE_SIG,
    frameFingerprint: fpSheet1,
    timestampMs: 7000,
  });
  assert.equal(step.nextState.inCooldown, true);
  assert.equal(step.nextState.phase, 'cooldown');

  // Sheet lifted (markersFound = 0) -> exits cooldown back to searching immediately!
  step = stepAutoCaptureState(state, {
    markersFound: 0,
    hasRequiredCluster: false,
    laplacianVariance: 90,
    signature: null,
    timestampMs: 5500,
  });
  assert.equal(step.nextState.inCooldown, false);
  assert.equal(step.nextState.phase, 'searching');

  // Alternative: new different sheet placed on top after 1500ms cooldown -> exits cooldown and begins locking!
  const state2 = enterAutoCaptureCooldown(10000, fpSheet1);
  const afterCooldown = stepAutoCaptureState(state2, {
    markersFound: 8,
    hasRequiredCluster: true,
    laplacianVariance: 140,
    signature: SAMPLE_SIG,
    frameFingerprint: fpSheet2,
    timestampMs: 11550,
  });
  assert.equal(afterCooldown.nextState.inCooldown, false);
  assert.equal(afterCooldown.nextState.phase, 'locking');
  assert.equal(afterCooldown.nextState.stableFrameCount, 1);
});

test('classifyLiveScanResult flags clean vs warning sheets (bad code, double fill, clipped, RMS >= 2.0, bad P.III)', () => {
  const cfg = { ...DEFAULT_EXAM_CONFIG, part1Count: 4, part2Count: 1, part3Count: 2 };
  const keys = { '1101': makeKey('1101') };

  const clean = classifyLiveScanResult(makeSheet(), cfg, keys);
  assert.equal(clean.isClean, true);
  assert.equal(clean.reasons.length, 0);

  const highRmsSheet = makeSheet({
    omrMeta: {
      engineName: 'opencv-js-3tier',
      processedAt: new Date().toISOString(),
      diagnostics: {
        engineName: 'opencv-js-3tier',
        processedAt: new Date().toISOString(),
        durationMs: 400,
        reprojectionErrorPx: 2.35,
        maxMarkerErrorPx: 3.1,
        globalMarkersFound: 7,
        globalMarkersTotal: 8,
        usedFallbackRegistration: false,
        usedTsAffineRansac: false,
        clippedEdge: true,
        regionalErrorsPx: { meta: 1.5, part1: 2.1, part2: 2.3, part3: 2.4 },
        markers: [],
        bubbles: [],
      },
    },
    detectedExamCode: '9999',
    answers: {
      part1: { 1: 'A', 2: 'B', 3: 'C', 4: 'D' },
      part2: { 1: { a: 'Đ', b: 'S', c: 'Đ', d: 'S' } },
      part3: { 1: ',5', 2: '-3' },
    },
  });
  const warned = classifyLiveScanResult(highRmsSheet, cfg, keys);
  assert.equal(warned.isClean, false);
  assert.ok(warned.reasons.length >= 4);
  assert.ok(warned.actionableWarnings.some((w) => w.code === 'ERR_CODE'));
  assert.ok(warned.actionableWarnings.some((w) => w.code === 'CLIPPED'));
  assert.ok(warned.actionableWarnings.some((w) => w.code === 'LOW_CONFIDENCE'));
  assert.ok(warned.actionableWarnings.some((w) => w.section === 'part3'));
});

test('applyEssayKeypadKey handles Vietnamese comma decimals, quick increments, and max score cap', () => {
  let text = '';
  text = applyEssayKeypadKey(text, '1', 3);
  text = applyEssayKeypadKey(text, ',', 3);
  text = applyEssayKeypadKey(text, '7', 3);
  text = applyEssayKeypadKey(text, '5', 3);
  assert.equal(text, '1,75');

  text = applyEssayKeypadKey(text, '+0,25', 3);
  assert.equal(text, '2');

  // Cannot exceed max score 3
  text = applyEssayKeypadKey(text, '9', 3);
  assert.equal(text, '2');

  text = applyEssayKeypadKey(text, 'BACKSPACE', 3);
  assert.equal(text, '');
});
