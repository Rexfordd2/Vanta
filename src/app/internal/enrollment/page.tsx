import type { Metadata } from "next";
import { EnrollmentOperatorPanel } from "./enrollment-operator-panel";

export const metadata: Metadata = {
  title: "Enrollment — Internal",
  robots: { index: false, follow: false },
};

/**
 * Beta operator tooling for invite-only enrollment.
 * Admin session required via /internal middleware.
 * Never displays raw invitation tokens or invitee emails in this panel's list view.
 */
export default function InternalEnrollmentPage() {
  return (
    <div className="mx-auto max-w-3xl px-6 py-10">
      <h1 className="text-2xl font-bold text-vanta-white mb-2">
        Enrollment invitations
      </h1>
      <p className="text-vanta-smoke text-sm mb-8">
        Controlled-beta operator tools. Sends through the production Auth email
        path. Does not create admin accounts. Does not print invitation tokens.
      </p>
      <EnrollmentOperatorPanel />
    </div>
  );
}
