import { useId } from 'react';

export default function Input({
  label,
  id,
  error,
  hint,
  required = false,
  className = '',
  inputClassName = '',
  ...props
}) {
  const generatedId = useId();
  const inputId = id || generatedId;
  const hintId = hint ? `${inputId}-hint` : undefined;
  const errorId = error ? `${inputId}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined;

  return (
    <div className={`w-full ${className}`}>
      {label && (
        <label
          htmlFor={inputId}
          className="block font-heading font-extrabold text-sm text-black mb-1.5"
        >
          {label}
          {required && (
            <span className="ml-1 text-black" aria-hidden="true">
              *
            </span>
          )}
        </label>
      )}
      <input
        id={inputId}
        required={required}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={describedBy}
        className={`w-full px-4 py-2.5 bg-white text-black font-sans font-medium text-base border-2 border-black rounded-xl placeholder:text-neutral-500 transition-shadow focus:shadow-brutal disabled:bg-surface disabled:opacity-60 disabled:cursor-not-allowed ${
          error ? 'bg-[#fff5f5]' : ''
        } ${inputClassName}`}
        {...props}
      />
      {hint && !error && (
        <p id={hintId} className="mt-1.5 text-xs text-darkgray">
          {hint}
        </p>
      )}
      {error && (
        <p
          id={errorId}
          role="alert"
          className="mt-1.5 text-xs font-bold text-black bg-yellow border-2 border-black rounded-lg px-2.5 py-1 inline-block"
        >
          {error}
        </p>
      )}
    </div>
  );
}
