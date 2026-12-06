import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ADMIN_THEME_PRESETS,
  DEFAULT_UI_CONFIG,
  mixHex,
  normalizePastedGameUrl,
  resolveEffectiveIframeSrc,
  resolveRegisterHash,
  resolveThemePalette,
  sanitizeHexColor,
  sanitizeInviteCode,
  sanitizeUiConfigPatch,
  validateSafeBackgroundUrl,
} from './adminConfig';
import {
  SECRET_ADMIN_TAP_TARGET,
  SECRET_OWNER_TAP_TARGET,
  advanceSecretOwnerTap,
} from './hudState';

describe('validateSafeBackgroundUrl (SSRF & XSS hardening)', () => {
  it('accepts valid public https URLs and extracts hash + inviteCode', () => {
    const r1 = validateSafeBackgroundUrl('https://www.khelv5.com');
    assert.equal(r1.ok, true);
    assert.equal(r1.origin, 'https://www.khelv5.com');
    assert.equal(r1.normalizedUrl, 'https://www.khelv5.com');

    const r2 = validateSafeBackgroundUrl('https://example.com/#/register?invitationCode=123456');
    assert.equal(r2.ok, true);
    assert.equal(r2.origin, 'https://example.com');
    assert.equal(r2.extractedInviteCode, '123456');
    assert.equal(r2.extractedHash, '#/register?invitationCode=123456');

    const r3 = validateSafeBackgroundUrl('https://portal.example.org/#/register?r_code=ABC999');
    assert.equal(r3.ok, true);
    assert.equal(r3.extractedInviteCode, 'ABC999');
  });

  it('rejects non-HTTPS schemes including javascript:, data:, file:, http:', () => {
    for (const bad of [
      'http://www.khelv5.com',
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'file:///etc/passwd',
      'vbscript:msgbox(1)',
    ]) {
      const res = validateSafeBackgroundUrl(bad);
      assert.equal(res.ok, false, `Expected ${bad} to be rejected`);
    }
  });

  it('blocks loopback, private IPs, cloud metadata, and internal hostnames', () => {
    for (const bad of [
      'https://localhost/admin',
      'https://sub.localhost/',
      'https://127.0.0.1/',
      'https://10.0.0.5/',
      'https://172.16.0.1/',
      'https://192.168.1.10/',
      'https://169.254.169.254/latest/meta-data/',
      'https://metadata.google.internal/',
      'https://0.0.0.0/',
      'https://[::1]/',
      'https://service.local/',
      'https://intranet.internal/',
      'https://2130706433/',
      'https://user:pass@example.com/',
      'https://example.com:8443/',
    ]) {
      const res = validateSafeBackgroundUrl(bad);
      assert.equal(res.ok, false, `Expected ${bad} to be blocked`);
    }
  });

  it('normalizes bare pasted domain names to https://', () => {
    assert.equal(normalizePastedGameUrl('www.khelv5.com'), 'https://www.khelv5.com');
    assert.equal(normalizePastedGameUrl('https://example.com'), 'https://example.com');
    assert.equal(normalizePastedGameUrl('javascript:alert(1)'), 'javascript:alert(1)');
  });
});

describe('sanitizeUiConfigPatch & full UI theme system', () => {
  it('provides 10 theme presets including custom', () => {
    assert.equal(ADMIN_THEME_PRESETS.length, 10);
    assert.ok(ADMIN_THEME_PRESETS.some((p) => p.id === 'custom'));
    assert.ok(ADMIN_THEME_PRESETS.some((p) => p.id === 'cyber-violet'));
  });

  it('sanitizes strings, custom hex colors, layout options, and clamps ranges', () => {
    const res = sanitizeUiConfigPatch(
      {
        themePreset: 'custom',
        customLeftHex: '#00FFAA',
        customRightHex: 'not-a-color',
        frameShape: 'rounded',
        fontStyle: 'orbitron',
        drawerSide: 'left',
        hudScale: 2.5,
        hudOpacity: 5,
        glowIntensity: -2,
        backdropBlurPx: 99,
        brandTitle: '  <script>AZ X PRO</script>  ',
        minBigSmallInr: 600,
        minNumberInr: 400,
        inviteCode: '9988-ABC!@#',
        showAltDigit: false,
        showDragonFrame: false,
      },
      DEFAULT_UI_CONFIG,
      1700000000000
    );
    assert.equal(res.ok, true);
    if (!res.ok) return;
    assert.equal(res.config.themePreset, 'custom');
    assert.equal(res.config.customLeftHex, '#00ffaa');
    assert.equal(res.config.customRightHex, DEFAULT_UI_CONFIG.customRightHex);
    assert.equal(res.config.frameShape, 'rounded');
    assert.equal(res.config.fontStyle, 'orbitron');
    assert.equal(res.config.drawerSide, 'left');
    assert.equal(res.config.hudScale, 1.12);
    assert.equal(res.config.hudOpacity, 1);
    assert.equal(res.config.glowIntensity, 0);
    assert.equal(res.config.backdropBlurPx, 24);
    assert.ok(!res.config.brandTitle.includes('<'));
    assert.equal(res.config.minBigSmallInr, 600);
    assert.equal(res.config.minNumberInr, 600);
    assert.equal(res.config.inviteCode, '9988-ABC');
    assert.equal(res.config.showAltDigit, false);
    assert.equal(res.config.showDragonFrame, false);
    assert.equal(sanitizeHexColor('red', '#112233'), '#112233');
  });

  it('rejects invalid backgroundUrl and backgroundApiUrl in patch', () => {
    assert.equal(
      sanitizeUiConfigPatch({ backgroundUrl: 'https://169.254.169.254/latest/meta-data' }, DEFAULT_UI_CONFIG).ok,
      false
    );
    assert.equal(
      sanitizeUiConfigPatch({ backgroundApiUrl: 'http://localhost:8080' }, DEFAULT_UI_CONFIG).ok,
      false
    );
  });

  it('resolves iframe src for proxy, custom hash, and direct modes', () => {
    assert.equal(
      resolveEffectiveIframeSrc(DEFAULT_UI_CONFIG),
      '/khelv/#/register?invitationCode=37492129439'
    );
    assert.equal(
      resolveRegisterHash('12345', '#/register?r_code=999'),
      '#/register?r_code=999'
    );
    assert.equal(
      resolveEffectiveIframeSrc({
        ...DEFAULT_UI_CONFIG,
        backgroundMode: 'direct',
        backgroundUrl: 'https://portal.example.com/#/home',
      }),
      'https://portal.example.com/#/home'
    );
    assert.equal(sanitizeInviteCode('   '), DEFAULT_UI_CONFIG.inviteCode);
  });

  it('resolves complete distinct theme palettes for all presets and custom hex colors', () => {
    const emerald = resolveThemePalette({ ...DEFAULT_UI_CONFIG, themePreset: 'emerald-cyber' });
    assert.equal(emerald.left, '#10b981');
    assert.equal(emerald.right, '#06b6d4');
    assert.notEqual(emerald.leftDeep, emerald.left);
    assert.notEqual(emerald.leftSoft, emerald.left);
    assert.ok(emerald.leftGlow.startsWith('rgba(16, 185, 129,'));

    const violet = resolveThemePalette({ ...DEFAULT_UI_CONFIG, themePreset: 'cyber-violet' });
    assert.equal(violet.left, '#a855f7');
    assert.equal(violet.right, '#ec4899');
    assert.notEqual(violet.cardTop, emerald.cardTop);

    const custom = resolveThemePalette({
      ...DEFAULT_UI_CONFIG,
      themePreset: 'custom',
      customLeftHex: '#00ff88',
      customRightHex: '#ff0077',
      customAccentHex: '#ffee00',
      customSurfaceHex: '#100820',
    });
    assert.equal(custom.left, '#00ff88');
    assert.equal(custom.right, '#ff0077');
    assert.equal(custom.accent, '#ffee00');
    assert.equal(custom.surface, '#100820');
    assert.equal(mixHex('#000000', '#ffffff', 0.5), '#808080');
  });
});

describe('Splash 10-click owner vs 20-click admin targets', () => {
  it('exposes distinct 10 and 20 targets and triggers cleanly', () => {
    assert.equal(SECRET_OWNER_TAP_TARGET, 10);
    assert.equal(SECRET_ADMIN_TAP_TARGET, 20);

    let count = 0;
    let last = 0;
    for (let i = 1; i <= 19; i++) {
      const r = advanceSecretOwnerTap({
        currentCount: count,
        lastTapAtMs: last,
        nowMs: 1000 + i * 100,
        targetCount: SECRET_ADMIN_TAP_TARGET,
      });
      assert.equal(r.triggered, false);
      assert.equal(r.nextCount, i);
      count = r.nextCount;
      last = r.lastTapAtMs;
    }
    const finalTap = advanceSecretOwnerTap({
      currentCount: count,
      lastTapAtMs: last,
      nowMs: 3000,
      targetCount: SECRET_ADMIN_TAP_TARGET,
    });
    assert.equal(finalTap.triggered, true);
    assert.equal(finalTap.nextCount, 0);
  });
});
