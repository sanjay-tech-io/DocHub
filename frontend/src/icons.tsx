import type { SVGProps } from 'react';

/** A few small inline icons. Decorative: they are hidden from screen readers. */
type IconProps = SVGProps<SVGSVGElement>;

function Icon({ children, ...props }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      {children}
    </svg>
  );
}

export const LockIcon = (props: IconProps) => (
  <Icon {...props}>
    <rect x="5" y="11" width="14" height="9" rx="2" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </Icon>
);

export const SearchIcon = (props: IconProps) => (
  <Icon {...props}>
    <circle cx="11" cy="11" r="6" />
    <path d="m20 20-4-4" />
  </Icon>
);

export const EyeIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
    <circle cx="12" cy="12" r="3" />
  </Icon>
);

export const EyeOffIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M3 3l18 18" />
    <path d="M10.6 6.1A10 10 0 0 1 12 6c6.5 0 10 6 10 6a17 17 0 0 1-3 3.7M6.6 7.6A16 16 0 0 0 2 12s3.5 7 10 7a9.600 9.600 0 0 0 4-.9" />
    <path d="M9.9 9.9a3 3 0 0 0 4.200 4.200" />
  </Icon>
);

export const UploadIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M12 16V4M7 9l5-5 5 5" />
    <path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />
  </Icon>
);

export const CheckIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="m5 12.500 4.500 4.500L19 7" />
  </Icon>
);

export const WarningIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M12 4 2.500 20h19L12 4Z" />
    <path d="M12 10v4M12 17.500v.01" />
  </Icon>
);

export const ArrowLeftIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M19 12H5M11 6l-6 6 6 6" />
  </Icon>
);

export const DownloadIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M12 4v12M7 11l5 5 5-5" />
    <path d="M4 20h16" />
  </Icon>
);

export const Spinner = (props: IconProps) => (
  <Icon className="animate-spin-slow" {...props}>
    <path d="M12 3a9 9 0 1 0 9 9" />
  </Icon>
);

/**
 * The hero picture: a page with its first part visible and the rest locked. The stack floats
 * about 10px over 6 seconds. The two back sheets are a little out of phase, and the shadow on
 * the ground shrinks and fades as the stack rises. Only transform and opacity animate, and
 * the global reduced-motion rule stops all of it.
 */
export function HeroArt() {
  return (
    <svg
      viewBox="0 0 320 320"
      role="img"
      aria-label="A document with its first page visible and the rest locked"
      className="h-auto w-full max-w-sm overflow-visible"
    >
      <ellipse
        cx="152"
        cy="298"
        rx="88"
        ry="8"
        className="animate-ground fill-band-shadow"
        style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
      />
      <g className="animate-float" style={{ animationDelay: '-1.2s' }}>
        <rect
          x="62"
          y="34"
          width="190"
          height="236"
          rx="4"
          className="fill-sunk stroke-line"
          transform="rotate(7 157 152)"
        />
      </g>
      <g className="animate-float" style={{ animationDelay: '-0.6s' }}>
        <rect
          x="48"
          y="28"
          width="190"
          height="236"
          rx="4"
          className="fill-accent-soft stroke-accent-hover"
          transform="rotate(-5 143 146)"
        />
      </g>
      <g className="animate-float">
        <rect
          x="56"
          y="22"
          width="190"
          height="236"
          rx="4"
          className="fill-card stroke-line"
          strokeWidth="2"
        />
        <rect x="76" y="46" width="90" height="10" className="fill-teal" />
        <rect x="76" y="68" width="150" height="6" className="fill-teal" opacity="0.5" />
        <rect x="76" y="82" width="140" height="6" className="fill-teal" opacity="0.5" />
        <rect x="76" y="96" width="150" height="6" className="fill-teal" opacity="0.5" />
        <rect x="76" y="110" width="110" height="6" className="fill-teal" opacity="0.5" />
        <rect x="57" y="140" width="188" height="117" rx="3" className="fill-accent-soft" />
        <rect x="76" y="156" width="150" height="6" className="fill-teal" opacity="0.18" />
        <rect x="76" y="170" width="130" height="6" className="fill-teal" opacity="0.18" />
        <rect x="125" y="196" width="52" height="40" rx="4" className="fill-orange" />
        <path
          d="M137 196v-8a14 14 0 0 1 28 0v8"
          fill="none"
          className="stroke-orange"
          strokeWidth="6"
          strokeLinecap="round"
        />
        <rect x="148" y="212" width="6" height="12" className="fill-teal" />
      </g>
    </svg>
  );
}
