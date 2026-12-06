import React, { useState } from 'react';
import { ShieldCheck, Sparkles, UserCheck, X } from 'lucide-react';
import { validateUserProfileInput, type UserGender } from '../utils/userProfile';

interface UserProfileGateProps {
  initialName?: string;
  initialGender?: string;
  onSubmit: (profile: { name: string; gender: UserGender }) => Promise<void> | void;
  onCancel?: () => void;
}

const GENDERS: readonly UserGender[] = ['Male', 'Female', 'Other'];

export const UserProfileGate: React.FC<UserProfileGateProps> = ({
  initialName = '',
  initialGender = '',
  onSubmit,
  onCancel,
}) => {
  const [name, setName] = useState(initialName);
  const [gender, setGender] = useState<UserGender | ''>(
    initialGender === 'Male' || initialGender === 'Female' || initialGender === 'Other'
      ? initialGender
      : ''
  );
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const validation = validateUserProfileInput({ name, gender });
    if (!validation.ok) {
      setError(validation.error);
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      await onSubmit({ name: validation.name, gender: validation.gender });
    } catch {
      setError('Unable to verify member credentials. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      data-testid="user-profile-gate"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4 py-6 backdrop-blur-md"
    >
      <div className="dragon-chamfer-outer dragon-border-glow dragon-metal-bezel w-full max-w-sm p-[2.5px] shadow-[0_24px_70px_rgba(2,6,20,0.95)]">
        <div className="dragon-chamfer-inner dragon-glass-panel relative overflow-hidden p-5 text-white">
          <div className="scan-sweep-line azx-scanline pointer-events-none absolute left-0 right-0 top-0 h-0.5" />

          {onCancel && (
            <button
              type="button"
              data-testid="owner-gate-close-btn"
              onClick={onCancel}
              aria-label="Close member verification"
              className="dragon-btn-tactile azx-btn-secondary absolute right-3 top-3 flex h-7 w-7 items-center justify-center rounded-md border transition active:scale-90"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}

          <div className="flex flex-col items-center text-center">
            <div className="azx-orb-core relative flex h-14 w-14 items-center justify-center rounded-full border-2">
              <ShieldCheck className="h-6 w-6 text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)]" />
            </div>

            <div className="azx-text-accent mt-2.5 flex items-center gap-1.5 text-[10px] font-bold tracking-[0.2em]">
              <Sparkles className="azx-text-accent-strong h-3.5 w-3.5" />
              <span className="font-display">MEMBER VERIFICATION</span>
            </div>
            <h2 className="font-display azx-text-gradient mt-1 text-lg font-extrabold tracking-wider">
              VIP OWNER ACCESS
            </h2>
            <p className="mt-1 text-[11px] leading-snug text-slate-300/85">
              Verify your access credentials to unlock owner login &amp; full 0–9 sync.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
            <div>
              <label
                htmlFor="profile-name-input"
                className="font-display azx-text-left mb-1.5 block text-[10px] font-bold tracking-[0.14em]"
              >
                FULL NAME
              </label>
              <input
                id="profile-name-input"
                data-testid="profile-name-input"
                type="text"
                autoComplete="off"
                placeholder="Enter member name"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (error) setError('');
                }}
                className="azx-input w-full rounded-lg border px-3 py-2.5 text-xs font-semibold tracking-wide placeholder:text-slate-400/55"
              />
            </div>

            <div>
              <span className="font-display azx-text-left mb-1.5 block text-[10px] font-bold tracking-[0.14em]">
                GENDER
              </span>
              <div className="grid grid-cols-3 gap-2">
                {GENDERS.map((g) => {
                  const selected = gender === g;
                  return (
                    <button
                      key={g}
                      type="button"
                      data-testid={`profile-gender-${g.toLowerCase()}`}
                      onClick={() => {
                        setGender(g);
                        if (error) setError('');
                      }}
                      className={`dragon-btn-tactile rounded-lg border py-2 text-[11px] font-bold tracking-wide transition ${
                        selected ? 'azx-btn-primary text-white' : 'azx-btn-secondary'
                      }`}
                    >
                      {g}
                    </button>
                  );
                })}
              </div>
            </div>

            {error && (
              <p
                role="alert"
                className="rounded-md border border-rose-400/45 bg-rose-950/60 px-2.5 py-1.5 text-[11px] font-semibold text-rose-200"
              >
                {error}
              </p>
            )}

            <button
              type="submit"
              data-testid="profile-submit-btn"
              disabled={submitting}
              className="dragon-btn-tactile azx-btn-primary flex w-full items-center justify-center gap-1.5 rounded-lg border py-2.5 text-xs font-extrabold tracking-[0.14em] text-white transition hover:brightness-110 active:scale-95 disabled:opacity-60"
            >
              <UserCheck className="h-4 w-4 shrink-0" />
              <span>{submitting ? 'VERIFYING…' : 'VERIFY & CONTINUE'}</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
