'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { motion } from 'motion/react';
import { cn } from '@/lib/utils';

interface MagneticPillButtonProps {
  href: string;
  children: React.ReactNode;
  className?: string;
  labelClassName?: string;
  variant?: 'ink' | 'light';
  onHoverChange?: (hovered: boolean) => void;
}

export default function MagneticPillButton({
  href,
  children,
  className,
  labelClassName,
  variant = 'ink',
  onHoverChange,
}: MagneticPillButtonProps) {
  const [isHovered, setIsHovered] = useState(false);

  const handleEnter = () => {
    setIsHovered(true);
    onHoverChange?.(true);
  };

  const handleLeave = () => {
    setIsHovered(false);
    onHoverChange?.(false);
  };

  const isLight = variant === 'light';

  return (
    <motion.div
      whileHover={{ scale: 1.02 }}
      whileTap={{ scale: 0.985 }}
      transition={{ type: 'spring', stiffness: 420, damping: 28 }}
      className="inline-block"
    >
      <Link
        href={href}
        onMouseEnter={handleEnter}
        onMouseLeave={handleLeave}
        onFocus={handleEnter}
        onBlur={handleLeave}
        className={cn(
          'group rounded-full pl-5 pr-1.5 py-1.5 inline-flex items-center gap-3 text-xs sm:text-sm font-medium transition-all duration-300 cursor-pointer ring-1',
          isLight
            ? 'bg-white text-neutral-950 hover:bg-[#E7F874] ring-white/25 hover:ring-[#E7F874]/70 shadow-[0_8px_24px_rgba(0,0,0,0.22)] hover:shadow-[0_12px_32px_rgba(231,248,116,0.25)]'
            : 'bg-neutral-950 dark:bg-white text-white dark:text-neutral-950 ring-black/10 dark:ring-white/15 hover:ring-[var(--brand-emerald)]/45 shadow-sm hover:shadow-[0_10px_28px_rgba(16,185,129,0.18)]',
          className
        )}
      >
        <span className={cn(labelClassName)}>{children}</span>

        <span
          className={cn(
            'h-8 w-8 rounded-full overflow-hidden relative flex items-center justify-center shrink-0 transition-colors duration-200',
            isLight
              ? 'bg-neutral-950 text-white'
              : 'bg-white dark:bg-neutral-950 text-neutral-950 dark:text-white'
          )}
        >
          {/* Arrow 1: translates out to the right on hover */}
          <motion.span
            animate={
              isHovered
                ? { x: 20, opacity: 0 }
                : { x: 0, opacity: 1 }
            }
            transition={{ type: 'spring', stiffness: 420, damping: 28 }}
            className="absolute inset-0 flex items-center justify-center"
          >
            <ArrowRight size={14} className="stroke-[2.2]" />
          </motion.span>

          {/* Arrow 2: glides in from the left on hover */}
          <motion.span
            initial={{ x: -20, opacity: 0 }}
            animate={
              isHovered
                ? { x: 0, opacity: 1 }
                : { x: -20, opacity: 0 }
            }
            transition={{ type: 'spring', stiffness: 420, damping: 28 }}
            className="absolute inset-0 flex items-center justify-center"
          >
            <ArrowRight size={14} className="stroke-[2.2]" />
          </motion.span>
        </span>
      </Link>
    </motion.div>
  );
}
