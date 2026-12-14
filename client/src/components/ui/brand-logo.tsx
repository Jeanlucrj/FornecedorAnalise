import { useId } from "react";
import { cn } from "@/lib/utils";

interface BrandLogoProps {
  size?: "sm" | "md" | "lg";
  showText?: boolean;
  showTagline?: boolean;
  className?: string;
  hideTextOnMobile?: boolean;
}

const SIZE_STYLES = {
  sm: {
    icon: "w-8 h-8",
    title: "text-lg",
    tagline: "text-[9px]",
    gap: "gap-2.5",
  },
  md: {
    icon: "w-9 h-9",
    title: "text-xl",
    tagline: "text-[10px]",
    gap: "gap-2.5",
  },
  lg: {
    icon: "w-12 h-12",
    title: "text-2xl",
    tagline: "text-[10px]",
    gap: "gap-3",
  },
} as const;

export function BrandLogo({
  size = "md",
  showText = true,
  showTagline = false,
  className,
  hideTextOnMobile = false,
}: BrandLogoProps) {
  const uid = useId().replace(/:/g, "");
  const bgGradId = `esupplier-bg-${uid}`;
  const sheenGradId = `esupplier-sheen-${uid}`;
  const checkGradId = `esupplier-check-${uid}`;
  const s = SIZE_STYLES[size];

  return (
    <div className={cn("inline-flex items-center select-none", s.gap, className)}>
      <svg
        viewBox="0 0 48 48"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={cn(s.icon, "shrink-0 drop-shadow-sm")}
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={bgGradId} x1="6" y1="4" x2="42" y2="44" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#0F172A" />
            <stop offset="52%" stopColor="#1D4ED8" />
            <stop offset="100%" stopColor="#2563EB" />
          </linearGradient>
          <linearGradient id={sheenGradId} x1="8" y1="6" x2="36" y2="30" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
          </linearGradient>
          <linearGradient id={checkGradId} x1="17" y1="26" x2="36" y2="16" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#34D399" />
            <stop offset="100%" stopColor="#06B6D4" />
          </linearGradient>
        </defs>

        {/* Rounded corporate hex-shield base */}
        <path
          d="M24 3 L41 12.5 C42.5 13.3 43.5 15 43.5 16.8 V31.2 C43.5 33 42.5 34.7 41 35.5 L24 45 L7 35.5 C5.5 34.7 4.5 33 4.5 31.2 V16.8 C4.5 15 5.5 13.3 7 12.5 Z"
          fill={`url(#${bgGradId})`}
        />

        {/* Diagonal glass sheen overlay */}
        <path
          d="M24 3 L41 12.5 C42.5 13.3 43.5 15 43.5 16.8 V21.5 C32 25 18 28 4.5 24 V16.8 C4.5 15 5.5 13.3 7 12.5 Z"
          fill={`url(#${sheenGradId})`}
        />

        {/* Luminous rim stroke */}
        <path
          d="M24 3 L41 12.5 C42.5 13.3 43.5 15 43.5 16.8 V31.2 C43.5 33 42.5 34.7 41 35.5 L24 45 L7 35.5 C5.5 34.7 4.5 33 4.5 31.2 V16.8 C4.5 15 5.5 13.3 7 12.5 Z"
          stroke="#60A5FA"
          strokeOpacity="0.45"
          strokeWidth="1.25"
        />

        {/* Geometric "e" monogram */}
        <path
          d="M28.5 30.8 C26.6 32.8 23.8 33.7 20.9 33.3 C16.6 32.7 13.7 28.9 14.2 24.3 C14.7 19.7 18.4 16.4 22.9 16.6 C26.1 16.7 28.8 18.7 29.8 21.7"
          stroke="#FFFFFF"
          strokeWidth="3.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Central bar seamlessly extending into verified checkmark */}
        <path
          d="M15.2 24.8 H25.2 L28.4 27.6 L35.6 17.8"
          stroke={`url(#${checkGradId})`}
          strokeWidth="3.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>

      {showText && (
        <div
          className={cn(
            "flex flex-col leading-none text-left",
            hideTextOnMobile && "hidden sm:flex"
          )}
        >
          <span
            className={cn("font-bold tracking-[-0.03em] text-foreground", s.title)}
            style={{ fontFamily: "'Plus Jakarta Sans', 'Inter', sans-serif" }}
          >
            <span className="bg-gradient-to-r from-blue-500 to-cyan-400 bg-clip-text text-transparent font-extrabold">
              e-
            </span>
            Supplier
          </span>
          {showTagline && (
            <span
              className={cn(
                "font-semibold uppercase tracking-[0.2em] text-muted-foreground mt-1",
                s.tagline
              )}
            >
              RISK &amp; COMPLIANCE
            </span>
          )}
        </div>
      )}
    </div>
  );
}
