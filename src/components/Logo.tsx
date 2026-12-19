export function Logo({ className }: { className?: string }) {
  // Two offset cards under a loft roofline — original Cardloft mark.
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <rect x="9" y="8" width="15" height="20" rx="2.5" fill="var(--color-accent-soft)" stroke="var(--color-accent)" strokeWidth="1.6" transform="rotate(8 16 18)" />
      <rect x="7" y="9" width="15" height="20" rx="2.5" fill="var(--color-surface)" stroke="var(--color-ink)" strokeWidth="1.6" />
      <path d="M10 15.5l4.5-3.5 4.5 3.5" fill="none" stroke="var(--color-accent)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M11.5 21h6" stroke="var(--color-ink-3)" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  )
}
