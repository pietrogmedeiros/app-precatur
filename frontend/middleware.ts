import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

// Protect every route except /login. Auth state is the presence of the `token`
// cookie (set client-side after a successful login).
export function middleware(req: NextRequest) {
  const token = req.cookies.get("token")?.value;
  const role = req.cookies.get("role")?.value;
  const { pathname } = req.nextUrl;
  const isLogin = pathname === "/login" || pathname === "/parceiro/entrar";
  const naAreaDoParceiro = pathname === "/parceiro" || pathname.startsWith("/parceiro/");
  // Formulário de captação: aberto por link, sem login (é o cedente quem envia).
  const isPublico = ["/enviar", "/calcular", "/recuperar", "/redefinir"].includes(pathname);

  if (!token && !isLogin && !isPublico) {
    const url = req.nextUrl.clone();
    url.pathname = naAreaDoParceiro ? "/parceiro/entrar" : "/login";
    return NextResponse.redirect(url);
  }

  const home = role === "parceiro" ? "/parceiro" : role === "juridico" ? "/mural" : "/sales";

  // Parceiro só anda pela própria área (a API aplica a mesma trava), e o time
  // interno não tem o que fazer nela: o cadastro de parceiros fica em /parceiros.
  if (token && role === "parceiro" && !naAreaDoParceiro) {
    const url = req.nextUrl.clone();
    url.pathname = "/parceiro";
    return NextResponse.redirect(url);
  }
  if (token && role !== "parceiro" && naAreaDoParceiro && pathname !== "/parceiro/entrar") {
    const url = req.nextUrl.clone();
    url.pathname = home;
    return NextResponse.redirect(url);
  }

  if (token && isLogin) {
    const url = req.nextUrl.clone();
    url.pathname = home;
    return NextResponse.redirect(url);
  }

  // Jurídico acessa o mural, a Precificação e a Pré-Análise (a API aplica a
  // mesma regra). A Pré-Análise entra porque é a ferramenta DELE: barrá-la aqui
  // barraria justamente quem a usa o dia inteiro.
  const juridicoOk = ["/mural", "/precificacao", "/pre-analise", "/alfred", "/enviar",
                      "/calcular", "/recuperar", "/redefinir"];
  if (token && role === "juridico" && !juridicoOk.some((p) => pathname.startsWith(p))) {
    const url = req.nextUrl.clone();
    url.pathname = "/mural";
    return NextResponse.redirect(url);
  }

  // /users e /parceiros (cadastro) são só do admin (o backend aplica o mesmo).
  if (token && (pathname.startsWith("/users") || pathname.startsWith("/parceiros")) && role !== "admin") {
    const url = req.nextUrl.clone();
    url.pathname = home;
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = {
  // Skip Next internals, static assets, and the /api proxy (auth is enforced by
  // the backend on those routes — the middleware must not redirect them).
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
