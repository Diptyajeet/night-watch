'use client';

export function ThemeButton() {
  const change = () => {
    const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    document.documentElement.dataset.theme = next;
    document.cookie = `nw_theme=${next}; path=/; max-age=31536000; samesite=lax`;
  };
  return (
    <button type="button" onClick={change} className="min-h-11 underline decoration-edge underline-offset-4 hover:decoration-ink">
      Light or dark
    </button>
  );
}
