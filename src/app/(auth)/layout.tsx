import { redirect } from "next/navigation";
import { Brand } from "@/components/brand";
import { currentAccount } from "@/lib/auth";
import "../site.css";
import "../site-dark.css";

export const dynamic = "force-dynamic";

export default async function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  if (await currentAccount()) redirect("/app");
  return (
    <div className="site auth-page">
      <header className="site-header">
        <Brand />
      </header>
      <div className="auth-split">
        {/* Pixabay illustration (Pixabay Content License). */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="auth-art" src="/characters/login.webp" alt="" />
        <main className="auth-card">{children}</main>
      </div>
    </div>
  );
}
