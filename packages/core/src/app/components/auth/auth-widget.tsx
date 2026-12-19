import { KeyRound, ShieldCheck, User as UserIcon } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { useLocale } from '@/lib/use-locale';
import { AdminDialog } from './admin-dialog';
import { useAuth } from './auth-context';
import { AuthDialog } from './auth-dialog';

export function AuthWidget({ compact = false }: { compact?: boolean }) {
  const { user, loading } = useAuth();
  const t = useLocale();
  const [authOpen, setAuthOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);

  if (loading) {
    return null;
  }

  if (user) {
    const isAdmin = user.role === 'admin';
    return (
      <>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setAdminOpen(true)}
          className="h-6 gap-1 px-2 text-[11px] font-medium text-foreground/80 hover:text-foreground"
          title={`Signed in as ${user.email} (${user.role})`}
        >
          {isAdmin ? (
            <ShieldCheck className="size-3.5 text-brand" />
          ) : (
            <UserIcon className="size-3.5 text-muted-foreground" />
          )}
          {!compact && (
            <span className="max-w-[100px] truncate">
              {isAdmin ? 'Admin' : user.email.split('@')[0]}
            </span>
          )}
        </Button>

        <AdminDialog open={adminOpen} onOpenChange={setAdminOpen} />
      </>
    );
  }

  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => setAuthOpen(true)}
        className="h-6 gap-1 px-2 text-[11px] font-medium text-muted-foreground hover:text-foreground"
        title={t.signIn.signIn}
      >
        <KeyRound className="size-3.5" />
        {!compact && <span>{t.signIn.signIn}</span>}
      </Button>

      <AuthDialog open={authOpen} onOpenChange={setAuthOpen} />
    </>
  );
}
