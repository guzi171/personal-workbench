import type { CSSProperties } from 'react';
import { Check, Palette } from 'lucide-react';
import { THEME_PRESETS, type ThemeId } from '../../hooks/useTheme';

interface ThemeSectionProps {
  theme: ThemeId;
  onThemeChange: (id: ThemeId) => void;
}

export function ThemeSection({ theme, onThemeChange }: ThemeSectionProps) {
  return (
    <section className="drawer-section" aria-labelledby="theme-title">
      <div className="section-title">
        <Palette size={15} aria-hidden="true" />
        <h3 id="theme-title">外观</h3>
      </div>
      <div className="theme-grid">
        {THEME_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            className="theme-card"
            aria-pressed={theme === preset.id}
            onClick={() => onThemeChange(preset.id)}
          >
            <span
              className="theme-preview"
              aria-hidden="true"
              style={
                {
                  '--preview-bg': preset.swatch[0],
                  '--preview-side': preset.swatch[1],
                  '--preview-line': preset.swatch[2],
                  '--preview-accent': preset.swatch[2],
                } as CSSProperties
              }
            >
              <span className="theme-preview-side" />
              <span className="theme-preview-main">
                <span className="theme-preview-line" />
                <span className="theme-preview-line" />
                <span className="theme-preview-line" />
              </span>
            </span>
            <span className="theme-copy">
              <span className="theme-name">{preset.name}</span>
              <span className="theme-hint">{preset.hint}</span>
            </span>
            {theme === preset.id ? (
              <span className="theme-check" aria-hidden="true">
                <Check size={10} strokeWidth={3} />
              </span>
            ) : null}
          </button>
        ))}
      </div>
    </section>
  );
}
