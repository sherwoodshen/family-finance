import React from 'react';

interface GlassCardProps {
  children: React.ReactNode;
  className?: string;
  title?: string;
  action?: React.ReactNode;
}

export const GlassCard: React.FC<GlassCardProps> = ({ children, className = '', title, action }) => {
  return (
    <div className={`relative backdrop-filter backdrop-blur-xl bg-white/40 border border-white/40 shadow-xl rounded-2xl p-6 overflow-hidden transition-all duration-300 hover:shadow-2xl hover:bg-white/50 ${className}`}>
      {(title || action) && (
        <div className="flex justify-between items-center mb-4 border-b border-white/20 pb-2">
          {title && <h3 className="text-xl font-bold text-gray-800 tracking-wide">{title}</h3>}
          {action && <div>{action}</div>}
        </div>
      )}
      <div className="relative z-10">
        {children}
      </div>
    </div>
  );
};