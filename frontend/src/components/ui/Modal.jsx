import { useEffect, useId } from 'react';
import { CrossIcon } from '../Icons';

const SIZE_CLASSES = {
  sm: 'max-w-md',
  md: 'max-w-xl',
  lg: 'max-w-2xl',
};

export default function Modal({
  isOpen,
  onClose,
  title,
  children,
  footer,
  size = 'md',
  closeOnBackdrop = true,
}) {
  const titleId = useId();

  useEffect(() => {
    if (!isOpen) return undefined;

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        onClose?.();
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60"
      onClick={closeOnBackdrop ? onClose : undefined}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        onClick={(event) => event.stopPropagation()}
        className={`w-full ${
          SIZE_CLASSES[size] || SIZE_CLASSES.md
        } bg-white border-2 border-black rounded-2xl shadow-brutal-lg overflow-hidden`}
      >
        <div className="flex items-center justify-between gap-4 px-6 py-4 bg-yellow border-b-2 border-black">
          {title ? (
            <h2 id={titleId} className="font-heading font-extrabold text-xl text-black">
              {title}
            </h2>
          ) : (
            <span />
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="w-9 h-9 bg-white border-2 border-black rounded-lg flex items-center justify-center hover:bg-surface active:translate-x-[2px] active:translate-y-[2px] transition-transform cursor-pointer"
          >
            <CrossIcon className="w-4 h-4 text-black" />
          </button>
        </div>

        <div className="p-6 max-h-[75vh] overflow-y-auto">{children}</div>

        {footer && (
          <div className="px-6 py-4 bg-surface border-t-2 border-black flex flex-wrap items-center justify-end gap-3">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
