const BADGE_VARIANTS = {
  yellow: 'bg-yellow text-black border-2 border-black',
  sage: 'bg-sage text-black border-2 border-black',
  white: 'bg-white text-black border-2 border-black',
  charcoal: 'bg-charcoal text-white border-2 border-black',
  darkgray: 'bg-darkgray text-white border-2 border-black',
  muted: 'bg-surface text-black border-2 border-black',
};

export default function Badge({
  children,
  variant = 'yellow',
  className = '',
  ...props
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-heading font-bold uppercase tracking-wider ${
        BADGE_VARIANTS[variant] || BADGE_VARIANTS.yellow
      } ${className}`}
      {...props}
    >
      {children}
    </span>
  );
}
