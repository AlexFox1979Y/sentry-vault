// Значки браузеров, которых нет в lucide-react.

// Pipe Browser (ранее SKBrowser): кольцо с буквой S — как в логотипе браузера.
export function SkBrowserIcon({ size = 14, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M15.3 8.4c-.7-.9-1.9-1.4-3.2-1.4-1.7 0-3 1-3 2.3 0 3.1 6.2 1.7 6.2 4.9 0 1.4-1.4 2.4-3.2 2.4-1.5 0-2.7-.6-3.4-1.6" />
    </svg>
  )
}
