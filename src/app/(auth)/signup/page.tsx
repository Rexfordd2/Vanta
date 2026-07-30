import { SignupForm } from "./signup-form";

export const metadata = { title: "Create Account" };

interface Props {
  searchParams: Promise<{ error?: string }>;
}

export default async function SignupPage({ searchParams }: Props) {
  const { error } = await searchParams;
  return <SignupForm error={error} />;
}
