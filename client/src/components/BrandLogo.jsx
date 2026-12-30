import React from 'react';

export function BrandMark({ className = 'h-8 w-8' }) {
  return (
    <svg
      width="32"
      height="32"
      viewBox="0 0 32 32"
      className={className}
      aria-hidden="true"
    >
      <rect width="32" height="32" rx="7" fill="var(--button)" />
      <path d="M9 7h10l5 5v13H9z" fill="var(--button-text)" />
      <path d="M19 7v5h5" fill="none" stroke="var(--button)" strokeWidth="1.5" />
      <rect x="12" y="15" width="9" height="3" fill="#FFD43B" />
      <rect x="12" y="20" width="6" height="2" fill="var(--button)" />
    </svg>
  );
}

export default function BrandLogo({ size = 'md' }) {
  const titleSize = size === 'lg' ? 'text-2xl' : 'text-lg';

  return (
    <div className="inline-flex items-center gap-2.5">
      <BrandMark className="h-8 w-8 shrink-0" />
      <span className={`font-doc font-semibold leading-none text-primary ${titleSize}`}>
        BriefAI
      </span>
    </div>
  );
}
