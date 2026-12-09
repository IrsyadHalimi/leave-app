import { useState } from 'react';
import { ArrowRight, LayoutGrid, Menu, X } from 'lucide-react';
import { Button, Eyebrow, Heading, Icon, Surface, Text } from '../atoms';
import { BrandLogo, FeatureCard } from '../molecules';

export function Navbar({
  brandName = 'ClarityBase',
  links = [],
  onSignIn,
  onGetStarted,
  onBrandClick,
}) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleLinkClick = (fn) => {
    setMobileOpen(false);
    fn?.();
  };

  return (
    <header className="bg-surface shadow-sm relative z-30">
      <div className="h-[68px] max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-[72px] flex items-center justify-between gap-4">
        <BrandLogo name={brandName} onClick={() => handleLinkClick(onBrandClick)} />

        <nav className="hidden md:flex items-center gap-6 lg:gap-9">
          {links.map((link) => (
            <button
              key={link.label}
              type="button"
              onClick={link.onClick}
              className="text-[14px] text-ink-secondary hover:text-brand cursor-pointer transition-colors whitespace-nowrap"
            >
              {link.label}
            </button>
          ))}
        </nav>

        <div className="hidden sm:flex items-center gap-3 shrink-0">
          <Button variant="white" size="sm" onClick={onSignIn}>
            Sign In
          </Button>
          <Button variant="primary" size="sm" onClick={onGetStarted}>
            Get Started
          </Button>
        </div>

        {/* Mobile Menu Toggle */}
        <Button
          variant="white"
          size="icon"
          onClick={() => setMobileOpen((prev) => !prev)}
          className="md:hidden shrink-0"
          aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
          aria-expanded={mobileOpen}
        >
          <Icon as={mobileOpen ? X : Menu} size="md" />
        </Button>
      </div>

      {/* Mobile Dropdown Drawer */}
      {mobileOpen && (
        <div className="md:hidden bg-surface shadow-md px-4 sm:px-6 py-4 flex flex-col gap-2 relative z-30">
          {links.map((link) => (
            <button
              key={link.label}
              type="button"
              onClick={() => handleLinkClick(link.onClick)}
              className="w-full h-10 px-3 text-left text-[14px] text-ink-secondary hover:bg-sky-tint hover:text-brand cursor-pointer transition-colors"
            >
              {link.label}
            </button>
          ))}
          <div className="grid grid-cols-2 gap-3 pt-2 sm:hidden">
            <Button variant="white" fullWidth onClick={() => handleLinkClick(onSignIn)}>
              Sign In
            </Button>
            <Button variant="primary" fullWidth onClick={() => handleLinkClick(onGetStarted)}>
              Get Started
            </Button>
          </div>
        </div>
      )}
    </header>
  );
}

export function HeroSection({
  eyebrow = 'Reusable React Architecture',
  title,
  description,
  primaryAction,
  secondaryAction,
}) {
  return (
    <section className="bg-surface shadow-sm px-4 sm:px-6 lg:px-[72px] py-10 sm:py-14 text-center">
      <div className="max-w-[760px] mx-auto flex flex-col items-center">
        <Eyebrow icon={<Icon as={LayoutGrid} size="sm" />} className="mb-4">
          {eyebrow}
        </Eyebrow>
        <Heading as="h1" size="xl" tone="primary" className="break-words max-w-full">
          {title}
        </Heading>
        <Text size="md" tone="secondary" className="mt-4 mb-7 max-w-[620px]">
          {description}
        </Text>
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 w-full sm:w-auto">
          {primaryAction && (
            <Button
              variant="primary"
              onClick={primaryAction.onClick}
              rightIcon={<Icon as={ArrowRight} size="sm" />}
              className="w-full sm:w-auto"
            >
              {primaryAction.label}
            </Button>
          )}
          {secondaryAction && (
            <Button
              variant="white"
              onClick={secondaryAction.onClick}
              className="w-full sm:w-auto"
            >
              {secondaryAction.label}
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}

export function FeatureGrid({
  eyebrow = 'Core Capabilities',
  title = 'Three Modular Pillars',
  caption = 'Symmetrical 3-column grid component',
  features = [],
}) {
  return (
    <section>
      <div className="flex flex-wrap items-end justify-between gap-2 mb-5">
        <div className="min-w-0">
          <Text as="div" size="sm" weight="semibold" tone="sky" className="uppercase tracking-[0.05em]">
            {eyebrow}
          </Text>
          <Heading as="h2" size="lg" className="mt-1">
            {title}
          </Heading>
        </div>
        {caption && (
          <Text as="span" size="sm" tone="muted">
            {caption}
          </Text>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-5 sm:gap-6">
        {features.map((item) => (
          <FeatureCard
            key={item.title}
            title={item.title}
            description={item.description}
            icon={item.icon}
            barTone={item.barTone}
            className="min-w-0"
          />
        ))}
      </div>
    </section>
  );
}

export function MetricsCtaBand({ stats = [], cta }) {
  return (
    <section className="grid grid-cols-1 lg:grid-cols-2 gap-5 sm:gap-6 mt-6">
      <Surface elevation="sm" className="p-5 sm:p-6 grid grid-cols-1 sm:grid-cols-3 gap-4 min-w-0">
        {stats.map((stat) => (
          <div key={stat.label} className="bg-sky-tint px-4 py-5 text-center min-w-0">
            <Heading as="div" size="xl" tone={stat.tone || 'brand'} className="truncate tabular-nums">
              {stat.value}
            </Heading>
            <Text size="sm" tone="secondary" className="mt-1">
              {stat.label}
            </Text>
          </div>
        ))}
      </Surface>

      {cta && (
        <Surface
          elevation="md"
          className="px-5 sm:px-7 py-6 flex flex-col sm:flex-row sm:items-center justify-between gap-5 min-w-0"
        >
          <div className="min-w-0">
            <Heading as="h3" size="lg">
              {cta.title}
            </Heading>
            <Text size="md" tone="secondary" className="mt-1">
              {cta.description}
            </Text>
          </div>
          <Button variant="sky" onClick={cta.onClick} className="w-full sm:w-auto shrink-0">
            {cta.buttonLabel}
          </Button>
        </Surface>
      )}
    </section>
  );
}

export function Footer({ copyright, links = [] }) {
  return (
    <Surface
      as="footer"
      elevation="xs"
      className="mt-6 px-5 sm:px-7 py-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3"
    >
      <Text as="span" size="sm" tone="muted">
        {copyright}
      </Text>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        {links.map((label) => (
          <span
            key={label}
            className="text-[12px] text-ink-muted hover:text-brand cursor-pointer"
          >
            {label}
          </span>
        ))}
      </div>
    </Surface>
  );
}
