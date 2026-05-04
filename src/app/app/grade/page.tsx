import { Suspense } from "react";
import { GradeClipScreen } from "@/components/athlete/grade-clip-screen";

export const metadata = { title: "Grade a Clip" };

export default function GradeClipPage() {
  return (
    <Suspense>
      <GradeClipScreen />
    </Suspense>
  );
}
