'use client';

import React, { useEffect, useRef } from 'react';
import { animate, motion, useMotionValue } from 'motion/react';
import { cn } from '@/lib/utils';
import { useReplayInView } from './useReplayInView';

interface MaskedEditorialTextProps {
  children: React.ReactNode;
  className?: string;
  delay?: number;
}

const maskVariants = {
  hidden: {
    opacity: 0,
    y: 8,
    clipPath: 'polygon(0 0, 0 0, 0 100%, 0 100%)',
  },
  visible: {
    opacity: 1,
    y: 0,
    clipPath: 'polygon(0 0, 100% 0, 100% 100%, 0 100%)',
  },
};

export default function MaskedEditorialText({
  children,
  className,
  delay = 0.08,
}: MaskedEditorialTextProps) {
  const ref = useRef<HTMLDivElement>(null);
  const { isActive, playCount } = useReplayInView(ref, { enterThreshold: 0.2 });
  const maskPos = useMotionValue('100% 0%');

  useEffect(() => {
    if (!isActive) {
      maskPos.stop();
      maskPos.set('100% 0%');
      return;
    }

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) {
      maskPos.set('0% 0%');
      return;
    }

    maskPos.set('100% 0%');
    const controls = animate(maskPos, '0% 0%', {
      duration: 0.85,
      delay,
      ease: [0.22, 1, 0.36, 1],
    });

    return () => controls.stop();
  }, [isActive, playCount, delay, maskPos]);

  return (
    // The observer watches this wrapper: the hidden text is clipped to zero area, which would never
    // count as in view.
    <div ref={ref} className={cn(className)}>
      <motion.div
        initial="hidden"
        animate={isActive ? 'visible' : 'hidden'}
        variants={maskVariants}
        transition={{
          duration: isActive ? 0.85 : 0.15,
          delay: isActive ? delay : 0,
          ease: [0.22, 1, 0.36, 1],
        }}
        style={{
          maskImage: 'linear-gradient(105deg, black 45%, transparent 55%)',
          WebkitMaskImage: 'linear-gradient(105deg, black 45%, transparent 55%)',
          maskSize: '220% 100%',
          WebkitMaskSize: '220% 100%',
          maskPosition: maskPos,
          WebkitMaskPosition: maskPos,
        }}
      >
        {children}
      </motion.div>
    </div>
  );
}
