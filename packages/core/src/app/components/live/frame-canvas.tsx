import { useEffect, useRef } from 'react';
import { cn } from '@/lib/utils';
import type { FrameBus } from './frame-bus';

export function FrameCanvas({
  bus,
  label,
  className,
}: {
  bus: FrameBus;
  label: string;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(
    () =>
      bus.subscribe((frame) => {
        const canvas = ref.current;
        if (!canvas || !frame) return;
        const width = 'naturalWidth' in frame ? frame.naturalWidth : frame.width;
        const height = 'naturalHeight' in frame ? frame.naturalHeight : frame.height;
        if (canvas.width !== width || canvas.height !== height) {
          canvas.width = width;
          canvas.height = height;
        }
        canvas.getContext('2d')?.drawImage(frame, 0, 0);
      }),
    [bus],
  );
  return (
    <canvas
      ref={ref}
      role="img"
      aria-label={label}
      className={cn('pointer-events-none absolute inset-0 size-full object-contain', className)}
    />
  );
}
