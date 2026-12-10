export default function Loader({
  label = 'Loading...',
  size = 'md',
  inline = false,
  className = '',
}) {
  const spinnerSize =
    size === 'sm' ? 'w-5 h-5 border-2' : size === 'lg' ? 'w-10 h-10 border-[3px]' : 'w-7 h-7 border-2';

  if (inline) {
    return (
      <span
        className={`inline-flex items-center gap-2 font-heading font-bold text-sm ${className}`}
        role="status"
        aria-live="polite"
      >
        <span
          className={`${spinnerSize} border-black border-t-yellow rounded-full animate-brutal-spin shrink-0`}
          aria-hidden="true"
        />
        <span>{label}</span>
      </span>
    );
  }

  return (
    <div
      className={`flex flex-col items-center justify-center gap-4 p-8 bg-white border-2 border-black rounded-2xl shadow-brutal text-center ${className}`}
      role="status"
      aria-live="polite"
    >
      <div className="w-14 h-14 bg-yellow border-2 border-black rounded-xl flex items-center justify-center">
        <span
          className={`${spinnerSize} border-black border-t-transparent rounded-full animate-brutal-spin`}
          aria-hidden="true"
        />
      </div>
      {label && (
        <p className="font-heading font-extrabold text-base text-black">
          {label}
        </p>
      )}
    </div>
  );
}
