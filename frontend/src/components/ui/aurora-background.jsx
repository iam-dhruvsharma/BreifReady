export function AuroraBackground({ className = "", children = null, showRadialGradient = true, ...props }) {
  return (
    <div
      className={`aurora-background ${showRadialGradient ? "aurora-background--radial" : ""} ${className}`.trim()}
      aria-hidden="true"
      {...props}
    >
      <div className="aurora-background__glow" />
      {children}
    </div>
  );
}
