// Thin line icons drawn for Bridger (24px grid, 1.5px stroke, currentColor). Original artwork.
import type { ReactNode, SVGProps } from "react";

function Svg({ children, ...props }: SVGProps<SVGSVGElement> & { children: ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.5"
         strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      {children}
    </svg>
  );
}

export const Icon = {
  Investigate: () => <Svg><circle cx="10.5" cy="10.5" r="5.5" /><path d="M14.5 14.5 20 20" /><path d="M8 10.5h5" /></Svg>,
  Compare: () => <Svg><path d="M4 8h13l-3-3" /><path d="M20 16H7l3 3" /></Svg>,
  Verify: () => <Svg><path d="M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6l-7-3Z" /><path d="m9 12 2 2 4-4" /></Svg>,
  Retry: () => <Svg><path d="M20 12a8 8 0 1 1-2.3-5.6" /><path d="M20 4v5h-5" /></Svg>,
  Escalate: () => <Svg><path d="M7 17 17 7" /><path d="M9 7h8v8" /></Svg>,
  Reverify: () => <Svg><path d="M4 12a8 8 0 0 1 13.7-5.6L20 9" /><path d="M20 4v5h-5" /><path d="m9 13 2 2 4-4" /></Svg>,
  Resolve: () => <Svg><circle cx="12" cy="12" r="8" /><path d="m8.5 12 2.5 2.5 4.5-5" /></Svg>,
  Audit: () => <Svg><path d="M7 3h8l4 4v14H7z" /><path d="M15 3v4h4" /><path d="M10 12h6M10 15.5h6M10 19h3" /></Svg>,
  Operations: () => <Svg><rect x="4" y="4" width="7" height="7" /><rect x="13" y="4" width="7" height="7" /><rect x="4" y="13" width="7" height="7" /><path d="M13 16.5h7M16.5 13v7" /></Svg>,
  Revenue: () => <Svg><rect x="3" y="6" width="18" height="12" rx="1" /><circle cx="12" cy="12" r="2.5" /><path d="M6 9v.01M18 15v.01" /></Svg>,
  Inspection: () => <Svg><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="2" /><path d="M12 4v6M5.2 16l5-2.8M18.8 16l-5-2.8" /></Svg>,
  Licence: () => <Svg><rect x="3" y="5" width="18" height="14" rx="1" /><circle cx="8.5" cy="11" r="2" /><path d="M5.5 16c.6-1.6 1.7-2.4 3-2.4s2.4.8 3 2.4M14 10h4M14 13h4" /></Svg>,
  Citizen: () => <Svg><circle cx="12" cy="8" r="3.5" /><path d="M5 20c1.2-3.6 3.8-5.5 7-5.5s5.8 1.9 7 5.5" /></Svg>,
  Chevron: () => <Svg width="16" height="16"><path d="m6 9 6 6 6-6" /></Svg>,
  Arrow: () => <Svg width="16" height="16"><path d="M5 12h14M13 6l6 6-6 6" /></Svg>,
  Sun: () => <Svg><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" /></Svg>,
  Moon: () => <Svg><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z" /></Svg>,
  Menu: () => <Svg><path d="M4 7h16M4 12h16M4 17h16" /></Svg>,
  Close: () => <Svg><path d="M6 6l12 12M18 6 6 18" /></Svg>,
};
