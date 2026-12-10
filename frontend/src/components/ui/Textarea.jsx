import { useId } from 'react';

export default function Textarea({
  label,
  id,
  error,
  hint,
  required = false,
  rows = 5,
  className = '',
  textareaClassName = '',
  ...props
}) {
  const generatedId = useId();
  const textareaId = id || generatedId;
  const hintId = hint ? `${textareaId}-hint` : undefined;
  const errorId = error ? `${textareaId}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined;

  return (
    <div className={`w-full ${className}`}>
      {label && (
        <label
          htmlFor={textareaId}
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
      <textarea
        id={textareaId}
        rows={rows}
        required={required}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={describedBy}
        className={`w-full px-4 py-3 bg-white text-black font-sans font-medium text-base border-2 border-black rounded-xl placeholder:text-neutral-500 transition-shadow focus:shadow-brutal disabled:bg-surface disabled:opacity-60 disabled:cursor-not-allowed resize-y ${
          error ? 'bg-[#fff5f5]' : ''
        } ${textareaClassName}`}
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
