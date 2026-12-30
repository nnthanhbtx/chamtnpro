export type OpenCvLoadStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface OpenCvStateSnapshot {
  status: OpenCvLoadStatus;
  message: string;
  error: string | null;
}

// Kiểu runtime của @techstark/opencv-js (giữ linh hoạt cho kiểm tra hàm có sẵn như estimateAffine2D)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type CvInstance = any;

let cvSingleton: CvInstance | null = null;
let cvLoadingPromise: Promise<CvInstance> | null = null;
let currentSnapshot: OpenCvStateSnapshot = {
  status: 'idle',
  message: 'Nhân OMR OpenCV.js chưa khởi tạo',
  error: null,
};

const listeners = new Set<(snap: OpenCvStateSnapshot) => void>();

function emitSnapshot(next: OpenCvStateSnapshot) {
  currentSnapshot = next;
  listeners.forEach((fn) => fn(next));
}

export function getOpenCvSnapshot(): OpenCvStateSnapshot {
  return currentSnapshot;
}

export function subscribeOpenCvStatus(
  listener: (snap: OpenCvStateSnapshot) => void
): () => void {
  listeners.add(listener);
  listener(currentSnapshot);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Giải phóng an toàn các đối tượng cv.Mat / cv.MatVector tránh tràn RAM WASM
 */
export function safeDelete(...objs: Array<{ delete?: () => void } | null | undefined>): void {
  for (const obj of objs) {
    if (obj && typeof obj.delete === 'function') {
      try {
        obj.delete();
      } catch {
        // Bỏ qua nếu đối tượng đã được giải phóng trước đó
      }
    }
  }
}

/**
 * Nạp @techstark/opencv-js theo Singleton Pattern (100% nội bộ từ bundle, không phụ thuộc CDN ngoài)
 */
export async function loadOpenCv(): Promise<CvInstance> {
  if (cvSingleton && typeof cvSingleton.Mat === 'function') {
    return cvSingleton;
  }

  if (cvLoadingPromise) {
    return cvLoadingPromise;
  }

  emitSnapshot({
    status: 'loading',
    message: 'Đang khởi tạo nhân OMR (OpenCV.js WebAssembly)...',
    error: null,
  });

  cvLoadingPromise = (async () => {
    try {
      const imported = await import('@techstark/opencv-js');
      const rawModule = (imported as { default?: unknown }).default ?? imported;

      let resolved: CvInstance;

      if (rawModule instanceof Promise) {
        resolved = await rawModule;
      } else if (
        rawModule &&
        typeof (rawModule as { then?: unknown }).then === 'function'
      ) {
        resolved = await (rawModule as Promise<CvInstance>);
      } else if (
        rawModule &&
        typeof (rawModule as { Mat?: unknown }).Mat === 'function'
      ) {
        resolved = rawModule;
      } else if (rawModule && typeof rawModule === 'object') {
        // Trường hợp Emscripten chưa sẵn sàng -> chờ onRuntimeInitialized
        resolved = await new Promise<CvInstance>((resolve, reject) => {
          const mod = rawModule as CvInstance;
          const timeout = setTimeout(() => {
            reject(new Error('Quá thời gian chờ khởi tạo nhân OpenCV.js (20 giây).'));
          }, 20000);

          if (typeof mod.Mat === 'function') {
            clearTimeout(timeout);
            resolve(mod);
            return;
          }

          const prevHandler = mod.onRuntimeInitialized;
          mod.onRuntimeInitialized = () => {
            clearTimeout(timeout);
            if (typeof prevHandler === 'function') {
              try {
                prevHandler();
              } catch {
                // ignore
              }
            }
            resolve(mod);
          };
        });
      } else {
        throw new Error('Không tìm thấy đối tượng OpenCV hợp lệ trong gói @techstark/opencv-js.');
      }

      if (!resolved || typeof resolved.Mat !== 'function') {
        throw new Error('Nhân OpenCV.js không khởi tạo được kiểu dữ liệu cv.Mat.');
      }

      cvSingleton = resolved;
      emitSnapshot({
        status: 'ready',
        message: 'Nhân OMR OpenCV.js đã sẵn sàng',
        error: null,
      });
      return cvSingleton;
    } catch (err) {
      const friendlyMsg =
        err instanceof Error
          ? err.message
          : 'Không thể khởi tạo nhân OMR OpenCV.js trên trình duyệt này.';
      cvLoadingPromise = null;
      emitSnapshot({
        status: 'error',
        message: 'Khởi tạo nhân OMR thất bại',
        error: `${friendlyMsg} Hãy thử tải lại trang hoặc kiểm tra hỗ trợ WebAssembly của trình duyệt.`,
      });
      throw new Error(friendlyMsg);
    }
  })();

  return cvLoadingPromise;
}
