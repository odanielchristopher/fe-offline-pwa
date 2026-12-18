import { ICONS, type IconName } from './icon-paths';

/** One stroke icon. Decorative: the surrounding text carries the meaning. */
export function Icon({
  name,
  size = 14,
  stroke = 2,
  spin = false,
}: {
  name: IconName;
  size?: number;
  stroke?: number;
  spin?: boolean;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={stroke}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={spin ? 'oq:animate-oq-spin' : undefined}
    >
      <path d={ICONS[name]} />
    </svg>
  );
}

/** The Offline Query mark. */
export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
      <rect width="28" height="28" rx="8" fill="#8BE9C1" />
      <path
        d="M8 10h12M8 14h8M8 18h5"
        stroke="#0B1F17"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
}
