import React from 'react';

const OUTER_ANGLES = [0, 45, 90, 135, 180, 225, 270, 315] as const;
const INNER_ANGLES = [22.5, 67.5, 112.5, 157.5, 202.5, 247.5, 292.5, 337.5] as const;

/**
 * Official Firework AI radial burst emblem.
 * - 8 outer tapered Fire Red (#FF3B30) rays tipped with orbs (every 45°).
 * - 8 inner tapered rounded rays (every 45° offset by 22.5°) rendered in
 *   `currentColor` so the emblem adapts crisply to Midnight Navy and Light Surface.
 */
export function FireworkLogo({ className = 'w-7 h-7' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* 8 Inner Tapered Rays */}
      {INNER_ANGLES.map((angle) => (
        <path
          key={`in-${angle}`}
          d="M49.1 37.5 L47.7 23.2 A2.3 2.3 0 0 1 52.3 23.2 L50.9 37.5 Z"
          fill="currentColor"
          transform={`rotate(${angle} 50 50)`}
        />
      ))}

      {/* 8 Outer Fire Red Tapered Rays + Orbs */}
      {OUTER_ANGLES.map((angle) => (
        <g key={`out-${angle}`} transform={`rotate(${angle} 50 50)`}>
          <path
            d="M49.15 37.4 L47.35 16.5 L52.65 16.5 L50.85 37.4 Z"
            fill="#FF3B30"
          />
          <circle cx="50" cy="12.5" r="6.3" fill="#FF3B30" />
        </g>
      ))}
    </svg>
  );
}

export function LensSymbol({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="8.5" stroke="currentColor" strokeWidth="1.75" />
      <circle cx="12" cy="12" r="3.5" stroke="currentColor" strokeWidth="1.75" />
      <path
        d="M12 3.5V7.5M12 16.5V20.5M3.5 12H7.5M16.5 12H20.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function GoogleSignInButton({
  onClick,
  disabled,
  label = 'Sign in with Google',
  className = '',
}: {
  onClick: () => void;
  disabled?: boolean;
  label?: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`gsi-material-button whitespace-nowrap shrink-0 disabled:opacity-50 ${className}`}
    >
      <div className="gsi-material-button-content-wrapper">
        <div className="gsi-material-button-icon">
          <svg
            version="1.1"
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 48 48"
            style={{ display: 'block' }}
          >
            <path
              fill="#EA4335"
              d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
            />
            <path
              fill="#4285F4"
              d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
            />
            <path
              fill="#FBBC05"
              d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
            />
            <path
              fill="#34A853"
              d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
            />
            <path fill="none" d="M0 0h48v48H0z" />
          </svg>
        </div>
        <span className="gsi-material-button-contents">{label}</span>
      </div>
    </button>
  );
}
