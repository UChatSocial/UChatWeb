import React, { useId } from 'react';

interface UChatLogoProps {
  className?: string;
}

export const UChatLogo: React.FC<UChatLogoProps> = ({ className = 'h-10 w-10' }) => {
  const uniqueId = useId().replace(/:/g, '');
  const gradId = `uchat-grad-${uniqueId}`;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 108 108"
      width="108"
      height="108"
      className={className}
      aria-label="UChat logo"
      role="img"
    >
      <defs>
        <linearGradient id={gradId} gradientUnits="userSpaceOnUse" x1="27" y1="81" x2="81" y2="27">
          <stop offset="0%" stopColor="#0D7E73" />
          <stop offset="48%" stopColor="#17B274" />
          <stop offset="100%" stopColor="#2DF07D" />
        </linearGradient>
      </defs>
      <rect width="108" height="108" rx="24" fill="#0B2416" />
      <path
        fillRule="evenodd"
        fill={`url(#${gradId})`}
        d="M 30.54,32.93 A 3.26,3.26 0 0,1 33.8,29.67 L 43.6,29.67 A 3.26,3.26 0 0,1 46.86,32.93 L 46.86,54.41 A 7.14,7.14 0 0,0 61.14,54.41 L 61.14,32.93 A 3.26,3.26 0 0,1 64.4,29.67 L 74.2,29.67 A 3.26,3.26 0 0,1 77.46,32.93 L 77.46,53.13 A 23.46,23.46 0 0,1 72.98,66.92 L 75.83,79.09 L 63.54,74.56 A 23.46,23.46 0 0,1 30.54,53.13 Z M 44.11,32.33 L 34.01,32.33 A 0.82,0.82 0 0,0 33.19,33.15 L 33.19,53.13 A 20.81,20.81 0 0,0 74.81,53.13 L 74.81,33.15 A 0.82,0.82 0 0,0 73.99,32.33 L 63.89,32.33 L 63.89,35.18 L 71.44,35.18 L 71.44,53.13 A 17.44,17.44 0 0,1 36.56,53.13 L 36.56,35.18 L 44.11,35.18 Z"
      />
    </svg>
  );
};
