import { Suspense } from "react";
import { BRAND } from "@/config/brand";
import { AthleteFlowErrorBoundary } from "@/components/athlete/athlete-flow-error-boundary";
import { GradeClipScreen } from "@/components/athlete/grade-clip-screen";

export const metadata = { title: BRAND.nav.athlete.grade };

export default function GradeClipPage() {
  return (
    <Suspense>
      <AthleteFlowErrorBoundary context="grade">
        <GradeClipScreen />
      </AthleteFlowErrorBoundary>
    </Suspense>
  );
}
