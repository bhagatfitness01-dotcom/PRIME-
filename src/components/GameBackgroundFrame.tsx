import React, { useEffect, useRef } from 'react';
import { isTrustedIframeMessage } from '../utils/clientShield';
import { GAME_REGISTER_URL } from '../utils/hudState';
import { normalizeWinGoInterval, type WinGoInterval } from '../utils/wingoEngine';

interface RegisterDetectedPayload {
  accountId?: string;
  balance?: number | null;
}

interface GameBackgroundFrameProps {
  iframeRef: React.RefObject<HTMLIFrameElement | null>;
  srcUrl?: string;
  reloadKey?: number;
  vipAllowLogin?: boolean;
  onFrameLoad?: () => void;
  onRegisterDetected: (payload?: RegisterDetectedPayload) => void;
  onWalletUpdate: (balance: number, accountId?: string) => void;
  onDepositVerified: (balance: number, accountId?: string) => void;
  onWinGoDetected: (interval?: WinGoInterval) => void;
  onRegisterView?: () => void;
  onLogoutDetected?: () => void;
  onUserGesture?: () => void;
  onDepositAccount?: (payload: { depositAccount?: string; depositAmount?: number }) => void;
  onWithdrawalAccount?: (payload: { withdrawalAccount?: string; withdrawalAmount?: number }) => void;
}

export const GameBackgroundFrame: React.FC<GameBackgroundFrameProps> = ({
  iframeRef,
  srcUrl = GAME_REGISTER_URL,
  reloadKey = 0,
  vipAllowLogin = false,
  onFrameLoad,
  onRegisterDetected,
  onWalletUpdate,
  onDepositVerified,
  onWinGoDetected,
  onRegisterView,
  onLogoutDetected,
  onUserGesture,
  onDepositAccount,
  onWithdrawalAccount,
}) => {
  const callbacksRef = useRef({
    onFrameLoad,
    onRegisterDetected,
    onWalletUpdate,
    onDepositVerified,
    onWinGoDetected,
    onRegisterView,
    onLogoutDetected,
    onUserGesture,
    onDepositAccount,
    onWithdrawalAccount,
  });

  useEffect(() => {
    callbacksRef.current = {
      onFrameLoad,
      onRegisterDetected,
      onWalletUpdate,
      onDepositVerified,
      onWinGoDetected,
      onRegisterView,
      onLogoutDetected,
      onUserGesture,
      onDepositAccount,
      onWithdrawalAccount,
    };
  }, [
    onFrameLoad,
    onRegisterDetected,
    onWalletUpdate,
    onDepositVerified,
    onWinGoDetected,
    onRegisterView,
    onLogoutDetected,
    onUserGesture,
    onDepositAccount,
    onWithdrawalAccount,
  ]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (
        !isTrustedIframeMessage({
          eventOrigin: event.origin,
          expectedOrigin: window.location.origin,
          eventSource: event.source,
          iframeWindow: iframeRef.current?.contentWindow,
        })
      ) {
        return;
      }

      const data = event.data;
      if (!data || typeof data !== 'object') return;

      const acctId = typeof data.accountId === 'string' && data.accountId.trim() ? data.accountId.trim() : undefined;
      const parsedBal =
        data.balance !== undefined && data.balance !== null && data.balance !== '' && Number.isFinite(Number(data.balance))
          ? Number(data.balance)
          : null;

      switch (data.type) {
        case 'GAME_REGISTERED':
        case 'JAICLUB_REGISTERED':
          callbacksRef.current.onRegisterDetected({
            accountId: acctId,
            balance: parsedBal,
          });
          break;
        case 'GAME_WALLET_UPDATE':
        case 'GAME_WALLET_CHECKED':
          if (data.type === 'GAME_WALLET_CHECKED' && data.hasToken === true) {
            callbacksRef.current.onRegisterDetected({
              accountId: acctId,
              balance: parsedBal,
            });
          }
          if (parsedBal !== null && parsedBal >= 0) {
            callbacksRef.current.onWalletUpdate(parsedBal, acctId);
          }
          break;
        case 'GAME_DEPOSIT_VERIFIED':
        case 'JAICLUB_DEPOSIT_VERIFIED': {
          const verifiedAmt =
            data.depositAmount !== undefined &&
            data.depositAmount !== null &&
            Number.isFinite(Number(data.depositAmount))
              ? Number(data.depositAmount)
              : parsedBal;
          if (verifiedAmt !== null && verifiedAmt >= 500) {
            callbacksRef.current.onDepositVerified(verifiedAmt, acctId);
          }
          break;
        }
        case 'GAME_WINGO_OPENED':
        case 'JAICLUB_WINGO_OPENED':
          callbacksRef.current.onWinGoDetected(normalizeWinGoInterval(data.interval));
          break;
        case 'GAME_REGISTER_VIEW':
          callbacksRef.current.onRegisterView?.();
          break;
        case 'GAME_LOGOUT':
          callbacksRef.current.onLogoutDetected?.();
          break;
        case 'GAME_USER_GESTURE':
          callbacksRef.current.onUserGesture?.();
          break;
        case 'GAME_DEPOSIT_ACCOUNT':
          callbacksRef.current.onDepositAccount?.({
            depositAccount: typeof data.depositAccount === 'string' ? data.depositAccount : undefined,
            depositAmount: Number.isFinite(Number(data.depositAmount)) ? Number(data.depositAmount) : undefined,
          });
          break;
        case 'GAME_WITHDRAW_ACCOUNT':
          callbacksRef.current.onWithdrawalAccount?.({
            withdrawalAccount: typeof data.withdrawalAccount === 'string' ? data.withdrawalAccount : undefined,
            withdrawalAmount: Number.isFinite(Number(data.withdrawalAmount)) ? Number(data.withdrawalAmount) : undefined,
          });
          break;
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
    };
  }, [iframeRef]);

  useEffect(() => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    try {
      win.postMessage({ type: 'PRIME_VIP_MODE', allowLogin: Boolean(vipAllowLogin) }, window.location.origin);
    } catch {
      // ignore cross-origin post errors during frame transition
    }
  }, [iframeRef, vipAllowLogin]);

  return (
    <iframe
      key={`${reloadKey}:${srcUrl}`}
      ref={iframeRef}
      id="siteBackground"
      title="Game Portal"
      src={srcUrl}
      referrerPolicy="no-referrer"
      onLoad={() => {
        try {
          iframeRef.current?.contentWindow?.postMessage(
            { type: 'PRIME_VIP_MODE', allowLogin: Boolean(vipAllowLogin) },
            window.location.origin
          );
        } catch {
          // ignore
        }
        callbacksRef.current.onFrameLoad?.();
      }}
      className="fixed inset-0 z-0 h-[100dvh] w-screen border-0 bg-[#020614]"
    />
  );
};
