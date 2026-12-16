export type WebAuthRouteDecision = 'loading' | 'redirect_to_login' | 'redirect_to_home' | 'allow';

const PUBLIC_LEGAL_ROUTES = new Set(['/privacidade', '/termos']);
const PUBLIC_SHOWCASE_ROUTES = new Set(['/vitrine']);

export function normalizeWebPathname(pathname: string | null | undefined): string {
  if (!pathname) return '/';
  const trimmed = pathname.trim();
  if (!trimmed || trimmed === '/') return '/';
  return trimmed.replace(/\/+$/, '') || '/';
}

export function isPublicLegalRoute(pathname: string | null | undefined): boolean {
  return PUBLIC_LEGAL_ROUTES.has(normalizeWebPathname(pathname));
}

export function isPublicShowcaseRoute(pathname: string | null | undefined): boolean {
  return PUBLIC_SHOWCASE_ROUTES.has(normalizeWebPathname(pathname));
}

export function resolveWebAuthRouteDecision(input: {
  authLoading: boolean;
  isAuthenticated: boolean;
  pathname: string | null | undefined;
}): WebAuthRouteDecision {
  if (input.authLoading) {
    return 'loading';
  }

  const normalized = normalizeWebPathname(input.pathname);
  const isLoginRoute = normalized === '/login';

  if (input.isAuthenticated) {
    return isLoginRoute ? 'redirect_to_home' : 'allow';
  }

  return isLoginRoute ||
    PUBLIC_LEGAL_ROUTES.has(normalized) ||
    PUBLIC_SHOWCASE_ROUTES.has(normalized)
    ? 'allow'
    : 'redirect_to_login';
}
