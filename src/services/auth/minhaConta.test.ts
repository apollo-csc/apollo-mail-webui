/*
 * SPDX-FileCopyrightText: 2026 ApolloSolution
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-SEL
 */

// APOLLO-672: botão "Minha conta" (client público apollo-mail-conta, PKCE S256
// obrigatório) ao lado do "Continuar com ApolloAuth" (admin, apollo-mail-console).

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  montarLoginMinhaConta,
  montarLoginApolloAuth,
  exchangeCode,
  PkceS256IndisponivelError,
  getMinhaContaClientId,
} from './oauth';

const SESSION_PREFIX = 'stalwart-oauth-';

function discoveryFor(slug: string) {
  return {
    authorization_endpoint: 'https://app.apolloauth.com.br/application/o/authorize/',
    token_endpoint: 'https://app.apolloauth.com.br/application/o/token/',
    end_session_endpoint: `https://app.apolloauth.com.br/application/o/${slug}/end-session/`,
  };
}

function stubDiscovery(slug: string) {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify(discoveryFor(slug)), { status: 200 }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

async function sha256Base64Url(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  let bin = '';
  for (const b of new Uint8Array(digest)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

beforeEach(() => {
  sessionStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Minha conta: authorize com PKCE S256', () => {
  it('monta o authorize do client apollo-mail-conta com S256 e guarda o verifier certo', async () => {
    const fetchMock = stubDiscovery('mail-conta');

    const url = new URL(await montarLoginMinhaConta('/settings'));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://app.apolloauth.com.br/application/o/mail-conta/.well-known/openid-configuration',
    );
    const p = url.searchParams;
    expect(url.origin + url.pathname).toBe('https://app.apolloauth.com.br/application/o/authorize/');
    expect(p.get('response_type')).toBe('code');
    expect(p.get('client_id')).toBe('apollo-mail-conta');
    expect(getMinhaContaClientId()).toBe('apollo-mail-conta');
    expect(p.get('code_challenge_method')).toBe('S256');
    expect(p.get('redirect_uri')).toMatch(/\/oauth\/callback$/);
    expect(p.get('state')).toBeTruthy();
    // Sem offline_access: o client não tem refresh token.
    expect(p.get('scope')).toBe('openid email profile');
    expect(p.get('scope')).not.toContain('offline_access');
    // Nunca há segredo num client público.
    expect(p.has('client_secret')).toBe(false);

    // O challenge tem o formato que a policy apollo-mail-conta-acesso exige e
    // corresponde ao verifier guardado para a troca do code.
    const challenge = p.get('code_challenge')!;
    expect(challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const verifier = sessionStorage.getItem(`${SESSION_PREFIX}code_verifier`)!;
    expect(verifier).toBeTruthy();
    expect(await sha256Base64Url(verifier)).toBe(challenge);

    expect(sessionStorage.getItem(`${SESSION_PREFIX}client_id`)).toBe('apollo-mail-conta');
    expect(sessionStorage.getItem(`${SESSION_PREFIX}state`)).toBe(p.get('state'));
    expect(sessionStorage.getItem(`${SESSION_PREFIX}token_endpoint`)).toBe(
      'https://app.apolloauth.com.br/application/o/token/',
    );
    expect(sessionStorage.getItem(`${SESSION_PREFIX}return_url`)).toBe('/settings');
  });

  it('troca o code mandando code_verifier, client apollo-mail-conta e nenhum segredo', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ access_token: 'at', token_type: 'Bearer', expires_in: 3600 }), {
          status: 200,
        }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const tokens = await exchangeCode(
      'code-123',
      'verifier-abc',
      'https://app.apolloauth.com.br/application/o/token/',
      'https://admin.apollomail.com.br/oauth/callback',
      'apollo-mail-conta',
    );

    expect(tokens.access_token).toBe('at');
    expect(tokens.refresh_token).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const init = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1];
    const body = new URLSearchParams(String(init.body));
    expect(body.get('grant_type')).toBe('authorization_code');
    expect(body.get('code_verifier')).toBe('verifier-abc');
    expect(body.get('client_id')).toBe('apollo-mail-conta');
    expect(body.has('client_secret')).toBe(false);
  });
});

describe('Minha conta: recusa de fluxo sem PKCE', () => {
  it('sem S256 disponível, recusa antes de falar com o IdP e sem deixar rastro', async () => {
    const fetchMock = stubDiscovery('mail-conta');
    const original = Object.getOwnPropertyDescriptor(crypto, 'subtle');
    Object.defineProperty(crypto, 'subtle', { configurable: true, get: () => undefined });
    try {
      await expect(montarLoginMinhaConta('/settings')).rejects.toBeInstanceOf(PkceS256IndisponivelError);
    } finally {
      if (original) Object.defineProperty(crypto, 'subtle', original);
      else delete (crypto as { subtle?: unknown }).subtle;
    }
    expect(fetchMock).not.toHaveBeenCalled();
    expect(sessionStorage.length).toBe(0);
  });

  it('troca do code sem code_verifier é recusada sem chamar o IdP', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      exchangeCode(
        'code-123',
        '',
        'https://app.apolloauth.com.br/application/o/token/',
        'https://admin.apollomail.com.br/oauth/callback',
        'apollo-mail-conta',
      ),
    ).rejects.toThrow(/PKCE/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('Continuar com ApolloAuth (admin) inalterado', () => {
  it('segue no client apollo-mail-console, issuer mail-admin e com offline_access', async () => {
    const fetchMock = stubDiscovery('mail-admin');

    const url = new URL(await montarLoginApolloAuth(null));

    expect(fetchMock).toHaveBeenCalledWith(
      'https://app.apolloauth.com.br/application/o/mail-admin/.well-known/openid-configuration',
    );
    const p = url.searchParams;
    expect(p.get('client_id')).toBe('apollo-mail-console');
    expect(p.get('response_type')).toBe('code');
    expect(p.get('scope')).toBe('openid email profile offline_access');
    expect(p.get('code_challenge_method')).toBe('S256');
    expect(sessionStorage.getItem(`${SESSION_PREFIX}client_id`)).toBe('apollo-mail-console');
  });

  it('continua funcionando sem S256 (comportamento anterior, cai para plain)', async () => {
    stubDiscovery('mail-admin');
    const original = Object.getOwnPropertyDescriptor(crypto, 'subtle');
    Object.defineProperty(crypto, 'subtle', { configurable: true, get: () => undefined });
    let url: URL;
    try {
      url = new URL(await montarLoginApolloAuth(null));
    } finally {
      if (original) Object.defineProperty(crypto, 'subtle', original);
      else delete (crypto as { subtle?: unknown }).subtle;
    }
    expect(url.searchParams.get('client_id')).toBe('apollo-mail-console');
    expect(url.searchParams.get('code_challenge_method')).toBe('plain');
  });

  it('troca do code do admin não exige nada novo', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ access_token: 'at', refresh_token: 'rt', token_type: 'Bearer', expires_in: 3600 }),
          { status: 200 },
        ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const tokens = await exchangeCode(
      'c',
      'v',
      'https://idp/token/',
      'https://x/oauth/callback',
      'apollo-mail-console',
    );
    expect(tokens.refresh_token).toBe('rt');
  });
});
