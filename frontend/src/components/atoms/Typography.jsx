import { cn } from '../../utils/cn';

/**
 * Strict 4-Size Typography Scale:
 * - xl: 32px (Hero / KPI)
 * - lg: 20px (Section / Card / Page Title)
 * - md: 14px (Body / UI / Table / Input)
 * - sm: 12px (Eyebrow / Label / Caption / Badge)
 */
const HEADING_SIZES = {
  xl: 'text-[32px] font-bold leading-[1.2] tracking-[-0.3px]',
  lg: 'text-[20px] font-bold leading-[1.3]',
  md: 'text-[14px] font-bold leading-[1.4]',
  sm: 'text-[12px] font-bold leading-[1.4] tracking-[0.4px]',
};

const TEXT_SIZES = {
  md: 'text-[14px] leading-[1.5]',
  sm: 'text-[12px] leading-[1.4]',
};

const TEXT_TONES = {
  primary: 'text-ink',
  secondary: 'text-ink-secondary',
  muted: 'text-ink-muted',
  sky: 'text-sky',
  brand: 'text-brand',
  white: 'text-surface',
  danger: 'text-danger',
};

export function Heading({
  as: Component = 'h2',
  size = 'lg',
  tone = 'primary',
  className,
  children,
  ...props
}) {
  return (
    <Component
      className={cn(HEADING_SIZES[size], TEXT_TONES[tone], className)}
      {...props}
    >
      {children}
    </Component>
  );
}

export function Text({
  as: Component = 'p',
  size = 'md',
  weight = 'normal',
  tone = 'secondary',
  className,
  children,
  ...props
}) {
  return (
    <Component
      className={cn(
        TEXT_SIZES[size],
        weight === 'bold' ? 'font-bold' : 'font-normal',
        TEXT_TONES[tone],
        className
      )}
      {...props}
    >
      {children}
    </Component>
  );
}

export function Label({
  htmlFor,
  required = false,
  className,
  children,
  ...props
}) {
  return (
    <label
      htmlFor={htmlFor}
      className={cn(
        'block text-[12px] font-bold uppercase tracking-[0.4px] text-ink-secondary',
        className
      )}
      {...props}
    >
      {children}
      {required && <span className="ml-1 text-danger">*</span>}
    </label>
  );
}

export function Eyebrow({ icon, className, children, ...props }) {
  return (
    <div
      className={cn(
        'inline-flex items-center gap-2 bg-sky-soft px-3.5 py-1.5 text-[12px] font-bold uppercase tracking-[0.6px] text-brand',
        className
      )}
      {...props}
    >
      {icon}
      <span>{children}</span>
    </div>
  );
}
