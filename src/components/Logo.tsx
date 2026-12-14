import React from 'react';

export const SalaVirtualLogo: React.FC<{ className?: string; showWordmark?: boolean }> = ({
  className = '',
  showWordmark = true,
}) => (
  <span className={`inline-flex items-center gap-2.5 shrink-0 ${className}`}>
    <svg
      width="32"
      height="32"
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect width="36" height="36" rx="8" fill="#102D50" />
      <path
        d="M9 12.5C9 11.3954 9.89543 10.5 11 10.5H17.5V25.5H11C9.89543 25.5 9 24.6046 9 23.5V12.5Z"
        fill="#1769AA"
      />
      <path
        d="M27 12.5C27 11.3954 26.1046 10.5 25 10.5H18.5V25.5H25C26.1046 25.5 27 24.6046 27 23.5V12.5Z"
        fill="#45B9E8"
      />
      <path d="M18 10.5V25.5" stroke="#FFFFFF" strokeWidth="1.75" strokeLinecap="round" />
      <circle cx="25.5" cy="10.5" r="2.5" fill="#FFFFFF" />
    </svg>
    {showWordmark && (
      <span className="font-display text-lg font-bold tracking-tight text-[#102D50] dark:text-white whitespace-nowrap shrink-0">
        SALA VIRTUAL
      </span>
    )}
  </span>
);
