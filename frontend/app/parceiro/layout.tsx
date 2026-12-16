"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Calculator, ChevronLeft, ChevronRight, FilePlus2, FileStack, LogOut, Menu, X } from "lucide-react";
import { clearSession, getUser } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { TemaToggle } from "@/components/tema-toggle";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/parceiro", label: "Meus precatórios", icon: FileStack },
  { href: "/parceiro/novo", label: "Enviar precatório", icon: FilePlus2 },
  { href: "/parceiro/calculadora", label: "Calculadora", icon: Calculator },
];

// "Meus precatórios" também fica marcado ao abrir um precatório (/parceiro/123).
function ativo(href: string, pathname: string): boolean {
  if (href === "/parceiro") return pathname === "/parceiro" || /^\/parceiro\/\d+/.test(pathname);
  return pathname === href || pathname.startsWith(href + "/");
}

function iniciais(nome: string): string {
  return nome.split(" ").filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join("");
}

// Mesmo menu lateral do painel do time (components/dashboard-shell.tsx), com só
// o que o parceiro usa: ele não vê nada do CRM nem das ferramentas internas.
export default function ParceiroLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [nome, setNome] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    setNome(getUser()?.name ?? null);
    setCollapsed(localStorage.getItem("sidebar:collapsed") === "1");
  }, []);

  useEffect(() => setMobileOpen(false), [pathname]);

  if (pathname === "/parceiro/entrar") return <>{children}</>;

  function toggleCollapsed() {
    setCollapsed((v) => {
      localStorage.setItem("sidebar:collapsed", v ? "0" : "1");
      return !v;
    });
  }

  function sair() {
    clearSession();
    router.push("/parceiro/entrar");
    router.refresh();
  }

  return (
    <div className="flex min-h-screen">
      {mobileOpen ? (
        <div className="fixed inset-0 z-30 bg-black/40 md:hidden" onClick={() => setMobileOpen(false)} />
      ) : null}

      <aside
        className={cn(
          "z-40 flex flex-col border-r bg-card transition-all duration-200",
          "fixed inset-y-0 left-0 md:sticky md:top-0 md:h-screen md:translate-x-0",
          collapsed ? "md:w-[74px]" : "md:w-64",
          "w-64",
          mobileOpen ? "translate-x-0" : "-translate-x-full"
        )}
      >
        <button
          onClick={toggleCollapsed}
          aria-label={collapsed ? "Expandir menu" : "Recolher menu"}
          className="absolute top-14 -right-3.5 z-50 hidden h-7 w-7 items-center justify-center rounded-full border bg-background text-muted-foreground shadow-sm transition-colors hover:bg-accent hover:text-foreground md:flex"
        >
          {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
        </button>

        <div className="flex h-16 items-center gap-3 border-b px-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/precatur-shield.png" alt="Precatur" className="h-9 w-9 flex-shrink-0 object-contain dark:invert" />
          {!collapsed ? (
            <span className="min-w-0 leading-tight">
              <span className="block truncate text-[15px] font-semibold tracking-tight">App Precatur</span>
              <span className="block truncate text-[11px] text-muted-foreground">Parceiros</span>
            </span>
          ) : null}
          <TemaToggle className={cn("ml-auto", collapsed && "md:hidden")} />
          <button
            className="rounded-md p-1.5 text-muted-foreground hover:bg-accent md:hidden"
            onClick={() => setMobileOpen(false)}
            aria-label="Fechar menu"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {collapsed ? (
          <div className="hidden justify-center border-b py-2 md:flex">
            <TemaToggle />
          </div>
        ) : null}

        <nav className="flex-1 space-y-1 overflow-y-auto p-3">
          {NAV.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              title={collapsed ? label : undefined}
              className={cn(
                "mb-1 flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors",
                collapsed && "md:justify-center md:px-0",
                ativo(href, pathname)
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:bg-accent hover:text-accent-foreground"
              )}
            >
              <Icon className="h-4 w-4 flex-shrink-0" />
              <span className={cn(collapsed && "md:hidden")}>{label}</span>
            </Link>
          ))}
        </nav>

        <div className="space-y-2 border-t p-3">
          <div
            title={collapsed ? nome ?? undefined : undefined}
            className={cn("flex items-center gap-3 rounded-md p-2", collapsed && "md:justify-center md:p-1.5")}
          >
            <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-semibold">
              {nome ? iniciais(nome) : "…"}
            </span>
            <span className={cn("min-w-0 leading-tight", collapsed && "md:hidden")}>
              <span className="block truncate text-sm font-medium">{nome ?? ""}</span>
              <span className="block truncate text-[11px] text-muted-foreground">Parceiro</span>
            </span>
          </div>
          <button
            onClick={sair}
            title={collapsed ? "Sair" : undefined}
            className={cn(
              "flex w-full items-center justify-center gap-2 rounded-md border px-3 py-2 text-sm font-medium text-muted-foreground transition-colors",
              "hover:border-red-200 hover:bg-red-50 hover:text-red-600",
              "dark:hover:border-red-900 dark:hover:bg-red-950/40 dark:hover:text-red-400",
              collapsed && "md:px-0"
            )}
          >
            <LogOut className="h-4 w-4 flex-shrink-0" />
            <span className={cn(collapsed && "md:hidden")}>Sair</span>
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col bg-secondary/40">
        <header className="sticky top-0 z-20 flex h-14 items-center border-b bg-background/80 px-4 backdrop-blur md:hidden">
          <Button variant="ghost" size="icon" onClick={() => setMobileOpen(true)} aria-label="Abrir menu">
            <Menu className="h-5 w-5" />
          </Button>
        </header>
        <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:py-8">{children}</main>
      </div>
    </div>
  );
}
