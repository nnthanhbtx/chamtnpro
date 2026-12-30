import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  detectInAppBrowser,
  isTorchSupportedByTrack,
  mapCameraErrorToVietnamese,
} from './mobileBrowser';

describe('detectInAppBrowser', () => {
  it('detects Zalo, Facebook (FBAN/FBAV), Messenger, Instagram, and TikTok in-app browsers', () => {
    assert.deepEqual(
      detectInAppBrowser(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 ZaloTheme/light ZaloLanguage/vn'
      ),
      { isInApp: true, appName: 'Zalo', platform: 'ios' }
    );

    assert.deepEqual(
      detectInAppBrowser(
        'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 [FBAN/FB4A;FBAV/450.0.0.44.109;]'
      ),
      { isInApp: true, appName: 'Facebook', platform: 'android' }
    );

    assert.deepEqual(
      detectInAppBrowser(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) [FBAN/MessengerForiOS;FBAV/460.0.0]'
      ),
      { isInApp: true, appName: 'Messenger', platform: 'ios' }
    );

    assert.deepEqual(
      detectInAppBrowser(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) Instagram 320.0.0.21.108'
      ),
      { isInApp: true, appName: 'Instagram', platform: 'ios' }
    );

    assert.deepEqual(
      detectInAppBrowser(
        'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 BytedanceWebview/d8a21c6 TikTok'
      ),
      { isInApp: true, appName: 'TikTok', platform: 'android' }
    );
  });

  it('returns isInApp=false for standard iOS Safari and Android Chrome', () => {
    assert.deepEqual(
      detectInAppBrowser(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'
      ),
      { isInApp: false, appName: null, platform: 'ios' }
    );

    assert.deepEqual(
      detectInAppBrowser(
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'
      ),
      { isInApp: false, appName: null, platform: 'android' }
    );
  });
});

describe('mapCameraErrorToVietnamese', () => {
  it('flags insecure context first when not HTTPS', () => {
    const res = mapCameraErrorToVietnamese(new Error('insecure'), {
      isSecureContext: false,
      userAgent: 'Mozilla/5.0 (iPhone)',
    });
    assert.equal(res.code, 'INSECURE_CONTEXT');
    assert.match(res.message, /HTTPS/i);
  });

  it('provides iOS Safari and Android Chrome instructions on NotAllowedError', () => {
    const err = { name: 'NotAllowedError', message: 'Permission denied' };
    const iosRes = mapCameraErrorToVietnamese(err, {
      isSecureContext: true,
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)',
    });
    assert.equal(iosRes.code, 'NOT_ALLOWED');
    assert.match(iosRes.message, /Safari/i);

    const androidRes = mapCameraErrorToVietnamese(err, {
      isSecureContext: true,
      userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/130.0',
    });
    assert.equal(androidRes.code, 'NOT_ALLOWED');
    assert.match(androidRes.message, /Chrome/i);
  });

  it('handles NotReadableError and OverconstrainedError cleanly', () => {
    const busy = mapCameraErrorToVietnamese(
      { name: 'NotReadableError' },
      { isSecureContext: true, userAgent: 'Android' }
    );
    assert.equal(busy.code, 'NOT_READABLE');
    assert.match(busy.message, /ứng dụng/i);

    const over = mapCameraErrorToVietnamese(
      { name: 'OverconstrainedError' },
      { isSecureContext: true, userAgent: 'Android' }
    );
    assert.equal(over.code, 'OVERCONSTRAINED');
    assert.equal(over.shouldRetryWithFallback, true);
  });
});

describe('isTorchSupportedByTrack', () => {
  it('returns true only when getCapabilities().torch === true', () => {
    assert.equal(isTorchSupportedByTrack(null), false);
    assert.equal(
      isTorchSupportedByTrack({
        getCapabilities: () => ({} as MediaTrackCapabilities),
      }),
      false
    );
    assert.equal(
      isTorchSupportedByTrack({
        getCapabilities: () => ({ torch: false } as unknown as MediaTrackCapabilities),
      }),
      false
    );
    assert.equal(
      isTorchSupportedByTrack({
        getCapabilities: () => ({ torch: true } as unknown as MediaTrackCapabilities),
      }),
      true
    );
  });
});
