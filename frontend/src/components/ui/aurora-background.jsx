"use client";
import { cn } from "@/lib/utils";
import React from "react";

export const AuroraBackground = ({
  className,
  children,
  showRadialGradient = true,
  ...props
}) => {
  return (
    <div
      className={cn(
        "aurora-background pointer-events-none fixed inset-0 overflow-hidden",
        showRadialGradient && "aurora-background--radial",
        className,
      )}
      aria-hidden="true"
      {...props}
    >
      <div className="aurora-background__glow" />
      {children}
    </div>
  );
};
