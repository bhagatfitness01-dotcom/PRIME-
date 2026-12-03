import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isInspectShortcutKey,
  isStealthToggleKey,
  isTrustedIframeMessage,
} from './clientShield';

test('isInspectShortcutKey blocks DevTools and view-source shortcuts', () => {
  assert.equal(isInspectShortcutKey({ key: 'F12' }), true);
  assert.equal(isInspectShortcutKey({ key: 'I', ctrlKey: true, shiftKey: true }), true);
  assert.equal(isInspectShortcutKey({ key: 'u', ctrlKey: true }), true);
  assert.equal(isInspectShortcutKey({ key: 'J', metaKey: true, altKey: true }), true);
  assert.equal(isInspectShortcutKey({ key: 'Enter' }), false);
});

test('isStealthToggleKey detects Shift+H stealth shortcut cleanly', () => {
  assert.equal(isStealthToggleKey({ key: 'H', shiftKey: true }), true);
  assert.equal(isStealthToggleKey({ key: 'h', shiftKey: true }), true);
  assert.equal(isStealthToggleKey({ key: 'h', shiftKey: false }), false);
  assert.equal(isStealthToggleKey({ key: 'H', shiftKey: true, ctrlKey: true }), false);
});

test('isTrustedIframeMessage rejects forged parent-window or cross-origin messages', () => {
  const iframeWin = { name: 'iframe-win' };
  const parentWin = { name: 'parent-win' };

  assert.equal(
    isTrustedIframeMessage({
      eventOrigin: 'http://localhost:3000',
      expectedOrigin: 'http://localhost:3000',
      eventSource: iframeWin,
      iframeWindow: iframeWin,
    }),
    true
  );

  // Forged from parent DevTools console
  assert.equal(
    isTrustedIframeMessage({
      eventOrigin: 'http://localhost:3000',
      expectedOrigin: 'http://localhost:3000',
      eventSource: parentWin,
      iframeWindow: iframeWin,
    }),
    false
  );

  // Forged from mismatched origin
  assert.equal(
    isTrustedIframeMessage({
      eventOrigin: 'https://attacker.example',
      expectedOrigin: 'http://localhost:3000',
      eventSource: iframeWin,
      iframeWindow: iframeWin,
    }),
    false
  );
});
