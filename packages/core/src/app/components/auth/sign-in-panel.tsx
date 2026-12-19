import { ArrowRight } from 'lucide-react';
import { type FormEvent, useEffect, useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { format, useLocale } from '@/lib/use-locale';
import { useAuth } from './auth-context';

type AuthConfig = { sso: { name: string } | null; passwordSignIn: boolean; contact: string | null };

let cached: Promise<AuthConfig> | null = null;

function loadAuthConfig(): Promise<AuthConfig> {
  cached ??= fetch('/api/auth/config', { credentials: 'include' })
    .then((res) => (res.ok ? (res.json() as Promise<AuthConfig>) : Promise.reject()))
    .catch(() => {
      cached = null;
      return { sso: null, passwordSignIn: true, contact: null };
    });
  return cached;
}

/** Sign-in controls for whichever method the server has set up: single sign-on or email and password. */
export function SignInPanel() {
  const t = useLocale().signIn;
  const { loginWithSSO, login, register } = useAuth();
  const id = useId();
  const [config, setConfig] = useState<AuthConfig | null>(null);
  const [mode, setMode] = useState<'signIn' | 'register'>('signIn');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void loadAuthConfig().then((next) => {
      if (live) setConfig(next);
    });
    return () => {
      live = false;
    };
  }, []);

  if (!config) {
    return <p className="py-6 text-center text-xs text-muted-foreground">{t.loading}</p>;
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const result =
      mode === 'signIn' ? await login(email, password) : await register(email, password, code);
    setBusy(false);
    if (!result.ok) setError(result.error || t.failed);
  };

  return (
    <div className="space-y-4">
      {config.sso ? (
        <Button
          size="lg"
          onClick={() => {
            setBusy(true);
            loginWithSSO();
          }}
          disabled={busy}
          className="group flex h-11 w-full items-center justify-center gap-2 rounded-xl font-medium"
        >
          <span>{format(busy ? t.ssoRedirecting : t.ssoButton, { name: config.sso.name })}</span>
          <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
        </Button>
      ) : config.passwordSignIn ? (
        <form onSubmit={submit} className="space-y-3">
          <label htmlFor={`${id}-email`} className="block space-y-1.5 text-xs font-medium">
            <span>{t.email}</span>
            <Input
              id={`${id}-email`}
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <label htmlFor={`${id}-password`} className="block space-y-1.5 text-xs font-medium">
            <span>{t.password}</span>
            <Input
              id={`${id}-password`}
              type="password"
              autoComplete={mode === 'signIn' ? 'current-password' : 'new-password'}
              required
              minLength={mode === 'register' ? 8 : undefined}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          {mode === 'register' && (
            <label htmlFor={`${id}-code`} className="block space-y-1.5 text-xs font-medium">
              <span>{t.activationCode}</span>
              <Input
                id={`${id}-code`}
                required
                autoCapitalize="characters"
                autoComplete="off"
                placeholder="OPEN-XXXX-XXXX"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </label>
          )}
          {error && (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          )}
          <Button type="submit" size="lg" disabled={busy} className="h-11 w-full rounded-xl">
            {mode === 'signIn'
              ? busy
                ? t.signingIn
                : t.signIn
              : busy
                ? t.creatingAccount
                : t.createAccount}
          </Button>
          <button
            type="button"
            className="w-full text-center text-xs text-muted-foreground hover:text-foreground"
            onClick={() => {
              setMode(mode === 'signIn' ? 'register' : 'signIn');
              setError(null);
            }}
          >
            {mode === 'signIn' ? t.toRegister : t.toSignIn}
          </button>
        </form>
      ) : (
        <p className="text-center text-xs text-muted-foreground">{t.unavailable}</p>
      )}

      {config.contact && (
        <p className="text-center text-[11px] text-muted-foreground">
          {t.contact}{' '}
          <a href={`mailto:${config.contact}`} className="text-foreground hover:underline">
            {config.contact}
          </a>
        </p>
      )}
    </div>
  );
}
