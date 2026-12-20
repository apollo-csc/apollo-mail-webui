import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { EnumBadge } from './EnumBadge';

it.each(['red', '#fff', '#000000', 'rgb(0 255 0)', 'transparent', 'var(--primary)', 'invalid', '', undefined])(
  'keeps the label on theme colors for %s',
  (color) => {
    const host = document.createElement('div');
    host.innerHTML = renderToStaticMarkup(<EnumBadge variant={{ name: 'user', label: 'Individual', color }} />);
    const badge = host.firstElementChild!;
    expect(badge.textContent).toBe('Individual');
    expect(badge.classList.contains('text-foreground')).toBe(true);
    expect(badge.classList.contains('bg-muted')).toBe(true);
    expect(badge.hasAttribute('style')).toBe(false);
    const marker = badge.querySelector('[aria-hidden="true"]');
    expect(Boolean(marker)).toBe(Boolean(color));
    if (color) expect(marker?.getAttribute('style')).toContain(color);
  },
);
