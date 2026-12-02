// Light / dark / system theme. The choice is stored per browser.
export type ThemePref = "light" | "dark" | "system";
export const THEME_KEY = "forma-theme";
const EVENT = "forma-theme-change";

export function readThemePref(): ThemePref {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === "light" || v === "dark" ? v : "system";
  } catch {
    return "system";
  }
}
export function resolveTheme(pref: ThemePref): "light" | "dark" {
  if (pref !== "system") return pref;
  return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}
export function applyTheme(pref: ThemePref) {
  const root = document.documentElement;
  // Switch instantly: without this, hover/color transitions animate every
  // element between themes and the page looks half-switched for a moment.
  root.classList.add("theme-switching");
  root.dataset.theme = resolveTheme(pref);
  void root.offsetHeight; // apply the new colors before transitions return
  requestAnimationFrame(() => root.classList.remove("theme-switching"));
}
export function setThemePref(pref: ThemePref) {
  try {
    if (pref === "system") localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, pref);
  } catch {}
  applyTheme(pref);
  window.dispatchEvent(new Event(EVENT));
}
/** For useSyncExternalStore: notifies on changes from this tab, other tabs and the OS. */
export function subscribeTheme(onChange: () => void) {
  const media = matchMedia("(prefers-color-scheme: dark)");
  const onMedia = () => {
    applyTheme(readThemePref());
    onChange();
  };
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onMedia);
  media.addEventListener("change", onMedia);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onMedia);
    media.removeEventListener("change", onMedia);
  };
}
/** Runs before first paint (inlined in <head>) so pages never flash the wrong theme. */
export const THEME_BOOT_SCRIPT = `(function(){try{var p=localStorage.getItem("${THEME_KEY}");var d=p==="dark"||(p!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.dataset.theme=d?"dark":"light"}catch(e){}})();`;
