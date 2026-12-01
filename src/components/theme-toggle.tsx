"use client";
import { useSyncExternalStore } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import {
  readThemePref,
  setThemePref,
  subscribeTheme,
  type ThemePref,
} from "@/lib/theme";

const OPTIONS: { value: ThemePref; label: string; icon: typeof Sun }[] = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
];

export function useThemePref() {
  return useSyncExternalStore(subscribeTheme, readThemePref, () => "system");
}

/** Segmented Light / Dark / System switch. `compact` shows icons only. */
export default function ThemeToggle({
  compact = false,
}: {
  compact?: boolean;
}) {
  const pref = useThemePref();
  return (
    <div
      className={`theme-toggle ${compact ? "theme-toggle-compact" : ""}`}
      role="radiogroup"
      aria-label="Color theme"
    >
      {OPTIONS.map(({ value, label, icon: Icon }) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={pref === value}
          aria-label={label}
          title={label}
          className={pref === value ? "active" : ""}
          onClick={() => setThemePref(value)}
        >
          <Icon size={14} />
          {!compact && <span>{label}</span>}
        </button>
      ))}
    </div>
  );
}
