import type { SVGProps } from 'react';

/** Internal line icons (24 px grid, 1.75 stroke, currentColor), hidden from screen readers. */
function Icon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    />
  );
}

export const CloseIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon {...p}>
    <path d="M6 6l12 12M18 6 6 18" />
  </Icon>
);
export const CheckIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon {...p}>
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </Icon>
);
export const ChevronRightIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon {...p}>
    <path d="m9 6 6 6-6 6" />
  </Icon>
);
export const ChevronLeftIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon {...p}>
    <path d="m15 6-6 6 6 6" />
  </Icon>
);
/** An eye; the stroke through it is drawn away when `open`. */
export const EyeIcon = ({ open, ...p }: SVGProps<SVGSVGElement> & { open: boolean }) => (
  <Icon {...p}>
    <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
    <circle cx="12" cy="12" r="3" />
    <path
      d="M4 4l16 16"
      pathLength={1}
      strokeDasharray={1}
      strokeDashoffset={open ? 1 : 0}
      strokeLinecap="butt"
      className="transition-[stroke-dashoffset] duration-(--motion-duration-menu) ease-in-out"
    />
  </Icon>
);
export const SortIcon = ({
  direction,
  ...p
}: SVGProps<SVGSVGElement> & { direction?: 'ascending' | 'descending' | 'none' }) => (
  <Icon {...p}>
    {direction === 'ascending' ? <path d="m7 14 5-5 5 5" /> : null}
    {direction === 'descending' ? <path d="m7 10 5 5 5-5" /> : null}
    {direction === 'none' || direction === undefined ? (
      <path d="m8 9 4-4 4 4M8 15l4 4 4-4" />
    ) : null}
  </Icon>
);
export const StatusIcon = ({
  tone,
  ...p
}: SVGProps<SVGSVGElement> & { tone: 'info' | 'success' | 'warning' | 'danger' }) => (
  <Icon {...p}>
    {tone === 'success' ? (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="m8 12.5 3 3 5-6" />
      </>
    ) : tone === 'warning' ? (
      <>
        <path d="M12 3.5 21.5 20h-19z" />
        <path d="M12 10v4.5M12 17.5v.01" />
      </>
    ) : tone === 'danger' ? (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7.5V13M12 16.5v.01" />
      </>
    ) : (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 11v5.5M12 7.5v.01" />
      </>
    )}
  </Icon>
);
