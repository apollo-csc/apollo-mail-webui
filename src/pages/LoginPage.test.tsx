/*
 * SPDX-FileCopyrightText: 2026 ApolloSolution
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-SEL
 */

// APOLLO-672: a tela de login tem os dois botões e cada um chama o seu fluxo.
// Sem dependência nova: render com react-dom/client + act do próprio React.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';

const startApolloAuthFlow = vi.fn(async () => {});
const startMinhaContaFlow = vi.fn(async () => {});

vi.mock('@/services/auth/oauth', () => ({
  authenticateWithPassword: vi.fn(),
  startAuthFlow: vi.fn(),
  startApolloAuthFlow: (...a: unknown[]) => startApolloAuthFlow(...(a as [])),
  startMinhaContaFlow: (...a: unknown[]) => startMinhaContaFlow(...(a as [])),
  MfaRequiredError: class MfaRequiredError extends Error {},
}));

import LoginPage from './LoginPage';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  startApolloAuthFlow.mockClear();
  startMinhaContaFlow.mockClear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function render() {
  act(() => {
    root.render(
      <MemoryRouter initialEntries={['/login']}>
        <LoginPage />
      </MemoryRouter>,
    );
  });
}

function botoes() {
  const all = Array.from(container.querySelectorAll('button'));
  return {
    admin: all.find((b) => b.textContent?.includes('Continuar com ApolloAuth')),
    conta: all.find((b) => b.textContent?.trim() === 'Minha conta'),
  };
}

describe('LoginPage: botões de SSO', () => {
  it('mostra "Continuar com ApolloAuth" e "Minha conta"', () => {
    render();
    const { admin, conta } = botoes();
    expect(admin).toBeTruthy();
    expect(conta).toBeTruthy();
    expect(conta!.type).toBe('button');
  });

  it('"Continuar com ApolloAuth" chama só o fluxo de admin', async () => {
    render();
    await act(async () => {
      botoes().admin!.click();
    });
    expect(startApolloAuthFlow).toHaveBeenCalledTimes(1);
    expect(startMinhaContaFlow).not.toHaveBeenCalled();
  });

  it('"Minha conta" chama só o fluxo da conta comum', async () => {
    render();
    await act(async () => {
      botoes().conta!.click();
    });
    expect(startMinhaContaFlow).toHaveBeenCalledTimes(1);
    expect(startApolloAuthFlow).not.toHaveBeenCalled();
  });

  it('erro do fluxo "Minha conta" aparece na tela e o botão volta', async () => {
    startMinhaContaFlow.mockRejectedValueOnce(
      new Error('Este navegador não consegue fazer o login seguro (PKCE S256).'),
    );
    render();
    await act(async () => {
      botoes().conta!.click();
    });
    expect(container.textContent).toContain('PKCE S256');
    expect(botoes().conta!.disabled).toBe(false);
  });
});
