import { Badge } from "@/components/ui/badge";

interface LegalSection {
  title: string;
  body: string[];
}

export function LegalPage({
  label,
  title,
  intro,
  sections,
}: {
  label: string;
  title: string;
  intro: string;
  sections: LegalSection[];
}) {
  return (
    <section className="mx-auto flex w-full max-w-4xl flex-col gap-10 px-6 py-16">
      <div>
        <Badge variant="default" className="mb-4">
          {label}
        </Badge>
        <h1 className="text-4xl font-bold text-vanta-white sm:text-5xl">{title}</h1>
        <p className="mt-4 max-w-3xl text-base leading-relaxed text-vanta-ash">
          {intro}
        </p>
      </div>

      <div className="grid gap-5">
        {sections.map((section) => (
          <section key={section.title} className="surface p-6">
            <h2 className="text-xl text-vanta-white">{section.title}</h2>
            <div className="mt-4 flex flex-col gap-4">
              {section.body.map((paragraph) => (
                <p key={paragraph} className="text-sm leading-relaxed text-vanta-ash">
                  {paragraph}
                </p>
              ))}
            </div>
          </section>
        ))}
      </div>
    </section>
  );
}
