/*
 * SPDX-FileCopyrightText: 2026 Apollo Solution
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-SEL
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { THEME_STORAGE_KEY } from '@/lib/theme';

// Aparelho de mentira: guarda o tema e avisa quem escuta, como o navegador faz.
let aparelhoEscuro = false;
const ouvintes = new Set<() => void>();
function aparelho(escuro: boolean) {
  aparelhoEscuro = escuro;
  ouvintes.forEach((avisa) => avisa());
}

async function abrirConsole() {
  vi.resetModules();
  const modulo = await import('./uiStore');
  const desligar = modulo.watchSystemTheme();
  return { store: modulo.useUIStore, desligar };
}

const telaEscura = () => document.documentElement.classList.contains('dark');
const gravado = () => JSON.parse(localStorage.getItem(THEME_STORAGE_KEY) ?? 'null');

describe('uiStore: tema automático (APOLLO-788)', () => {
  beforeEach(() => {
    localStorage.clear();
    ouvintes.clear();
    aparelhoEscuro = false;
    document.documentElement.classList.remove('dark');
    vi.stubGlobal('matchMedia', (query: string) => ({
      get matches() {
        return query.includes('prefers-color-scheme') ? aparelhoEscuro : true;
      },
      addEventListener: (_: string, fn: () => void) => ouvintes.add(fn),
      removeEventListener: (_: string, fn: () => void) => ouvintes.delete(fn),
    }));
  });

  it('primeiro acesso: Sistema, e a tela troca com o aparelho nos dois sentidos, sem recarregar', async () => {
    const { store, desligar } = await abrirConsole();
    expect(store.getState().themePreference).toBe('system');
    expect(store.getState().theme).toBe('light');

    aparelho(true);
    expect(store.getState().theme).toBe('dark');
    expect(telaEscura()).toBe(true);

    aparelho(false);
    expect(store.getState().theme).toBe('light');
    expect(telaEscura()).toBe(false);
    desligar();
  });

  for (const antiga of ['light', 'dark'] as const) {
    it(`migração única: quem tinha "${antiga}" gravado começa em Sistema`, async () => {
      localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify({ state: { theme: antiga }, version: 0 }));
      aparelhoEscuro = antiga === 'light'; // o aparelho está no contrário da cor antiga
      const { store, desligar } = await abrirConsole();

      expect(store.getState().themePreference).toBe('system');
      expect(store.getState().theme).toBe(aparelhoEscuro ? 'dark' : 'light');
      expect(telaEscura()).toBe(aparelhoEscuro);
      expect(gravado()).toEqual({ state: { themePreference: 'system' }, version: 1 });
      desligar();
    });
  }

  it('depois da migração a escolha fica: não volta a Sistema ao reabrir', async () => {
    localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify({ state: { theme: 'light' }, version: 0 }));
    let aberto = await abrirConsole();
    aberto.store.getState().setThemePreference('dark');
    expect(telaEscura()).toBe(true);
    aberto.desligar();

    document.documentElement.classList.remove('dark');
    aberto = await abrirConsole();
    expect(aberto.store.getState().themePreference).toBe('dark');
    expect(aberto.store.getState().theme).toBe('dark');
    expect(telaEscura()).toBe(true);
    aberto.desligar();
  });

  it('Claro e Escuro não mudam quando o aparelho muda', async () => {
    const { store, desligar } = await abrirConsole();
    store.getState().setThemePreference('light');
    aparelho(true);
    expect(store.getState().theme).toBe('light');
    expect(telaEscura()).toBe(false);

    store.getState().setThemePreference('dark');
    aparelho(false);
    expect(store.getState().theme).toBe('dark');
    expect(telaEscura()).toBe(true);
    desligar();
  });

  it('o botão passa por Sistema, Claro, Escuro e volta a Sistema, gravando cada escolha', async () => {
    aparelhoEscuro = true;
    const { store, desligar } = await abrirConsole();
    const passos = [
      ['light', false],
      ['dark', true],
      ['system', true],
    ] as const;
    for (const [escolha, escura] of passos) {
      store.getState().toggleTheme();
      expect(store.getState().themePreference).toBe(escolha);
      expect(telaEscura()).toBe(escura);
      expect(gravado().state).toEqual({ themePreference: escolha });
    }
    desligar();
  });

  it('só a escolha é gravada, nunca a cor do momento', async () => {
    aparelhoEscuro = true;
    const { store, desligar } = await abrirConsole();
    store.getState().setThemePreference('system');
    expect(gravado().state).toEqual({ themePreference: 'system' });
    desligar();
  });
});
