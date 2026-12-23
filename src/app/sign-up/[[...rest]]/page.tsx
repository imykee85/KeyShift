import { SignUp } from "@clerk/nextjs";
import Link from "next/link";
import { KeyField } from "@/components/KeyArt";

export default function Page() {
  return (
    <main className="auth">
      <KeyField seed="keyshift" tail="Q7aX" hot><Link className="brand" href="/"><span className="mark" aria-hidden="true" />KeyShift</Link><h1>Know every key.</h1></KeyField>
      <div className="auth-form"><SignUp /></div>
    </main>
  );
}
