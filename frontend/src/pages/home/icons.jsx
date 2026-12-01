// Simple original line icons for the landing page (24x24, drawn with currentColor).
// Decorative only: every icon sits next to text that says the same thing.

const Svg = ({ children, className = 'h-6 w-6' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
    focusable="false"
  >
    {children}
  </svg>
);

/** A covered food box with a tick: donor posts food after the safety checklist. */
export const PostFoodIcon = (props) => (
  <Svg {...props}>
    <path d="M4 11h16v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z" />
    <path d="M3 11a9 9 0 0 1 18 0" />
    <path d="M12 2v2" />
    <path d="m9 15.5 2 2 4-4" />
  </Svg>
);

/** A map pin sending out signal arcs: nearby NGOs are alerted. */
export const AlertNearbyIcon = (props) => (
  <Svg {...props}>
    <path d="M12 21s-6-5.2-6-10a6 6 0 0 1 12 0c0 4.8-6 10-6 10z" />
    <circle cx="12" cy="11" r="2" />
    <path d="M19.5 4.5a8 8 0 0 1 1.5 3" />
    <path d="M4.5 4.5a8 8 0 0 0-1.5 3" />
  </Svg>
);

/** A phone showing a code: pickup confirmed with a one-time code. */
export const OtpIcon = (props) => (
  <Svg {...props}>
    <rect x="6" y="2" width="12" height="20" rx="2.5" />
    <path d="M9 10h1M11.5 10h1M14 10h1" />
    <path d="M9 14h6" />
    <path d="M11 18.5h2" />
  </Svg>
);

/** Two hands holding a heart: food is shared and impact is counted. */
export const DistributeIcon = (props) => (
  <Svg {...props}>
    <path d="M12 12.5s-4-2.4-4-5a2.2 2.2 0 0 1 4-1.3A2.2 2.2 0 0 1 16 7.5c0 2.6-4 5-4 5z" />
    <path d="M2 15h3l3.5 2.5H13a1.5 1.5 0 0 0 0-3h-2.5" />
    <path d="M13.5 17.5 19 14.5a1.5 1.5 0 0 1 2 2L15 20.5H7L5 19H2" />
  </Svg>
);

/** A shield with a tick: verified NGOs. */
export const ShieldIcon = (props) => (
  <Svg {...props}>
    <path d="M12 3 5 6v5c0 4.5 3 8.3 7 10 4-1.7 7-5.5 7-10V6z" />
    <path d="m9 12 2 2 4-4" />
  </Svg>
);

/** A clipboard with ticks: the safety checklist. */
export const ChecklistIcon = (props) => (
  <Svg {...props}>
    <rect x="5" y="4" width="14" height="17" rx="2" />
    <path d="M9 3h6v3H9z" />
    <path d="m8.5 11 1.2 1.2 2.3-2.4M14 11h2" />
    <path d="m8.5 16 1.2 1.2 2.3-2.4M14 16h2" />
  </Svg>
);

/** A padlock: OTP-confirmed handover. */
export const LockIcon = (props) => (
  <Svg {...props}>
    <rect x="5" y="10.5" width="14" height="10" rx="2" />
    <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
    <path d="M12 14.5v2" />
  </Svg>
);

/** A clock: unclaimed food expires automatically. */
export const ClockIcon = (props) => (
  <Svg {...props}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </Svg>
);

/** A flag: anything unsafe can be reported. */
export const FlagIcon = (props) => (
  <Svg {...props}>
    <path d="M5 21V4" />
    <path d="M5 4h11l-2 4 2 4H5" />
  </Svg>
);

/** A small tick for benefit lists. */
export const TickIcon = (props) => (
  <Svg {...props}>
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </Svg>
);
