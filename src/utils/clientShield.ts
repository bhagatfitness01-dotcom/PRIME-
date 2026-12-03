export interface KeyEventLike {
  key?: string;
  code?: string;
  ctrlKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
  metaKey?: boolean;
}

export function isInspectShortcutKey(ev: KeyEventLike): boolean {
  const key = (ev.key || '').toUpperCase();
  if (key === 'F12' || ev.code === 'F12') return true;
  if ((ev.ctrlKey || ev.metaKey) && ev.shiftKey && (key === 'I' || key === 'J' || key === 'C')) {
    return true;
  }
  if ((ev.ctrlKey || ev.metaKey) && key === 'U') {
    return true;
  }
  if (ev.metaKey && ev.altKey && (key === 'I' || key === 'J' || key === 'C' || key === 'U')) {
    return true;
  }
  return false;
}

export function isStealthToggleKey(ev: KeyEventLike): boolean {
  const key = (ev.key || '').toUpperCase();
  return Boolean(ev.shiftKey && !ev.ctrlKey && !ev.metaKey && !ev.altKey && key === 'H');
}

export function isTrustedIframeMessage(params: {
  eventOrigin: string;
  expectedOrigin: string;
  eventSource: unknown;
  iframeWindow: unknown;
}): boolean {
  if (!params.expectedOrigin || params.eventOrigin !== params.expectedOrigin) {
    return false;
  }
  if (!params.iframeWindow || params.eventSource !== params.iframeWindow) {
    return false;
  }
  return true;
}

export function installClientAntiCrackShield(options: {
  onStealthToggle?: () => void;
}): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }

  // Remove any legacy debug globals so DevTools scripts cannot hook into unlock state
  try {
    const winRecord = window as unknown as Record<string, unknown>;
    if ('primeBotBridge' in winRecord) {
      delete winRecord.primeBotBridge;
    }
  } catch {
    // ignore non-configurable property errors
  }

  const onContextMenu = (e: MouseEvent) => {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
      return;
    }
    e.preventDefault();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement | null;
    const inEditable =
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.isContentEditable);

    if (isInspectShortcutKey(e)) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }

    if (!inEditable && isStealthToggleKey(e)) {
      e.preventDefault();
      options.onStealthToggle?.();
    }
  };

  document.addEventListener('contextmenu', onContextMenu);
  window.addEventListener('keydown', onKeyDown, true);

  return () => {
    document.removeEventListener('contextmenu', onContextMenu);
    window.removeEventListener('keydown', onKeyDown, true);
  };
}
