"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { BarChart3, Users, ChevronLeft, ChevronRight, LogOut, Menu, X, UserCog,
  Handshake, FileText, KeyRound, UserRound, MessageSquareText, Calculator, ClipboardList, Inbox, Scale, Database, Calculator as CalcIcon, FileSignature } from "lucide-react";
import { cn } from "@/lib/utils";
import { clearSession, getUser, roleLabel, type SessionUser } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { TemaToggle } from "@/components/tema-toggle";
import { NovidadeTema } from "@/components/novidade-tema";

const DASHBOARD_NAV = [
  { href: "/sales", label: "Dados Sales", icon: BarChart3 },
];

const PROPOSAL_NAV = [
  { href: "/mural", label: "Mural", icon: ClipboardList },
  { href: "/proposta", label: "Gerar Proposta", icon: FileText },
  { href: "/termo-vista", label: "Termo de Vista", icon: FileSignature },
  { href: "/contrato-cessao", label: "Contrato Preliminar", icon: FileText },
  // Tabela de preço + calculadora + simulador: une as duas ferramentas avulsas.
  { href: "/precificacao", label: "Precificação", icon: Calculator },
  // Pré-Análise: motor determinístico de precatórios (cálculo + leitura dos PDFs).
  { href: "/pre-analise", label: "Pré-Análise", icon: Scale },
  // Alfred: a base de consulta — fila, devedor e projeção de pagamento.
  { href: "/alfred", label: "Alfred", icon: Database },
];

// Captação — o que chega pelo formulário público (/enviar).
const CAPTACAO_NAV = [
  { href: "/captacao", label: "Envios de cedentes", icon: Inbox },
  { href: "/simulacoes", label: "Simulações", icon: CalcIcon },
];

// Wiki Sales — base de conhecimento do time comercial. Por enquanto só Follow-up.
const WIKI_NAV = [{ href: "/wiki/follow-up", label: "Follow-up", icon: MessageSquareText }];

const ADMIN_NAV = [
  { href: "/users", label: "Usuários", icon: UserCog },
  { href: "/parceiros", label: "Parceiros", icon: Handshake },
];

// Perfil Jurídico: o mural é a porta de entrada, com a Precificação ao lado.
const JURIDICO_NAV = [
  { href: "/mural", label: "Mural", icon: ClipboardList },
  { href: "/precificacao", label: "Precificação", icon: Calculator },
  { href: "/pre-analise", label: "Pré-Análise", icon: Scale },
  { href: "/alfred", label: "Alfred", icon: Database },
];

// Marca d'água do fundo por tela: o escudo da casa nas telas que fecham negócio;
// o guilhoché, mais discreto, nas de apoio.
const TELAS_COM_ESCUDO = ["/sales", "/proposta", "/termo-vista", "/contrato-cessao", "/precificacao", "/mural", "/pre-analise", "/alfred"];

function fundoDaRota(pathname: string): string {
  return TELAS_COM_ESCUDO.some((r) => pathname === r || pathname.startsWith(r + "/"))
    ? "escudo"
    : "guilhoche";
}

function initials(name: string): string {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
}

export function DashboardShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [user, setUser] = useState<SessionUser | null>(null);


  // Restore collapse preference and session user (client only).
  useEffect(() => {
    setCollapsed(localStorage.getItem("sidebar:collapsed") === "1");
    setUser(getUser());
    const recarrega = () => setUser(getUser());
    window.addEventListener("perfil-atualizado", recarrega);
    return () => window.removeEventListener("perfil-atualizado", recarrega);
  }, []);

  const isAdmin = user?.role === "admin";
  // Jurídico só tem a Precificação: os demais grupos somem do menu (o middleware
  // e a API barram o acesso direto por URL).
  const isJuridico = user?.role === "juridico";

  function toggleCollapsed() {
    setCollapsed((v) => {
      const next = !v;
      localStorage.setItem("sidebar:collapsed", next ? "1" : "0");
      return next;
    });
  }

  // Close the mobile drawer whenever the route changes.
  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  function logout() {
    clearSession();
    router.push("/login");
    router.refresh();
  }

  return (
    <div className="flex min-h-screen">
      {/* Mobile backdrop */}
      {mobileOpen ? (
        <div
          className="no-print fixed inset-0 z-30 bg-black/40 md:hidden"
          onClick={() => setMobileOpen(false)}
        />
      ) : null}

      {/* Sidebar */}
      <aside
        className={cn(
          "no-print",
          "z-40 flex flex-col border-r bg-card transition-all duration-200",
          "fixed inset-y-0 left-0 md:sticky md:top-0 md:h-screen md:translate-x-0",
          collapsed ? "md:w-[74px]" : "md:w-64",
          "w-64",
          mobileOpen ? "translate-x-0" : "-translate-x-full"
        )}
      >
        {/* Collapse toggle — floating circle on the sidebar's right edge (desktop only) */}
        <button
          onClick={toggleCollapsed}
          aria-label={collapsed ? "Expandir menu" : "Recolher menu"}
          className="absolute top-14 -right-3.5 z-50 hidden h-7 w-7 items-center justify-center rounded-full border bg-background text-muted-foreground shadow-sm transition-colors hover:bg-accent hover:text-foreground md:flex"
        >
          {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
        </button>

        {/* Brand */}
        <div className="flex h-16 items-center gap-3 border-b px-4">
          {/* O escudo é arte preta sobre fundo transparente — no tema escuro
              ele some, então inverte. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/precatur-shield.png"
            alt="Precatur"
            className="h-9 w-9 flex-shrink-0 object-contain dark:invert"
          />
          {!collapsed ? (
            <span className="truncate text-[15px] font-semibold tracking-tight">App Precatur</span>
          ) : null}
          {/* Tema — canto superior direito do menu. Com o menu recolhido (74px)
              não sobra largura ao lado do escudo, e ele desce para a faixa logo
              abaixo, no mesmo lugar da tela. */}
          <TemaToggle className={cn("ml-auto", collapsed && "md:hidden")} />
          <button
            className="rounded-md p-1.5 text-muted-foreground hover:bg-accent md:hidden"
            onClick={() => setMobileOpen(false)}
            aria-label="Fechar menu"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Menu recolhido: o interruptor de tema ganha a própria faixa. */}
        {collapsed ? (
          <div className="hidden justify-center border-b py-2 md:flex">
            <TemaToggle />
          </div>
        ) : null}

        {/* Apresenta o tema escuro a quem ainda não viu. Recolhido não há onde
            encaixar o cartão — e o aviso espera o menu abrir. */}
        <div className={cn(collapsed && "md:hidden")}>
          <NovidadeTema />
        </div>

        {/* Nav */}
        <nav className="flex-1 space-y-1 overflow-y-auto p-3">
          {isJuridico ? (
            <NavGroup title="Consulta" items={JURIDICO_NAV} collapsed={collapsed} pathname={pathname} />
          ) : (
            <>
              <NavGroup title="Dashboard" items={DASHBOARD_NAV} collapsed={collapsed} pathname={pathname} />
              <NavGroup title="Proposta" items={PROPOSAL_NAV} collapsed={collapsed} pathname={pathname} />
              <NavGroup title="Captação" items={CAPTACAO_NAV} collapsed={collapsed} pathname={pathname} />
              <NavGroup title="Wiki - Sales" items={WIKI_NAV} collapsed={collapsed} pathname={pathname} />
            </>
          )}
          {isAdmin ? (
            <NavGroup
              title="Administração"
              items={ADMIN_NAV}
              collapsed={collapsed}
              pathname={pathname}
            />
          ) : null}

          {/* Meu Acesso — ações pessoais, disponíveis a qualquer usuário */}
          <div className="pb-1">
            <p
              className={cn(
                "px-3 pb-1 pt-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground",
                collapsed && "md:sr-only"
              )}
            >
              Meu Acesso
            </p>
            <NavGroup
              title=""
              items={[
                { href: "/perfil", label: "Meu perfil", icon: UserRound },
                { href: "/perfil#senha", label: "Trocar senha", icon: KeyRound },
              ]}
              collapsed={collapsed}
              pathname={pathname}
            />
          </div>
        </nav>

        {/* Rodapé do menu: quem está logado e a saída. Fica aqui, e não no topo
            da página, para o nome e a foto acompanharem a navegação. */}
        <div className="space-y-2 border-t p-3">
          <Link
            href="/perfil"
            title={collapsed ? user?.name ?? "Meu perfil" : undefined}
            className={cn(
              "flex items-center gap-3 rounded-md p-2 transition-colors hover:bg-accent",
              collapsed && "md:justify-center md:p-1.5"
            )}
          >
            <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center overflow-hidden rounded-full bg-secondary text-xs font-semibold">
              {user?.avatar ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={user.avatar} alt="" className="h-full w-full object-cover" />
              ) : user ? (
                initials(user.name)
              ) : (
                "…"
              )}
            </span>
            <span className={cn("min-w-0 leading-tight", collapsed && "md:hidden")}>
              <span className="block truncate text-sm font-medium">{user?.name ?? ""}</span>
              <span className="block truncate text-[11px] text-muted-foreground">
                {user ? roleLabel(user.role) : ""}
              </span>
            </span>
          </Link>

          <button
            onClick={logout}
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

        <div
          className={cn(
            "p-4 text-xs text-muted-foreground",
            collapsed && "md:hidden"
          )}
        >
          App Precatur · v1.0
        </div>
      </aside>

      {/* Main column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Header */}
        {/* Só no celular: abre o menu lateral. No desktop não sobra nada para
            esta barra, então ela some em vez de virar uma faixa vazia. */}
        <header className="no-print sticky top-0 z-20 flex h-14 items-center border-b bg-background/80 px-4 backdrop-blur md:hidden">
          <Button variant="ghost" size="icon" onClick={() => setMobileOpen(true)} aria-label="Abrir menu">
            <Menu className="h-5 w-5" />
          </Button>
        </header>

        <main className="flex-1" data-fundo={fundoDaRota(pathname)}>{children}</main>
      </div>

    </div>
  );
}

// Item de menu que dispara uma ação (não navega), com o mesmo visual do NavGroup.
function NavAction({
  label,
  icon: Icon,
  collapsed,
  onClick,
}: {
  label: string;
  icon: typeof Users;
  collapsed: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      title={collapsed ? label : undefined}
      className={cn(
        "mb-1 flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors",
        "text-muted-foreground hover:bg-accent hover:text-accent-foreground",
        collapsed && "md:justify-center md:px-0"
      )}
    >
      <Icon className="h-4 w-4 flex-shrink-0" />
      <span className={cn(collapsed && "md:hidden")}>{label}</span>
    </button>
  );
}

function NavGroup({
  title,
  items,
  collapsed,
  pathname,
}: {
  title: string;
  items: { href: string; label: string; icon: typeof Users }[];
  collapsed: boolean;
  pathname: string;
}) {
  return (
    <div className="pb-1">
      {title ? (
        <p
          className={cn(
            "px-3 pb-1 pt-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground",
            collapsed && "md:sr-only"
          )}
        >
          {title}
        </p>
      ) : null}
      {items.map(({ href, label, icon: Icon }) => {
        const active = pathname === href || pathname.startsWith(href + "/");
        return (
          <Link
            key={href}
            href={href}
            title={collapsed ? label : undefined}
            className={cn(
              "mb-1 flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors",
              collapsed && "md:justify-center md:px-0",
              active
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-accent hover:text-accent-foreground"
            )}
          >
            <Icon className="h-4 w-4 flex-shrink-0" />
            <span className={cn(collapsed && "md:hidden")}>{label}</span>
          </Link>
        );
      })}
    </div>
  );
}
