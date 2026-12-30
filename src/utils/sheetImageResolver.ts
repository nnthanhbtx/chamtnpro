import { useEffect, useState } from 'react';
import { loadSheetImageBlob } from '../storage';
import type { StudentSheet } from '../types';

export interface ResolvedSheetImage {
  url: string;
  revoke: () => void;
}

/**
 * Tạo nguồn URL ảnh tạm an toàn từ StudentSheet:
 * - Nếu phiếu lưu JPEG Blob trong IndexedDB (`imageBlobId`), tạo Object URL tạm và trả về hàm `revoke()`
 *   để gọi `URL.revokeObjectURL` ngay khi dùng xong (không bao giờ giữ chuỗi base64 lớn trong React state).
 * - Nếu phiếu đã có `imageDataUrl` (tải file/PDF), trả về trực tiếp với `revoke` rỗng.
 */
export async function resolveSheetImageUrl(
  sheet: Pick<StudentSheet, 'imageDataUrl' | 'imageBlobId'>
): Promise<ResolvedSheetImage> {
  if (sheet.imageBlobId) {
    const blob = await loadSheetImageBlob(sheet.imageBlobId);
    if (blob) {
      const objectUrl = URL.createObjectURL(blob);
      let revoked = false;
      return {
        url: objectUrl,
        revoke: () => {
          if (!revoked) {
            revoked = true;
            URL.revokeObjectURL(objectUrl);
          }
        },
      };
    }
  }

  return {
    url: sheet.imageDataUrl || '',
    revoke: () => {},
  };
}

/**
 * React hook cấp Object URL tạm để hiển thị ảnh phiếu lưu trong IndexedDB và tự thu hồi bằng `URL.revokeObjectURL` khi unmount/đổi phiếu
 */
export function useSheetImageUrl(
  sheet: Pick<StudentSheet, 'imageDataUrl' | 'imageBlobId'> | null | undefined
): string {
  const [url, setUrl] = useState<string>(() =>
    sheet && !sheet.imageBlobId ? sheet.imageDataUrl || '' : ''
  );

  useEffect(() => {
    if (!sheet) {
      setUrl('');
      return;
    }

    if (!sheet.imageBlobId) {
      setUrl(sheet.imageDataUrl || '');
      return;
    }

    let cancelled = false;
    let activeRevoke: (() => void) | null = null;

    void resolveSheetImageUrl(sheet).then((resolved) => {
      if (cancelled) {
        resolved.revoke();
        return;
      }
      activeRevoke = resolved.revoke;
      setUrl(resolved.url);
    });

    return () => {
      cancelled = true;
      if (activeRevoke) {
        activeRevoke();
        activeRevoke = null;
      }
    };
  }, [sheet?.imageBlobId, sheet?.imageDataUrl]);

  return url;
}
