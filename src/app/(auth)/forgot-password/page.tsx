import { redirect } from "next/navigation";

export default function ForgotPasswordPage() {
  redirect("/login?error=password-login-retired");
}
