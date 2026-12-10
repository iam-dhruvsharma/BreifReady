import { Link } from 'react-router-dom';

const VARIANT_CLASSES = {
  primary: 'bg-black text-white hover:bg-darkgray',
  secondary: 'bg-white text-black hover:bg-surface',
  yellow: 'bg-yellow text-black hover:bg-[#ffd85a]',
  sage: 'bg-sage text-black hover:bg-[#a6b8b3]',
  charcoal: 'bg-charcoal text-white hover:bg-darkgray',
  danger: 'bg-white text-black hover:bg-[#fee2e2]',
};

const SIZE_CLASSES = {
  sm: 'btn-brutal px-3.5 py-2 text-sm',
  md: 'btn-brutal px-5 py-2.5 text-base',
  lg: 'btn-brutal-lg text-base sm:text-lg',
};

export default function Button({
  children,
  variant = 'primary',
  size = 'md',
  to,
  href,
  type = 'button',
  disabled = false,
  loading = false,
  className = '',
  ...props
}) {
  const isDisabled = disabled || loading;
  const baseClasses = [
    'inline-flex items-center justify-center gap-2 font-heading font-bold tracking-tight select-none cursor-pointer',
    'disabled:opacity-50 disabled:cursor-not-allowed',
    VARIANT_CLASSES[variant] || VARIANT_CLASSES.primary,
    SIZE_CLASSES[size] || SIZE_CLASSES.md,
    className,
  ]
    .filter(Boolean)
    .join(' ');

  const content = (
    <>
      {loading && (
        <span
          className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-brutal-spin shrink-0"
          aria-hidden="true"
        />
      )}
      {children}
    </>
  );

  if (to && !isDisabled) {
    return (
      <Link to={to} className={baseClasses} {...props}>
        {content}
      </Link>
    );
  }

  if (href && !isDisabled) {
    return (
      <a href={href} className={baseClasses} {...props}>
        {content}
      </a>
    );
  }

  return (
    <button
      type={type}
      disabled={isDisabled}
      className={baseClasses}
      {...props}
    >
      {content}
    </button>
  );
}
