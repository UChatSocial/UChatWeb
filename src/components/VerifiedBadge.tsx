import React from 'react';

interface VerifiedBadgeProps {
  className?: string;
  title?: string;
}

/**
 * Blue verified checkmark badge shown next to Admin, Affiliate, and Service Notification accounts.
 */
export const VerifiedBadge: React.FC<VerifiedBadgeProps> = ({
  className = 'h-4 w-4',
  title = 'Verified official account',
}) => {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      className={`inline-block shrink-0 ${className}`}
      aria-label={title}
      role="img"
    >
      <title>{title}</title>
      <path
        fill="#1D9BF0"
        d="M22.25 12c0-1.43-.88-2.67-2.19-3.34.46-1.39.2-2.9-.81-3.91s-2.52-1.27-3.91-.81c-.66-1.31-1.91-2.19-3.34-2.19s-2.67.88-3.33 2.19c-1.4-.46-2.91-.2-3.92.81s-1.26 2.52-.8 3.91c-1.31.67-2.2 1.91-2.2 3.34s.89 2.67 2.2 3.34c-.46 1.39-.21 2.9.8 3.91s2.52 1.26 3.91.81c.67 1.31 1.91 2.19 3.34 2.19s2.68-.88 3.34-2.19c1.39.45 2.9.2 3.91-.81s1.27-2.52.81-3.91c1.31-.67 2.19-1.91 2.19-3.34z"
      />
      <path
        fill="#FFFFFF"
        d="M10.54 16.2a.98.98 0 0 1-.7-.29l-3.13-3.13a1 1 0 1 1 1.41-1.41l2.4 2.4 5.36-5.56a1 1 0 1 1 1.44 1.39l-6.06 6.29a.98.98 0 0 1-.72.31z"
      />
    </svg>
  );
};
