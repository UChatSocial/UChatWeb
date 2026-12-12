import React, { useEffect, useState } from 'react';
import { getAvatarColorClass, getInitials, normalizeAvatarSrc } from '../lib/utils';
import { UChatLogo } from './UChatLogo';

interface AvatarProps {
  src?: string | null;
  name: string;
  seed?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  online?: boolean;
  isServiceAccount?: boolean;
  className?: string;
}

const SIZE_MAP: Record<NonNullable<AvatarProps['size']>, string> = {
  xs: 'h-7 w-7 text-[11px]',
  sm: 'h-9 w-9 text-xs',
  md: 'h-11 w-11 text-sm',
  lg: 'h-14 w-14 text-base',
  xl: 'h-20 w-20 text-xl',
};

export const Avatar: React.FC<AvatarProps> = ({
  src,
  name,
  seed,
  size = 'md',
  online,
  isServiceAccount = false,
  className = '',
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [src]);

  const validSrc = !isServiceAccount && !imgFailed ? normalizeAvatarSrc(src) : null;
  const colorClass = getAvatarColorClass(seed || name || 'uchat');

  return (
    <div className={`relative shrink-0 ${className}`}>
      {isServiceAccount ? (
        <div
          aria-label={name}
          className={`${SIZE_MAP[size]} overflow-hidden rounded-full bg-[#0B2416] ring-1 ring-black/10 select-none dark:ring-white/15`}
        >
          <UChatLogo className="h-full w-full" />
        </div>
      ) : validSrc ? (
        <img
          src={validSrc}
          alt={name}
          data-profile-picture="true"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className={`allow-profile-media ${SIZE_MAP[size]} rounded-full object-cover ring-1 ring-black/8 dark:ring-white/10`}
        />
      ) : (
        <div
          aria-label={name}
          className={`${SIZE_MAP[size]} ${colorClass} flex items-center justify-center rounded-full font-semibold tracking-tight ring-1 ring-black/6 select-none dark:ring-white/10`}
        >
          {getInitials(name)}
        </div>
      )}
      {online && !isServiceAccount && (
        <span
          aria-label="Online"
          className="absolute right-0 bottom-0 h-2.5 w-2.5 rounded-full bg-[#25D366] ring-2 ring-white dark:ring-[#0D1612]"
        />
      )}
    </div>
  );
};
