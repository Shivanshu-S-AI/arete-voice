import React from 'react';
import { Badge } from '@/components/ui/badge';

type Tone = 'neutral' | 'ok' | 'warn' | 'error';

export function StatusBadge({ label, tone = 'neutral' }: { label: string; tone?: Tone }) {
  return <Badge variant={tone}>{label}</Badge>;
}
