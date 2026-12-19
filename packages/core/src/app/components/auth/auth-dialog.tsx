import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useLocale } from '@/lib/use-locale';
import { SignInPanel } from './sign-in-panel';

export function AuthDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useLocale().signIn;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[380px] p-6">
        <DialogHeader>
          <DialogTitle className="font-heading text-lg font-bold tracking-tight">
            {t.title}
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            {t.subtitle}
          </DialogDescription>
        </DialogHeader>
        <div className="mt-2">
          <SignInPanel />
        </div>
      </DialogContent>
    </Dialog>
  );
}
