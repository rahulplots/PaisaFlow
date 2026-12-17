export function PaisaFlowLogo({ className = 'h-8 w-8' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="pf-bar-grad" x1="6" y1="34" x2="34" y2="6" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#085C5E" />
          <stop offset="55%" stopColor="#2AA198" />
          <stop offset="100%" stopColor="#88F5E3" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="36" height="36" rx="10" fill="#021048" stroke="#2AA198" strokeOpacity="0.45" />
      <rect x="9" y="23" width="4.5" height="9" rx="1.5" fill="url(#pf-bar-grad)" />
      <rect x="16" y="18" width="4.5" height="14" rx="1.5" fill="url(#pf-bar-grad)" />
      <rect x="23" y="13" width="4.5" height="19" rx="1.5" fill="url(#pf-bar-grad)" />
      <path
        d="M9.5 17.5L17.5 11.5L22.5 14L30.5 7.5M30.5 7.5H25.5M30.5 7.5V12.5"
        stroke="#88F5E3"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function HeroWalletIllustration({ className = 'h-20 w-28' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 130 92"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="pf-wallet-body" x1="16" y1="26" x2="96" y2="82" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0E2A6E" />
          <stop offset="100%" stopColor="#021048" />
        </linearGradient>
        <linearGradient id="pf-wallet-card" x1="30" y1="12" x2="88" y2="42" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#88F5E3" />
          <stop offset="100%" stopColor="#2AA198" />
        </linearGradient>
        <linearGradient id="pf-coin-gold" x1="88" y1="50" x2="118" y2="82" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FCD34D" />
          <stop offset="100%" stopColor="#D97706" />
        </linearGradient>
      </defs>
      {/* Trend arrow */}
      <path
        d="M24 28C38 14 55 12 72 8M72 8L64 6M72 8L68 15"
        stroke="#88F5E3"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Card peeking out */}
      <rect x="28" y="18" width="54" height="30" rx="6" transform="rotate(-7 28 18)" fill="url(#pf-wallet-card)" />
      <rect x="34" y="25" width="16" height="3.5" rx="1.75" transform="rotate(-7 34 25)" fill="#021048" fillOpacity="0.45" />
      {/* Wallet body */}
      <rect x="20" y="32" width="74" height="48" rx="10" fill="url(#pf-wallet-body)" stroke="#2AA198" strokeOpacity="0.65" strokeWidth="1.5" />
      <rect x="72" y="48" width="24" height="16" rx="6" fill="#085C5E" stroke="#88F5E3" strokeOpacity="0.6" strokeWidth="1.2" />
      <circle cx="80" cy="56" r="2.8" fill="#88F5E3" />
      {/* Stacked coins */}
      <ellipse cx="102" cy="76" rx="12" ry="4.5" fill="#B45309" />
      <ellipse cx="102" cy="72" rx="12" ry="4.5" fill="url(#pf-coin-gold)" />
      <ellipse cx="102" cy="67" rx="12" ry="4.5" fill="#B45309" />
      <ellipse cx="102" cy="63" rx="12" ry="4.5" fill="url(#pf-coin-gold)" />
      <ellipse cx="102" cy="58" rx="12" ry="4.5" fill="#FDE68A" />
    </svg>
  );
}

export function SparklineAccent({ color = '#88F5E3' }: { color?: string }) {
  return (
    <svg viewBox="0 0 96 36" fill="none" className="h-9 w-24 opacity-80" aria-hidden="true">
      <defs>
        <linearGradient id="pf-spark-fill" x1="0" y1="0" x2="0" y2="36" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={color} stopOpacity="0.35" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path
        d="M2 28C14 28 18 16 28 18C38 20 42 26 52 20C62 14 68 8 78 12C86 15 90 10 94 6V34H2V28Z"
        fill="url(#pf-spark-fill)"
      />
      <path
        d="M2 28C14 28 18 16 28 18C38 20 42 26 52 20C62 14 68 8 78 12C86 15 90 10 94 6"
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function MiniBarsAccent({ color = '#38BDF8' }: { color?: string }) {
  return (
    <svg viewBox="0 0 76 34" fill="none" className="h-8 w-20 opacity-75" aria-hidden="true">
      <rect x="4" y="20" width="11" height="12" rx="3" fill={color} fillOpacity="0.45" />
      <rect x="21" y="14" width="11" height="18" rx="3" fill={color} fillOpacity="0.65" />
      <rect x="38" y="8" width="11" height="24" rx="3" fill={color} fillOpacity="0.85" />
      <rect x="55" y="15" width="11" height="17" rx="3" fill="#88F5E3" fillOpacity="0.7" />
    </svg>
  );
}

export function AmberWaveAccent() {
  return (
    <svg viewBox="0 0 96 36" fill="none" className="h-9 w-24 opacity-80" aria-hidden="true">
      <defs>
        <linearGradient id="pf-amber-fill" x1="0" y1="0" x2="0" y2="36" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FBBF24" stopOpacity="0.32" />
          <stop offset="100%" stopColor="#FBBF24" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path
        d="M2 30C18 28 28 10 46 12C64 14 74 26 94 22V34H2V30Z"
        fill="url(#pf-amber-fill)"
      />
      <path
        d="M2 30C18 28 28 10 46 12C64 14 74 26 94 22"
        stroke="#FBBF24"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
}
