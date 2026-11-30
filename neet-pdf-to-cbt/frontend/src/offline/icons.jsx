// Small stand-ins for the icon library, so the offline build needs only React.
import React from 'react';

const icon = path => ({size = 22}) =>
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path}/></svg>;

export const Upload = icon('M12 16V5 M7 10l5-5 5 5 M5 20h14');
export const FileText = icon('M6 3h9l4 4v14H6z M9 11h7 M9 15h7');
export const CheckCircle2 = icon('M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18 M8 12l3 3 5-6');
export const AlertCircle = icon('M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18 M12 8v5 M12 16v.5');
export const BookOpen = icon('M12 6C9 4 6 4 3 5v14c3-1 6-1 9 1c3-2 6-2 9-1V5c-3-1-6-1-9 1v14');
