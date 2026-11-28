import LoginForm from "./form";
import { supabaseConfig } from "@/lib/env";

export default function LoginPage() {
  const cfg = supabaseConfig();
  return (
    <main className="flex min-h-screen items-center justify-center bg-navy-950 p-4">
      <div className="card w-full max-w-sm p-6">
        <div className="mb-1 text-lg font-semibold text-navy-900">FESTIVAL OS</div>
        <p className="mb-5 text-sm text-slate-500">Growth Command Centre — sign in to continue.</p>
        {"error" in cfg ? <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-800">{cfg.error}</p>
          : <LoginForm allowSignup={process.env.NEXT_PUBLIC_ALLOW_SIGNUP === "true"} />}
      </div>
    </main>
  );
}
