import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  isPublicLegalRoute,
  normalizeWebPathname,
  resolveWebAuthRouteDecision,
} from './auth-routing.ts';

describe('normalizeWebPathname', () => {
  it('normalizes empty, root, and trailing-slash paths', () => {
    assert.equal(normalizeWebPathname(undefined), '/');
    assert.equal(normalizeWebPathname(null), '/');
    assert.equal(normalizeWebPathname(''), '/');
    assert.equal(normalizeWebPathname('/'), '/');
    assert.equal(normalizeWebPathname('/login/'), '/login');
    assert.equal(normalizeWebPathname('/books//'), '/books');
  });
});

describe('resolveWebAuthRouteDecision', () => {
  it('returns loading while auth state is initializing', () => {
    assert.equal(
      resolveWebAuthRouteDecision({ authLoading: true, isAuthenticated: false, pathname: '/' }),
      'loading',
    );
    assert.equal(
      resolveWebAuthRouteDecision({ authLoading: true, isAuthenticated: true, pathname: '/login' }),
      'loading',
    );
  });

  it('redirects unauthenticated users to /login from any protected route', () => {
    for (const pathname of [
      '/',
      '/books',
      '/bible',
      '/media',
      '/collections',
      '/reading',
      '/account',
    ]) {
      assert.equal(
        resolveWebAuthRouteDecision({ authLoading: false, isAuthenticated: false, pathname }),
        'redirect_to_login',
      );
    }
    assert.equal(
      resolveWebAuthRouteDecision({
        authLoading: false,
        isAuthenticated: false,
        pathname: '/login',
      }),
      'allow',
    );
    assert.equal(
      resolveWebAuthRouteDecision({
        authLoading: false,
        isAuthenticated: false,
        pathname: '/login/',
      }),
      'allow',
    );
    for (const legalPath of ['/privacidade', '/privacidade/', '/termos', '/termos/']) {
      assert.equal(isPublicLegalRoute(legalPath), true);
      assert.equal(
        resolveWebAuthRouteDecision({
          authLoading: false,
          isAuthenticated: false,
          pathname: legalPath,
        }),
        'allow',
      );
    }
    assert.equal(isPublicLegalRoute('/books'), false);
  });

  it('redirects authenticated users away from /login to / and allows protected and legal routes', () => {
    assert.equal(
      resolveWebAuthRouteDecision({
        authLoading: false,
        isAuthenticated: true,
        pathname: '/login',
      }),
      'redirect_to_home',
    );
    assert.equal(
      resolveWebAuthRouteDecision({
        authLoading: false,
        isAuthenticated: true,
        pathname: '/login/',
      }),
      'redirect_to_home',
    );
    for (const pathname of [
      '/',
      '/books',
      '/bible',
      '/media',
      '/collections',
      '/reading',
      '/account',
      '/privacidade',
      '/privacidade/',
      '/termos',
      '/termos/',
    ]) {
      assert.equal(
        resolveWebAuthRouteDecision({ authLoading: false, isAuthenticated: true, pathname }),
        'allow',
      );
    }
  });
});
