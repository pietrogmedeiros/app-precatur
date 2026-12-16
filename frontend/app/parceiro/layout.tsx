"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Calculator, FileStack, LogOut } from "lucide-react";
import { clearSession, getUser } from "@/lib/auth";
import { LogoPrecatur } from "@/components/logo";
import { TemaToggle } from "@/components/tema-toggle";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/parceiro", label: "Meus precatórios", icon: FileStack },
  { href: "/parceiro/calculadora", label: "Calculadora", icon: Calculator },
];

// A área do parceiro tem casca própria, mais simples que o painel do time: ele
// não vê nada do CRM nem das ferramentas internas.
export default function ParceiroLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [nome, setNome] = useState<string | null>(null);
  useEffect(() => setNome(getUser()?.name ?? null), []);

  if (pathname === "/parceiro/entrar") return <>{children}</>;

  function sair() {
    clearSession();
    router.push("/parceiro/entrar");
    router.refresh();
  }

  return (
    <div className="min-h-screen bg-secondary/40">
      <header className="border-b bg-background">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-3 px-4 py-3">
          <Link href="/parceiro" className="flex items-center gap-2">
            <LogoPrecatur className="h-8 w-auto" />
            <span className="hidden text-sm font-medium text-muted-foreground sm:inline">Parceiros</span>
          </Link>
          <nav className="order-3 flex w-full gap-1 sm:order-none sm:ml-6 sm:w-auto">
            {NAV.map(({ href, label, icon: Icon }) => {
              const ativo = href === "/parceiro"
                ? pathname === "/parceiro" || /^\/parceiro\/(\d+|novo)/.test(pathname)
                : pathname.startsWith(href);
              return (
                <Link key={href} href={href}
                  className={cn("flex items-center gap-2 rounded-md px-3 py-1.5 text-sm",
                    ativo ? "bg-secondary font-medium" : "text-muted-foreground hover:bg-secondary/60")}>
                  <Icon className="h-4 w-4" />
                  {label}
                </Link>
              );
            })}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            {nome ? <span className="hidden text-sm text-muted-foreground md:inline">{nome}</span> : null}
            <TemaToggle />
            <button onClick={sair} className="flex items-center gap-1.5 rounded-md px-2 py-1.5 text-sm text-muted-foreground hover:bg-secondary">
              <LogOut className="h-4 w-4" /> Sair
            </button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-6 sm:py-8">{children}</main>
    </div>
  );
}
