export type InAppBrowserName =
  | 'Zalo'
  | 'Facebook'
  | 'Messenger'
  | 'Instagram'
  | 'TikTok'
  | null;

export type MobilePlatform = 'ios' | 'android' | 'other';

export interface InAppBrowserInfo {
  isInApp: boolean;
  appName: InAppBrowserName;
  platform: MobilePlatform;
}

/**
 * Phát hiện trình duyệt nhúng (in-app browser) trong Zalo, Facebook, Messenger, Instagram, TikTok
 * để nhắc giáo viên mở bằng Safari (iPhone) hoặc Chrome (Android).
 */
export function detectInAppBrowser(userAgent: string): InAppBrowserInfo {
  const ua = userAgent || '';
  const platform: MobilePlatform = /iPhone|iPad|iPod/i.test(ua)
    ? 'ios'
    : /Android/i.test(ua)
      ? 'android'
      : 'other';

  if (/Zalo/i.test(ua)) {
    return { isInApp: true, appName: 'Zalo', platform };
  }
  if (/FBAN\/Messenger|MessengerForiOS|MessengerLite|Orca-Android|Messenger\//i.test(ua)) {
    return { isInApp: true, appName: 'Messenger', platform };
  }
  if (/Instagram/i.test(ua)) {
    return { isInApp: true, appName: 'Instagram', platform };
  }
  if (/BytedanceWebview|Musical_ly|TikTok|TTWebView|trill/i.test(ua)) {
    return { isInApp: true, appName: 'TikTok', platform };
  }
  if (/FBAN|FBAV|FB_IAB|FBIOS|FB4A/i.test(ua)) {
    return { isInApp: true, appName: 'Facebook', platform };
  }

  return { isInApp: false, appName: null, platform };
}

export interface CameraErrorContext {
  isSecureContext: boolean;
  userAgent: string;
}

export interface MappedCameraError {
  code:
    | 'INSECURE_CONTEXT'
    | 'UNSUPPORTED'
    | 'NOT_ALLOWED'
    | 'NOT_READABLE'
    | 'OVERCONSTRAINED'
    | 'NOT_FOUND'
    | 'UNKNOWN';
  message: string;
  shouldRetryWithFallback?: boolean;
}

/**
 * Chuyển đổi mã lỗi getUserMedia chuẩn trình duyệt thành hướng dẫn tiếng Việt cụ thể
 * cho iOS Safari và Android Chrome/Edge.
 */
export function mapCameraErrorToVietnamese(
  err: unknown,
  ctx: CameraErrorContext
): MappedCameraError {
  if (!ctx.isSecureContext) {
    return {
      code: 'INSECURE_CONTEXT',
      message:
        'Camera trực tiếp yêu cầu kết nối bảo mật HTTPS (hoặc localhost). Hãy mở đường dẫn bắt đầu bằng https:// trên Safari hoặc Chrome, hoặc dùng tab "Tải PDF / Ảnh từ máy".',
    };
  }

  const ua = ctx.userAgent || '';
  const isIOS = /iPhone|iPad|iPod/i.test(ua);
  const errName =
    err && typeof err === 'object' && 'name' in err
      ? String((err as { name?: unknown }).name || '')
      : '';
  const errMessage =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : '';

  if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
    const guide = isIOS
      ? 'Trên iPhone (Safari): bấm biểu tượng "aA" (hoặc nút Cài đặt trang) ở thanh địa chỉ → Cài đặt trang web → Camera → chọn "Cho phép", hoặc vào Cài đặt iPhone → Safari → Camera → Hỏi/Cho phép rồi tải lại trang.'
      : 'Trên Android (Chrome/Edge): bấm biểu tượng ổ khóa / cài đặt cạnh thanh địa chỉ → Quyền → Máy ảnh → chọn "Cho phép", sau đó bấm "Thử lại".';
    return {
      code: 'NOT_ALLOWED',
      message: `Trình duyệt đang chặn quyền truy cập Camera. ${guide}`,
    };
  }

  if (errName === 'NotReadableError' || errName === 'TrackStartError') {
    return {
      code: 'NOT_READABLE',
      message:
        'Camera đang được một ứng dụng hoặc tab khác sử dụng (ví dụ Zalo, Zoom, ứng dụng Máy ảnh...). Hãy đóng các ứng dụng đó rồi bấm "Thử lại".',
    };
  }

  if (errName === 'OverconstrainedError' || errName === 'ConstraintNotSatisfiedError') {
    return {
      code: 'OVERCONSTRAINED',
      message:
        'Thiết bị không hỗ trợ cấu hình camera yêu cầu. Hệ thống sẽ tự hạ về cấu hình tối giản để tương thích.',
      shouldRetryWithFallback: true,
    };
  }

  if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
    return {
      code: 'NOT_FOUND',
      message:
        'Không tìm thấy Camera trên thiết bị này. Bạn có thể chuyển sang tab "Tải PDF / Ảnh từ máy" để chụp ảnh hoặc chọn file.',
    };
  }

  return {
    code: 'UNKNOWN',
    message:
      errMessage ||
      'Không thể khởi động Camera trực tiếp. Hãy kiểm tra quyền Camera hoặc mở trang bằng Safari/Chrome.',
  };
}

/**
 * Kiểm tra thiết bị/trình duyệt có hỗ trợ bật đèn flash (torch) hay không.
 * Chỉ trả về true khi track.getCapabilities?.().torch === true.
 */
export function isTorchSupportedByTrack(
  track: Pick<MediaStreamTrack, 'getCapabilities'> | null | undefined
): boolean {
  if (!track || typeof track.getCapabilities !== 'function') {
    return false;
  }
  try {
    const caps = track.getCapabilities() as MediaTrackCapabilities & {
      torch?: boolean;
    };
    return caps?.torch === true;
  } catch {
    return false;
  }
}
