/*
 * SPDX-FileCopyrightText: 2026 ApolloSolution
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-SEL
 */

// APOLLO-672: quem entra por "Minha conta" é conta comum (papel User no Stalwart).
// O console decide o que mostrar pelas permissões que o Stalwart devolve; este teste
// garante que, só com a permissão da própria senha de app, a área de administração
// não aparece. Schema ILUSTRATIVO (nomes de exemplo), no formato real de Schema.

import { describe, it, expect } from 'vitest';
import type { Schema } from '@/types/schema';
import { visibleLayouts, isLinkAccessible } from './layout';

const schema: Schema = {
  objects: {
    'x:Domain': { type: 'object', description: 'Domínio', permissionPrefix: 'sysDomain' },
    'x:Account': { type: 'object', description: 'Conta', permissionPrefix: 'sysAccount' },
    'x:Account/User': { type: 'view', objectName: 'x:Account' },
    'x:AppPassword': { type: 'object', description: 'Senha de app', permissionPrefix: 'appPassword' },
  },
  schemas: {},
  fields: {},
  forms: {},
  lists: {},
  enums: {},
  dashboards: [],
  layouts: [
    {
      name: 'Administração',
      icon: 'shield',
      items: [
        { link: { name: 'Domínios', icon: 'globe', viewName: 'x:Domain' } },
        {
          container: {
            name: 'Diretório',
            icon: 'users',
            items: [{ type: 'link', name: 'Contas', viewName: 'x:Account/User' }],
          },
        },
        { link: { name: 'Painel', icon: 'chart', viewName: 'Dashboard/overview' } },
        { link: { name: 'Rastreio', icon: 'radar', viewName: 'CustomComponent/LiveTracing' } },
      ],
    },
    {
      name: 'Minha conta',
      icon: 'user',
      items: [{ link: { name: 'Senhas de app', icon: 'key', viewName: 'x:AppPassword' } }],
    },
  ],
};

// Permissões no formato do accountStore: `${prefix}${ação}`.
function permissoes(lista: string[]) {
  const set = new Set(lista);
  return {
    canGet: (prefix: string) => set.has(`${prefix}Get`),
    hasPerm: (perm: string) => set.has(perm),
  };
}

describe('conta comum não vê a área de administração', () => {
  it('papel User (só a própria senha de app) vê só "Minha conta"', () => {
    const { canGet, hasPerm } = permissoes(['appPasswordGet', 'appPasswordCreate', 'appPasswordDestroy']);
    const nomes = visibleLayouts(schema, 'enterprise', canGet, hasPerm).map((l) => l.name);
    expect(nomes).toEqual(['Minha conta']);
    expect(isLinkAccessible(schema, 'x:Domain', 'enterprise', canGet, hasPerm)).toBe(false);
    expect(isLinkAccessible(schema, 'x:Account/User', 'enterprise', canGet, hasPerm)).toBe(false);
    expect(isLinkAccessible(schema, 'x:AppPassword', 'enterprise', canGet, hasPerm)).toBe(true);
  });

  it('admin continua vendo a área de administração', () => {
    const { canGet, hasPerm } = permissoes([
      'sysDomainGet',
      'sysAccountGet',
      'appPasswordGet',
      'liveMetrics',
      'sysTraceGet',
      'liveTracing',
    ]);
    const nomes = visibleLayouts(schema, 'enterprise', canGet, hasPerm).map((l) => l.name);
    expect(nomes).toEqual(['Administração', 'Minha conta']);
  });
});
