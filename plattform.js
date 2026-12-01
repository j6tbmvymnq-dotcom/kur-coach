// Plattform- und Nutzer-Erkennung (rein, ohne DOM): iOS/Android, Wearable-Einstellung, KI-Name.
// Der Zustand (aktuelle Einstellungen) wird von app.js nach dem Laden des Profils gesetzt.
import { kiName } from './calc.js';

const navStd = () => (typeof navigator !== 'undefined' ? navigator : {});

export function istAndroid(nav = navStd()) {
  const p = nav.userAgentData?.platform;
  if (p) return String(p).toLowerCase() === 'android';
  return /android/i.test(nav.userAgent || '');
}

export function istIOS(nav = navStd()) {
  const ua = nav.userAgent || '';
  if (/iPhone|iPad|iPod/i.test(ua)) return true;
  return nav.platform === 'MacIntel' && (nav.maxTouchPoints || 0) > 1;   // iPadOS meldet sich als Mac
}

/** iOS-spezifische Hinweise (Kurzbefehle, Safari, Home-Bildschirm, Watch) zeigen? Altprofile: wie bisher, außer auf Android. */
export function zeigeIOSHinweise(einst, nav = navStd()) {
  const w = einst?.wearable;
  if (w === 'apple_watch') return true;
  if (w === 'android_band' || w === 'keins') return false;
  return !istAndroid(nav);
}

/** Android-Erinnerungen (MacroDroid o. ä.) anbieten? */
export function zeigeAndroidErinnerungen(einst, nav = navStd()) {
  return einst?.wearable === 'android_band' || istAndroid(nav);
}

/** Karten-Link: Apple Karten nur auf Apple-Geräten bzw. wenn Plattform unbekannt (Desktop), Google Maps auf Android */
export function nutzeGoogleMaps(nav = navStd()) { return istAndroid(nav); }

// ---- aktueller Nutzerzustand
let einstAktuell = {};
export function setzeEinst(einst) { einstAktuell = einst || {}; }
export const einst = () => einstAktuell;
/** KI-Name für UI-Texte (Standard "Claude") */
export const ki = () => kiName(einstAktuell);

// ---- Installation (Android/Chrome: beforeinstallprompt)
let installEvent = null;
if (typeof window !== 'undefined' && window.addEventListener) {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvent = e; });
  window.addEventListener('appinstalled', () => { installEvent = null; });
}
export const installierbar = () => !!installEvent;
/** Zeigt den Installationsdialog des Browsers; true, wenn angenommen */
export async function installieren() {
  const ev = installEvent;
  if (!ev) return false;
  installEvent = null;
  try { await ev.prompt(); const r = await ev.userChoice; return r?.outcome === 'accepted'; } catch { return false; }
}
/** Läuft die App schon als installierte App? */
export function istInstalliert() {
  try { return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; } catch { return false; }
}
