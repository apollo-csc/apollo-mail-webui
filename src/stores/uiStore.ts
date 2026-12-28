/*
 * SPDX-FileCopyrightText: 2020 Stalwart Labs LLC <hello@stalw.art>
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-SEL
 */

import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import {
  THEME_STORAGE_KEY,
  THEME_STORAGE_VERSION,
  applyThemeClass,
  isThemePreference,
  nextThemePreference,
  resolveTheme,
  systemPrefersDark,
  type Theme,
  type ThemePreference,
} from '@/lib/theme';

interface UIState {
  /** Escolha da pessoa: Sistema, Claro ou Escuro. É o que fica gravado. */
  themePreference: ThemePreference;
  /** Cor em uso agora (a escolha já resolvida contra o aparelho). Não é gravada. */
  theme: Theme;
  sidebarOpen: boolean;
  activeSection: string;

  /** Passa para a próxima escolha: Sistema, Claro, Escuro, Sistema... */
  toggleTheme: () => void;
  setThemePreference: (preference: ThemePreference) => void;
  /** Chamado quando o aparelho muda de tema: só tem efeito em "Sistema". */
  syncSystemTheme: () => void;
  toggleSidebar: () => void;
  setSidebarOpen: (open: boolean) => void;
  setActiveSection: (section: string) => void;
}

export const useUIStore = create<UIState>()(
  persist(
    (set, get) => ({
      themePreference: 'system',
      theme: resolveTheme('system', systemPrefersDark()),
      sidebarOpen: typeof window !== 'undefined' ? (window.matchMedia?.('(min-width: 768px)').matches ?? true) : true,
      activeSection: '',

      toggleTheme: () => {
        get().setThemePreference(nextThemePreference(get().themePreference));
      },

      setThemePreference: (themePreference) => {
        const theme = resolveTheme(themePreference, systemPrefersDark());
        applyThemeClass(theme);
        set({ themePreference, theme });
      },

      syncSystemTheme: () => {
        if (get().themePreference !== 'system') return;
        const theme = resolveTheme('system', systemPrefersDark());
        applyThemeClass(theme);
        if (theme !== get().theme) set({ theme });
      },

      toggleSidebar: () => {
        set({ sidebarOpen: !get().sidebarOpen });
      },

      setSidebarOpen: (open) => {
        set({ sidebarOpen: open });
      },

      setActiveSection: (section) => {
        set({ activeSection: section });
      },
    }),
    {
      name: THEME_STORAGE_KEY,
      version: THEME_STORAGE_VERSION,
      partialize: (state) => ({
        themePreference: state.themePreference,
      }),
      // Migração única (APOLLO-788): o formato antigo guardava a cor fixa do primeiro
      // acesso. Quem chega com ele começa em "Sistema"; daí em diante vale a escolha.
      migrate: () => ({ themePreference: 'system' as ThemePreference }),
      merge: (persisted, current) => {
        const stored = (persisted as Partial<UIState> | undefined)?.themePreference;
        const themePreference = isThemePreference(stored) ? stored : 'system';
        return { ...current, themePreference, theme: resolveTheme(themePreference, systemPrefersDark()) };
      },
      onRehydrateStorage: () => {
        return (state) => {
          if (state) {
            applyThemeClass(state.theme);
          }
        };
      },
    },
  ),
);

/**
 * Liga o console ao tema do aparelho: em "Sistema", a tela troca na hora, sem recarregar.
 * Devolve a função que desliga a escuta.
 */
export function watchSystemTheme(): () => void {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {};
  const query = window.matchMedia('(prefers-color-scheme: dark)');
  const onChange = () => useUIStore.getState().syncSystemTheme();
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}
