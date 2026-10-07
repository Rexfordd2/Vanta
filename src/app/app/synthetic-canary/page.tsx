import { redirect } from "next/navigation";
import { runAthleteHouzeSyntheticCanaryAction } from "@/app/app/actions";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export const metadata = { title: "Synthetic Canary" };

async function runSyntheticCanary() {
  "use server";
  const result = await runAthleteHouzeSyntheticCanaryAction();
  redirect(`/app/result/${result.repCaptureId}`);
}

export default function SyntheticCanaryPage() {
  return (
    <>
      <AthleteHeader
        title="Synthetic Canary"
        back={{ href: "/app", label: "Today" }}
      />
      <main className="app-athlete-track flex flex-1 flex-col px-4 py-8">
        <Card className="space-y-4 p-5 sm:p-6">
          <div>
            <p className="label mb-1">Operator verification</p>
            <h1 className="text-lg font-semibold text-fg">
              Run the Athlete Houze synthetic canary
            </h1>
            <p className="text-caption mt-2 max-w-prose">
              Creates one model-only synthetic assessment through Vanta&apos;s
              authenticated persistence and reporting path. The server rejects
              every account except the exact configured canary UUID.
            </p>
          </div>
          <form action={runSyntheticCanary}>
            <Button type="submit" variant="primary" size="lg">
              Run synthetic canary
            </Button>
          </form>
        </Card>
      </main>
    </>
  );
}
