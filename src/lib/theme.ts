/*
 * SPDX-FileCopyrightText: 2026 Apollo Solution
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-SEL
 */

// Tema automático do console (APOLLO-788).
// A pessoa escolhe entre Sistema, Claro e Escuro. "Sistema" acompanha o aparelho, ao vivo.
// O que se grava é a ESCOLHA (themePreference), nunca a cor resolvida: antes gravava-se a
// cor do primeiro acesso e o console deixava de acompanhar o aparelho.

export type Theme = 'light' | 'dark';
export type ThemePreference = 'system' | Theme;

export const THEME_STORAGE_KEY = 'stalwart-ui';
// A versão 0 (sem número) guardava { theme }. A 1 guarda { themePreference }.
// Quem chega com a 0 passa por uma migração única e começa em "Sistema".
export const THEME_STORAGE_VERSION = 1;

const ORDER: ThemePreference[] = ['system', 'light', 'dark'];

export function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'system' || value === 'light' || value === 'dark';
}

export function resolveTheme(preference: ThemePreference, prefersDark: boolean): Theme {
  if (preference === 'system') return prefersDark ? 'dark' : 'light';
  return preference;
}

export function nextThemePreference(preference: ThemePreference): ThemePreference {
  return ORDER[(ORDER.indexOf(preference) + 1) % ORDER.length];
}

/** Lê a escolha gravada. Qualquer coisa fora do formato atual vale "Sistema". */
export function readStoredPreference(raw: string | null | undefined): ThemePreference {
  if (!raw) return 'system';
  try {
    const parsed = JSON.parse(raw);
    if (parsed?.version !== THEME_STORAGE_VERSION) return 'system';
    const preference = parsed?.state?.themePreference;
    return isThemePreference(preference) ? preference : 'system';
  } catch {
    return 'system';
  }
}

export function systemPrefersDark(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-color-scheme: dark)').matches;
}

export function applyThemeClass(theme: Theme) {
  document.documentElement.classList.toggle('dark', theme === 'dark');
}
