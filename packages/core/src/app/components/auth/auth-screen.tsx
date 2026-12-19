import { Sparkles } from 'lucide-react';
import { useLocale } from '@/lib/use-locale';
import { SignInPanel } from './sign-in-panel';

export function AuthScreen() {
  const t = useLocale().signIn;
  return (
    <div className="relative flex min-h-dvh w-full items-center justify-center bg-background px-4 py-12 text-foreground">
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <div className="size-[420px] rounded-full bg-primary/5 blur-[120px]" />
      </div>

      <div className="relative w-full max-w-[400px] rounded-2xl border border-border/80 bg-card p-8 shadow-2xl">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-3 flex size-12 items-center justify-center rounded-xl border border-primary/20 bg-primary/10 text-primary">
            <Sparkles className="size-6" />
          </div>
          <h1 className="font-heading text-2xl font-bold tracking-tight">{t.title}</h1>
          <p className="mt-1.5 text-xs text-muted-foreground">{t.subtitle}</p>
        </div>
        <SignInPanel />
      </div>
    </div>
  );
}
