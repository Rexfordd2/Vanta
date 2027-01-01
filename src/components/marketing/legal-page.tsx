import { Fragment } from "react";
import type { Route } from "next";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";

interface LegalSection {
  title: string;
  body: string[];
}

const PAGE_PATH = /(\/(?:privacy|terms|video-data-use|beta-consent|support|forgot-password))(?![\w-])/;

const PAGE_NAMES: Record<string, string> = {
  "/privacy": "Privacy",
  "/terms": "Terms",
  "/video-data-use": "Video & data use",
  "/beta-consent": "Beta consent",
  "/support": "Support",
  "/forgot-password": "Reset password",
};

/** Turns page paths such as /support written in the copy into named links. */
function withPageLinks(text: string) {
  return text.split(PAGE_PATH).map((part, index) =>
    index % 2 === 1 ? (
      <Link
        key={index}
        href={part as Route}
        className="text-vanta-white underline underline-offset-4 hover:text-vanta-ash"
      >
        {PAGE_NAMES[part] ?? part}
      </Link>
    ) : (
      <Fragment key={index}>{part}</Fragment>
    )
  );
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
                  {withPageLinks(paragraph)}
                </p>
              ))}
            </div>
          </section>
        ))}
      </div>
    </section>
  );
}
