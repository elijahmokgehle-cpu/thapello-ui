"use client";

import { useEffect, useState } from "react";
import Image from "next/image";

const LOGO_ASSETS = {
  full: ["/brand/thapello-logo.svg", "/brand/thapello-logo-dark.svg"],
  symbol: ["/brand/thapello-symbol.svg", "/brand/thapello-symbol-dark.svg"],
};

export default function ThapelloLogo({ variant = "full", className = "" }) {
  const [lightAsset, darkAsset] = LOGO_ASSETS[variant] || LOGO_ASSETS.full;
  const dimensions = variant === "symbol"
    ? { width: 88, height: 80 }
    : { width: 360, height: 80 };
  const [theme, setTheme] = useState("dark");

  useEffect(() => {
    const root = document.documentElement;
    const updateTheme = () => setTheme(root.dataset.theme === "light" ? "light" : "dark");
    updateTheme();
    const observer = new MutationObserver(updateTheme);
    observer.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  }, []);

  return (
    <Image
      className={`thapello-logo thapello-logo--${variant} ${className}`.trim()}
      src={theme === "light" ? lightAsset : darkAsset}
      alt="Thapello"
      width={dimensions.width}
      height={dimensions.height}
      unoptimized
    />
  );
}
