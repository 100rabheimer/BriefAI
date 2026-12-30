import React, { useState, useRef, useEffect } from 'react';
import {
  PanelLeft,
  History,
  LogOut,
  Search,
  ChevronDown,
  Check,
} from 'lucide-react';
import BrandLogo from './BrandLogo.jsx';

export const THEMES = [
  { id: 'light', label: 'Light', swatch: '#FFFFFF', edge: '#DFE2E7' },
  { id: 'dark', label: 'Dark', swatch: '#17191E', edge: '#30343C' },
  { id: 'sepia', label: 'Sepia', swatch: '#FBF5E9', edge: '#5A4330' },
  { id: 'forest', label: 'Forest', swatch: '#1F5C43', edge: '#14261D' },
  { id: 'ocean', label: 'Ocean', swatch: '#1D4F91', edge: '#12233A' },
];

export default function Header({
  user,
  onLogout,
  historyCount,
  onOpenHistory,
  onOpenCommandPalette,
  onToggleSidebar,
  sidebarOpen,
  theme,
  onSelectTheme,
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [themeOpen, setThemeOpen] = useState(false);
  const menuRef = useRef(null);
  const themeRef = useRef(null);

  useEffect(() => {
    const handleOutside = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setMenuOpen(false);
      }
      if (themeRef.current && !themeRef.current.contains(e.target)) {
        setThemeOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const initials = (user?.name || user?.email || 'U')
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const currentTheme = THEMES.find((t) => t.id === theme) || THEMES[0];

  return (
    <header className="sticky top-0 z-30 h-[60px] shrink-0 border-b border-line bg-page">
      <div className="flex h-full items-center justify-between gap-2 px-3 sm:px-4">
        {/* Left: Sidebar toggle + Logo */}
        <div className="flex min-w-0 items-center gap-2">
          {onToggleSidebar && (
            <button
              type="button"
              onClick={onToggleSidebar}
              className="ui-btn-icon"
              title={sidebarOpen ? 'Hide sidebar' : 'Show sidebar'}
              aria-label={sidebarOpen ? 'Hide sidebar' : 'Show sidebar'}
              aria-pressed={sidebarOpen}
            >
              <PanelLeft className="h-4 w-4" />
            </button>
          )}
          <BrandLogo size="md" />
        </div>

        {/* Right: One Search, one History, theme picker, user menu */}
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={onOpenCommandPalette}
            className="ui-btn-secondary px-2.5 sm:px-3"
            title="Search (Ctrl K)"
            aria-label="Search commands"
          >
            <Search className="h-4 w-4 text-muted" />
            <span className="hidden md:inline">Search</span>
            <span className="hidden text-xs text-muted lg:inline">Ctrl K</span>
          </button>

          <button
            type="button"
            onClick={onOpenHistory}
            className="ui-btn-secondary px-2.5 sm:px-3"
            title="History"
            aria-label="History"
          >
            <History className="h-4 w-4 text-muted" />
            <span className="hidden md:inline">History</span>
            {historyCount > 0 && (
              <span className="hidden text-xs text-muted sm:inline">({historyCount})</span>
            )}
          </button>

          {/* Theme picker with color swatches and names */}
          <div ref={themeRef} className="relative">
            <button
              type="button"
              onClick={() => setThemeOpen((o) => !o)}
              className="ui-btn-secondary px-2.5 sm:px-3"
              aria-expanded={themeOpen}
              aria-haspopup="menu"
              aria-label="Choose theme"
              title={`Theme: ${currentTheme.label}`}
            >
              <span
                className="inline-block h-3.5 w-3.5 shrink-0 rounded-full border"
                style={{
                  backgroundColor: currentTheme.swatch,
                  borderColor: currentTheme.edge,
                }}
                aria-hidden="true"
              />
              <span className="hidden md:inline">{currentTheme.label}</span>
              <ChevronDown className="hidden h-3.5 w-3.5 text-muted sm:inline" />
            </button>

            {themeOpen && (
              <div
                role="menu"
                aria-label="Themes"
                className="absolute right-0 mt-1.5 w-44 rounded-[6px] border border-line bg-page p-1"
              >
                {THEMES.map((t) => {
                  const active = t.id === theme;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={active}
                      onClick={() => {
                        onSelectTheme(t.id);
                        setThemeOpen(false);
                      }}
                      className="flex min-h-[40px] w-full items-center justify-between gap-2 rounded-[6px] px-2.5 text-left text-sm text-primary hover:bg-sidebar"
                    >
                      <span className="flex items-center gap-2.5">
                        <span
                          className="inline-block h-3.5 w-3.5 shrink-0 rounded-full border"
                          style={{ backgroundColor: t.swatch, borderColor: t.edge }}
                          aria-hidden="true"
                        />
                        <span>{t.label}</span>
                      </span>
                      {active && <Check className="h-3.5 w-3.5 text-primary" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {user && (
            <div ref={menuRef} className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((o) => !o)}
                className="ui-btn-secondary px-2.5"
                aria-expanded={menuOpen}
                aria-haspopup="menu"
                aria-label="User menu"
              >
                <span className="text-xs font-semibold text-primary">{initials}</span>
                <span className="hidden max-w-[96px] truncate text-sm text-primary lg:inline">
                  {user.name}
                </span>
                <ChevronDown className="hidden h-3.5 w-3.5 text-muted sm:inline" />
              </button>

              {menuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 mt-1.5 w-52 rounded-[6px] border border-line bg-page p-1"
                >
                  <div className="border-b border-line px-3 py-2.5">
                    <p className="truncate text-sm font-medium text-primary">
                      {user.name}
                    </p>
                    <p className="truncate text-xs text-muted">
                      {user.email}
                    </p>
                  </div>
                  <div className="pt-1">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        onLogout();
                      }}
                      className="ui-btn-secondary w-full justify-start border-transparent px-3"
                    >
                      <LogOut className="h-4 w-4 text-muted" />
                      <span>Sign out</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
