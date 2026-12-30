/**
 * Bộ phản hồi âm thanh (Web Audio API) & rung xúc giác (Haptics) cho Live Camera Scanner.
 * Khởi tạo AudioContext ngay trong thao tác chạm "Bắt đầu quét" (bắt buộc cho iOS Safari).
 */

let sharedAudioCtx: AudioContext | null = null;

function getAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

/**
 * Phải gọi ĐỒNG BỘ ngay trong handler click/touch nút "Bắt đầu quét" để mở khóa AudioContext trên iOS Safari
 */
export function unlockScanAudioContext(): void {
  try {
    const Ctor = getAudioContextCtor();
    if (!Ctor) return;
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
      sharedAudioCtx = new Ctor();
    }
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume();
    }
    // Phát 1 buffer im lặng cực ngắn để đánh thức audio graph trên iOS Safari
    const buffer = sharedAudioCtx.createBuffer(1, 1, 22050);
    const source = sharedAudioCtx.createBufferSource();
    source.buffer = buffer;
    source.connect(sharedAudioCtx.destination);
    source.start(0);
  } catch {
    // Bỏ qua nếu môi trường không hỗ trợ Web Audio
  }
}

function playTone(
  ctx: AudioContext,
  freqHz: number,
  startOffsetSec: number,
  durationSec: number,
  gainPeak: number,
  waveType: OscillatorType = 'sine'
): void {
  const now = ctx.currentTime + startOffsetSec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = waveType;
  osc.frequency.setValueAtTime(freqHz, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + durationSec + 0.015);
}

/**
 * Phản hồi phiếu sạch (không cảnh báo): 1 tiếng "bíp" gọn + rung nhẹ 60ms
 */
export function playCleanScanFeedback(): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(60);
    }
  } catch {
    // ignore
  }

  try {
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
      const Ctor = getAudioContextCtor();
      if (!Ctor) return;
      sharedAudioCtx = new Ctor();
    }
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume();
    }
    playTone(sharedAudioCtx, 1174.66, 0, 0.11, 0.22, 'sine');
  } catch {
    // ignore
  }
}

/**
 * Phản hồi phiếu có cảnh báo: 2 tiếng cảnh báo liên tiếp + rung [80, 60, 80]ms
 */
export function playWarningScanFeedback(): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([80, 60, 80]);
    }
  } catch {
    // ignore
  }

  try {
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
      const Ctor = getAudioContextCtor();
      if (!Ctor) return;
      sharedAudioCtx = new Ctor();
    }
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume();
    }
    playTone(sharedAudioCtx, 587.33, 0, 0.13, 0.24, 'triangle');
    playTone(sharedAudioCtx, 440.0, 0.17, 0.16, 0.24, 'triangle');
  } catch {
    // ignore
  }
}
