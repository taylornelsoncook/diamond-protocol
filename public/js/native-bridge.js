// Talking to the iPhone app (ios/DiamondProtocol): the app's shell puts window.DPNative on every page it opens
// ({ platform: 'ios', version, pushToken }) and listens for messages on window.webkit.messageHandlers.dp. On the website
// every function here does nothing (or the plain web thing), so pages call them without checking.
const host = () => { try { return window.top?.webkit?.messageHandlers?.dp ?? window.webkit?.messageHandlers?.dp ?? null; } catch { return window.webkit?.messageHandlers?.dp ?? null; } };
const info = () => { try { return window.top?.DPNative ?? window.DPNative ?? null; } catch { return window.DPNative ?? null; } };
export const inApp = () => !!info() && !!host();
export function tell(type, data = {}) { try { host()?.postMessage({ type, ...data }); return !!host(); } catch { return false; } }
// The app's own settings screen: notifications, Face ID, Delete account, sign out.
export const openAppSettings = () => tell('openSettings');
// A page that must leave the app (buying a program on the website, Apple's rules): Safari on the phone, a new tab on the web.
export function openExternal(url) { if (!tell('openExternal', { url })) window.open(url, '_blank', 'noopener'); }
export const haptic = (style = 'light') => tell('haptic', { style });
// Before signing out: the phone stops getting this person's notifications.
export async function beforeSignOut() {
  const token = info()?.pushToken;
  if (token) await fetch('/portal/api/native/devices', { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token }), credentials: 'same-origin' }).catch(() => {});
  tell('signedOut');
}
