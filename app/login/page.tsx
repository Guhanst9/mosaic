import { LoginForm } from "@/components/login-form";
import { getOperator } from "@/lib/server/auth";
import { redirect } from "next/navigation";

export const metadata = { title: "Operator sign in · MOSAIC" };

export default async function LoginPage() {
  if (await getOperator()) redirect("/dashboard");
  return <LoginForm />;
}
