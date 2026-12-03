import React, { useState } from 'react';
import { ArrowRight, ShieldCheck, UserCheck } from 'lucide-react';
import { DragonFrameSvg } from './DragonFrameSvg';
import { type UserGender } from '../utils/userProfile';

interface UserProfileGateProps {
  initialName?: string;
  initialGender?: UserGender | '';
  isSubmitting: boolean;
  errorMessage?: string;
  onSubmitProfile: (data: { name: string; gender: UserGender }) => Promise<void> | void;
}

const GENDER_OPTIONS: readonly UserGender[] = ['Male', 'Female', 'Other'];

export const UserProfileGate: React.FC<UserProfileGateProps> = ({
  initialName = '',
  initialGender = '',
  isSubmitting,
  errorMessage = '',
  onSubmitProfile,
}) => {
  const [name, setName] = useState<string>(initialName);
  const [gender, setGender] = useState<UserGender | ''>(initialGender);
  const [localError, setLocalError] = useState<string>('');

  const activeError = localError || errorMessage;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = name.replace(/\s+/g, ' ').trim();
    if (cleaned.length < 2) {
      setLocalError('Please enter your full name (at least 2 characters).');
      return;
    }
    if (!gender) {
      setLocalError('Please select your gender to continue.');
      return;
    }
    setLocalError('');
    await onSubmitProfile({ name: cleaned, gender });
  };

  return (
    <div
      data-testid="user-profile-gate"
      className="fixed inset-0 z-40 flex items-center justify-center overflow-y-auto bg-[#020614]/82 px-4 py-6 backdrop-blur-md"
    >
      {/* Royal Sapphire ambient atmosphere */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_20%,rgba(56,189,248,0.22)_0%,rgba(29,78,216,0.16)_42%,rgba(2,6,20,0.92)_85%)]"
      />

      <div className="relative w-full max-w-[400px]">
        <DragonFrameSvg />

        <div className="dragon-chamfer-outer dragon-border-glow dragon-metal-bezel p-[2.5px]">
          <section
            aria-label="Member Profile Setup"
            className="dragon-chamfer-inner dragon-glass-panel relative overflow-hidden p-5 text-white sm:p-6"
          >
            {/* Subtle top scanline */}
            <div className="scan-sweep-line pointer-events-none absolute left-0 right-0 top-0 z-10 h-0.5 bg-gradient-to-r from-transparent via-sky-300 to-transparent" />

            {/* Header Crest */}
            <div className="flex flex-col items-center text-center">
              <div className="relative flex h-16 w-16 items-center justify-center">
                <div className="reactor-spin-cw absolute -inset-1 rounded-full border border-dashed border-sky-300/80" />
                <div className="reactor-spin-ccw absolute inset-1 rounded-full border-2 border-transparent border-l-blue-500 border-r-amber-200" />
                <div className="relative flex h-12 w-12 items-center justify-center rounded-full border-2 border-sky-200 bg-[radial-gradient(circle_at_30%_25%,#e0f2fe_0%,#38bdf8_28%,#1d4ed8_72%,#03091f_100%)] shadow-[0_0_24px_rgba(56,189,248,0.65)]">
                  <ShieldCheck className="h-5 w-5 text-white" />
                </div>
              </div>

              <div className="dragon-chamfer-sm dragon-brand-plate mt-3 inline-flex items-center gap-2 border border-sky-300/60 px-3 py-1">
                <span aria-hidden="true" className="h-1.5 w-1.5 rotate-45 bg-amber-200" />
                <span className="font-display text-[10px] font-bold tracking-[0.2em] text-sky-100">
                  MEMBER VERIFICATION
                </span>
                <span aria-hidden="true" className="h-1.5 w-1.5 rotate-45 bg-amber-200" />
              </div>

              <h1 className="font-display mt-3 bg-gradient-to-r from-white via-sky-100 to-amber-200 bg-clip-text text-[20px] font-bold tracking-[0.08em] text-transparent">
                ENTER YOUR PROFILE
              </h1>
              <p className="mt-1 text-[11.5px] leading-relaxed text-sky-100/80">
                Complete your name and gender details to initialize your live WinGo session.
              </p>
            </div>

            <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-4">
              {/* Full Name Input */}
              <div>
                <label
                  htmlFor="prime-profile-name"
                  className="font-display mb-1.5 flex items-center gap-1.5 text-[10px] font-bold tracking-[0.16em] text-sky-200"
                >
                  <UserCheck className="h-3.5 w-3.5 text-amber-200" />
                  <span>FULL NAME</span>
                </label>
                <input
                  id="prime-profile-name"
                  data-testid="profile-name-input"
                  type="text"
                  autoComplete="name"
                  maxLength={60}
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (localError) setLocalError('');
                  }}
                  placeholder="Enter your full name"
                  className="w-full rounded-xl border border-sky-300/45 bg-[#040c22]/90 px-3.5 py-2.5 text-[13.5px] font-medium text-white placeholder-sky-200/40 shadow-[inset_0_2px_6px_rgba(0,0,0,0.6)] outline-none transition focus:border-sky-300 focus:ring-2 focus:ring-sky-400/35"
                />
              </div>

              {/* Gender Selector */}
              <fieldset>
                <legend className="font-display mb-1.5 block text-[10px] font-bold tracking-[0.16em] text-sky-200">
                  SELECT GENDER
                </legend>
                <div className="grid grid-cols-3 gap-2">
                  {GENDER_OPTIONS.map((option) => {
                    const selected = gender === option;
                    return (
                      <label
                        key={option}
                        data-testid={`profile-gender-${option.toLowerCase()}`}
                        className={`dragon-btn-tactile flex cursor-pointer items-center justify-center rounded-xl border px-2 py-2.5 text-[11.5px] font-bold tracking-wider transition select-none ${
                          selected
                            ? 'border-amber-200/90 bg-gradient-to-b from-[#2563eb] via-[#0284c7] to-[#0f3470] text-white shadow-[0_0_16px_rgba(56,189,248,0.45)]'
                            : 'border-sky-300/30 bg-[#05102c]/85 text-sky-100/80 hover:border-sky-300/65 hover:text-white'
                        }`}
                      >
                        <input
                          type="radio"
                          name="prime_gender"
                          value={option}
                          checked={selected}
                          onChange={() => {
                            setGender(option);
                            if (localError) setLocalError('');
                          }}
                          className="sr-only"
                        />
                        <span>{option}</span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>

              {activeError && (
                <div
                  role="alert"
                  data-testid="profile-error-msg"
                  className="rounded-lg border border-rose-400/50 bg-rose-950/60 px-3 py-2 text-[11px] font-medium text-rose-200"
                >
                  {activeError}
                </div>
              )}

              <button
                type="submit"
                data-testid="profile-submit-btn"
                disabled={isSubmitting}
                className="dragon-btn-tactile flex w-full items-center justify-center gap-2 rounded-xl border border-sky-200/90 bg-gradient-to-r from-[#1d4ed8] via-[#0284c7] to-[#38bdf8] px-4 py-3 text-[12px] font-extrabold tracking-[0.15em] text-white shadow-[0_8px_24px_rgba(56,189,248,0.38)] transition hover:brightness-110 active:scale-[0.98] disabled:opacity-60"
              >
                <span>{isSubmitting ? 'SAVING PROFILE…' : 'CONTINUE'}</span>
                <ArrowRight className="h-4 w-4 shrink-0" />
              </button>
            </form>
          </section>
        </div>
      </div>
    </div>
  );
};
