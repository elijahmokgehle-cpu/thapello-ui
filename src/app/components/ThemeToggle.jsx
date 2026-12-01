"use client";

import { useSyncExternalStore } from "react";

function subscribeToTheme(onChange) {
  const handleStorage = (event) => {
    if (event.key !== "thapello-theme") return;

    const theme = event.newValue === "light" ? "light" : "dark";
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    onChange();
  };

  window.addEventListener("storage", handleStorage);
  window.addEventListener("thapello-theme-change", onChange);

  return () => {
    window.removeEventListener("storage", handleStorage);
    window.removeEventListener("thapello-theme-change", onChange);
  };
}

function getThemeSnapshot() {
  return document.documentElement.dataset.theme === "light" ? "light" : "dark";
}

function getServerThemeSnapshot() {
  return "dark";
}

export default function ThemeToggle() {
  const theme = useSyncExternalStore(
    subscribeToTheme,
    getThemeSnapshot,
    getServerThemeSnapshot
  );

  const toggleTheme = () => {
    const nextTheme =
      document.documentElement.dataset.theme === "light" ? "dark" : "light";

    document.documentElement.dataset.theme = nextTheme;
    document.documentElement.style.colorScheme = nextTheme;

    try {
      window.localStorage.setItem("thapello-theme", nextTheme);
    } catch {
      // The selected theme still applies for this page if storage is unavailable.
    }

    window.dispatchEvent(new Event("thapello-theme-change"));
  };

  return (
    <button
      className="theme-toggle"
      type="button"
      onClick={toggleTheme}
      aria-label="Toggle color theme"
      title={`${theme} theme · select to switch`}
      aria-pressed={theme === "light"}
    >
      <span className="theme-toggle__icon" aria-hidden="true">
        {theme === "light" ? "☼" : "◐"}
      </span>
      <span>Theme</span>
    </button>
  );
}
