/*
 * SPDX-FileCopyrightText: 2020 Stalwart Labs LLC <hello@stalw.art>
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-SEL
 */

import { getApiBaseUrl } from '@/services/api';
import { getBasePath } from '@/lib/basePath';
import i18n from '@/i18n';

const CLIENT_ID = (import.meta.env.VITE_OAUTH_CLIENT_ID as string) || 'stalwart-webui';
const SCOPES = import.meta.env.VITE_OAUTH_SCOPES as string | undefined;

// SSO ApolloAuth (Authentik). O Stalwart valida o token deste IdP direto — Directory
// tipo OIDC apontando para o MESMO issuer. Client público: PKCE, sem segredo no browser.
// Domínio CANÔNICO do IdP: **app.apolloauth.com.br** (04/nov/2026). O Authentik deriva
// o `iss` do host da requisição, e o Stalwart compara com o issuerUrl do Directory —
// usar um host legado aqui faria os dois divergirem. Pior: os hosts antigos
// (apollo.apolloauth, auth.apollosolution) respondem **301**, e um `fetch` cross-origin
// não sobrevive ao redirect (o 301 não carrega Access-Control-Allow-Origin) — o login
// morria com "Failed to fetch" antes mesmo de sair da tela.
const APOLLOAUTH_ISSUER =
  (import.meta.env.VITE_APOLLOAUTH_ISSUER as string) ||
  'https://app.apolloauth.com.br/application/o/mail-admin/';
const APOLLOAUTH_CLIENT_ID =
  (import.meta.env.VITE_APOLLOAUTH_CLIENT_ID as string) || 'apollo-mail-console';

// "Minha conta" (APOLLO-672): autoatendimento da conta comum (criar/apagar a própria
// senha de app). Client PÚBLICO próprio no ApolloAuth (apollo-auth#34, application
// mail-conta): mesmo issuer GLOBAL e mesma URL de retorno do console, mas a policy
// apollo-mail-conta-acesso RECUSA authorize sem PKCE S256 (sem challenge ou com plain)
// e o provider só tem authorization_code, sem offline_access e sem refresh token.
const APOLLOAUTH_CONTA_ISSUER =
  (import.meta.env.VITE_APOLLOAUTH_CONTA_ISSUER as string) ||
  'https://app.apolloauth.com.br/application/o/mail-conta/';
const APOLLOAUTH_CONTA_CLIENT_ID =
  (import.meta.env.VITE_APOLLOAUTH_CONTA_CLIENT_ID as string) || 'apollo-mail-conta';
// Escopo mínimo do provider mail-conta (openid, email e o mapping de scope "profile").
// Sem offline_access: o client não tem refresh; quando o token vence, volta ao login.
const APOLLOAUTH_CONTA_SCOPE = 'openid email profile';

export function getMinhaContaClientId(): string {
  return APOLLOAUTH_CONTA_CLIENT_ID;
}

/** O navegador não consegue gerar PKCE S256: o login "Minha conta" não pode seguir. */
export class PkceS256IndisponivelError extends Error {}

const SESSION_PREFIX = 'stalwart-oauth-';

interface DiscoveryResponse {
  authorization_endpoint: string;
  token_endpoint: string;
  end_session_endpoint?: string;
  scopes_supported?: string[];
}

export async function discover(username: string): Promise<DiscoveryResponse> {
  const url = `${getApiBaseUrl()}/api/discover/${encodeURIComponent(username)}`;
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(
      i18n.t('oauth.discoveryFailed', 'Discovery failed for "{{username}}": {{status}} {{statusText}}', {
        username,
        status: response.status,
        statusText: response.statusText,
      }),
    );
  }
  return response.json() as Promise<DiscoveryResponse>;
}

const UNRESERVED = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';

export function generateCodeVerifier(length: number = 64): string {
  if (length < 43 || length > 128) {
    throw new Error(`code_verifier length must be 43-128, got ${length}`);
  }

  const out: string[] = [];
  while (out.length < length) {
    const buf = new Uint8Array(length * 2);
    crypto.getRandomValues(buf);
    for (let i = 0; i < buf.length && out.length < length; i++) {
      const b = buf[i];
      if (b < 198) {
        out.push(UNRESERVED[b % 66]);
      }
    }
  }
  return out.join('');
}

export async function generateCodeChallenge(
  verifier: string,
): Promise<{ challenge: string; method: 'S256' | 'plain' }> {
  if (typeof crypto === 'undefined' || typeof crypto.subtle === 'undefined') {
    return { challenge: verifier, method: 'plain' };
  }

  const encoder = new TextEncoder();
  const data = encoder.encode(verifier);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return { challenge: base64UrlEncode(new Uint8Array(digest)), method: 'S256' };
}

function generateState(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function base64UrlEncode(bytes: Uint8Array): string {
  const binString = Array.from(bytes, (b) => String.fromCodePoint(b)).join('');
  return btoa(binString).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

interface TokenResponse {
  access_token: string;
  // ausente no "Minha conta" (client sem refresh_token em grant_types)
  refresh_token?: string;
  expires_in: number;
  token_type: string;
}

export async function exchangeCode(
  code: string,
  codeVerifier: string,
  tokenEndpoint: string,
  redirectUri: string,
  // O SSO do ApolloAuth usa outro client_id; sem isto a troca do code iria com o
  // client do Stalwart e o IdP rejeitaria (invalid_client).
  clientId: string = CLIENT_ID,
): Promise<TokenResponse> {
  // "Minha conta" é client público sem segredo: o code só vale com o code_verifier.
  // Sem ele nem chega a chamar o IdP (que recusaria com 400 de qualquer jeito).
  if (clientId === APOLLOAUTH_CONTA_CLIENT_ID && !codeVerifier) {
    throw new Error(
      i18n.t('login.pkceVerifierMissing', 'Login recusado: faltou o código PKCE. Tente entrar de novo.'),
    );
  }
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    code_verifier: codeVerifier,
    client_id: clientId,
    redirect_uri: redirectUri,
  });

  const response = await fetch(tokenEndpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });

  if (!response.ok) {
    throw new Error(
      i18n.t('oauth.tokenExchangeFailed', 'Token exchange failed: {{status}} {{statusText}}', {
        status: response.status,
        statusText: response.statusText,
      }),
    );
  }

  return response.json() as Promise<TokenResponse>;
}

function getRedirectUri(): string {
  const basePath = getBasePath();
  return `${window.location.origin}${basePath}/oauth/callback`;
}

/** Conta exige verificação em duas etapas — esta tela ainda não coleta OTP. */
export class MfaRequiredError extends Error {}

export interface DirectAuthSuccess {
  tokens: TokenResponse;
  tokenEndpoint: string;
  endSessionEndpoint?: string;
}

/**
 * Login em UMA tela (padrão Apollo): autentica usuário+senha direto contra o
 * POST /api/auth do Stalwart — o MESMO endpoint que a página /login dele usa
 * (payload authCode com PKCE; resposta {type:'authenticated', client_code}) —
 * e troca o code por tokens sem nunca navegar para a tela do servidor.
 */
export async function authenticateWithPassword(username: string, password: string): Promise<DirectAuthSuccess> {
  const discovery = await discover(username);
  const tokenEndpoint = resolveEndpoint(discovery.token_endpoint);
  const endSessionEndpoint = discovery.end_session_endpoint
    ? resolveEndpoint(discovery.end_session_endpoint)
    : undefined;

  const codeVerifier = generateCodeVerifier();
  const { challenge: codeChallenge, method: codeChallengeMethod } = await generateCodeChallenge(codeVerifier);
  const state = generateState();
  const redirectUri = getRedirectUri();

  // MESMA política de scope do fluxo por redirect (startAuthFlow): sem isso o
  // token sai com escopo diferente do esperado — a session JMAP vinha vazia
  // ("No primary account ID available") e, sem offline_access, sem refresh.
  const { scopes_supported } = discovery;
  let scope: string | undefined;
  if (SCOPES && SCOPES.length > 0) {
    scope = SCOPES;
  } else if (scopes_supported?.includes('openid')) {
    scope = ['openid', 'email', 'profile', 'offline_access'].filter((s) => scopes_supported.includes(s)).join(' ');
  }

  const response = await fetch(`${getApiBaseUrl()}/api/auth`, {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      type: 'authCode',
      accountName: username,
      accountSecret: password,
      clientId: CLIENT_ID,
      redirectUri,
      state,
      codeChallenge,
      codeChallengeMethod,
      ...(scope ? { scope } : {}),
    }),
  });

  if (!response.ok) {
    throw new Error(
      i18n.t('login.serverError', 'Falha no servidor de autenticação ({{status}}). Tente novamente.', {
        status: response.status,
      }),
    );
  }

  const data = (await response.json()) as { type?: string; client_code?: string };

  if (data.type === 'failure') {
    throw new Error(i18n.t('login.badCredentials', 'Usuário ou senha inválidos. Tente novamente.'));
  }
  if (data.type === 'mfaRequired') {
    throw new MfaRequiredError();
  }
  if (data.type !== 'authenticated' || typeof data.client_code !== 'string') {
    throw new Error(
      i18n.t('login.unexpectedResponse', 'Resposta inesperada do servidor de autenticação.'),
    );
  }

  const tokens = await exchangeCode(data.client_code, codeVerifier, tokenEndpoint, redirectUri);
  return { tokens, tokenEndpoint, endSessionEndpoint };
}

interface IdpLoginConfig {
  issuer: string;
  clientId: string;
  scope: string;
  /** true = recusa seguir sem PKCE S256 (nunca manda plain nem authorize sem challenge). */
  exigeS256: boolean;
}

const APOLLOAUTH_ADMIN: IdpLoginConfig = {
  issuer: APOLLOAUTH_ISSUER,
  clientId: APOLLOAUTH_CLIENT_ID,
  // openid+email são os scopes que o Stalwart exige (requireScopes); offline_access
  // traz o refresh token. profile carrega o preferred_username, de onde ele deriva a conta.
  scope: 'openid email profile offline_access',
  exigeS256: false,
};

const APOLLOAUTH_CONTA: IdpLoginConfig = {
  issuer: APOLLOAUTH_CONTA_ISSUER,
  clientId: APOLLOAUTH_CONTA_CLIENT_ID,
  scope: APOLLOAUTH_CONTA_SCOPE,
  exigeS256: true,
};

/**
 * Prepara o login no ApolloAuth (authorization code + PKCE): lê o discovery do IdP,
 * guarda verifier/state/client no sessionStorage e devolve a URL do authorize.
 * Diferente do fluxo nativo, aqui o token vem do IdP e é o STALWART que o valida
 * (Directory OIDC com o mesmo issuer) — por isso o client_id vai pro sessionStorage:
 * a troca do code no callback precisa usar o client do IdP, não o do Stalwart.
 */
async function prepararLoginIdp(cfg: IdpLoginConfig, returnUrl?: string | null): Promise<string> {
  // PKCE primeiro: sem S256 o "Minha conta" para aqui, sem falar com o IdP nem
  // deixar nada no sessionStorage.
  const codeVerifier = generateCodeVerifier();
  const { challenge: codeChallenge, method: codeChallengeMethod } = await generateCodeChallenge(codeVerifier);
  if (cfg.exigeS256 && codeChallengeMethod !== 'S256') {
    throw new PkceS256IndisponivelError(
      i18n.t(
        'login.pkceS256Unavailable',
        'Este navegador não consegue fazer o login seguro (PKCE S256). Abra o console por https num navegador atualizado.',
      ),
    );
  }

  const wellKnown = `${cfg.issuer.replace(/\/+$/, '')}/.well-known/openid-configuration`;
  const response = await fetch(wellKnown);
  if (!response.ok) {
    throw new Error(
      i18n.t('login.idpUnreachable', 'Não foi possível falar com o ApolloAuth ({{status}}).', {
        status: response.status,
      }),
    );
  }
  const discovery = (await response.json()) as DiscoveryResponse;

  const state = generateState();
  const redirectUri = getRedirectUri();

  const candidate = returnUrl ?? window.location.pathname + window.location.search;
  const basePath = getBasePath();
  const stripped = candidate.startsWith(basePath) ? candidate.slice(basePath.length) : candidate;
  const isAuthPath =
    stripped === '/login' ||
    stripped.startsWith('/login?') ||
    stripped === '/oauth/callback' ||
    stripped.startsWith('/oauth/callback?');

  sessionStorage.setItem(`${SESSION_PREFIX}code_verifier`, codeVerifier);
  sessionStorage.setItem(`${SESSION_PREFIX}token_endpoint`, discovery.token_endpoint);
  sessionStorage.setItem(`${SESSION_PREFIX}state`, state);
  sessionStorage.setItem(`${SESSION_PREFIX}return_url`, isAuthPath ? '' : candidate);
  sessionStorage.setItem(`${SESSION_PREFIX}client_id`, cfg.clientId);
  if (discovery.end_session_endpoint) {
    sessionStorage.setItem(`${SESSION_PREFIX}end_session_endpoint`, discovery.end_session_endpoint);
  } else {
    sessionStorage.removeItem(`${SESSION_PREFIX}end_session_endpoint`);
  }

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: cfg.clientId,
    redirect_uri: redirectUri,
    code_challenge: codeChallenge,
    code_challenge_method: codeChallengeMethod,
    state,
    scope: cfg.scope,
  });

  return `${discovery.authorization_endpoint}?${params.toString()}`;
}

/** URL do authorize do botão "Continuar com ApolloAuth" (admin, client apollo-mail-console). */
export function montarLoginApolloAuth(returnUrl?: string | null): Promise<string> {
  return prepararLoginIdp(APOLLOAUTH_ADMIN, returnUrl);
}

/** URL do authorize do botão "Minha conta" (conta comum, client apollo-mail-conta, PKCE S256 obrigatório). */
export function montarLoginMinhaConta(returnUrl?: string | null): Promise<string> {
  return prepararLoginIdp(APOLLOAUTH_CONTA, returnUrl);
}

/** SSO de admin via ApolloAuth (apollo-mail-console). Navega para o IdP. */
export async function startApolloAuthFlow(returnUrl?: string | null): Promise<void> {
  window.location.href = await montarLoginApolloAuth(returnUrl);
}

/** Autoatendimento "Minha conta" via ApolloAuth (apollo-mail-conta). Navega para o IdP. */
export async function startMinhaContaFlow(returnUrl?: string | null): Promise<void> {
  window.location.href = await montarLoginMinhaConta(returnUrl);
}

// Os endpoints do discover vêm relativos (ex.: "/login", "/auth/token") — pertencem ao servidor da API.
// Em dev o SPA roda em porta separada (5173) e a API em 8080; sem resolver contra a base da API o
// navegador resolveria contra a origem do SPA e o login quebraria. Em produção (API = origem) é no-op.
function resolveEndpoint(endpoint: string): string {
  if (/^https?:\/\//i.test(endpoint)) return endpoint;
  const base = getApiBaseUrl();
  return `${base}${endpoint.startsWith('/') ? '' : '/'}${endpoint}`;
}

export async function startAuthFlow(username: string, returnUrl?: string | null): Promise<void> {
  const discovery = await discover(username);
  const authorization_endpoint = resolveEndpoint(discovery.authorization_endpoint);
  const token_endpoint = resolveEndpoint(discovery.token_endpoint);
  const end_session_endpoint = discovery.end_session_endpoint
    ? resolveEndpoint(discovery.end_session_endpoint)
    : undefined;
  const { scopes_supported } = discovery;

  const codeVerifier = generateCodeVerifier();
  const { challenge: codeChallenge, method: codeChallengeMethod } = await generateCodeChallenge(codeVerifier);
  const state = generateState();

  const candidate = returnUrl ?? window.location.pathname + window.location.search;
  const basePath = getBasePath();
  const stripped = candidate.startsWith(basePath) ? candidate.slice(basePath.length) : candidate;
  const isAuthPath =
    stripped === '/login' ||
    stripped.startsWith('/login?') ||
    stripped === '/oauth/callback' ||
    stripped.startsWith('/oauth/callback?');
  const safeReturnUrl = isAuthPath ? '' : candidate;

  sessionStorage.setItem(`${SESSION_PREFIX}code_verifier`, codeVerifier);
  sessionStorage.setItem(`${SESSION_PREFIX}token_endpoint`, token_endpoint);
  sessionStorage.setItem(`${SESSION_PREFIX}state`, state);
  sessionStorage.setItem(`${SESSION_PREFIX}return_url`, safeReturnUrl);
  if (end_session_endpoint) {
    sessionStorage.setItem(`${SESSION_PREFIX}end_session_endpoint`, end_session_endpoint);
  } else {
    sessionStorage.removeItem(`${SESSION_PREFIX}end_session_endpoint`);
  }

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: CLIENT_ID,
    redirect_uri: getRedirectUri(),
    code_challenge: codeChallenge,
    code_challenge_method: codeChallengeMethod,
    state,
    login_hint: username,
    prompt: 'login',
  });

  let scope: string;
  if (SCOPES && SCOPES.length > 0) {
    scope = SCOPES;
  } else if (scopes_supported?.includes('openid')) {
    scope = ['openid', 'email', 'profile', 'offline_access'].filter((s) => scopes_supported.includes(s)).join(' ');
  } else {
    scope = '';
  }
  if (scope) {
    params.set('scope', scope);
  }

  window.location.href = `${authorization_endpoint}?${params.toString()}`;
}

export function getStoredOAuthData() {
  return {
    codeVerifier: sessionStorage.getItem(`${SESSION_PREFIX}code_verifier`),
    tokenEndpoint: sessionStorage.getItem(`${SESSION_PREFIX}token_endpoint`),
    state: sessionStorage.getItem(`${SESSION_PREFIX}state`),
    returnUrl: sessionStorage.getItem(`${SESSION_PREFIX}return_url`),
    endSessionEndpoint: sessionStorage.getItem(`${SESSION_PREFIX}end_session_endpoint`),
    // ausente = fluxo nativo do Stalwart (o default de exchangeCode cobre)
    clientId: sessionStorage.getItem(`${SESSION_PREFIX}client_id`),
  };
}

export function clearStoredOAuthData(): void {
  sessionStorage.removeItem(`${SESSION_PREFIX}code_verifier`);
  sessionStorage.removeItem(`${SESSION_PREFIX}token_endpoint`);
  sessionStorage.removeItem(`${SESSION_PREFIX}state`);
  sessionStorage.removeItem(`${SESSION_PREFIX}return_url`);
  sessionStorage.removeItem(`${SESSION_PREFIX}end_session_endpoint`);
  sessionStorage.removeItem(`${SESSION_PREFIX}client_id`);
}

export function getOAuthRedirectUri(): string {
  return getRedirectUri();
}

export function getPostLogoutRedirectUri(): string {
  const basePath = getBasePath();
  return `${window.location.origin}${basePath}/login`;
}

export function buildEndSessionUrl(endSessionEndpoint: string, postLogoutRedirectUri: string): string {
  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    post_logout_redirect_uri: postLogoutRedirectUri,
  });
  const sep = endSessionEndpoint.includes('?') ? '&' : '?';
  return `${endSessionEndpoint}${sep}${params.toString()}`;
}
