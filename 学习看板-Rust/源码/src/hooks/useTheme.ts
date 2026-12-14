import { useEffect, useState } from 'react';

export type ThemeMode = 'light' | 'dark';
export type ThemeId = 'mist' | 'ink' | 'sand' | 'forest' | 'violet';

export interface ThemePreset {
  id: ThemeId;
  name: string;
  hint: string;
  mode: ThemeMode;
  swatch: [string, string, string];
}

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: 'mist',
    name: '雾蓝',
    hint: '冷静、克制，默认',
    mode: 'light',
    swatch: ['#f6f7f9', '#ffffff', '#2f6bff'],
  },
  {
    id: 'ink',
    name: '墨黑',
    hint: '夜里长时间使用',
    mode: 'dark',
    swatch: ['#0e1116', '#151920', '#6f9dff'],
  },
  {
    id: 'sand',
    name: '暖沙',
    hint: '偏暖的纸感',
    mode: 'light',
    swatch: ['#f7f3ec', '#fffdf9', '#b45309'],
  },
  {
    id: 'forest',
    name: '松林',
    hint: '低饱和绿色',
    mode: 'light',
    swatch: ['#f2f6f2', '#fcfffc', '#157f4a'],
  },
  {
    id: 'violet',
    name: '暮紫',
    hint: '深色 + 紫色强调',
    mode: 'dark',
    swatch: ['#0f0e14', '#17151f', '#a78bfa'],
  },
];

const STORAGE_KEY = 'study-board:theme';

function isThemeId(value: string | null): value is ThemeId {
  return THEME_PRESETS.some((preset) => preset.id === value);
}

function readTheme(): ThemeId {
  const forced = new URLSearchParams(window.location.search).get('theme');
  if (isThemeId(forced)) return forced;
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (isThemeId(stored)) return stored;
  } catch {
    // localStorage may be unavailable in some webview contexts.
  }
  return 'mist';
}

export function applyTheme(id: ThemeId) {
  const preset = THEME_PRESETS.find((item) => item.id === id) ?? THEME_PRESETS[0];
  const root = document.documentElement;
  root.dataset.theme = preset.mode;
  root.dataset.palette = preset.id;
  root.style.colorScheme = preset.mode;
}

export function useTheme() {
  const [theme, setThemeState] = useState<ThemeId>(readTheme);

  useEffect(() => {
    applyTheme(theme);
    try {
      window.localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // Persisting the preference is best-effort.
    }
  }, [theme]);

  const preset =
    THEME_PRESETS.find((item) => item.id === theme) ?? THEME_PRESETS[0];

  return {
    theme,
    preset,
    setTheme: (id: ThemeId) => setThemeState(id),
  };
}
