import { Link } from 'react-router-dom';
import { BoltIcon } from './Icons';

export default function Logo({ to = '/', darkText = true, className = '' }) {
  const content = (
    <span className={`inline-flex items-center gap-3 ${className}`}>
      <span className="w-10 h-10 bg-black border-2 border-black rounded-lg flex items-center justify-center shrink-0">
        <BoltIcon className="w-5 h-5 text-yellow" />
      </span>
      <span
        className={`font-heading font-extrabold text-2xl tracking-tight ${
          darkText ? 'text-black' : 'text-white'
        }`}
      >
        BriefReady
      </span>
    </span>
  );

  if (!to) {
    return content;
  }

  return (
    <Link
      to={to}
      className="inline-flex items-center rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
    >
      {content}
    </Link>
  );
}
