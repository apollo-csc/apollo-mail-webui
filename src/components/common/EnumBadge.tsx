import { Badge } from '@/components/ui/badge';
import type { EnumVariant } from '@/types/schema';

export function EnumBadge({ variant }: { variant: EnumVariant }) {
  // Schema colors are arbitrary. Keep the label on the theme's contrasting surface.
  return (
    <Badge variant="secondary" className="gap-1">
      {variant.color && (
        <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: variant.color }} />
      )}
      {variant.label}
    </Badge>
  );
}
