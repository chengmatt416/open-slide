import { Check, Copy, KeyRound, LogOut, Plus, Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { type InviteCode, useAuth } from './auth-context';

export function AdminDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { user, logout, listInvites, createInvite, getMcpToken } = useAuth();
  const [tab, setTab] = useState<'invites' | 'mcp'>('invites');

  const [invites, setInvites] = useState<InviteCode[]>([]);
  const [loadingInvites, setLoadingInvites] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const [mcpToken, setMcpToken] = useState<string | null>(null);
  const [copiedMcp, setCopiedMcp] = useState<string | null>(null);
  const [loadingMcp, setLoadingMcp] = useState(false);

  const isAdmin = user?.role === 'admin';

  useEffect(() => {
    if (open && isAdmin) {
      setLoadingInvites(true);
      listInvites()
        .then(setInvites)
        .catch(() => {})
        .finally(() => setLoadingInvites(false));
    }
  }, [open, isAdmin, listInvites]);

  const handleCreateInvite = async () => {
    try {
      const newCode = await createInvite();
      setInvites((prev) => [newCode, ...prev]);
      copyToClipboard(newCode.code, 'invite');
    } catch (err: unknown) {
      alert((err as Error).message || 'Failed to create activation code');
    }
  };

  const copyToClipboard = (text: string, type: 'invite' | 'mcp' | 'cursor' | 'claude') => {
    navigator.clipboard.writeText(text);
    if (type === 'invite') {
      setCopiedCode(text);
      setTimeout(() => setCopiedCode(null), 2000);
    } else {
      setCopiedMcp(type);
      setTimeout(() => setCopiedMcp(null), 2000);
    }
  };

  const handleGenerateMcpToken = async () => {
    setLoadingMcp(true);
    try {
      const res = await getMcpToken();
      setMcpToken(res.token);
    } catch (err: unknown) {
      alert((err as Error).message || 'Failed to generate token');
    } finally {
      setLoadingMcp(false);
    }
  };

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://open-slide.dev';
  const mcpEndpoint = `${origin}/mcp`;

  const cursorConfig = JSON.stringify(
    {
      mcpServers: {
        'open-slide': {
          url: mcpEndpoint,
          headers: {
            Authorization: `Bearer ${mcpToken || '<YOUR_OAUTH_TOKEN>'}`,
          },
        },
      },
    },
    null,
    2,
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[480px] p-6">
        <DialogHeader>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <DialogTitle className="font-heading text-lg font-bold tracking-tight">
                Account & Developer Access
              </DialogTitle>
              {isAdmin && (
                <Badge variant="outline" className="text-[10px] uppercase font-semibold">
                  Admin
                </Badge>
              )}
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={async () => {
                await logout();
                onOpenChange(false);
              }}
              className="text-xs text-muted-foreground hover:text-destructive"
            >
              <LogOut className="mr-1 size-3.5" />
              Sign Out
            </Button>
          </div>
          <DialogDescription className="text-xs text-muted-foreground">
            Signed in as <strong className="font-medium text-foreground">{user?.email}</strong>
          </DialogDescription>
        </DialogHeader>

        <Tabs
          value={tab}
          onValueChange={(v) => {
            if (v === 'invites' || v === 'mcp') setTab(v);
          }}
          className="mt-2"
        >
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="invites">Activation Codes (啟用碼)</TabsTrigger>
            <TabsTrigger value="mcp">MCP & AI Agents</TabsTrigger>
          </TabsList>

          <TabsContent value="invites" className="mt-4">
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-xs font-semibold text-foreground">
                    Registration Activation Codes
                  </h4>
                  <p className="text-[11px] text-muted-foreground">
                    New people create an account with a code. Not needed when single sign-on is on.
                  </p>
                </div>
                {isAdmin && (
                  <Button size="sm" onClick={handleCreateInvite} className="h-7 text-xs">
                    <Plus className="mr-1 size-3.5" />
                    Issue Code (發行)
                  </Button>
                )}
              </div>

              <div className="max-h-[220px] overflow-y-auto rounded-[6px] border border-border bg-muted/40 p-2">
                {loadingInvites ? (
                  <div className="py-6 text-center text-xs text-muted-foreground">
                    Loading codes...
                  </div>
                ) : invites.length === 0 ? (
                  <div className="py-6 text-center text-xs text-muted-foreground">
                    No activation codes generated yet. Click "Issue Code" above!
                  </div>
                ) : (
                  <div className="flex flex-col gap-1.5">
                    {invites.map((inv) => (
                      <div
                        key={inv.code}
                        className="flex items-center justify-between rounded-[5px] bg-background px-2.5 py-1.5 border border-border/60 text-xs font-mono"
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-foreground tracking-wider">
                            {inv.code}
                          </span>
                          {inv.used ? (
                            <Badge variant="secondary" className="text-[10px]">
                              Used by {inv.usedBy}
                            </Badge>
                          ) : (
                            <Badge
                              variant="outline"
                              className="text-[10px] text-emerald-500 border-emerald-500/30"
                            >
                              Active (未使用)
                            </Badge>
                          )}
                        </div>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-6 text-muted-foreground hover:text-foreground"
                          onClick={() => copyToClipboard(inv.code, 'invite')}
                          title="Copy Code"
                        >
                          {copiedCode === inv.code ? (
                            <Check className="size-3.5 text-emerald-500" />
                          ) : (
                            <Copy className="size-3.5" />
                          )}
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </TabsContent>

          <TabsContent value="mcp" className="mt-4">
            <div className="flex flex-col gap-3">
              <div>
                <h4 className="text-xs font-semibold text-foreground">
                  Model Context Protocol (MCP)
                </h4>
                <p className="text-[11px] text-muted-foreground">
                  Connect Cursor, Claude Desktop, or Claude Code to open-slide via OAuth 2.0.
                </p>
              </div>

              {!mcpToken ? (
                <div className="rounded-[6px] border border-border bg-muted/30 p-4 text-center">
                  <KeyRound className="mx-auto mb-2 size-6 text-muted-foreground" />
                  <p className="text-xs text-muted-foreground mb-3">
                    Generate an OAuth Bearer token to authorize your AI Coding Agent.
                  </p>
                  <Button size="sm" onClick={handleGenerateMcpToken} disabled={loadingMcp}>
                    <Sparkles className="mr-1 size-3.5" />
                    {loadingMcp ? 'Generating...' : 'Generate MCP OAuth Token'}
                  </Button>
                </div>
              ) : (
                <div className="flex flex-col gap-2.5">
                  <div>
                    <label
                      htmlFor="mcp-token-display"
                      className="mb-1 block text-[11px] font-medium text-foreground/80"
                    >
                      OAuth Bearer Token:
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        id="mcp-token-display"
                        readOnly
                        value={mcpToken}
                        className="h-7 flex-1 rounded-[5px] border border-border bg-background px-2 font-mono text-[11px] text-foreground outline-none"
                      />
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs"
                        onClick={() => copyToClipboard(mcpToken, 'mcp')}
                      >
                        {copiedMcp === 'mcp' ? (
                          <>
                            <Check className="mr-1 size-3 text-emerald-500" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="mr-1 size-3" />
                            Copy
                          </>
                        )}
                      </Button>
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[11px] font-medium text-foreground/80">
                        Cursor MCP Config (.cursor/mcp.json):
                      </span>
                      <button
                        type="button"
                        onClick={() => copyToClipboard(cursorConfig, 'cursor')}
                        className="text-[11px] text-brand-soft hover:underline flex items-center gap-1"
                      >
                        {copiedMcp === 'cursor' ? (
                          <Check className="size-3 text-emerald-500" />
                        ) : (
                          <Copy className="size-3" />
                        )}
                        {copiedMcp === 'cursor' ? 'Copied' : 'Copy JSON'}
                      </button>
                    </div>
                    <pre className="max-h-[100px] overflow-x-auto rounded-[5px] border border-border bg-background p-2 font-mono text-[10px] text-muted-foreground">
                      {cursorConfig}
                    </pre>
                  </div>
                </div>
              )}
            </div>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
