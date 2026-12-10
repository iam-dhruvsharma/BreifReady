const VARIANT_CLASSES = {
  default: 'bg-white text-black',
  yellow: 'bg-yellow text-black',
  sage: 'bg-sage text-black',
  charcoal: 'bg-charcoal text-white',
  darkgray: 'bg-darkgray text-white',
  muted: 'bg-surface text-black',
};

const SHADOW_CLASSES = {
  none: '',
  sm: 'shadow-brutal',
  lg: 'shadow-brutal-lg',
  xl: 'shadow-brutal-xl',
};

const BORDER_CLASSES = {
  solid: 'border-2 border-black',
  dashed: 'border-2 border-dashed border-black',
  'dashed-muted': 'border-2 border-dashed border-neutral-400',
};

const ROUNDED_CLASSES = {
  lg: 'rounded-lg',
  xl: 'rounded-xl',
  '2xl': 'rounded-2xl',
  '3xl': 'rounded-3xl',
  asymmetric: 'rounded-tr-3xl rounded-bl-3xl rounded-tl-[2px] rounded-br-[2px]',
};

export default function Card({
  children,
  variant = 'default',
  shadow = 'sm',
  borderStyle = 'solid',
  rounded = 'xl',
  padding = 'p-6',
  className = '',
  as: Component = 'div',
  ...props
}) {
  const classes = [
    VARIANT_CLASSES[variant] || VARIANT_CLASSES.default,
    SHADOW_CLASSES[shadow] ?? SHADOW_CLASSES.sm,
    BORDER_CLASSES[borderStyle] || BORDER_CLASSES.solid,
    ROUNDED_CLASSES[rounded] || ROUNDED_CLASSES.xl,
    padding,
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <Component className={classes} {...props}>
      {children}
    </Component>
  );
}
