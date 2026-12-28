/*
 * SPDX-FileCopyrightText: 2026 Apollo Solution
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-SEL
 */

import { describe, it, expect } from 'vitest';
import {
  THEME_STORAGE_VERSION,
  isThemePreference,
  nextThemePreference,
  readStoredPreference,
  resolveTheme,
} from './theme';

describe('tema automático (APOLLO-788)', () => {
  it('"Sistema" acompanha o aparelho, nos dois sentidos', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
  });

  it('Claro e Escuro valem qualquer que seja o aparelho', () => {
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
  });

  it('o botão passa por Sistema, Claro, Escuro e volta', () => {
    expect(nextThemePreference('system')).toBe('light');
    expect(nextThemePreference('light')).toBe('dark');
    expect(nextThemePreference('dark')).toBe('system');
  });

  it('só aceita as três escolhas', () => {
    expect(isThemePreference('system')).toBe(true);
    expect(isThemePreference('auto')).toBe(false);
    expect(isThemePreference(undefined)).toBe(false);
  });

  describe('leitura do que está gravado', () => {
    const atual = (themePreference: unknown) =>
      JSON.stringify({ state: { themePreference }, version: THEME_STORAGE_VERSION });

    it('nada gravado: Sistema', () => {
      expect(readStoredPreference(null)).toBe('system');
      expect(readStoredPreference('')).toBe('system');
    });

    it('formato antigo (cor fixa, sem versão ou versão 0): Sistema', () => {
      expect(readStoredPreference(JSON.stringify({ state: { theme: 'dark' }, version: 0 }))).toBe('system');
      expect(readStoredPreference(JSON.stringify({ state: { theme: 'light' } }))).toBe('system');
    });

    it('formato atual: respeita a escolha', () => {
      expect(readStoredPreference(atual('dark'))).toBe('dark');
      expect(readStoredPreference(atual('light'))).toBe('light');
      expect(readStoredPreference(atual('system'))).toBe('system');
    });

    it('lixo ou valor desconhecido: Sistema, sem estourar', () => {
      expect(readStoredPreference('{nao e json')).toBe('system');
      expect(readStoredPreference(atual('roxo'))).toBe('system');
      expect(readStoredPreference('null')).toBe('system');
    });
  });
});
