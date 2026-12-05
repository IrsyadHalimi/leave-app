/**
 * LandingTemplate — Responsive page-level layout shell for marketing/public pages.
 * Uses overflow-x-clip to prevent horizontal scroll without breaking sticky elements.
 */
export function LandingTemplate({ navbar, hero, footer, children }) {
  return (
    <div className="min-h-screen bg-canvas flex flex-col overflow-x-clip">
      {navbar}
      {hero}
      <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-[72px] py-6 sm:py-9">
        {children}
        {footer}
      </main>
    </div>
  );
}
