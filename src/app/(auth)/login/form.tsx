"use client";
import { useActionState, useState } from "react";
import { signInAction, type ActionResult } from "@/app/actions";

export default function LoginForm({ allowSignup }: { allowSignup: boolean }) {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(signInAction, null);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="mode" value={mode} />
      <div><label className="label" htmlFor="email">Email</label><input id="email" name="email" type="email" required autoComplete="email" className="input" /></div>
      <div><label className="label" htmlFor="password">Password</label><input id="password" name="password" type="password" required minLength={8} autoComplete={mode === "signin" ? "current-password" : "new-password"} className="input" /></div>
      {state && !state.ok && <p className="text-sm text-red-600">{state.error}</p>}
      <button className="btn w-full" disabled={pending}>{pending ? "Please wait…" : mode === "signin" ? "Sign in" : "Create account"}</button>
      {allowSignup && <button type="button" className="w-full text-xs text-brand-600" onClick={() => setMode(mode === "signin" ? "signup" : "signin")}>{mode === "signin" ? "Need an account? Sign up" : "Have an account? Sign in"}</button>}
    </form>
  );
}
