import { isAuthConfigured, authConfigurationMessage } from "@/lib/command-center-auth";
import LoginForm from "./login-form";

export const dynamic = "force-dynamic";

export default function LoginPage() {
  const configured = isAuthConfigured();
  return <main className="flex min-h-screen items-center justify-center bg-[#0d1117] px-4 text-[#e6edf3]">
    <section className="w-full max-w-sm rounded-lg border border-[#30363d] bg-[#161b22] p-6 shadow-xl">
      <h1 className="text-xl font-semibold">Maverick Command Center</h1>
      {configured ? <LoginForm /> : <p className="mt-4 rounded-md border border-[#9e6a03] bg-[#2d220f] p-3 text-sm text-[#d29922]">{authConfigurationMessage()}</p>}
    </section>
  </main>;
}
