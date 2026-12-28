interface BrandLogoProps {
  compact?: boolean;
}

export function BrandLogo({ compact = false }: BrandLogoProps) {
  return (
    <span className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 select-none">
      <svg
        width={compact ? 24 : 28}
        height={compact ? 24 : 28}
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        {/* Minimalist cinema frame with geometric cat-ear bevels and aperture play triangle */}
        <path
          d="M5 11.5L9.5 5L14 9.5H18L22.5 5L27 11.5V23.5C27 25.433 25.433 27 23.5 27H8.5C6.567 27 5 25.433 5 23.5V11.5Z"
          fill="#181D24"
          stroke="#F59E0B"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path d="M13 14.5L21 19L13 23.5V14.5Z" fill="#F59E0B" />
      </svg>
      <span className={`${compact ? "text-sm" : "text-base"} font-bold tracking-tight text-white`}>
        Cap Cat <span className="text-amber-400">Premium</span>
      </span>
    </span>
  );
}
