export function LogoMark({ size = 34 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className="logo-mark"
    >
      <rect width="64" height="64" rx="15" fill="currentColor" fillOpacity="0.08" />
      <rect
        x="13"
        y="12"
        width="38"
        height="40"
        rx="8"
        stroke="currentColor"
        strokeWidth="4"
      />
      <path
        d="M24 21v22M40 21v22M24 32h16"
        stroke="currentColor"
        strokeWidth="4"
        strokeLinecap="round"
      />
    </svg>
  )
}

export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <span className="brand">
      <LogoMark size={compact ? 28 : 34} />
      {!compact && (
        <span className="brand-copy">
          <span className="brand-name">CutProof</span>
          <span className="brand-tag">Production ledger</span>
        </span>
      )}
    </span>
  )
}
