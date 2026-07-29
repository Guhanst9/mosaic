import { LoginForm } from "@/components/login-form";
import { getOperator } from "@/lib/server/auth";
import { redirect } from "next/navigation";

export const metadata = { title: "Seattle U operator sign in · MOSAIC" };

export default async function SeattleULoginPage() {
  if (await getOperator()) redirect("/dashboard");
  return <LoginForm campus="seattleu" />;
}
