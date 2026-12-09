import React from 'react';

interface GlobalCourierLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showText?: boolean;
  className?: string;
}

export default function GlobalCourierLogo({
  size = 'md',
  showText = true,
  className = '',
}: GlobalCourierLogoProps) {
  const iconDimensions =
    size === 'sm' ? 'w-7 h-7' : size === 'lg' ? 'w-10 h-10' : 'w-8 h-8';

  const textSize =
    size === 'sm' ? 'text-base' : size === 'lg' ? 'text-xl' : 'text-lg';

  return (
    <span className={`inline-flex items-center gap-2.5 shrink-0 ${className}`}>
      <svg
        viewBox="0 0 48 48"
        fill="none"
        aria-hidden="true"
        className={`${iconDimensions} shrink-0`}
      >
        <rect width="48" height="48" rx="10" fill="#0F3D3A" />
        <rect
          x="1.5"
          y="1.5"
          width="45"
          height="45"
          rx="8.5"
          stroke="#F5DABF"
          strokeOpacity="0.35"
          strokeWidth="1.5"
        />
        <circle cx="24" cy="24" r="14" stroke="#F5DABF" strokeWidth="2" />
        <ellipse
          cx="24"
          cy="24"
          rx="6.5"
          ry="14"
          stroke="#F5DABF"
          strokeOpacity="0.65"
          strokeWidth="1.5"
        />
        <path
          d="M10.5 24H37.5"
          stroke="#F5DABF"
          strokeOpacity="0.55"
          strokeWidth="1.5"
        />
        <path
          d="M13 28.5L26 16.5L36 14L27.5 24.5L32 29L22.5 27.5L13 28.5Z"
          fill="#6C151E"
          stroke="#F5DABF"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
      </svg>
      {showText && (
        <span
          className={`${textSize} font-bold tracking-tight text-[#F5DABF] whitespace-nowrap`}
        >
          Global Courier Ltd
        </span>
      )}
    </span>
  );
}
