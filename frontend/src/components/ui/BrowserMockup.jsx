export default function BrowserMockup({
  label = 'Example',
  title = 'briefready.app/projects/sample',
  children,
  className = '',
}) {
  return (
    <div
      className={`bg-white border-2 border-black rounded-[1rem] shadow-brutal-xl overflow-hidden ${className}`}
    >
      <div className="flex items-center justify-between gap-3 px-4 py-3 bg-black text-white border-b-2 border-black">
        <div className="flex items-center gap-2 shrink-0" aria-hidden="true">
          <span className="w-3 h-3 rounded-full bg-mac-red inline-block" />
          <span className="w-3 h-3 rounded-full bg-mac-yellow inline-block" />
          <span className="w-3 h-3 rounded-full bg-mac-green inline-block" />
        </div>
        <div className="text-xs font-sans font-medium text-sage truncate">
          {title}
        </div>
        {label ? (
          <span className="px-2.5 py-0.5 text-[11px] font-heading font-extrabold uppercase tracking-wider bg-yellow text-black rounded-full border border-black shrink-0">
            {label}
          </span>
        ) : (
          <span className="w-8" />
        )}
      </div>
      <div className="p-5 sm:p-6 bg-white">{children}</div>
    </div>
  );
}
