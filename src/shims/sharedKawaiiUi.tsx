import React from 'react';

export const DynamicAtmosphericBackground: React.FC<Record<string, unknown>> = () => {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 bg-gradient-to-br from-[#0F0D24] via-[#1E1B4B] to-[#020617] opacity-90"
    />
  );
};

export const WidgetPanel: React.FC<{
  title?: string;
  children?: React.ReactNode;
  className?: string;
}> = ({ title, children, className = '' }) => {
  return (
    <section
      className={`rounded-2xl border border-[#8B5CF6]/40 bg-[#1E1B4B]/80 p-4 text-slate-100 shadow-lg ${className}`}
    >
      {title && <h3 className="mb-2 text-sm font-semibold text-[#C4B5FD]">{title}</h3>}
      {children}
    </section>
  );
};
