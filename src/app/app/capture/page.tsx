import { Suspense } from "react";
import { AthleteCaptureScreen } from "@/components/athlete/demo-screens";

export const metadata = { title: "Capture" };

export default function CapturePage() {
  return (
    <Suspense>
      <AthleteCaptureScreen />
    </Suspense>
  );
}
