import React from 'react';

interface BrandMarkProps {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export const BrandMark: React.FC<BrandMarkProps> = ({
  size = 'md',
  className = '',
}) => {
  const dims =
    size === 'lg'
      ? 'w-20 h-20 rounded-[22px]'
      : size === 'sm'
        ? 'w-9 h-9 rounded-[10px]'
        : 'w-12 h-12 rounded-[14px]';

  const svgSize = size === 'lg' ? 46 : size === 'sm' ? 22 : 28;

  return (
    <div
      className={`relative inline-flex items-center justify-center shrink-0 select-none ${dims} ${className}`}
      style={{
        background: 'linear-gradient(145deg, #0078D4 0%, #0067C0 55%, #004C87 100%)',
        boxShadow:
          'inset 0 1px 1px rgba(255,255,255,0.35), 0 6px 18px rgba(0,103,192,0.28), 0 2px 4px rgba(0,76,135,0.18)',
      }}
      aria-hidden="true"
    >
      <svg
        width={svgSize}
        height={svgSize}
        viewBox="0 0 36 36"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        {/* Back offset sheet (imposed layer) */}
        <rect
          x="10"
          y="4.5"
          width="19"
          height="23"
          rx="3"
          fill="rgba(255,255,255,0.24)"
          stroke="rgba(255,255,255,0.5)"
          strokeWidth="1.2"
        />
        {/* Front primary sheet with folded corner */}
        <path
          d="M7 11.5C7 9.84315 8.34315 8.5 10 8.5H20.5L26 14V28.5C26 30.1569 24.6569 31.5 23 31.5H10C8.34315 31.5 7 30.1569 7 28.5V11.5Z"
          fill="#FFFFFF"
        />
        {/* Folded corner triangle */}
        <path
          d="M20.5 8.5L26 14H22.2C21.2611 14 20.5 13.2389 20.5 12.3V8.5Z"
          fill="#B6DAFB"
        />
        {/* Imposition grid / print lines */}
        <rect x="10.5" y="17" width="5.2" height="6.2" rx="1" fill="#0067C0" opacity="0.9" />
        <rect x="17.3" y="17" width="5.2" height="6.2" rx="1" fill="#0078D4" opacity="0.55" />
        <rect x="10.5" y="25.5" width="12" height="2" rx="1" fill="#004C87" opacity="0.35" />
      </svg>
    </div>
  );
};
