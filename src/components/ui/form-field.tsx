import { cn } from "@/lib/utils";
import type { InputHTMLAttributes, ReactNode, TextareaHTMLAttributes } from "react";

/**
 * Shared control surface — matches `globals.css` @layer base for input/textarea/select
 * (border, bg, inset shadow, focus-visible ring). Prefer these classes where controls
 * need explicit sizing or live outside unstyled wrappers.
 */
export function formControlSurfaceClasses(extra?: string) {
  return cn(
    "w-full rounded-sm border border-edge/90 bg-raised text-sm text-fg shadow-vanta-inset ring-1 ring-inset ring-white/[0.035]",
    "placeholder:text-fg-muted transition-[border-color,box-shadow] duration-vanta ease-vanta",
    "focus-visible:border-edge-strong disabled:cursor-not-allowed disabled:opacity-50",
    "aria-invalid:border-signal-red/55 aria-invalid:shadow-none aria-invalid:ring-signal-red/15",
    extra
  );
}

/** Default full-width text-like controls (auth, marketing). */
export function formControlInputClasses(extra?: string) {
  return formControlSurfaceClasses(cn("px-4 py-3", extra));
}

/** Denser athlete / coach tooling rows. */
export function formControlInputCompactClasses(extra?: string) {
  return formControlSurfaceClasses(cn("px-3 py-2", extra));
}

/** Native `<select>` — same rhythm as compact inputs. */
export function formControlNativeSelectClasses(extra?: string) {
  return formControlInputCompactClasses(cn("min-w-0 appearance-none bg-raised", extra));
}

/** Native `<select>` matching default input padding (`px-4 py-3`). */
export function formControlNativeSelectComfortableClasses(extra?: string) {
  return formControlInputClasses(cn("min-w-0 appearance-none bg-raised", extra));
}

/** Multi-line — default tall block (notes panels). */
export function formControlTextareaClasses(extra?: string) {
  return formControlSurfaceClasses(cn("min-h-[140px] resize-none px-3 py-2", extra));
}

/** Shorter threaded / inline comment boxes. */
export function formControlTextareaCompactClasses(extra?: string) {
  return formControlSurfaceClasses(cn("min-h-[5rem] resize-none px-3 py-2", extra));
}

/** Textarea with same rhythm as [`formControlInputClasses`] — use when `rows` replaces tall defaults. */
export function formControlTextareaOpenClasses(extra?: string) {
  return formControlSurfaceClasses(cn("min-h-[7.5rem] resize-y px-4 py-3", extra));
}

export function formControlErrorTextClasses(extra?: string) {
  return cn("text-xs text-signal-red", extra);
}

/** Read-only preview block aligned with [`formControlInputClasses`] height. */
export function formReadOnlyValueClasses(extra?: string) {
  return cn(
    "mt-1 rounded-sm border border-edge/55 bg-depth/55 px-4 py-3 text-sm text-fg-muted shadow-vanta-inset select-all",
    extra
  );
}

interface FormFieldProps
  extends Pick<
    InputHTMLAttributes<HTMLInputElement>,
    | "name"
    | "type"
    | "placeholder"
    | "required"
    | "disabled"
    | "autoComplete"
    | "autoFocus"
    | "maxLength"
    | "pattern"
    | "step"
    | "min"
    | "defaultValue"
    | "minLength"
    | "aria-describedby"
  > {
  id: string;
  label: ReactNode;
  /** Shown muted under label */
  hint?: ReactNode;
  /** Required marker appended to label */
  labelRequiredIndicator?: boolean;
  /** Server or client validation message */
  error?: ReactNode;
  className?: string;
}

interface FormTextareaFieldProps
  extends Pick<
    TextareaHTMLAttributes<HTMLTextAreaElement>,
    | "name"
    | "placeholder"
    | "required"
    | "disabled"
    | "rows"
    | "maxLength"
    | "defaultValue"
    | "aria-describedby"
  > {
  id: string;
  label: ReactNode;
  hint?: ReactNode;
  labelRequiredIndicator?: boolean;
  error?: ReactNode;
  className?: string;
}

/**
 * Vertical label + input stack with shared typography and sizing.
 */
export function FormField({
  id,
  label,
  hint,
  labelRequiredIndicator,
  error,
  name,
  type = "text",
  placeholder,
  required,
  disabled,
  autoComplete,
  autoFocus,
  maxLength,
  pattern,
  step,
  min,
  defaultValue,
  minLength,
  "aria-describedby": ariaDescribedBy,
  className,
}: FormFieldProps) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy =
    [ariaDescribedBy, hintId, errorId].filter(Boolean).join(" ") || undefined;

  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <label htmlFor={id} className="label">
        {label}
        {labelRequiredIndicator && required && (
          <span className="ml-0.5 text-signal-red">*</span>
        )}
      </label>
      {hint ? (
        <p id={hintId} className="text-xs leading-relaxed text-fg-subtle">
          {hint}
        </p>
      ) : null}
      <input
        id={id}
        name={name}
        type={type}
        placeholder={placeholder}
        required={required}
        disabled={disabled}
        autoComplete={autoComplete}
        autoFocus={autoFocus}
        maxLength={maxLength}
        pattern={pattern}
        step={step}
        min={min}
        minLength={minLength}
        defaultValue={defaultValue}
        aria-invalid={Boolean(error)}
        aria-describedby={describedBy}
        className={formControlInputClasses()}
      />
      {error ? (
        <p id={errorId} className={formControlErrorTextClasses()} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Label + textarea with the same chrome as other form controls.
 */
export function FormTextareaField({
  id,
  label,
  hint,
  labelRequiredIndicator,
  error,
  name,
  placeholder,
  required,
  disabled,
  rows = 4,
  maxLength,
  defaultValue,
  "aria-describedby": ariaDescribedBy,
  className,
}: FormTextareaFieldProps) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy =
    [ariaDescribedBy, hintId, errorId].filter(Boolean).join(" ") || undefined;

  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <label htmlFor={id} className="label">
        {label}
        {labelRequiredIndicator && required && (
          <span className="ml-0.5 text-signal-red">*</span>
        )}
      </label>
      {hint ? (
        <p id={hintId} className="text-xs leading-relaxed text-fg-subtle">
          {hint}
        </p>
      ) : null}
      <textarea
        id={id}
        name={name}
        rows={rows}
        placeholder={placeholder}
        required={required}
        disabled={disabled}
        maxLength={maxLength}
        defaultValue={defaultValue}
        aria-invalid={Boolean(error)}
        aria-describedby={describedBy}
        className={formControlTextareaClasses()}
      />
      {error ? (
        <p id={errorId} className={formControlErrorTextClasses()} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
