// UniFC mark: an isometric cube (the BIM model) on the brand-coloured tile
export function UniFCLogo({ size = 36 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      role="img"
      aria-label="UniFC"
      style={{ flexShrink: 0 }}
    >
      <rect width="48" height="48" rx="11" fill="#2563eb" />
      <path d="M24 9 37 16.5v15L24 39 11 31.5v-15z" fill="#ffffff" fillOpacity="0.18" />
      <path d="M24 9 37 16.5 24 24 11 16.5z" fill="#ffffff" />
      <path d="M11 16.5 24 24v15L11 31.5z" fill="#ffffff" fillOpacity="0.55" />
      <path d="M37 16.5 24 24v15l13-7.5z" fill="#ffffff" fillOpacity="0.85" />
    </svg>
  )
}
