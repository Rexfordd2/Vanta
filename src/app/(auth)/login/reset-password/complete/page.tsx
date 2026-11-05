import { redirect } from "next/navigation";

export default function ResetPasswordCompletePage() {
  redirect("/login?error=password-login-retired");
}
