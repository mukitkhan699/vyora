export type AuthMode = 'signin' | 'register' | 'forgot';

export function getInitialAuthMode(pathname: string): AuthMode {
  const normalizedPath = pathname.length > 1
    ? pathname.replace(/\/+$/, '')
    : pathname;

  return normalizedPath === '/register' ? 'register' : 'signin';
}
