'use client';

import React from 'react';
import { cn } from '@/lib/utils';

export interface HudSurfaceProps extends React.HTMLAttributes<HTMLElement> {
  as?: 'div' | 'section' | 'aside' | 'nav';
}

/**
 * Shared Map UI v2 floating container backed by `--hud-bg`, `--hud-border`,
 * `--hud-shadow`, `--hud-blur`, and `--radius-hud-container` (16px).
 */
export function HudSurface({
  as: Component = 'div',
  className,
  style,
  children,
  ...rest
}: HudSurfaceProps) {
  return (
    <Component
      className={cn(
        'border text-[var(--hud-text)] transition-colors duration-[var(--motion-fast)]',
        className
      )}
      style={{
        backgroundColor: 'var(--hud-bg)',
        borderColor: 'var(--hud-border)',
        boxShadow: 'var(--hud-shadow)',
        backdropFilter: 'blur(var(--hud-blur))',
        WebkitBackdropFilter: 'blur(var(--hud-blur))',
        borderRadius: 'var(--radius-hud-container)',
        ...style,
      }}
      {...rest}
    >
      {children}
    </Component>
  );
}
