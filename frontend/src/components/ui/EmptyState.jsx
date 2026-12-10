import { FolderIcon } from '../Icons';
import Button from './Button';

export default function EmptyState({
  icon,
  title,
  description,
  actionLabel,
  onAction,
  actionTo,
  className = '',
}) {
  const IconContent = icon || <FolderIcon className="w-7 h-7 text-black" />;

  return (
    <div
      className={`flex flex-col items-center justify-center text-center p-8 sm:p-10 bg-white border-2 border-dashed border-black rounded-2xl ${className}`}
    >
      <div className="w-14 h-14 bg-sage border-2 border-black rounded-xl flex items-center justify-center mb-4">
        {IconContent}
      </div>
      <h3 className="font-heading font-extrabold text-xl text-black mb-2">
        {title}
      </h3>
      {description && (
        <p className="text-sm sm:text-base text-darkgray max-w-md mb-6">
          {description}
        </p>
      )}
      {actionLabel && (actionTo || onAction) && (
        <Button
          variant="primary"
          size="md"
          to={actionTo}
          onClick={onAction}
        >
          {actionLabel}
        </Button>
      )}
    </div>
  );
}
