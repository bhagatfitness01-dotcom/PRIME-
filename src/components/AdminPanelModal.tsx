import React, { useEffect, useState } from 'react';
import {
  Activity,
  Check,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Layers,
  Lock,
  LogOut,
  Palette,
  RefreshCw,
  RotateCcw,
  Save,
  Shield,
  Sliders,
  X,
} from 'lucide-react';
import {
  ADMIN_THEME_PRESETS,
  BRAND_LOGO_URL,
  DEFAULT_BACKGROUND_ORIGIN,
  DEFAULT_INVITE_CODE,
  type AppUiConfig,
  type BackgroundLinkMode,
  type DrawerDockSide,
  type HudFontStyle,
  type HudFrameShape,
  type ThemePresetId,
  normalizePastedGameUrl,
  validateSafeBackgroundUrl,
} from '../utils/adminConfig';

interface AdminPanelModalProps {
  currentConfig: AppUiConfig;
  onLivePreview?: (draft: AppUiConfig | null) => void;
  onConfigSaved: (nextConfig: AppUiConfig, reloadFrame?: boolean) => void;
  onClose: () => void;
}

type AuthMode = 'loading' | 'env' | 'claimed' | 'setup-required';
type AdminTab = 'themes' | 'layout' | 'background' | 'security';

interface LinkTestResult {
  reachable: boolean;
  status: number;
  latencyMs: number;
  finalOrigin: string;
  blocksDirectIframe?: boolean;
  error?: string;
}

export const AdminPanelModal: React.FC<AdminPanelModalProps> = ({
  currentConfig,
  onLivePreview,
  onConfigSaved,
  onClose,
}) => {
  const [authMode, setAuthMode] = useState<AuthMode>('loading');
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');

  const [activeTab, setActiveTab] = useState<AdminTab>('themes');
  const [draft, setDraft] = useState<AppUiConfig>(() => ({ ...currentConfig }));
  const [saveBusy, setSaveBusy] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saveSuccess, setSaveSuccess] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);

  const [linkTestBusy, setLinkTestBusy] = useState(false);
  const [linkTestResult, setLinkTestResult] = useState<LinkTestResult | null>(null);

  const [newAdminKey, setNewAdminKey] = useState('');
  const [confirmNewKey, setConfirmNewKey] = useState('');
  const [keyBusy, setKeyBusy] = useState(false);
  const [keyMsg, setKeyMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    setDraft({ ...currentConfig });
  }, [currentConfig]);

  // Clear live preview when modal unmounts
  useEffect(() => {
    return () => {
      onLivePreview?.(null);
    };
  }, [onLivePreview]);

  useEffect(() => {
    let active = true;
    fetch('/api/admin/status', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { ok?: boolean; mode?: 'env' | 'claimed' | 'setup-required' } | null) => {
        if (!active) return;
        if (data?.ok && data.mode) {
          setAuthMode(data.mode);
        } else {
          setAuthMode('env');
        }
      })
      .catch(() => {
        if (active) setAuthMode('env');
      });
    return () => {
      active = false;
    };
  }, []);

  const handleClose = () => {
    onLivePreview?.(null);
    onClose();
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    const trimmed = passcode.trim();
    if (!trimmed) {
      setAuthError('Enter the admin access key.');
      return;
    }

    const isBootstrap = authMode === 'setup-required';
    if (isBootstrap) {
      if (trimmed.length < 6) {
        setAuthError('Admin key must be at least 6 characters.');
        return;
      }
      if (trimmed !== confirmPasscode.trim()) {
        setAuthError('Admin keys do not match.');
        return;
      }
    }

    setAuthBusy(true);
    try {
      const endpoint = isBootstrap ? '/api/admin/bootstrap' : '/api/admin/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: trimmed }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        adminToken?: string;
        mode?: 'env' | 'claimed';
        error?: string;
      };
      if (!res.ok || !data.ok || !data.adminToken) {
        setAuthError(data.error || 'Authentication failed.');
        return;
      }
      // Admin session token stays strictly in React memory (never localStorage)
      setAdminToken(data.adminToken);
      setPasscode('');
      setConfirmPasscode('');
      if (data.mode) setAuthMode(data.mode);

      const cfgRes = await fetch('/api/admin/config', {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${data.adminToken}` },
      });
      if (cfgRes.ok) {
        const cfgData = (await cfgRes.json()) as { ok?: boolean; config?: AppUiConfig };
        if (cfgData.ok && cfgData.config) {
          setDraft(cfgData.config);
        }
      }
    } catch {
      setAuthError('Unable to reach server. Please try again.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogout = async () => {
    const tok = adminToken;
    setAdminToken(null);
    setPasscode('');
    setSaveSuccess('');
    setSaveError('');
    onLivePreview?.(null);
    if (tok) {
      try {
        await fetch('/api/admin/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${tok}` },
        });
      } catch {
        // ignore network errors during sign out
      }
    }
  };

  const normalizedBgUrl = normalizePastedGameUrl(draft.backgroundUrl);
  const urlCheck = validateSafeBackgroundUrl(normalizedBgUrl);
  const apiUrlTrimmed = draft.backgroundApiUrl.trim();
  const apiUrlCheck = apiUrlTrimmed
    ? validateSafeBackgroundUrl(normalizePastedGameUrl(apiUrlTrimmed))
    : { ok: true };

  const updateField = <K extends keyof AppUiConfig>(key: K, value: AppUiConfig[K]) => {
    setDraft((prev) => {
      const next = { ...prev, [key]: value };
      if (adminToken) {
        onLivePreview?.(next);
      }
      return next;
    });
    setSaveSuccess('');
    setSaveError('');
  };

  const handleBackgroundUrlChange = (raw: string) => {
    setLinkTestResult(null);
    const normalized = normalizePastedGameUrl(raw);
    const parsed = validateSafeBackgroundUrl(normalized);
    setDraft((prev) => ({
      ...prev,
      backgroundUrl: raw,
      ...(parsed.ok && parsed.extractedInviteCode
        ? { inviteCode: parsed.extractedInviteCode }
        : {}),
      ...(parsed.ok && parsed.extractedHash ? { customHash: parsed.extractedHash } : {}),
    }));
    setSaveSuccess('');
    setSaveError('');
  };

  const handleTestLink = async () => {
    if (!adminToken || !urlCheck.ok || !urlCheck.normalizedUrl) return;
    setLinkTestBusy(true);
    setLinkTestResult(null);
    try {
      const res = await fetch('/api/admin/test-link', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ url: urlCheck.normalizedUrl }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        reachable?: boolean;
        status?: number;
        latencyMs?: number;
        finalOrigin?: string;
        blocksDirectIframe?: boolean;
        error?: string;
      };
      if (res.status === 401) {
        setAdminToken(null);
        setAuthError('Session expired. Please sign in again.');
        return;
      }
      setLinkTestResult({
        reachable: Boolean(data.reachable),
        status: data.status ?? 0,
        latencyMs: data.latencyMs ?? 0,
        finalOrigin: data.finalOrigin || urlCheck.origin || '',
        blocksDirectIframe: data.blocksDirectIframe,
        error: data.error,
      });
    } catch {
      setLinkTestResult({
        reachable: false,
        status: 0,
        latencyMs: 0,
        finalOrigin: urlCheck.origin || '',
        error: 'Could not run link check.',
      });
    } finally {
      setLinkTestBusy(false);
    }
  };

  const handleSave = async (forceReloadFrame = false) => {
    if (!adminToken) return;
    setSaveError('');
    setSaveSuccess('');

    if (!urlCheck.ok || !urlCheck.normalizedUrl) {
      setActiveTab('background');
      setSaveError(urlCheck.error || 'Invalid background URL.');
      return;
    }
    if (!apiUrlCheck.ok) {
      setActiveTab('background');
      setSaveError(`API URL invalid: ${'error' in apiUrlCheck ? apiUrlCheck.error : 'must be https://'}`);
      return;
    }

    const payloadToSave: AppUiConfig = {
      ...draft,
      backgroundUrl: urlCheck.normalizedUrl,
      backgroundApiUrl: apiUrlTrimmed ? normalizePastedGameUrl(apiUrlTrimmed) : '',
    };

    setSaveBusy(true);
    try {
      const bgChanged =
        forceReloadFrame ||
        payloadToSave.backgroundUrl !== currentConfig.backgroundUrl ||
        payloadToSave.backgroundApiUrl !== currentConfig.backgroundApiUrl ||
        payloadToSave.backgroundMode !== currentConfig.backgroundMode ||
        payloadToSave.customHash !== currentConfig.customHash ||
        payloadToSave.inviteCode !== currentConfig.inviteCode;

      const res = await fetch('/api/admin/config', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(payloadToSave),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        config?: AppUiConfig;
        error?: string;
      };
      if (res.status === 401) {
        setAdminToken(null);
        setAuthError('Admin session expired. Please sign in again.');
        return;
      }
      if (!res.ok || !data.ok || !data.config) {
        setSaveError(data.error || 'Failed to save changes.');
        return;
      }
      setDraft(data.config);
      onLivePreview?.(null);
      onConfigSaved(data.config, bgChanged);
      setSaveSuccess(
        bgChanged
          ? 'Saved & reloaded live game portal (asset cache refreshed).'
          : 'All UI theme & layout settings saved permanently.'
      );
      window.setTimeout(() => setSaveSuccess(''), 3600);
    } catch {
      setSaveError('Network error while saving settings.');
    } finally {
      setSaveBusy(false);
    }
  };

  const handleResetDefaults = async () => {
    if (!adminToken) return;
    setSaveBusy(true);
    setSaveError('');
    setSaveSuccess('');
    try {
      const res = await fetch('/api/admin/config/reset', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const data = (await res.json()) as {
        ok?: boolean;
        config?: AppUiConfig;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.config) {
        setSaveError(data.error || 'Reset failed.');
        return;
      }
      setDraft(data.config);
      setConfirmReset(false);
      setLinkTestResult(null);
      onLivePreview?.(null);
      onConfigSaved(data.config, true);
      setSaveSuccess('Restored default Ice & Fire theme and KhelV5 link.');
      window.setTimeout(() => setSaveSuccess(''), 3200);
    } catch {
      setSaveError('Network error while resetting.');
    } finally {
      setSaveBusy(false);
    }
  };

  const handleChangeKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminToken) return;
    setKeyMsg(null);
    const k1 = newAdminKey.trim();
    if (k1.length < 6) {
      setKeyMsg({ type: 'err', text: 'New key must be at least 6 characters.' });
      return;
    }
    if (k1 !== confirmNewKey.trim()) {
      setKeyMsg({ type: 'err', text: 'Keys do not match.' });
      return;
    }
    setKeyBusy(true);
    try {
      const res = await fetch('/api/admin/change-key', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ newPasscode: k1 }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setKeyMsg({ type: 'err', text: data.error || 'Could not update key.' });
        return;
      }
      setNewAdminKey('');
      setConfirmNewKey('');
      setKeyMsg({ type: 'ok', text: 'Admin key updated and hashed on server.' });
    } catch {
      setKeyMsg({ type: 'err', text: 'Network error updating key.' });
    } finally {
      setKeyBusy(false);
    }
  };

  return (
    <div
      data-testid="admin-panel-modal"
      role="dialog"
      aria-modal="true"
      aria-label="AZ X CORE AI Admin Control Panel"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-2.5 backdrop-blur-sm sm:p-5"
    >
      <div className="dragon-chamfer-outer dragon-border-glow dragon-metal-bezel w-full max-w-[600px] p-[2.5px]">
        <div className="dragon-chamfer-inner dragon-glass-panel relative flex max-h-[92dvh] flex-col overflow-hidden text-white">
          <div className="scan-sweep-line azx-scanline pointer-events-none absolute left-0 right-0 top-0 h-0.5" />
          {/* Header */}
          <header className="azx-divider flex items-center justify-between border-b bg-black/40 px-4 py-3 sm:px-5">
            <div className="flex items-center gap-3">
              <div className="azx-split-ring h-11 w-11 shrink-0 rounded-full p-[2px]">
                <img
                  src={BRAND_LOGO_URL}
                  alt="AZ X CORE AI"
                  className="h-full w-full rounded-full object-cover"
                />
              </div>
              <div className="min-w-0">
                <h2 className="font-display azx-text-gradient text-sm font-bold tracking-[0.14em] sm:text-base">
                  OWNER ADMIN CONSOLE
                </h2>
                <p className="font-mono-tabular text-[10px] tracking-wider text-slate-300/80">
                  {adminToken
                    ? 'AUTHENTICATED · LIVE THEME PREVIEW'
                    : authMode === 'setup-required'
                      ? 'FIRST-RUN KEY SETUP'
                      : 'RESTRICTED ACCESS'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              {adminToken && (
                <button
                  type="button"
                  data-testid="admin-logout-btn"
                  onClick={handleLogout}
                  title="Sign out and lock"
                  className="azx-border-right azx-text-right flex items-center gap-1 rounded-lg border bg-black/45 px-2.5 py-1.5 text-[10px] font-bold tracking-wider transition hover:brightness-125"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">LOCK</span>
                </button>
              )}
              <button
                type="button"
                data-testid="admin-close-btn"
                onClick={handleClose}
                aria-label="Close admin panel"
                className="azx-btn-secondary flex h-8 w-8 items-center justify-center rounded-lg border transition"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </header>

          {/* Body: Auth Gate OR Full 4-Tab Dashboard */}
          {!adminToken ? (
            <form
              onSubmit={handleAuthSubmit}
              data-testid="admin-login-form"
              className="flex flex-col gap-4 px-5 py-6 sm:px-7"
            >
              <div className="flex flex-col items-center text-center">
                <div
                  className="azx-border-accent dragon-glass-card mb-3 flex h-12 w-12 items-center justify-center rounded-xl border"
                  style={{ boxShadow: '0 0 24px color-mix(in srgb, var(--theme-left) 30%, transparent)' }}
                >
                  {authMode === 'setup-required' ? (
                    <KeyRound className="azx-text-accent-strong h-6 w-6" />
                  ) : (
                    <Lock className="azx-text-left h-6 w-6" />
                  )}
                </div>
                <h3 className="font-display text-base font-bold tracking-[0.12em] text-white">
                  {authMode === 'setup-required'
                    ? 'SET OWNER ADMIN KEY'
                    : 'ENTER ADMIN ACCESS KEY'}
                </h3>
                <p className="mt-1 max-w-sm text-xs leading-relaxed text-slate-300/85">
                  {authMode === 'setup-required'
                    ? 'Claim this admin panel by setting your owner access key. It is securely hashed on the server.'
                    : 'Verify your owner key to manage all UI themes, custom colors, layout, and the live background game link.'}
                </p>
              </div>

              {authMode === 'loading' ? (
                <div className="azx-text-left py-6 text-center text-xs">
                  Checking admin gate status…
                </div>
              ) : (
                <>
                  <div className="space-y-3">
                    <div>
                      <label
                        htmlFor="admin-key-input"
                        className="azx-text-left mb-1.5 block text-[10px] font-bold tracking-[0.16em]"
                      >
                        {authMode === 'setup-required' ? 'NEW ADMIN KEY' : 'ADMIN KEY'}
                      </label>
                      <div className="relative">
                        <input
                          id="admin-key-input"
                          data-testid="admin-key-input"
                          type={showKey ? 'text' : 'password'}
                          value={passcode}
                          onChange={(e) => {
                            setPasscode(e.target.value);
                            setAuthError('');
                          }}
                          autoComplete="off"
                          autoFocus
                          placeholder="Enter owner key"
                          className="font-mono-tabular azx-input w-full rounded-xl border py-2.5 pl-3.5 pr-10 text-sm tracking-wider placeholder:text-slate-500"
                        />
                        <button
                          type="button"
                          onClick={() => setShowKey((s) => !s)}
                          aria-label={showKey ? 'Hide key' : 'Show key'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                        >
                          {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </div>

                    {authMode === 'setup-required' && (
                      <div>
                        <label
                          htmlFor="admin-key-confirm"
                          className="azx-text-right mb-1.5 block text-[10px] font-bold tracking-[0.16em]"
                        >
                          CONFIRM ADMIN KEY
                        </label>
                        <input
                          id="admin-key-confirm"
                          data-testid="admin-key-confirm"
                          type={showKey ? 'text' : 'password'}
                          value={confirmPasscode}
                          onChange={(e) => {
                            setConfirmPasscode(e.target.value);
                            setAuthError('');
                          }}
                          autoComplete="off"
                          placeholder="Re-enter owner key"
                          className="font-mono-tabular azx-input w-full rounded-xl border px-3.5 py-2.5 text-sm tracking-wider placeholder:text-slate-500"
                        />
                      </div>
                    )}
                  </div>

                  {authError && (
                    <div
                      data-testid="admin-auth-error"
                      role="alert"
                      className="rounded-lg border border-red-400/50 bg-red-950/60 px-3 py-2 text-xs font-semibold text-red-200"
                    >
                      {authError}
                    </div>
                  )}

                  <div className="mt-1 flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={handleClose}
                      className="azx-btn-secondary flex-1 rounded-xl border px-4 py-2.5 text-xs font-bold tracking-wider transition"
                    >
                      BACK TO APP
                    </button>
                    <button
                      type="submit"
                      data-testid="admin-login-submit"
                      disabled={authBusy}
                      className="dragon-btn-tactile azx-btn-primary flex flex-[1.4] items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-extrabold tracking-[0.14em] text-white transition hover:brightness-110 active:scale-[0.98] disabled:opacity-60"
                    >
                      <Shield className="h-4 w-4" />
                      <span>
                        {authBusy
                          ? 'VERIFYING…'
                          : authMode === 'setup-required'
                            ? 'SAVE & UNLOCK'
                            : 'UNLOCK PANEL'}
                      </span>
                    </button>
                  </div>
                </>
              )}
            </form>
          ) : (
            <>
              {/* 4-Tab Strip */}
              <nav
                aria-label="Admin sections"
                className="azx-divider grid grid-cols-4 gap-1.5 border-b bg-black/25 px-3 py-2.5 sm:px-5"
              >
                {(
                  [
                    { id: 'themes', label: 'Themes', icon: Palette },
                    { id: 'layout', label: 'Layout & FX', icon: Layers },
                    { id: 'background', label: 'Game Link', icon: Globe },
                    { id: 'security', label: 'Tiers & Key', icon: Sliders },
                  ] as const
                ).map(({ id, label, icon: Icon }) => {
                  const active = activeTab === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      data-testid={`admin-tab-${id}`}
                      onClick={() => setActiveTab(id)}
                      className={`flex items-center justify-center gap-1 rounded-lg border px-1.5 py-2 text-[10px] font-bold tracking-wide transition sm:gap-1.5 sm:text-[11px] ${
                        active
                          ? 'azx-tab-active'
                          : 'border-white/10 bg-white/5 text-slate-300 hover:border-white/25 hover:text-white'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{label}</span>
                    </button>
                  );
                })}
              </nav>

              {/* Scrollable Tab Content */}
              <div
                data-testid="admin-dashboard-body"
                className="flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-5"
              >
                {activeTab === 'themes' && (
                  <>
                    {/* Live Full-System Theme Preview Strip */}
                    <div
                      data-testid="admin-live-theme-preview"
                      className="dragon-metal-bezel rounded-xl p-[1.5px]"
                    >
                      <div className="dragon-interior-console flex items-center justify-between gap-2.5 rounded-[10px] px-3 py-2">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <div className="azx-orb-core flex h-9 w-9 shrink-0 items-center justify-center rounded-full border text-sm font-black text-white">
                            7
                          </div>
                          <div className="min-w-0">
                            <div className="font-display azx-text-gradient truncate text-[11px] font-extrabold tracking-[0.14em]">
                              {draft.brandTitle || 'AZ X CORE AI'}
                            </div>
                            <div className="font-mono-tabular flex items-center gap-1.5 text-[9.5px]">
                              <span className="azx-text-left font-bold">BIG</span>
                              <span className="text-slate-500">·</span>
                              <span className="azx-text-accent font-bold">ALT 9</span>
                              <span className="text-slate-500">·</span>
                              <span className="text-slate-300/80">LIVE UI</span>
                            </div>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <div className="flex h-6 items-end gap-[2px] px-1">
                            {[45, 80, 60, 100, 70].map((h, idx) => (
                              <span
                                key={idx}
                                className="azx-wave-bar w-1 rounded-t-sm"
                                style={{ height: `${h}%` }}
                              />
                            ))}
                          </div>
                          <span className="azx-btn-primary rounded-md border px-2 py-1 text-[9px] font-extrabold tracking-wider text-white">
                            ACTIVE
                          </span>
                        </div>
                      </div>
                    </div>

                    <div>
                      <div className="mb-2 flex items-center justify-between">
                        <p className="azx-text-left text-[10.5px] font-bold tracking-[0.16em]">
                          ALL UI THEME PRESETS (10)
                        </p>
                        <span className="azx-text-accent text-[10px]">
                          Re-skins entire app live
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        {ADMIN_THEME_PRESETS.map((preset) => {
                          const selected = draft.themePreset === preset.id;
                          const left = preset.id === 'custom' ? draft.customLeftHex : preset.leftColor;
                          const right = preset.id === 'custom' ? draft.customRightHex : preset.rightColor;
                          const accent = preset.id === 'custom' ? draft.customAccentHex : preset.accentColor;
                          return (
                            <button
                              key={preset.id}
                              type="button"
                              data-testid={`theme-preset-${preset.id}`}
                              onClick={() => updateField('themePreset', preset.id as ThemePresetId)}
                              className={`flex items-center gap-2.5 rounded-xl border p-2 text-left transition ${
                                selected
                                  ? 'azx-preset-selected'
                                  : 'azx-surface-well border-white/15 hover:border-white/30'
                              }`}
                            >
                              <span
                                aria-hidden="true"
                                className="h-7 w-7 shrink-0 rounded-full border border-white/45"
                                style={{
                                  background: `linear-gradient(120deg, ${left} 0%, ${accent} 50%, ${right} 100%)`,
                                }}
                              />
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-[11.5px] font-bold text-white">
                                  {preset.label}
                                </span>
                                <span className="block truncate text-[9.5px] text-slate-400">
                                  {preset.tagline}
                                </span>
                              </span>
                              {selected && <Check className="azx-text-accent-strong h-3.5 w-3.5 shrink-0" />}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Custom Dual-Color Hex Pickers (auto-activates 'custom' mode when edited) */}
                    <div className="dragon-glass-card rounded-xl border p-3">
                      <p className="azx-text-accent mb-2 text-[10px] font-bold tracking-[0.15em]">
                        CUSTOM COLOR PALETTE BUILDER
                      </p>
                      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                        {(
                          [
                            { key: 'customLeftHex', label: 'Left Glow' },
                            { key: 'customRightHex', label: 'Right Glow' },
                            { key: 'customAccentHex', label: 'Crown Gold' },
                            { key: 'customSurfaceHex', label: 'Base Dark' },
                          ] as const
                        ).map(({ key, label }) => (
                          <label
                            key={key}
                            className="flex cursor-pointer flex-col gap-1 rounded-lg border border-white/12 bg-white/[0.03] p-2 text-[10px] text-slate-200"
                          >
                            <span className="font-semibold">{label}</span>
                            <div className="flex items-center gap-1.5">
                              <input
                                type="color"
                                value={draft[key]}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setDraft((prev) => {
                                    const next: AppUiConfig = {
                                      ...prev,
                                      themePreset: 'custom',
                                      [key]: val,
                                    };
                                    onLivePreview?.(next);
                                    return next;
                                  });
                                }}
                                className="h-6 w-7 cursor-pointer rounded border border-white/25 bg-transparent p-0"
                              />
                              <span className="font-mono-tabular text-[10px] uppercase text-slate-300">
                                {draft[key]}
                              </span>
                            </div>
                          </label>
                        ))}
                      </div>
                    </div>

                    {/* Branding Copy */}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor="admin-brand-title"
                          className="azx-text-left mb-1 block text-[10px] font-bold tracking-[0.14em]"
                        >
                          BRAND TITLE
                        </label>
                        <input
                          id="admin-brand-title"
                          data-testid="admin-brand-title-input"
                          type="text"
                          maxLength={48}
                          value={draft.brandTitle}
                          onChange={(e) => updateField('brandTitle', e.target.value)}
                          className="azx-input w-full rounded-lg border px-3 py-2 text-xs"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="admin-brand-sub"
                          className="azx-text-right mb-1 block text-[10px] font-bold tracking-[0.14em]"
                        >
                          SPLASH SUBTITLE
                        </label>
                        <input
                          id="admin-brand-sub"
                          type="text"
                          maxLength={72}
                          value={draft.brandSubtitle}
                          onChange={(e) => updateField('brandSubtitle', e.target.value)}
                          className="azx-input w-full rounded-lg border px-3 py-2 text-xs"
                        />
                      </div>
                    </div>
                  </>
                )}

                {activeTab === 'layout' && (
                  <div className="space-y-3.5">
                    {/* Frame Shape, Drawer Side, Typography */}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <p className="azx-text-left mb-1.5 text-[10px] font-bold tracking-[0.14em]">
                          FRAME CORNER SHAPE
                        </p>
                        <div className="grid grid-cols-3 gap-1.5">
                          {(['chamfered', 'rounded', 'sharp'] as HudFrameShape[]).map((shape) => (
                            <button
                              key={shape}
                              type="button"
                              onClick={() => updateField('frameShape', shape)}
                              className={`rounded-lg border px-2 py-1.5 text-[10.5px] font-bold capitalize transition ${
                                draft.frameShape === shape
                                  ? 'azx-preset-selected text-white'
                                  : 'border-white/15 bg-black/30 text-slate-300 hover:border-white/30'
                              }`}
                            >
                              {shape}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <p className="azx-text-right mb-1.5 text-[10px] font-bold tracking-[0.14em]">
                          DRAWER DOCK SIDE
                        </p>
                        <div className="grid grid-cols-2 gap-1.5">
                          {(['left', 'right'] as DrawerDockSide[]).map((side) => (
                            <button
                              key={side}
                              type="button"
                              onClick={() => updateField('drawerSide', side)}
                              className={`rounded-lg border px-2 py-1.5 text-[10.5px] font-bold capitalize transition ${
                                draft.drawerSide === side
                                  ? 'azx-preset-selected text-white'
                                  : 'border-white/15 bg-black/30 text-slate-300 hover:border-white/30'
                              }`}
                            >
                              {side} Side
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div>
                      <p className="azx-text-accent mb-1.5 text-[10px] font-bold tracking-[0.14em]">
                        DISPLAY FONT STYLE
                      </p>
                      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                        {(
                          [
                            { id: 'chakra', label: 'Chakra Cyber' },
                            { id: 'orbitron', label: 'Orbitron' },
                            { id: 'rajdhani', label: 'Rajdhani' },
                            { id: 'system', label: 'Clean UI' },
                          ] as const
                        ).map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => updateField('fontStyle', f.id as HudFontStyle)}
                            className={`rounded-lg border px-2 py-1.5 text-[10.5px] font-bold transition ${
                              draft.fontStyle === f.id
                                ? 'azx-preset-selected text-white'
                                : 'border-white/15 bg-black/30 text-slate-300 hover:border-white/30'
                            }`}
                          >
                            {f.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* 4 Precision Sliders */}
                    <div className="dragon-glass-card grid grid-cols-2 gap-3 rounded-xl border p-3">
                      <div>
                        <div className="mb-1 flex items-center justify-between text-[10px] font-bold text-slate-300">
                          <span>HUD SCALE</span>
                          <span className="font-mono-tabular azx-text-accent">
                            {Math.round(draft.hudScale * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0.85}
                          max={1.12}
                          step={0.01}
                          value={draft.hudScale}
                          onChange={(e) => updateField('hudScale', Number(e.target.value))}
                          className="azx-range w-full"
                        />
                      </div>
                      <div>
                        <div className="mb-1 flex items-center justify-between text-[10px] font-bold text-slate-300">
                          <span>HUD OPACITY</span>
                          <span className="font-mono-tabular azx-text-left">
                            {Math.round(draft.hudOpacity * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0.65}
                          max={1}
                          step={0.01}
                          value={draft.hudOpacity}
                          onChange={(e) => updateField('hudOpacity', Number(e.target.value))}
                          className="azx-range w-full"
                        />
                      </div>
                      <div>
                        <div className="mb-1 flex items-center justify-between text-[10px] font-bold text-slate-300">
                          <span>BORDER GLOW</span>
                          <span className="font-mono-tabular azx-text-right">
                            {Math.round(draft.glowIntensity * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={1.6}
                          step={0.05}
                          value={draft.glowIntensity}
                          onChange={(e) => updateField('glowIntensity', Number(e.target.value))}
                          className="azx-range w-full"
                        />
                      </div>
                      <div>
                        <div className="mb-1 flex items-center justify-between text-[10px] font-bold text-slate-300">
                          <span>GLASS BLUR</span>
                          <span className="font-mono-tabular azx-text-left">
                            {draft.backdropBlurPx}px
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={24}
                          step={1}
                          value={draft.backdropBlurPx}
                          onChange={(e) => updateField('backdropBlurPx', Number(e.target.value))}
                          className="azx-range w-full"
                        />
                      </div>
                    </div>

                    {/* Visual Toggles */}
                    <div className="dragon-glass-card grid grid-cols-1 gap-1.5 rounded-xl border p-3 sm:grid-cols-2">
                      {(
                        [
                          { key: 'showDrawerLogo', label: 'Drawer & Orb Logo' },
                          { key: 'showSplashLogo', label: 'Splash Screen Logo' },
                          { key: 'showDragonFrame', label: 'Crown Horns & Claws' },
                          { key: 'showPlasmaBridge', label: 'Plasma Bridge Sticks' },
                          { key: 'showScanline', label: 'Scanline Sweep Beam' },
                          { key: 'showAltDigit', label: 'Single ALT Number' },
                          { key: 'showEmbers', label: 'Ember Particles' },
                          { key: 'voiceEnabled', label: 'Voice Guide' },
                        ] as const
                      ).map(({ key, label }) => (
                        <label
                          key={key}
                          className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-white/8 bg-white/[0.03] px-2.5 py-2 text-[11px] text-slate-100 hover:bg-white/[0.07]"
                        >
                          <span>{label}</span>
                          <input
                            type="checkbox"
                            checked={draft[key]}
                            onChange={(e) => updateField(key, e.target.checked)}
                            className="azx-check h-4 w-4"
                          />
                        </label>
                      ))}
                    </div>
                  </div>
                )}

                {activeTab === 'background' && (
                  <div className="space-y-3.5">
                    <div>
                      <p className="azx-text-left mb-2 text-[10.5px] font-bold tracking-[0.16em]">
                        PORTAL EMBED MODE
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        {(
                          [
                            {
                              id: 'proxy',
                              title: 'Proxied Portal (Recommended)',
                              desc: 'Proxies HTML + all JS/CSS assets & keeps register/wallet bridge active',
                            },
                            {
                              id: 'direct',
                              title: 'Direct Embed',
                              desc: 'Loads external https:// URL directly inside background iframe',
                            },
                          ] as const
                        ).map((opt) => {
                          const active = draft.backgroundMode === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => updateField('backgroundMode', opt.id as BackgroundLinkMode)}
                              className={`rounded-xl border p-2.5 text-left transition ${
                                active
                                  ? 'azx-preset-selected text-white'
                                  : 'azx-surface-well border-white/15 text-slate-300 hover:border-white/30'
                              }`}
                            >
                              <div className="text-xs font-bold">{opt.title}</div>
                              <div className="mt-0.5 text-[10px] leading-snug text-slate-400">
                                {opt.desc}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <div className="mb-1 flex items-center justify-between">
                        <label
                          htmlFor="admin-bg-url"
                          className="text-[10px] font-bold tracking-[0.14em] text-slate-200"
                        >
                          GAME PORTAL LINK (HTTPS)
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setLinkTestResult(null);
                            setDraft((prev) => ({
                              ...prev,
                              backgroundUrl: DEFAULT_BACKGROUND_ORIGIN,
                              backgroundApiUrl: '',
                              customHash: '',
                              inviteCode: DEFAULT_INVITE_CODE,
                              backgroundMode: 'proxy',
                            }));
                          }}
                          className="azx-text-left text-[10px] font-semibold hover:text-white"
                        >
                          Use KhelV5 Default
                        </button>
                      </div>
                      <div className="flex gap-2">
                        <input
                          id="admin-bg-url"
                          data-testid="admin-bg-url-input"
                          type="text"
                          value={draft.backgroundUrl}
                          onChange={(e) => handleBackgroundUrlChange(e.target.value)}
                          placeholder="https://www.khelv5.com/#/register?invitationCode=..."
                          className={`font-mono-tabular flex-1 rounded-xl border px-3 py-2.5 text-xs focus:outline-none ${
                            urlCheck.ok
                              ? 'azx-input'
                              : 'azx-surface-deep border-red-400/80 text-white focus:border-red-400'
                          }`}
                        />
                        <button
                          type="button"
                          data-testid="admin-test-link-btn"
                          onClick={() => void handleTestLink()}
                          disabled={linkTestBusy || !urlCheck.ok}
                          className="azx-btn-secondary flex shrink-0 items-center gap-1.5 rounded-xl border px-3 py-2 text-[11px] font-bold transition disabled:opacity-45"
                        >
                          <Activity className={`h-3.5 w-3.5 ${linkTestBusy ? 'animate-pulse' : ''}`} />
                          <span>{linkTestBusy ? 'Testing…' : 'Test Link'}</span>
                        </button>
                      </div>
                      {!urlCheck.ok ? (
                        <p className="mt-1 text-[10.5px] font-semibold text-red-300">
                          {urlCheck.error}
                        </p>
                      ) : (
                        <p className="mt-1 text-[10px] text-emerald-300/90">
                          Verified origin: {urlCheck.origin}
                          {urlCheck.extractedInviteCode
                            ? ` · Invite code auto-detected: ${urlCheck.extractedInviteCode}`
                            : ''}
                        </p>
                      )}
                      {linkTestResult && (
                        <div
                          className={`mt-2 rounded-lg border px-3 py-2 text-[10.5px] ${
                            linkTestResult.reachable
                              ? 'border-emerald-400/50 bg-emerald-950/50 text-emerald-200'
                              : 'border-orange-400/50 bg-orange-950/50 text-orange-200'
                          }`}
                        >
                          {linkTestResult.reachable ? (
                            <span>
                              Reachable · HTTP {linkTestResult.status} · {linkTestResult.latencyMs}ms ·{' '}
                              {linkTestResult.finalOrigin}
                              {linkTestResult.blocksDirectIframe
                                ? ' (Use Proxied mode — site blocks direct iframe)'
                                : ''}
                            </span>
                          ) : (
                            <span>{linkTestResult.error || `HTTP ${linkTestResult.status}`}</span>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor="admin-invite-code"
                          className="mb-1 block text-[10px] font-bold tracking-[0.14em] text-slate-200"
                        >
                          INVITATION CODE
                        </label>
                        <input
                          id="admin-invite-code"
                          data-testid="admin-invite-input"
                          type="text"
                          maxLength={40}
                          value={draft.inviteCode}
                          onChange={(e) => {
                            const code = e.target.value;
                            setDraft((prev) => ({
                              ...prev,
                              inviteCode: code,
                              customHash: '',
                            }));
                          }}
                          placeholder="37492129439"
                          className="font-mono-tabular azx-input w-full rounded-xl border px-3 py-2 text-xs"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="admin-custom-hash"
                          className="mb-1 block text-[10px] font-bold tracking-[0.14em] text-slate-200"
                        >
                          CUSTOM ROUTE HASH (OPTIONAL)
                        </label>
                        <input
                          id="admin-custom-hash"
                          type="text"
                          maxLength={180}
                          value={draft.customHash}
                          onChange={(e) => updateField('customHash', e.target.value)}
                          placeholder="#/register?invitationCode=..."
                          className="font-mono-tabular azx-input w-full rounded-xl border px-3 py-2 text-xs"
                        />
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="admin-api-url"
                        className="mb-1 block text-[10px] font-bold tracking-[0.14em] text-slate-300"
                      >
                        OPTIONAL API ORIGIN OVERRIDE (PROXIED MODE)
                      </label>
                      <input
                        id="admin-api-url"
                        type="text"
                        value={draft.backgroundApiUrl}
                        onChange={(e) => updateField('backgroundApiUrl', e.target.value)}
                        placeholder="Leave blank for default KhelV API (https://api.khelvbb.com)"
                        className={`font-mono-tabular w-full rounded-xl border px-3 py-2 text-xs focus:outline-none ${
                          apiUrlCheck.ok
                            ? 'azx-input'
                            : 'azx-surface-deep border-red-400/80 text-white focus:border-red-400'
                        }`}
                      />
                    </div>

                    <button
                      type="button"
                      data-testid="admin-save-reload-btn"
                      onClick={() => void handleSave(true)}
                      disabled={saveBusy || !urlCheck.ok || !apiUrlCheck.ok}
                      className="dragon-btn-tactile azx-btn-left flex w-full items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-extrabold tracking-wider text-white transition hover:brightness-110 disabled:opacity-50"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${saveBusy ? 'animate-spin' : ''}`} />
                      <span>SAVE & RELOAD BACKGROUND PORTAL</span>
                    </button>
                  </div>
                )}

                {activeTab === 'security' && (
                  <div className="space-y-4">
                    <div className="dragon-glass-card grid grid-cols-2 gap-3 rounded-xl border p-3">
                      <div>
                        <label
                          htmlFor="admin-tier-bs"
                          className="azx-text-left mb-1 block text-[10px] font-bold tracking-[0.12em]"
                        >
                          BIG/SMALL TIER (₹)
                        </label>
                        <input
                          id="admin-tier-bs"
                          type="number"
                          min={100}
                          max={100000}
                          step={50}
                          value={draft.minBigSmallInr}
                          onChange={(e) => updateField('minBigSmallInr', Number(e.target.value) || 500)}
                          className="font-mono-tabular azx-input w-full rounded-lg border px-3 py-2 text-xs"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="admin-tier-num"
                          className="azx-text-accent mb-1 block text-[10px] font-bold tracking-[0.12em]"
                        >
                          NUMBERS 0–9 TIER (₹)
                        </label>
                        <input
                          id="admin-tier-num"
                          type="number"
                          min={100}
                          max={200000}
                          step={50}
                          value={draft.minNumberInr}
                          onChange={(e) => updateField('minNumberInr', Number(e.target.value) || 1000)}
                          className="font-mono-tabular azx-input w-full rounded-lg border px-3 py-2 text-xs"
                        />
                      </div>
                    </div>

                    <div className="dragon-glass-card rounded-xl border p-3.5">
                      <p className="azx-text-accent mb-1.5 flex items-center gap-1.5 text-[10.5px] font-bold tracking-[0.14em]">
                        <KeyRound className="h-3.5 w-3.5" />
                        <span>ADMIN ACCESS KEY MANAGEMENT</span>
                      </p>
                      {authMode === 'env' ? (
                        <p className="text-xs leading-relaxed text-slate-300">
                          Admin key is securely managed via the{' '}
                          <span className="font-mono-tabular azx-text-left">PRIME_ADMIN_PASSCODE</span>{' '}
                          environment secret. Update it anytime in <strong>Settings → Secrets</strong>.
                        </p>
                      ) : (
                        <form onSubmit={handleChangeKey} className="mt-2 space-y-2.5">
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            <input
                              type="password"
                              value={newAdminKey}
                              onChange={(e) => setNewAdminKey(e.target.value)}
                              placeholder="New admin key (min 6 chars)"
                              className="font-mono-tabular azx-input w-full rounded-lg border px-3 py-2 text-xs"
                            />
                            <input
                              type="password"
                              value={confirmNewKey}
                              onChange={(e) => setConfirmNewKey(e.target.value)}
                              placeholder="Confirm new key"
                              className="font-mono-tabular azx-input w-full rounded-lg border px-3 py-2 text-xs"
                            />
                          </div>
                          {keyMsg && (
                            <p
                              className={`text-[11px] font-semibold ${
                                keyMsg.type === 'ok' ? 'text-emerald-300' : 'text-red-300'
                              }`}
                            >
                              {keyMsg.text}
                            </p>
                          )}
                          <button
                            type="submit"
                            disabled={keyBusy}
                            className="azx-btn-secondary rounded-lg border px-3 py-1.5 text-[11px] font-bold transition disabled:opacity-50"
                          >
                            {keyBusy ? 'Updating…' : 'Update Admin Key'}
                          </button>
                        </form>
                      )}
                    </div>
                  </div>
                )}

                {saveError && (
                  <div
                    role="alert"
                    className="rounded-lg border border-red-400/50 bg-red-950/60 px-3 py-2 text-xs font-semibold text-red-200"
                  >
                    {saveError}
                  </div>
                )}
                {saveSuccess && (
                  <div
                    data-testid="admin-save-toast"
                    className="rounded-lg border border-emerald-400/50 bg-emerald-950/60 px-3 py-2 text-xs font-semibold text-emerald-200"
                  >
                    {saveSuccess}
                  </div>
                )}
              </div>

              {/* Footer Actions */}
              <footer className="azx-divider flex flex-wrap items-center justify-between gap-2 border-t bg-black/40 px-4 py-3 sm:px-5">
                {confirmReset ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleResetDefaults()}
                      disabled={saveBusy}
                      className="rounded-lg border border-red-400/70 bg-red-600/80 px-2.5 py-1.5 text-[10.5px] font-bold text-white hover:bg-red-500"
                    >
                      Confirm Reset
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmReset(false)}
                      className="rounded-lg border border-white/20 px-2.5 py-1.5 text-[10.5px] font-semibold text-slate-300 hover:text-white"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmReset(true)}
                    className="azx-btn-secondary flex items-center gap-1.5 rounded-lg border px-3 py-2 text-[11px] font-semibold transition"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Reset Defaults</span>
                  </button>
                )}

                <button
                  type="button"
                  data-testid="admin-save-btn"
                  onClick={() => void handleSave(false)}
                  disabled={saveBusy || !urlCheck.ok || !apiUrlCheck.ok}
                  className="dragon-btn-tactile azx-btn-primary flex items-center gap-2 rounded-xl border px-4 py-2 text-xs font-extrabold tracking-[0.12em] text-white transition hover:brightness-110 active:scale-[0.98] disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>{saveBusy ? 'SAVING…' : 'SAVE CHANGES'}</span>
                </button>
              </footer>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
