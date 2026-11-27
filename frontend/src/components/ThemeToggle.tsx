'use client';

import React, { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';

export default function ThemeToggle() {
  const [isDark, setIsDark] = useState(false);

  useEffect(() => {
    const saved = localStorage.getItem('zapflow-theme');
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    const shouldBeDark = saved ? saved === 'dark' : prefersDark;

    setIsDark(shouldBeDark);
    document.documentElement.classList.toggle('dark', shouldBeDark);
  }, []);

  const toggleTheme = () => {
    const next = !isDark;
    setIsDark(next);
    document.documentElement.classList.toggle('dark', next);
    localStorage.setItem('zapflow-theme', next ? 'dark' : 'light');
  };

  return (
    <button
      type="button"
      onClick={toggleTheme}
      title={isDark ? 'Mudar para Modo Claro' : 'Mudar para Modo Escuro'}
      className="flex w-full items-center justify-between rounded-xl border border-slate-800 bg-slate-900/90 px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-emerald-500/40 hover:bg-slate-800"
    >
      <span className="flex items-center gap-2">
        {isDark ? (
          <Sun className="h-4 w-4 text-amber-400" />
        ) : (
          <Moon className="h-4 w-4 text-emerald-400" />
        )}
        <span>{isDark ? 'Modo Claro' : 'Modo Escuro'}</span>
      </span>
      <span
        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
          isDark ? 'bg-emerald-500/20 text-emerald-400' : 'bg-slate-800 text-slate-400'
        }`}
      >
        {isDark ? 'ON' : 'OFF'}
      </span>
    </button>
  );
}