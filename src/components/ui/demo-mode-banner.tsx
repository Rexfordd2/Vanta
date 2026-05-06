export function DemoModeBanner() {
  if (process.env.NEXT_PUBLIC_DEMO_MODE !== "true") {
    return null;
  }

  return (
    <div className="w-full border-b border-signal-amber/40 bg-signal-amber/10 px-4 py-2 text-center text-xs text-signal-amber">
      DEMO MODE ACTIVE — auth and route protections are bypassed for preview behavior.
    </div>
  );
}
