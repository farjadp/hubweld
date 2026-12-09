/**
 * Wraps content that has no Persian translation yet (admin, marketing and
 * blog pages). It keeps that English text start-to-right and in the Latin
 * fonts when the rest of the page is in Persian.
 */
export function EnglishOnly({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div lang="en" dir="ltr" className={className}>
      {children}
    </div>
  );
}
