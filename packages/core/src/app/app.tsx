import config from 'virtual:open-slide/config';
import { BrowserRouter, Outlet, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './components/auth/auth-context';
import { AuthScreen } from './components/auth/auth-screen';
import { ErrorBoundary } from './components/error-boundary';
import { Toaster } from './components/ui/sonner';
import { TooltipProvider } from './components/ui/tooltip';
import { WhatsNewDialog } from './components/update/whats-new-dialog';
import { DesktopBridge } from './lib/desktop';
import { useLocale } from './lib/use-locale';
import { AssetsPage } from './routes/assets';
import { Embed } from './routes/embed';
import { Home } from './routes/home';
import { HomeShell } from './routes/home-shell';
import { Live } from './routes/live';
import { Presenter } from './routes/presenter';
import { Preview } from './routes/preview';
import { SharedPresent } from './routes/shared-present';
import { Slide } from './routes/slide';
import { ThemeDetailPage, ThemesGalleryPage } from './routes/themes';

export function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter basename={import.meta.env.BASE_URL}>
        {/* One app-wide provider so adjacent tooltips group: after the first
            opens, moving along a toolbar shows the rest instantly. */}
        <TooltipProvider delay={200}>
          <ErrorBoundary>
            <Routes>
              <Route path="/live/:roomId" element={<Live />} />
              <Route path="/p/:shareToken" element={<SharedPresent />} />
              <Route element={<AuthBoundary />}>
                {config.build.showSlideBrowser && (
                  <Route element={<HomeShell />}>
                    <Route path="/" element={<Home />} />
                    <Route path="/themes" element={<ThemesGalleryPage />} />
                    <Route path="/themes/:themeId" element={<ThemeDetailPage />} />
                    <Route path="/assets" element={<AssetsPage />} />
                  </Route>
                )}
                <Route path="/s/:slideId" element={<Slide />} />
                <Route path="/s/:slideId/presenter" element={<Presenter />} />
                <Route path="/s/:slideId/embed" element={<Embed />} />
                <Route path="/s/:slideId/preview" element={<Preview />} />
                <Route path="*" element={<NotFound />} />
              </Route>
            </Routes>
          </ErrorBoundary>
        </TooltipProvider>
        <Toaster />
        <DesktopBridge />
      </BrowserRouter>
    </ErrorBoundary>
  );
}

function AuthBoundary() {
  return (
    <AuthProvider>
      <AuthGate />
    </AuthProvider>
  );
}

function AuthGate() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="grid h-screen place-items-center bg-background text-foreground">
        <div className="flex flex-col items-center gap-3">
          <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
        </div>
      </div>
    );
  }

  if (!user) {
    return <AuthScreen />;
  }

  return (
    <>
      <Outlet />
      {import.meta.env.DEV && <WhatsNewDialog />}
    </>
  );
}

function NotFound() {
  const t = useLocale();
  return (
    <div className="grid h-screen place-items-center bg-background px-6 text-center text-foreground">
      <div>
        <p className="folio">{t.notFound.eyebrow}</p>
        <h1 className="mt-2 font-heading text-2xl font-semibold tracking-tight">
          {t.notFound.title}
        </h1>
      </div>
    </div>
  );
}
