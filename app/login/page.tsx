import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthForm } from "@/components/auth-form";
import { getCurrentUser, safeNextPath } from "@/lib/auth";
import { isGoogleOAuthConfigured } from "@/lib/google-oauth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in to your private Clipnest video library.",
};

type LoginPageProps = {
  searchParams: Promise<{ next?: string | string[]; error?: string | string[] }>;
};

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const next = safeNextPath(typeof params.next === "string" ? params.next : "/");
  const user = await getCurrentUser();
  if (user) redirect(next);

  return (
    <AuthForm
      mode="login"
      next={next}
      errorCode={typeof params.error === "string" ? params.error : null}
      googleEnabled={isGoogleOAuthConfigured()}
    />
  );
}
