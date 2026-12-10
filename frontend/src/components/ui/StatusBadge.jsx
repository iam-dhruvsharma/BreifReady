import { CheckIcon, ExclamationIcon, QuestionIcon } from '../Icons';

const STATUS_CONFIG = {
  confirmed: {
    label: 'Confirmed',
    classes: 'bg-sage text-black border-2 border-solid border-black',
    Icon: CheckIcon,
  },
  unclear: {
    label: 'Unclear',
    classes: 'bg-yellow text-black border-2 border-solid border-black',
    Icon: QuestionIcon,
  },
  missing: {
    label: 'Missing',
    classes: 'bg-white text-black border-2 border-dashed border-black',
    Icon: ExclamationIcon,
  },
};

export default function StatusBadge({ status = 'unclear', className = '' }) {
  const normalized = String(status).toLowerCase();
  const config = STATUS_CONFIG[normalized] || STATUS_CONFIG.unclear;
  const { label, classes, Icon } = config;

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-heading font-extrabold tracking-tight whitespace-nowrap ${classes} ${className}`}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" />
      <span>{label}</span>
    </span>
  );
}
