export const BRAND_LOGO_URL = '/assets/aistudio/IMG_20261206_130014_736_ff8c9883.jpg';

export type ThemePresetId =
  | 'ice-fire'
  | 'royal-sapphire'
  | 'molten-gold'
  | 'emerald-cyber'
  | 'obsidian-crimson'
  | 'cyber-violet'
  | 'arctic-diamond'
  | 'solar-flare'
  | 'blood-moon'
  | 'custom';

export type BackgroundLinkMode = 'proxy' | 'direct';
export type HudFrameShape = 'chamfered' | 'rounded' | 'sharp';
export type HudFontStyle = 'chakra' | 'orbitron' | 'rajdhani' | 'system';
export type DrawerDockSide = 'right' | 'left';

export interface ThemePresetMeta {
  id: ThemePresetId;
  label: string;
  tagline: string;
  leftColor: string;
  rightColor: string;
  accentColor: string;
  surfaceColor: string;
}

export const ADMIN_THEME_PRESETS: readonly ThemePresetMeta[] = [
  {
    id: 'ice-fire',
    label: 'Ice & Fire',
    tagline: 'Split lightning blue & molten gold',
    leftColor: '#38bdf8',
    rightColor: '#f97316',
    accentColor: '#fbbf24',
    surfaceColor: '#05070e',
  },
  {
    id: 'royal-sapphire',
    label: 'Royal Sapphire',
    tagline: 'Brushed titanium & ice cyan',
    leftColor: '#38bdf8',
    rightColor: '#2563eb',
    accentColor: '#fde68a',
    surfaceColor: '#03091a',
  },
  {
    id: 'molten-gold',
    label: 'Molten Gold',
    tagline: 'Inferno amber & solar bronze',
    leftColor: '#fbbf24',
    rightColor: '#ef4444',
    accentColor: '#fef08a',
    surfaceColor: '#120804',
  },
  {
    id: 'emerald-cyber',
    label: 'Emerald Cyber',
    tagline: 'Matrix jade & electric teal',
    leftColor: '#10b981',
    rightColor: '#06b6d4',
    accentColor: '#a7f3d0',
    surfaceColor: '#031210',
  },
  {
    id: 'obsidian-crimson',
    label: 'Obsidian Crimson',
    tagline: 'Dark carbon & ruby plasma',
    leftColor: '#f43f5e',
    rightColor: '#fb923c',
    accentColor: '#fecdd3',
    surfaceColor: '#110409',
  },
  {
    id: 'cyber-violet',
    label: 'Cyber Violet',
    tagline: 'Neon purple & hyper magenta',
    leftColor: '#a855f7',
    rightColor: '#ec4899',
    accentColor: '#f5d0fe',
    surfaceColor: '#0c0517',
  },
  {
    id: 'arctic-diamond',
    label: 'Arctic Diamond',
    tagline: 'Frosted platinum & glacial ice',
    leftColor: '#e2e8f0',
    rightColor: '#22d3ee',
    accentColor: '#ffffff',
    surfaceColor: '#060c14',
  },
  {
    id: 'solar-flare',
    label: 'Solar Flare',
    tagline: 'Supernova gold & cosmic indigo',
    leftColor: '#facc15',
    rightColor: '#6366f1',
    accentColor: '#fef9c3',
    surfaceColor: '#090717',
  },
  {
    id: 'blood-moon',
    label: 'Blood Moon',
    tagline: 'Crimson eclipse & volcanic ash',
    leftColor: '#dc2626',
    rightColor: '#f59e0b',
    accentColor: '#fca5a5',
    surfaceColor: '#100303',
  },
  {
    id: 'custom',
    label: 'Custom Colors',
    tagline: 'Pick your own split hex palette',
    leftColor: '#38bdf8',
    rightColor: '#f97316',
    accentColor: '#fbbf24',
    surfaceColor: '#05070e',
  },
] as const;

const VALID_THEME_IDS = new Set<ThemePresetId>(ADMIN_THEME_PRESETS.map((t) => t.id));
const VALID_SHAPES = new Set<HudFrameShape>(['chamfered', 'rounded', 'sharp']);
const VALID_FONTS = new Set<HudFontStyle>(['chakra', 'orbitron', 'rajdhani', 'system']);
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export interface AppUiConfig {
  themePreset: ThemePresetId;
  customLeftHex: string;
  customRightHex: string;
  customAccentHex: string;
  customSurfaceHex: string;
  frameShape: HudFrameShape;
  fontStyle: HudFontStyle;
  drawerSide: DrawerDockSide;
  hudScale: number; // 0.85 - 1.12
  hudOpacity: number; // 0.65 - 1.0
  glowIntensity: number; // 0.0 - 1.6
  backdropBlurPx: number; // 0 - 24
  brandTitle: string;
  brandSubtitle: string;
  showDragonFrame: boolean;
  showPlasmaBridge: boolean;
  showScanline: boolean;
  showDrawerLogo: boolean;
  showSplashLogo: boolean;
  showAltDigit: boolean;
  showEmbers: boolean;
  voiceEnabled: boolean;
  backgroundMode: BackgroundLinkMode;
  backgroundUrl: string;
  backgroundApiUrl: string;
  customHash: string;
  inviteCode: string;
  minBigSmallInr: number;
  minNumberInr: number;
  updatedAt: number;
}

export const DEFAULT_BACKGROUND_ORIGIN = 'https://www.khelv5.com';
export const DEFAULT_INVITE_CODE = '37492129439';

export const DEFAULT_UI_CONFIG: AppUiConfig = {
  themePreset: 'ice-fire',
  customLeftHex: '#38bdf8',
  customRightHex: '#f97316',
  customAccentHex: '#fbbf24',
  customSurfaceHex: '#05070e',
  frameShape: 'chamfered',
  fontStyle: 'chakra',
  drawerSide: 'right',
  hudScale: 1.0,
  hudOpacity: 0.98,
  glowIntensity: 1.0,
  backdropBlurPx: 16,
  brandTitle: '𝐀𝐙 𝐗 𝐂𝐎𝐑𝐄 𝐀𝐈',
  brandSubtitle: 'POWERED BY AI · KHELV LIVE SYNC',
  showDragonFrame: true,
  showPlasmaBridge: true,
  showScanline: true,
  showDrawerLogo: true,
  showSplashLogo: true,
  showAltDigit: true,
  showEmbers: true,
  voiceEnabled: true,
  backgroundMode: 'proxy',
  backgroundUrl: DEFAULT_BACKGROUND_ORIGIN,
  backgroundApiUrl: '',
  customHash: '',
  inviteCode: DEFAULT_INVITE_CODE,
  minBigSmallInr: 500,
  minNumberInr: 1000,
  updatedAt: 0,
};

export interface UrlValidationResult {
  ok: boolean;
  normalizedUrl?: string;
  origin?: string;
  extractedHash?: string;
  extractedInviteCode?: string;
  error?: string;
}

function isPrivateOrBlockedIpv4(host: string): boolean {
  const parts = host.split('.');
  if (parts.length !== 4) return false;
  const nums = parts.map((p) => (/^\d{1,3}$/.test(p) ? Number(p) : -1));
  if (nums.some((n) => n < 0 || n > 255)) return false;
  const [a, b] = nums;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // multicast / reserved
  return false;
}

function isPrivateOrBlockedHostname(hostname: string): boolean {
  const clean = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!clean) return true;
  if (
    clean === 'localhost' ||
    clean === '0.0.0.0' ||
    clean === '::' ||
    clean === '::1' ||
    clean === 'metadata.google.internal' ||
    clean === 'metadata' ||
    clean.endsWith('.localhost') ||
    clean.endsWith('.local') ||
    clean.endsWith('.internal') ||
    clean.endsWith('.arpa')
  ) {
    return true;
  }
  if (/^\d+$/.test(clean) || /^0x[0-9a-f]+$/i.test(clean)) {
    return true;
  }
  if (isPrivateOrBlockedIpv4(clean)) {
    return true;
  }
  if (clean.includes(':')) {
    return true;
  }
  if (!clean.includes('.')) {
    return true;
  }
  return false;
}

function extractInviteCodeFromUrl(parsed: URL): string | undefined {
  const keys = ['invitationCode', 'inviteCode', 'r_code', 'invite', 'ref', 'code'];
  for (const k of keys) {
    const val = parsed.searchParams.get(k);
    if (val && /^[a-zA-Z0-9_-]{3,40}$/.test(val.trim())) {
      return val.trim();
    }
  }
  if (parsed.hash && parsed.hash.includes('?')) {
    const queryPart = parsed.hash.slice(parsed.hash.indexOf('?') + 1);
    const hashParams = new URLSearchParams(queryPart);
    for (const k of keys) {
      const val = hashParams.get(k);
      if (val && /^[a-zA-Z0-9_-]{3,40}$/.test(val.trim())) {
        return val.trim();
      }
    }
  }
  return undefined;
}

/**
 * Strictly validates an admin-supplied background portal URL against XSS and SSRF.
 * Allows HTTPS public domains only. Also extracts any hash route or invitation code.
 */
export function validateSafeBackgroundUrl(raw: string): UrlValidationResult {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Background URL must be a string.' };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: 'Background URL is required.' };
  }
  if (trimmed.length > 512) {
    return { ok: false, error: 'Background URL is too long (max 512 chars).' };
  }
  if (/[\u0000-\u001f\u007f\s]/.test(trimmed)) {
    return { ok: false, error: 'Background URL cannot contain whitespace or control characters.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Please enter a valid https:// URL.' };
  }

  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only secure https:// URLs are allowed.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Embedded credentials in URLs are not allowed.' };
  }
  if (isPrivateOrBlockedHostname(parsed.hostname)) {
    return { ok: false, error: 'Private, loopback, or internal hostnames are blocked.' };
  }
  if (parsed.port && parsed.port !== '443') {
    return { ok: false, error: 'Only standard HTTPS port (443) is allowed.' };
  }

  const normalizedUrl = parsed.toString().replace(/\/$/, '');
  const extractedHash = sanitizeHashRoute(parsed.hash);
  const extractedInviteCode = extractInviteCodeFromUrl(parsed);

  return {
    ok: true,
    normalizedUrl:
      parsed.pathname === '/' && !parsed.search && !parsed.hash ? parsed.origin : normalizedUrl,
    origin: parsed.origin,
    ...(extractedHash ? { extractedHash } : {}),
    ...(extractedInviteCode ? { extractedInviteCode } : {}),
  };
}

/**
 * Helper for admin paste UX: auto-prepends https:// if the user typed a bare domain like `www.example.com`.
 */
export function normalizePastedGameUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    return trimmed;
  }
  if (trimmed.includes('.') && !trimmed.includes(' ')) {
    return `https://${trimmed}`;
  }
  return trimmed;
}

export function sanitizeHexColor(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const clean = raw.trim();
  return HEX_COLOR_RE.test(clean) ? clean.toLowerCase() : fallback;
}

export function sanitizeHashRoute(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const clean = raw
    .replace(/[\u0000-\u001f\u007f\s<>'"`\\]/g, '')
    .trim()
    .slice(0, 180);
  if (!clean) return '';
  if (clean.startsWith('#/')) return clean;
  if (clean.startsWith('/')) return `#${clean}`;
  return '';
}

export function sanitizeInviteCode(raw: unknown, fallback: string = DEFAULT_INVITE_CODE): string {
  if (typeof raw !== 'string') return fallback;
  const clean = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40);
  return clean || fallback;
}

function sanitizeShortText(raw: unknown, maxLen: number, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const clean = raw
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[<>]/g, '')
    .trim()
    .slice(0, maxLen);
  return clean || fallback;
}

function clampNum(raw: unknown, min: number, max: number, fallback: number, decimals = 2): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return fallback;
  const clamped = Math.min(max, Math.max(min, raw));
  const factor = Math.pow(10, decimals);
  return Math.round(clamped * factor) / factor;
}

export function sanitizeUiConfigPatch(
  patch: unknown,
  current: AppUiConfig = DEFAULT_UI_CONFIG,
  nowMs: number = Date.now()
): { ok: true; config: AppUiConfig } | { ok: false; error: string } {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    return { ok: false, error: 'Invalid configuration payload.' };
  }
  const obj = patch as Record<string, unknown>;

  let nextBgUrl = current.backgroundUrl;
  let autoExtractedHash = '';
  let autoExtractedInvite = '';
  if (obj.backgroundUrl !== undefined) {
    const check = validateSafeBackgroundUrl(String(obj.backgroundUrl));
    if (!check.ok || !check.normalizedUrl) {
      return { ok: false, error: check.error || 'Invalid background URL.' };
    }
    nextBgUrl = check.normalizedUrl;
    if (check.extractedHash) autoExtractedHash = check.extractedHash;
    if (check.extractedInviteCode) autoExtractedInvite = check.extractedInviteCode;
  }

  let nextApiUrl = current.backgroundApiUrl;
  if (obj.backgroundApiUrl !== undefined) {
    const rawApi = String(obj.backgroundApiUrl).trim();
    if (!rawApi) {
      nextApiUrl = '';
    } else {
      const apiCheck = validateSafeBackgroundUrl(rawApi);
      if (!apiCheck.ok || !apiCheck.origin) {
        return { ok: false, error: `API URL invalid: ${apiCheck.error || 'must be public https://'}` };
      }
      nextApiUrl = apiCheck.origin;
    }
  }

  const nextTheme: ThemePresetId =
    typeof obj.themePreset === 'string' && VALID_THEME_IDS.has(obj.themePreset as ThemePresetId)
      ? (obj.themePreset as ThemePresetId)
      : current.themePreset;

  const nextShape: HudFrameShape =
    typeof obj.frameShape === 'string' && VALID_SHAPES.has(obj.frameShape as HudFrameShape)
      ? (obj.frameShape as HudFrameShape)
      : current.frameShape;

  const nextFont: HudFontStyle =
    typeof obj.fontStyle === 'string' && VALID_FONTS.has(obj.fontStyle as HudFontStyle)
      ? (obj.fontStyle as HudFontStyle)
      : current.fontStyle;

  const nextDrawerSide: DrawerDockSide =
    obj.drawerSide === 'left' || obj.drawerSide === 'right'
      ? obj.drawerSide
      : current.drawerSide;

  const nextMode: BackgroundLinkMode =
    obj.backgroundMode === 'proxy' || obj.backgroundMode === 'direct'
      ? obj.backgroundMode
      : current.backgroundMode;

  const minBigSmall = clampNum(obj.minBigSmallInr, 100, 100000, current.minBigSmallInr, 0);
  const rawMinNumber = clampNum(obj.minNumberInr, 100, 200000, current.minNumberInr, 0);
  const minNumber = Math.max(minBigSmall, rawMinNumber);

  const explicitHash =
    obj.customHash !== undefined ? sanitizeHashRoute(obj.customHash) : current.customHash;
  const nextCustomHash = explicitHash || (obj.customHash === '' ? '' : autoExtractedHash);

  const nextInviteCode =
    obj.inviteCode !== undefined
      ? sanitizeInviteCode(obj.inviteCode, autoExtractedInvite || current.inviteCode)
      : autoExtractedInvite || current.inviteCode;

  return {
    ok: true,
    config: {
      themePreset: nextTheme,
      customLeftHex:
        obj.customLeftHex !== undefined
          ? sanitizeHexColor(obj.customLeftHex, current.customLeftHex)
          : current.customLeftHex,
      customRightHex:
        obj.customRightHex !== undefined
          ? sanitizeHexColor(obj.customRightHex, current.customRightHex)
          : current.customRightHex,
      customAccentHex:
        obj.customAccentHex !== undefined
          ? sanitizeHexColor(obj.customAccentHex, current.customAccentHex)
          : current.customAccentHex,
      customSurfaceHex:
        obj.customSurfaceHex !== undefined
          ? sanitizeHexColor(obj.customSurfaceHex, current.customSurfaceHex)
          : current.customSurfaceHex,
      frameShape: nextShape,
      fontStyle: nextFont,
      drawerSide: nextDrawerSide,
      hudScale: clampNum(obj.hudScale, 0.85, 1.12, current.hudScale, 2),
      hudOpacity: clampNum(obj.hudOpacity, 0.65, 1.0, current.hudOpacity, 2),
      glowIntensity: clampNum(obj.glowIntensity, 0, 1.6, current.glowIntensity, 2),
      backdropBlurPx: clampNum(obj.backdropBlurPx, 0, 24, current.backdropBlurPx, 0),
      brandTitle:
        obj.brandTitle !== undefined
          ? sanitizeShortText(obj.brandTitle, 48, DEFAULT_UI_CONFIG.brandTitle)
          : current.brandTitle,
      brandSubtitle:
        obj.brandSubtitle !== undefined
          ? sanitizeShortText(obj.brandSubtitle, 72, DEFAULT_UI_CONFIG.brandSubtitle)
          : current.brandSubtitle,
      showDragonFrame:
        typeof obj.showDragonFrame === 'boolean' ? obj.showDragonFrame : current.showDragonFrame,
      showPlasmaBridge:
        typeof obj.showPlasmaBridge === 'boolean' ? obj.showPlasmaBridge : current.showPlasmaBridge,
      showScanline:
        typeof obj.showScanline === 'boolean' ? obj.showScanline : current.showScanline,
      showDrawerLogo:
        typeof obj.showDrawerLogo === 'boolean' ? obj.showDrawerLogo : current.showDrawerLogo,
      showSplashLogo:
        typeof obj.showSplashLogo === 'boolean' ? obj.showSplashLogo : current.showSplashLogo,
      showAltDigit:
        typeof obj.showAltDigit === 'boolean' ? obj.showAltDigit : current.showAltDigit,
      showEmbers:
        typeof obj.showEmbers === 'boolean' ? obj.showEmbers : current.showEmbers,
      voiceEnabled:
        typeof obj.voiceEnabled === 'boolean' ? obj.voiceEnabled : current.voiceEnabled,
      backgroundMode: nextMode,
      backgroundUrl: nextBgUrl,
      backgroundApiUrl: nextApiUrl,
      customHash: nextCustomHash,
      inviteCode: nextInviteCode,
      minBigSmallInr: minBigSmall,
      minNumberInr: minNumber,
      updatedAt: nowMs,
    },
  };
}

export function resolveRegisterHash(inviteCode: string, customHash?: string): string {
  const cleanCustom = sanitizeHashRoute(customHash);
  if (cleanCustom) return cleanCustom;
  const safeCode = sanitizeInviteCode(inviteCode, DEFAULT_INVITE_CODE);
  return `#/register?invitationCode=${encodeURIComponent(safeCode)}`;
}

export function resolveEffectiveIframeSrc(config: AppUiConfig): string {
  const hash = resolveRegisterHash(config.inviteCode, config.customHash);
  if (config.backgroundMode === 'direct') {
    const check = validateSafeBackgroundUrl(config.backgroundUrl);
    if (check.ok && check.normalizedUrl) {
      if (config.backgroundUrl.includes('#')) {
        return check.normalizedUrl;
      }
      return config.customHash
        ? `${check.origin}/${hash}`
        : check.normalizedUrl;
    }
  }
  return `/khelv/${hash}`;
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = HEX_COLOR_RE.test(hex) ? hex : '#38bdf8';
  const r = parseInt(clean.slice(1, 3), 16);
  const g = parseInt(clean.slice(3, 5), 16);
  const b = parseInt(clean.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function rgbToHex(r: number, g: number, b: number): string {
  return (
    '#' +
    [clampByte(r), clampByte(g), clampByte(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
  );
}

/**
 * Mixes a #rrggbb hex color toward targetHex by ratio (0..1).
 * Used to derive deep shades, soft highlights, and tinted dark surfaces for every theme preset & custom palette.
 */
export function mixHex(baseHex: string, targetHex: string, ratio: number): string {
  const safeBase = HEX_COLOR_RE.test(baseHex) ? baseHex : '#38bdf8';
  const safeTarget = HEX_COLOR_RE.test(targetHex) ? targetHex : '#05070e';
  const t = Math.max(0, Math.min(1, ratio));
  const br = parseInt(safeBase.slice(1, 3), 16);
  const bg = parseInt(safeBase.slice(3, 5), 16);
  const bb = parseInt(safeBase.slice(5, 7), 16);
  const tr = parseInt(safeTarget.slice(1, 3), 16);
  const tg = parseInt(safeTarget.slice(3, 5), 16);
  const tb = parseInt(safeTarget.slice(5, 7), 16);
  return rgbToHex(br + (tr - br) * t, bg + (tg - bg) * t, bb + (tb - bb) * t);
}

export interface ResolvedThemePalette {
  id: ThemePresetId;
  left: string;
  leftDeep: string;
  leftSoft: string;
  leftGlow: string;
  right: string;
  rightDeep: string;
  rightSoft: string;
  rightGlow: string;
  accent: string;
  accentDeep: string;
  accentSoft: string;
  accentGlow: string;
  surface: string;
  surfaceTop: string;
  surfaceMid: string;
  surfaceBot: string;
  cardTop: string;
  cardMid: string;
  cardBot: string;
}

/**
 * Resolves the complete color token palette for any preset or custom hex config,
 * guaranteeing that CSS surfaces, borders, buttons, SVGs, and 2D canvases all change together.
 */
export function resolveThemePalette(config: AppUiConfig): ResolvedThemePalette {
  const preset =
    ADMIN_THEME_PRESETS.find((p) => p.id === config.themePreset) ?? ADMIN_THEME_PRESETS[0];
  const isCustom = config.themePreset === 'custom';

  const left = isCustom ? sanitizeHexColor(config.customLeftHex, '#38bdf8') : preset.leftColor;
  const right = isCustom ? sanitizeHexColor(config.customRightHex, '#f97316') : preset.rightColor;
  const accent = isCustom ? sanitizeHexColor(config.customAccentHex, '#fbbf24') : preset.accentColor;
  const surface = isCustom
    ? sanitizeHexColor(config.customSurfaceHex, '#05070e')
    : preset.surfaceColor;

  const leftDeep = mixHex(left, '#04060d', 0.44);
  const leftSoft = mixHex(left, '#ffffff', 0.62);
  const rightDeep = mixHex(right, '#04060d', 0.42);
  const rightSoft = mixHex(right, '#ffffff', 0.58);
  const accentDeep = mixHex(accent, '#090604', 0.42);
  const accentSoft = mixHex(accent, '#ffffff', 0.52);

  const surfaceTopHex = mixHex(surface, left, 0.14);
  const surfaceMidHex = mixHex(surface, '#02040a', 0.22);
  const surfaceBotHex = mixHex(surface, '#010206', 0.58);

  const cardTopHex = mixHex(surface, left, 0.2);
  const cardMidHex = mixHex(surface, right, 0.08);
  const cardBotHex = mixHex(surface, '#010207', 0.52);

  return {
    id: config.themePreset,
    left,
    leftDeep,
    leftSoft,
    leftGlow: hexToRgba(left, 0.58),
    right,
    rightDeep,
    rightSoft,
    rightGlow: hexToRgba(right, 0.56),
    accent,
    accentDeep,
    accentSoft,
    accentGlow: hexToRgba(accent, 0.52),
    surface,
    surfaceTop: hexToRgba(surfaceTopHex, 0.96),
    surfaceMid: hexToRgba(surfaceMidHex, 0.98),
    surfaceBot: hexToRgba(surfaceBotHex, 0.99),
    cardTop: hexToRgba(cardTopHex, 0.92),
    cardMid: hexToRgba(cardMidHex, 0.95),
    cardBot: hexToRgba(cardBotHex, 0.99),
  };
}

