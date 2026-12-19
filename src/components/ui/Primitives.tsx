import React from 'react';

export type ButtonVariant = 'primary' | 'fire' | 'secondary' | 'tertiary' | 'destructive' | 'icon';
export type ButtonSize = 'sm' | 'md';

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary:
    'bg-brand text-brand-contrast hover:bg-brand-hover active:bg-brand-active border border-transparent font-semibold',
  fire:
    'bg-fire text-fire-contrast hover:bg-fire-hover active:bg-fire-active border border-transparent font-semibold',
  secondary:
    'bg-surface-subtle text-ink border border-line hover:border-line-strong hover:bg-surface-hover font-medium',
  tertiary:
    'bg-transparent text-ink-secondary border border-transparent hover:bg-surface-hover hover:text-ink font-medium',
  destructive:
    'bg-fire-soft text-fire border border-fire-border hover:bg-fire hover:text-fire-contrast font-medium',
  icon:
    'bg-transparent text-ink-secondary border border-transparent hover:bg-surface-hover hover:text-ink',
};

const BUTTON_SIZES: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-xs gap-1.5 rounded-md',
  md: 'h-9 px-4 text-xs sm:text-sm gap-2 rounded-lg',
};

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

export function Button({
  variant = 'secondary',
  size = 'md',
  className = '',
  type = 'button',
  ...props
}: ButtonProps) {
  const sizeClass = variant === 'icon' ? (size === 'sm' ? 'h-8 w-8 rounded-md' : 'h-9 w-9 rounded-lg') : BUTTON_SIZES[size];
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center whitespace-nowrap shrink-0 transition-colors duration-150 disabled:opacity-50 disabled:pointer-events-none ${BUTTON_VARIANTS[variant]} ${sizeClass} ${className}`}
      {...props}
    />
  );
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-4">
      <div className="min-w-0 space-y-1">
        <h2 className="font-display text-xl font-semibold tracking-tight text-ink">
          {title}
        </h2>
        {description && (
          <p className="text-sm text-ink-secondary max-w-2xl leading-relaxed">
            {description}
          </p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
    </header>
  );
}

export function SurfacePanel({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`rounded-lg border border-line bg-surface ${className}`}>
      {children}
    </div>
  );
}

export function MetricCell({
  label,
  value,
  tone = 'default',
  onClick,
}: {
  label: string;
  value: string | number;
  tone?: 'default' | 'brand' | 'fire' | 'warning' | 'danger';
  onClick?: () => void;
}) {
  const toneClass =
    tone === 'brand'
      ? 'text-brand'
      : tone === 'fire'
        ? 'text-fire'
        : tone === 'warning'
          ? 'text-warning'
          : tone === 'danger'
            ? 'text-danger'
            : 'text-ink';

  const content = (
    <>
      <span className="text-xs font-medium text-ink-secondary">{label}</span>
      <span className={`mt-1 block font-display text-2xl font-semibold tabular-nums ${toneClass}`}>
        {value}
      </span>
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="w-full text-start px-4 py-3.5 transition-colors hover:bg-surface-hover"
      >
        {content}
      </button>
    );
  }
  return <div className="px-4 py-3.5">{content}</div>;
}

export function StatusText({
  label,
  tone = 'neutral',
}: {
  label: string;
  tone?: 'neutral' | 'success' | 'warning' | 'danger';
}) {
  const cls =
    tone === 'success'
      ? 'text-success'
      : tone === 'warning'
        ? 'text-warning'
        : tone === 'danger'
          ? 'text-danger'
          : 'text-ink-secondary';
  return <span className={`text-xs font-medium whitespace-nowrap ${cls}`}>{label}</span>;
}

export function FieldLabel({
  htmlFor,
  children,
  required,
}: {
  htmlFor?: string;
  children: React.ReactNode;
  required?: boolean;
}) {
  return (
    <label htmlFor={htmlFor} className="block text-xs font-medium text-ink-secondary mb-1.5">
      {children}
      {required && <span className="ms-0.5 text-danger" aria-hidden="true">*</span>}
    </label>
  );
}
