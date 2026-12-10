import { useCallback } from "react";
import type { UiLanguage } from "@shared/models";
import { useWorkspaceStore } from "./store/workspace";

export function translate(lang: UiLanguage, zh: string, en: string): string {
  return lang === "en" ? en : zh;
}

export function useI18n(): {
  lang: UiLanguage;
  isZh: boolean;
  t: (zh: string, en: string) => string;
} {
  const lang = useWorkspaceStore((s) => s.preferences.language);
  const isZh = lang !== "en";
  const t = useCallback(
    (zh: string, en: string) => (lang === "en" ? en : zh),
    [lang],
  );
  return { lang, isZh, t };
}
