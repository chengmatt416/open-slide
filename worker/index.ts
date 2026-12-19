import { handleAssetsRequest } from './assets.js';
import {
  createDirectMcpToken,
  createInvite,
  createOAuthCode,
  adminEmail,
  createSsoAuthorizationUrl,
  exchangeOAuthCode,
  getUserFromRequest,
  handleSsoCallback,
  initAdminUser,
  listInvites,
  loginUser,
  registerOAuthClient,
  registerUser,
  ssoConfig,
} from './auth.js';
import { handleGfontsRequest, handleSvglRequest } from './gfonts.js';
import { changeCompiledPages, entrySource, type PageChange, updateSources, visibleDeck } from './compiled.js';
import { setTransitionInSource, TRANSITION_NAMES } from '../packages/core/src/editing/transition-ops';
import { composeSlide, composeStatus, draftOutline, saveOutline } from './compose.js';
import { liveRequest } from './live.js';
export { LiveSession } from './live.js';
import { handleMcpRequest } from './mcp.js';
import {
  addOfficialComment,
  addSlidePage,
  assignFolder,
  canUserEditSlide,
  createFolder,
  defaultDesign,
  deleteFolder,
  deleteOfficialComment,
  deleteSlide,
  deleteSlidePage,
  disableSlideShare,
  duplicateSlide,
  duplicateSlidePage,
  editCompiled,
  enableSlideShare,
  getFoldersManifest,
  getOfficialComments,
  getSharedSlideByToken,
  getSlide,
  getSlideDesign,
  getSlideOwner,
  getSlideSpeakers,
  getSlidePageLayout,
  getSlideShare,
  getUserCurrentSlide,
  getUserNavigationTarget,
  importCompiledSlide,
  initStorage,
  listSlides,
  patchSlideTitle,
  reorderFolders,
  reorderSlidePages,
  saveSlide,
  saveSlideDesign,
  saveSlideEdits,
  saveSlideNote,
  saveSlideSpeakers,
  saveUserCurrentSlide,
  setUserNavigationTarget,
  updateFolder,
  updateOfficialComment,
  updateSlideTransition,
} from './storage.js';
import type { Env, OfficialComment } from './types.js';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With, mcp-session-id',
  'Access-Control-Allow-Credentials': 'true',
};

function jsonResponse(data: any, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...CORS_HEADERS,
      ...headers,
    },
  });
}

function errorResponse(message: string, status = 400): Response {
  return jsonResponse({ error: message }, status);
}

function withNoStoreHeaders(res: Response): Response {
  const headers = new Headers(res.headers);
  headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
  headers.set('CDN-Cache-Control', 'no-store');
  headers.set('Cloudflare-CDN-Cache-Control', 'no-store');
  headers.set('Pragma', 'no-cache');
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c,
  );
}

function signInErrorPage(title: string, detail: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)} — open-slide</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #0a0a0b; color: #f4f4f5; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 20px; }
    .card { background: #18181b; border: 1px solid #ef4444; border-radius: 12px; padding: 32px; max-width: 440px; text-align: center; }
    h1 { font-size: 20px; margin-bottom: 8px; color: #f87171; }
    p { font-size: 13px; color: #a1a1aa; margin-bottom: 24px; line-height: 1.5; word-break: break-word; }
    a { display: inline-block; padding: 10px 20px; background: #f4f4f5; color: #0a0a0b; text-decoration: none; border-radius: 6px; font-size: 13px; font-weight: 600; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${escapeHtml(title)}</h1>
    <p>${escapeHtml(detail)}</p>
    <a href="/auth/sso/login">Try again</a>
  </div>
</body>
</html>`;
}

function renderHtml(html: string, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(html, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      ...CORS_HEADERS,
      ...headers,
    },
  });
}

async function compiledPages(env:Env,slideId:string,change:PageChange){
  const deck=await getSlide(env,slideId);
  if(deck?.renderMode!=='compiled')return;
  try{
    const layout=changeCompiledPages(deck,change);
    await saveSlide(env,deck);
    return jsonResponse({ok:true,slideId,layout,slide:visibleDeck(deck)});
  }catch(err){
    return errorResponse((err as Error).message,422);
  }
}

async function compiledEdits(env:Env,path:string,body:any){
  const deck=await getSlide(env,body.slideId);
  if(deck?.renderMode!=='compiled')return;
  try{
    return jsonResponse(await editCompiled(env,deck,path,body));
  }catch(err){
    return errorResponse((err as Error).message,422);
  }
}

export default {
  async fetch(request: Request, env: Env, _ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const { pathname, searchParams } = url;
    const origin = url.origin;

    if (pathname === '/api/live' || pathname.startsWith('/api/live/')) {
      return liveRequest(request, env, url);
    }

    // Handle CORS preflight
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: CORS_HEADERS,
      });
    }

    await initStorage(env);
    await initAdminUser(env);

    // ==========================================
    // Google Fonts, SVGL, and Asset Storage
    // ==========================================
    if (pathname.startsWith('/__gfonts')) {
      return await handleGfontsRequest(request, env);
    }
    if (pathname.startsWith('/__svgl')) {
      return await handleSvglRequest(request);
    }
    if (pathname.startsWith('/__assets')) {
      return await handleAssetsRequest(request, env);
    }

    // ==========================================
    // Authentication & Activation Codes API
    // ==========================================

    // GET /auth/sso/login & /api/auth/sso/login
    if (
      (pathname === '/auth/sso/login' || pathname === '/api/auth/sso/login') &&
      request.method === 'GET'
    ) {
      if (!ssoConfig(env, origin)) {
        return renderHtml(
          signInErrorPage('Single sign-on is off', 'This server signs people in with email and password.'),
          404,
        );
      }
      const returnTo = searchParams.get('return_to') || '/';
      const { url: ssoUrl, cookieValue } = await createSsoAuthorizationUrl(env, origin, returnTo);
      return new Response(null, {
        status: 302,
        headers: {
          Location: ssoUrl,
          'Set-Cookie': `os_sso_state=${cookieValue}; Path=/; HttpOnly; SameSite=Lax; Max-Age=600; Secure`,
          'Cache-Control': 'no-store',
          ...CORS_HEADERS,
        },
      });
    }

    // GET /auth/sso/callback
    if (pathname === '/auth/sso/callback' && request.method === 'GET') {
      const code = searchParams.get('code');
      const state = searchParams.get('state');
      const error = searchParams.get('error');
      const errorDescription = searchParams.get('error_description');

      if (error) {
        return renderHtml(
          signInErrorPage(
            'Sign-in was interrupted',
            errorDescription || error || 'Sign-in was cancelled or failed.',
          ),
          400,
        );
      }

      if (!code || !state) {
        return errorResponse('Missing code or state parameter from SSO callback', 400);
      }

      try {
        const result = await handleSsoCallback(env, origin, code, state, request);
        let targetUrl: URL;
        try {
          targetUrl = new URL(result.returnTo, origin);
        } catch {
          targetUrl = new URL('/', origin);
        }

        targetUrl.searchParams.set('session_token', result.token);

        return new Response(null, {
          status: 302,
          headers: {
            Location: targetUrl.toString(),
            'Set-Cookie': `os_session=${result.token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000; Secure`,
            'Cache-Control': 'no-store',
          },
        });
      } catch (err: any) {
        return renderHtml(
          signInErrorPage('Sign-in failed', err.message || 'Could not finish signing in.'),
          500,
        );
      }
    }

    if (pathname === '/api/auth/config' && request.method === 'GET') {
      const sso = ssoConfig(env, origin);
      return jsonResponse({
        sso: sso ? { name: sso.name } : null,
        passwordSignIn: !sso,
        contact: env.SUPPORT_EMAIL?.trim() || null,
      });
    }

    if (
      (pathname === '/api/auth/login' || pathname === '/api/auth/register') &&
      request.method === 'POST'
    ) {
      const body = (await request.json().catch(() => ({}))) as {
        email?: unknown;
        password?: unknown;
        activationCode?: unknown;
      };
      const email = typeof body.email === 'string' ? body.email : '';
      const password = typeof body.password === 'string' ? body.password : '';
      try {
        const result =
          pathname === '/api/auth/login'
            ? await loginUser(env, email, password)
            : await registerUser(
                env,
                email,
                password,
                typeof body.activationCode === 'string' ? body.activationCode : '',
              );
        return jsonResponse(result, 200, {
          'Set-Cookie': `os_session=${result.token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000; Secure`,
        });
      } catch (err) {
        return errorResponse((err as Error).message, 403);
      }
    }

    // POST /api/auth/logout
    if (pathname === '/api/auth/logout' && request.method === 'POST') {
      return jsonResponse({ ok: true }, 200, {
        'Set-Cookie': 'os_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0',
      });
    }

    // GET /api/auth/me
    if (pathname === '/api/auth/me' && request.method === 'GET') {
      const user = await getUserFromRequest(request, env);
      return jsonResponse({ authenticated: !!user, user });
    }

    // GET /api/auth/invites (Admin only)
    if (pathname === '/api/auth/invites' && request.method === 'GET') {
      const user = await getUserFromRequest(request, env);
      if (!user || user.role !== 'admin') {
        return errorResponse('Admin access required', 403);
      }
      const invites = await listInvites(env);
      return jsonResponse({ invites });
    }

    // POST /api/auth/invites (Admin only: Issue new activation code)
    if (pathname === '/api/auth/invites' && request.method === 'POST') {
      const user = await getUserFromRequest(request, env);
      if (!user || user.role !== 'admin') {
        return errorResponse('Admin access required', 403);
      }
      const invite = await createInvite(env, user.email);
      return jsonResponse({ ok: true, invite });
    }

    // POST /api/auth/mcp-token (Logged-in only)
    if (pathname === '/api/auth/mcp-token' && request.method === 'POST') {
      const user = await getUserFromRequest(request, env);
      if (!user) {
        return errorResponse('Authentication required to generate MCP token', 401);
      }
      const tokenData = await createDirectMcpToken(env, user.email);
      return jsonResponse(tokenData);
    }

    // ==========================================
    // OAuth 2.0 Discovery & Metadata (RFC 9728 & RFC 8414)
    // ==========================================

    // RFC 9728: OAuth 2.0 Protected Resource Metadata
    if (
      (pathname === '/.well-known/oauth-protected-resource' ||
        pathname === '/.well-known/oauth-protected-resource/mcp') &&
      request.method === 'GET'
    ) {
      return jsonResponse({
        resource: `${origin}/mcp`,
        authorization_servers: [origin],
        scopes_supported: ['slides:read', 'slides:write', 'comments:manage'],
        bearer_methods_supported: ['header'],
        resource_documentation: 'https://open-slide.dev',
      });
    }

    // RFC 8414: OAuth 2.0 Authorization Server Metadata & OpenID Configuration
    if (
      (pathname === '/.well-known/oauth-authorization-server' ||
        pathname === '/.well-known/openid-configuration') &&
      request.method === 'GET'
    ) {
      return jsonResponse({
        issuer: origin,
        authorization_endpoint: `${origin}/oauth/authorize`,
        token_endpoint: `${origin}/oauth/token`,
        registration_endpoint: `${origin}/oauth/register`,
        scopes_supported: ['slides:read', 'slides:write', 'comments:manage', 'openid'],
        response_types_supported: ['code'],
        grant_types_supported: ['authorization_code', 'client_credentials'],
        code_challenge_methods_supported: ['S256', 'plain'],
        token_endpoint_auth_methods_supported: [
          'client_secret_basic',
          'client_secret_post',
          'none',
        ],
        service_documentation: 'https://open-slide.dev',
      });
    }

    // RFC 7591: Dynamic Client Registration (ChatGPT Developer Mode / Custom GPTs)
    if (pathname === '/oauth/register' && request.method === 'POST') {
      try {
        let params: any = {};
        const contentType = request.headers.get('content-type') || '';
        if (contentType.includes('application/json')) {
          params = await request.json();
        } else {
          const form = await request.formData();
          params = Object.fromEntries(form.entries());
        }
        const client = await registerOAuthClient(env, params);
        return jsonResponse(client, 201);
      } catch (err: any) {
        return errorResponse(err.message, 400);
      }
    }

    // ChatGPT AI Plugin manifest
    if (pathname === '/.well-known/ai-plugin.json' && request.method === 'GET') {
      return jsonResponse({
        schema_version: 'v1',
        name_for_human: 'open-slide',
        name_for_model: 'open_slide',
        description_for_human: 'Create, present, and edit slide presentations.',
        description_for_model:
          'Plugin and MCP server for creating, listing, presenting, and editing open-slide presentations.',
        auth: {
          type: 'oauth',
          client_url: `${origin}/oauth/authorize`,
          scope: 'slides:read slides:write comments:manage',
          authorization_url: `${origin}/oauth/token`,
          authorization_content_type: 'application/x-www-form-urlencoded',
          verification_tokens: {},
        },
        api: {
          type: 'openapi',
          url: `${origin}/openapi.json`,
        },
        logo_url: `${origin}/favicon.ico`,
        ...(env.SUPPORT_EMAIL ? { contact_email: env.SUPPORT_EMAIL } : {}),
        legal_info_url: 'https://open-slide.dev',
      });
    }

    // OpenAPI 3.1 Specification with OAuth 2.0 Security Scheme
    if (pathname === '/openapi.json' && request.method === 'GET') {
      return jsonResponse({
        openapi: '3.1.0',
        info: {
          title: 'open-slide Presentations & MCP API',
          description:
            'API for creating, editing, and managing open-slide presentation decks with OAuth 2.0 authentication.',
          version: '1.0.0',
        },
        servers: [{ url: origin }],
        components: {
          securitySchemes: {
            OAuth2: {
              type: 'oauth2',
              description: 'OAuth 2.0 Authorization Code Flow for ChatGPT and AI Agents',
              flows: {
                authorizationCode: {
                  authorizationUrl: `${origin}/oauth/authorize`,
                  tokenUrl: `${origin}/oauth/token`,
                  scopes: {
                    'slides:read': 'Read presentations and slide contents',
                    'slides:write': 'Create, edit, and update presentations',
                    'comments:manage': 'Read and resolve visual feedback comments',
                  },
                },
              },
            },
          },
        },
        security: [{ OAuth2: ['slides:read', 'slides:write', 'comments:manage'] }],
        paths: {
          '/mcp': {
            post: {
              operationId: 'callMcpMethod',
              summary: 'Model Context Protocol JSON-RPC Endpoint',
              description:
                'Execute MCP tools: create_presentation, get_presentation, update_presentation, add_slide_page, update_slide_page, delete_slide_page, get_visual_comments, resolve_visual_comment, get_design_guidelines.',
              requestBody: {
                required: true,
                content: {
                  'application/json': {
                    schema: { type: 'object' },
                  },
                },
              },
              responses: {
                200: { description: 'JSON-RPC response' },
              },
            },
          },
          '/api/slides': {
            get: {
              operationId: 'listSlides',
              summary: 'List all presentation decks',
              responses: {
                200: { description: 'List of presentations' },
              },
            },
          },
        },
      });
    }

    // Direct /oauth shorthand redirect
    if (pathname === '/oauth') {
      return new Response(null, {
        status: 302,
        headers: { Location: `${origin}/oauth/authorize${url.search}` },
      });
    }

    // ==========================================
    // OAuth 2.0 Endpoints for AI Coding Agents
    // ==========================================

    // GET /oauth/authorize
    if (pathname === '/oauth/authorize' && request.method === 'GET') {
      const clientId = searchParams.get('client_id') || 'ai-agent';
      const redirectUri = searchParams.get('redirect_uri') || '';
      const state = searchParams.get('state') || '';
      const codeChallenge = searchParams.get('code_challenge') || '';
      const codeChallengeMethod = searchParams.get('code_challenge_method') || '';
      const scope = searchParams.get('scope') || 'slides:read slides:write comments:manage';
      const user = await getUserFromRequest(request, env);

      if (!user) {
        // Not logged in: Show SSO login prompt for OAuth
        const sso = ssoConfig(env, origin);
        const signIn = sso
          ? `<a href="/auth/sso/login?return_to=${encodeURIComponent(url.pathname + url.search)}" class="btn-sso">Sign in with ${escapeHtml(sso.name)}</a>`
          : `<p>Sign in to open-slide in this browser first, then reload this page.</p><a href="/" class="btn-sso" target="_blank" rel="noopener">Open sign-in</a>`;
        return renderHtml(`
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>open-slide — Authorize AI Agent</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #0a0a0b; color: #f4f4f5; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 20px; box-sizing: border-box; }
    .card { background: #18181b; border: 1px solid rgba(255,255,255,0.1); border-radius: 12px; padding: 32px; max-width: 420px; width: 100%; box-shadow: 0 20px 40px rgba(0,0,0,0.4); text-align: center; }
    h1 { font-size: 20px; font-weight: 700; margin: 0 0 8px; letter-spacing: -0.02em; }
    p { font-size: 13px; color: #a1a1aa; margin: 0 0 20px; line-height: 1.5; }
    .btn-sso { display: block; width: 100%; box-sizing: border-box; padding: 12px; background: #f4f4f5; color: #0a0a0b; border: none; border-radius: 6px; font-size: 13px; font-weight: 600; text-decoration: none; cursor: pointer; transition: opacity 0.2s; }
    .btn-sso:hover { opacity: 0.9; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Sign in to open-slide</h1>
    <p>Sign in to let <strong>${escapeHtml(clientId)}</strong> work with your presentations.</p>
    ${signIn}
  </div>
</body>
</html>
        `);
      }

      // Logged in: Show OAuth Approval Page
      return renderHtml(`
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>open-slide — Authorize AI Agent</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #0a0a0b; color: #f4f4f5; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 20px; box-sizing: border-box; }
    .card { background: #18181b; border: 1px solid rgba(255,255,255,0.1); border-radius: 12px; padding: 32px; max-width: 440px; width: 100%; box-shadow: 0 20px 40px rgba(0,0,0,0.4); }
    h1 { font-size: 20px; font-weight: 700; margin: 0 0 8px; letter-spacing: -0.02em; }
    p { font-size: 13px; color: #a1a1aa; margin: 0 0 20px; line-height: 1.5; }
    .user-info { display: flex; align-items: center; gap: 8px; background: #0a0a0b; padding: 10px 14px; border-radius: 6px; border: 1px solid #27272a; margin-bottom: 20px; font-size: 12px; }
    .scopes { list-style: none; padding: 0; margin: 0 0 24px; font-size: 12.5px; }
    .scopes li { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; color: #d4d4d8; }
    .scopes svg { width: 14px; height: 14px; color: #10b981; flex-shrink: 0; }
    .btn-group { display: flex; gap: 10px; }
    .btn-approve { flex: 1; padding: 10px; background: #f4f4f5; color: #0a0a0b; border: none; border-radius: 6px; font-size: 13px; font-weight: 600; cursor: pointer; }
    .btn-deny { flex: 1; padding: 10px; background: transparent; color: #a1a1aa; border: 1px solid #27272a; border-radius: 6px; font-size: 13px; font-weight: 500; cursor: pointer; }
    .badge { display: inline-block; background: rgba(59,130,246,0.15); color: #60a5fa; padding: 2px 8px; border-radius: 4px; font-size: 11px; font-weight: 600; margin-bottom: 16px; }
  </style>
</head>
<body>
  <div class="card">
    <div class="badge">OAuth 2.0 Authorization</div>
    <h1>Authorize AI Coding Agent</h1>
    <p><strong>${escapeHtml(clientId)}</strong> is requesting permission to access your open-slide presentations via Model Context Protocol (MCP).</p>
    
    <div class="user-info">
      <span>Signed in as: <strong>${escapeHtml(user.email)}</strong> (${escapeHtml(user.role)})</span>
    </div>

    <ul class="scopes">
      <li>
        <svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"></path></svg>
        <span>Read presentations and slide contents</span>
      </li>
      <li>
        <svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"></path></svg>
        <span>Create, update, and manage presentation decks</span>
      </li>
      <li>
        <svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"></path></svg>
        <span>Read and resolve in-browser visual feedback comments</span>
      </li>
    </ul>

    <form method="POST" action="/oauth/approve">
      <input type="hidden" name="client_id" value="${escapeHtml(clientId)}">
      <input type="hidden" name="redirect_uri" value="${escapeHtml(redirectUri)}">
      <input type="hidden" name="state" value="${escapeHtml(state)}">
      <input type="hidden" name="code_challenge" value="${escapeHtml(codeChallenge)}">
      <input type="hidden" name="code_challenge_method" value="${escapeHtml(codeChallengeMethod)}">
      <input type="hidden" name="scope" value="${escapeHtml(scope)}">
      <div class="btn-group">
        <button type="submit" class="btn-approve">Approve (授權)</button>
        <button type="button" class="btn-deny" onclick="window.history.back()">Deny (拒絕)</button>
      </div>
    </form>
  </div>
</body>
</html>
      `);
    }

    // POST /oauth/login-and-approve
    // /oauth/login-and-approve (SSO enforced)
    if (pathname === '/oauth/login-and-approve') {
      const returnUrl = `/auth/sso/login?return_to=${encodeURIComponent('/oauth/authorize' + url.search)}`;
      return new Response(null, {
        status: 302,
        headers: { Location: returnUrl },
      });
    }

    // POST /oauth/approve
    if (pathname === '/oauth/approve' && request.method === 'POST') {
      const user = await getUserFromRequest(request, env);
      if (!user) {
        return errorResponse('User not authenticated', 401);
      }
      const formData = await request.formData();
      const clientId = String(formData.get('client_id') || 'ai-agent');
      const redirectUri = String(formData.get('redirect_uri') || '');
      const state = String(formData.get('state') || '');
      const codeChallenge = String(formData.get('code_challenge') || '');
      const codeChallengeMethod = String(formData.get('code_challenge_method') || '');

      const code = await createOAuthCode(
        env,
        user.email,
        clientId,
        redirectUri,
        codeChallenge || undefined,
        codeChallengeMethod || undefined,
      );

      if (redirectUri) {
        const redirect = new URL(redirectUri);
        redirect.searchParams.set('code', code);
        if (state) redirect.searchParams.set('state', state);
        return new Response(null, {
          status: 302,
          headers: { Location: redirect.toString() },
        });
      }

      // Display authorization code and direct token
      const directToken = await createDirectMcpToken(env, user.email);
      return renderHtml(`
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>open-slide — Authorization Granted</title>
  <style>
    body { font-family: system-ui; background: #0a0a0b; color: #fff; display: flex; align-items: center; justify-content: center; min-height: 100vh; padding: 20px; }
    .card { background: #18181b; border: 1px solid rgba(255,255,255,0.1); border-radius: 12px; padding: 32px; max-width: 480px; width: 100%; }
    pre { background: #0a0a0b; padding: 12px; border-radius: 6px; overflow-x: auto; font-size: 12px; }
  </style>
</head>
<body>
  <div class="card">
    <h2 style="margin-top:0;">Authorization Successful</h2>
    <p style="color:#a1a1aa;font-size:13px;">Use this OAuth Bearer token in Cursor (.cursor/mcp.json) or Claude Code:</p>
    <pre>Bearer ${directToken.token}</pre>
    <p style="font-size:12px;color:#71717a;">Authorization Code: ${code}</p>
  </div>
</body>
</html>
      `);
    }

    // POST /oauth/token
    if (pathname === '/oauth/token' && request.method === 'POST') {
      try {
        const contentType = request.headers.get('content-type') || '';
        let params: Record<string, string> = {};
        if (contentType.includes('application/json')) {
          params = (await request.json()) as any;
        } else {
          const form = await request.formData();
          for (const [k, v] of form.entries()) {
            params[k] = String(v);
          }
        }

        const grantType = params.grant_type;
        if (grantType === 'authorization_code') {
          const result = await exchangeOAuthCode(
            env,
            params.code,
            params.client_id,
            params.redirect_uri,
            params.code_verifier,
          );
          return jsonResponse(result);
        }

        if (grantType === 'password') {
          return errorResponse(
            'The password grant is not supported. Use the authorization code flow.',
            400,
          );
        }

        if (grantType === 'client_credentials') {
          const directToken = await createDirectMcpToken(env, 'agent@open-slide.dev');
          return jsonResponse({
            access_token: directToken.token,
            token_type: 'Bearer',
            expires_in: 90 * 24 * 60 * 60,
            scope: directToken.scope,
          });
        }

        return errorResponse(`Unsupported grant_type: ${grantType}`, 400);
      } catch (err: any) {
        return errorResponse(err.message, 400);
      }
    }

    // ==========================================
    // MCP Protocol Endpoint (POST /mcp or GET /mcp)
    // Protected by OAuth 2.0 Bearer Token
    // ==========================================
    if (pathname === '/mcp' || pathname === '/api/mcp') {
      if (request.method === 'POST') {
        const authUser = await getUserFromRequest(request, env);
        if (!authUser) {
          return new Response(
            JSON.stringify({
              jsonrpc: '2.0',
              error: {
                code: -32001,
                message:
                  'Unauthorized: Valid OAuth Bearer token required. Please pass "Authorization: Bearer <token>" or authorize at /oauth/authorize.',
              },
            }),
            {
              status: 401,
              headers: {
                ...CORS_HEADERS,
                'Content-Type': 'application/json',
                'WWW-Authenticate': `Bearer realm="open-slide", resource_metadata="${origin}/.well-known/oauth-protected-resource", as_uri="${origin}", error="invalid_token", error_description="OAuth Bearer token required"`,
              },
            },
          );
        }

        try {
          const body = await request.json();
          const bearer = request.headers.get('Authorization')?.match(/^Bearer\s+(\S+)/)?.[1];
          const cookie = request.headers.get('Cookie')?.match(/os_session=([a-zA-Z0-9_-]+)/)?.[1];
          const response = await handleMcpRequest(body, env, origin, authUser, bearer ?? cookie);
          if (response === null) {
            return new Response(null, { status: 204, headers: CORS_HEADERS });
          }
          return jsonResponse(response);
        } catch (err: any) {
          return jsonResponse(
            {
              jsonrpc: '2.0',
              error: { code: -32700, message: `Parse error: ${err.message}` },
            },
            400,
          );
        }
      }

      if (request.method === 'GET') {
        const accept = request.headers.get('accept') || '';
        // If accessed via a browser or carries OAuth parameters, redirect directly to OAuth authorization
        if (
          accept.includes('text/html') ||
          searchParams.has('client_id') ||
          searchParams.has('redirect_uri')
        ) {
          const target = new URL('/oauth/authorize', url);
          for (const [k, v] of searchParams.entries()) {
            target.searchParams.set(k, v);
          }
          return new Response(null, {
            status: 302,
            headers: {
              ...CORS_HEADERS,
              Location: target.toString(),
            },
          });
        }

        return jsonResponse({
          status: 'online',
          name: 'open-slide-official-mcp',
          protocolVersion: '2024-11-05',
          description: 'Official open-slide Remote MCP Server for AI Coding Agents',
          endpoint: `${origin}/mcp`,
          auth: {
            type: 'oauth2',
            authorization_endpoint: `${origin}/oauth/authorize`,
            token_endpoint: `${origin}/oauth/token`,
            registration_endpoint: `${origin}/oauth/register`,
            resource_metadata: `${origin}/.well-known/oauth-protected-resource`,
            scopes: ['slides:read', 'slides:write', 'comments:manage'],
          },
          supportedTools: [
            'create_presentation',
            'list_presentations',
            'get_presentation',
            'update_presentation',
            'add_slide_page',
            'update_slide_page',
            'delete_slide_page',
            'delete_presentation',
            'get_visual_comments',
            'resolve_visual_comment',
            'get_design_guidelines',
          ],
        });
      }
    }

    // ==========================================
    // Official open-slide Backend API Endpoints
    // ==========================================

    // GET /__server-status
    if (pathname === '/__server-status') {
      return jsonResponse({ executionId: 'worker', canRestart: false });
    }

    // GET /__update-check
    if (pathname === '/__update-check') {
      return jsonResponse(
        { current: '2.6.0', latest: null, outdated: false },
        200,
        { 'Cache-Control': 'no-store' },
      );
    }

    // GET / POST /__update-package
    if (pathname === '/__update-package') {
      if (request.method === 'POST') {
        return errorResponse('open-slide is managed by Cloudflare Workers.', 409);
      }
      return jsonResponse(
        {
          executionId: 'worker',
          canRestart: false,
          phase: 'idle',
          target: null,
          error: null,
        },
        200,
        { 'Cache-Control': 'no-store' },
      );
    }

    // GET /__release-notes
    if (pathname === '/__release-notes') {
      return jsonResponse({ releases: [] }, 200, { 'Cache-Control': 'no-store' });
    }

    // Local CLI agent endpoints are disabled on Cloudflare Workers
    if (pathname === '/__agent/status' && request.method === 'GET') {
      return jsonResponse({ enabled: false, packageManager: 'pnpm', providers: [] });
    }
    if (pathname === '/__agent/sessions' && request.method === 'GET') {
      return jsonResponse({ sessions: [], rev: 0 });
    }

    // ==========================================
    // Folders API: /__folders
    // ==========================================
    if (pathname === '/__folders') {
      const user = await getUserFromRequest(request, env);
      if (!user) return errorResponse('Authentication required', 401);

      if (request.method === 'GET') {
        const manifest = await getFoldersManifest(env, user.email);
        return jsonResponse(manifest);
      }
      if (request.method === 'POST') {
        const body = (await request.json()) as any;
        const newFolder = await createFolder(env, body.name, body.icon, user.email);
        return jsonResponse(newFolder);
      }
    }

    if (pathname === '/__folders/assign' && request.method === 'PUT') {
      const user = await getUserFromRequest(request, env);
      if (!user) return errorResponse('Authentication required', 401);
      const body = (await request.json()) as any;
      await assignFolder(env, body.slideId, body.folderId, user.email);
      return jsonResponse({ ok: true });
    }

    if (pathname === '/__folders/reorder' && request.method === 'PUT') {
      const user = await getUserFromRequest(request, env);
      if (!user) return errorResponse('Authentication required', 401);
      const body = (await request.json()) as any;
      await reorderFolders(env, body.ids, user.email);
      return jsonResponse({ ok: true });
    }

    const folderIdMatch = pathname.match(/^\/__folders\/([^/]+)$/);
    if (folderIdMatch) {
      const user = await getUserFromRequest(request, env);
      if (!user) return errorResponse('Authentication required', 401);
      const id = decodeURIComponent(folderIdMatch[1]);
      if (request.method === 'PATCH') {
        const body = (await request.json()) as any;
        const updated = await updateFolder(env, id, body, user.email);
        return jsonResponse(updated);
      }
      if (request.method === 'DELETE') {
        await deleteFolder(env, id, user.email);
        return jsonResponse({ ok: true });
      }
    }

    // ==========================================
    // Slides API: /__slides
    // ==========================================

    // POST /__slides (create blank slide)
    if ((pathname === '/__slides' || pathname === '/__slides/') && request.method === 'POST') {
      const user = await getUserFromRequest(request, env);
      if (!user) return errorResponse('Authentication required', 401);
      const newDeck = await composeSlide(env, user.email, { title: 'Untitled Presentation' });
      return jsonResponse({ ok: true, slideId: newDeck.id });
    }

    // GET /__slides/:id/permissions
    const slidePermsMatch = pathname.match(/^\/__slides\/([^/]+)\/permissions$/);
    if (slidePermsMatch && request.method === 'GET') {
      const slideId = decodeURIComponent(slidePermsMatch[1]);
      const user = await getUserFromRequest(request, env);
      const perm = await canUserEditSlide(env, slideId, user);
      return jsonResponse({
        slideId,
        canEdit: perm.allowed,
        isOwner: perm.isOwner,
        ownerEmail: perm.ownerEmail,
        reason: perm.reason,
        authenticated: !!user,
        user: user ? { email: user.email, role: user.role } : null,
      });
    }

    const slideShareMatch = pathname.match(/^\/__slides\/([^/]+)\/share$/);
    if (slideShareMatch) {
      const slideId = decodeURIComponent(slideShareMatch[1]);
      const user = await getUserFromRequest(request, env);
      const perm = await canUserEditSlide(env, slideId, user);
      if (!perm.allowed || !user) {
        return errorResponse(perm.reason || 'Permission denied', user ? 403 : 401);
      }

      if (request.method === 'GET') {
        const share = await getSlideShare(env, slideId);
        return jsonResponse(
          share
            ? {
                enabled: true,
                token: share.token,
                url: `${origin}/p/${encodeURIComponent(share.token)}`,
                createdAt: share.createdAt,
              }
            : { enabled: false, token: null, url: null, createdAt: null },
          200,
          { 'Cache-Control': 'no-store' },
        );
      }

      if (request.method === 'POST') {
        const body = ((await request.json().catch(() => ({}))) as { regenerate?: boolean }) || {};
        const share = await enableSlideShare(env, slideId, user.email, {
          regenerate: Boolean(body.regenerate),
        });
        return jsonResponse(
          {
            enabled: true,
            token: share.token,
            url: `${origin}/p/${encodeURIComponent(share.token)}`,
            createdAt: share.createdAt,
          },
          200,
          { 'Cache-Control': 'no-store' },
        );
      }

      if (request.method === 'DELETE') {
        await disableSlideShare(env, slideId);
        return jsonResponse(
          { enabled: false, token: null, url: null, createdAt: null },
          200,
          { 'Cache-Control': 'no-store' },
        );
      }
    }

    // PUT /__slides/:id/reorder
    const slideReorderMatch = pathname.match(/^\/__slides\/([^/]+)\/reorder$/);
    if (slideReorderMatch && request.method === 'PUT') {
      const slideId = decodeURIComponent(slideReorderMatch[1]);
      const user = await getUserFromRequest(request, env);
      const perm = await canUserEditSlide(env, slideId, user);
      if (!perm.allowed) {
        return errorResponse(perm.reason || 'Permission denied', user ? 403 : 401);
      }
      const body = (await request.json()) as any;
      const compiled=await compiledPages(env,slideId,{op:'reorder',order:body.order});
      if(compiled)return compiled;
      const layout = await reorderSlidePages(env, slideId, body.order || []);
      return jsonResponse({ ok: true, slideId, order: body.order, layout });
    }

    const outlineMatch = pathname.match(/^\/__slides\/([^/]+)\/outline$/);
    if (outlineMatch && request.method === 'PUT') {
      const slideId = decodeURIComponent(outlineMatch[1]);
      const user = await getUserFromRequest(request, env);
      const perm = await canUserEditSlide(env, slideId, user);
      if (!perm.allowed) {
        return errorResponse(perm.reason || 'Permission denied', user ? 403 : 401);
      }
      try {
        const deck = await saveOutline(env, slideId, await request.json());
        return jsonResponse({ ok: true, slide: visibleDeck(deck) });
      } catch (err: any) {
        return errorResponse(err.message, 400);
      }
    }

    // POST /__slides/:id/pages/:i/add
    const pageAddMatch = pathname.match(/^\/__slides\/([^/]+)\/pages\/(\d+)\/add$/);
    if (pageAddMatch && request.method === 'POST') {
      const slideId = decodeURIComponent(pageAddMatch[1]);
      const user = await getUserFromRequest(request, env);
      const perm = await canUserEditSlide(env, slideId, user);
      if (!perm.allowed) {
        return errorResponse(perm.reason || 'Permission denied', user ? 403 : 401);
      }
      const pageIndex = Number.parseInt(pageAddMatch[2], 10);
      const compiled=await compiledPages(env,slideId,{op:'add',index:pageIndex});
      if(compiled)return compiled;
      const layout = await addSlidePage(env, slideId, pageIndex);
      return jsonResponse({ ok: true, slideId, index: pageIndex, layout });
    }

    // POST /__slides/:id/pages/:i/duplicate
    const pageDuplicateMatch = pathname.match(/^\/__slides\/([^/]+)\/pages\/(\d+)\/duplicate$/);
    if (pageDuplicateMatch && request.method === 'POST') {
      const slideId = decodeURIComponent(pageDuplicateMatch[1]);
      const user = await getUserFromRequest(request, env);
      const perm = await canUserEditSlide(env, slideId, user);
      if (!perm.allowed) {
        return errorResponse(perm.reason || 'Permission denied', user ? 403 : 401);
      }
      const pageIndex = Number.parseInt(pageDuplicateMatch[2], 10);
      const compiled=await compiledPages(env,slideId,{op:'duplicate',index:pageIndex});
      if(compiled)return compiled;
      const layout = await duplicateSlidePage(env, slideId, pageIndex);
      return jsonResponse({ ok: true, slideId, index: pageIndex, pageIndex, layout });
    }

    // DELETE /__slides/:id/pages/:i
    const pageDeleteMatch = pathname.match(/^\/__slides\/([^/]+)\/pages\/(\d+)$/);
    if (pageDeleteMatch && request.method === 'DELETE') {
      const slideId = decodeURIComponent(pageDeleteMatch[1]);
      const user = await getUserFromRequest(request, env);
      const perm = await canUserEditSlide(env, slideId, user);
      if (!perm.allowed) {
        return errorResponse(perm.reason || 'Permission denied', user ? 403 : 401);
      }
      const pageIndex = Number.parseInt(pageDeleteMatch[2], 10);
      const compiled=await compiledPages(env,slideId,{op:'delete',index:pageIndex});
      if(compiled)return compiled;
      const layout = await deleteSlidePage(env, slideId, pageIndex);
      return jsonResponse({ ok: true, slideId, index: pageIndex, pageIndex, layout });
    }

    // POST /__slides/:id/duplicate
    const slideDuplicateMatch = pathname.match(/^\/__slides\/([^/]+)\/duplicate$/);
    if (slideDuplicateMatch && request.method === 'POST') {
      const user = await getUserFromRequest(request, env);
      if (!user) {
        return errorResponse(
          'Authentication required. Please sign in to duplicate presentations.',
          401,
        );
      }
      const slideId = decodeURIComponent(slideDuplicateMatch[1]);
      const body = ((await request.json().catch(() => ({}))) as any) || {};
      const newId = await duplicateSlide(env, slideId, body.newId, user.email);
      return jsonResponse({ slideId: newId });
    }

    // PATCH /__slides/:id (Rename)
    const slidePatchMatch = pathname.match(/^\/__slides\/([^/]+)$/);
    if (slidePatchMatch && request.method === 'PATCH') {
      const slideId = decodeURIComponent(slidePatchMatch[1]);
      const user = await getUserFromRequest(request, env);
      const perm = await canUserEditSlide(env, slideId, user);
      if (!perm.allowed) {
        return errorResponse(perm.reason || 'Permission denied', user ? 403 : 401);
      }
      const body = (await request.json()) as any;
      await patchSlideTitle(env, slideId, body.name || '');
      return jsonResponse({ ok: true });
    }

    // DELETE /__slides/:id
    if (slidePatchMatch && request.method === 'DELETE') {
      const slideId = decodeURIComponent(slidePatchMatch[1]);
      const user = await getUserFromRequest(request, env);
      const perm = await canUserEditSlide(env, slideId, user);
      if (!perm.allowed) {
        return errorResponse(perm.reason || 'Permission denied', user ? 403 : 401);
      }
      await deleteSlide(env, slideId);
      return jsonResponse({ ok: true });
    }

    // ==========================================
    // Design System: /__design
    // ==========================================
    if (pathname === '/__design') {
      const slideId = searchParams.get('slideId') || '';
      if (request.method === 'GET') {
        const { design, exists } = await getSlideDesign(env, slideId);
        return jsonResponse({ design, exists, warning: null });
      }
      if (request.method === 'PUT') {
        const user = await getUserFromRequest(request, env);
        const perm = await canUserEditSlide(env, slideId, user);
        if (!perm.allowed) {
          return errorResponse(perm.reason || 'Permission denied', user ? 403 : 401);
        }
        const body = (await request.json()) as any;
        const design = await saveSlideDesign(env, slideId, body.patch || {});
        return jsonResponse({ ok: true, design });
      }
    }

    if (pathname === '/__design/reset' && request.method === 'POST') {
      const slideId = searchParams.get('slideId') || '';
      const user = await getUserFromRequest(request, env);
      const perm = await canUserEditSlide(env, slideId, user);
      if (!perm.allowed) {
        return errorResponse(perm.reason || 'Permission denied', user ? 403 : 401);
      }
      const design = await saveSlideDesign(env, slideId, defaultDesign);
      return jsonResponse({ ok: true, design });
    }

    // ==========================================
    // Speaker Notes: /__notes
    // ==========================================
    if (pathname === '/__notes' && request.method === 'GET') {
      const slideId = searchParams.get('slideId') || '';
      if (!slideId) return errorResponse('invalid slideId', 400);
      const layout = await getSlidePageLayout(env, slideId);
      return jsonResponse({ layout });
    }

    if (pathname === '/__notes' && request.method === 'PUT') {
      const body = (await request.json()) as any;
      const user = await getUserFromRequest(request, env);
      const perm = await canUserEditSlide(env, body.slideId, user);
      if (!perm.allowed) {
        return errorResponse(perm.reason || 'Permission denied', user ? 403 : 401);
      }
      if (typeof body.layout === 'string') {
        const currentLayout = await getSlidePageLayout(env, body.slideId);
        if (currentLayout !== body.layout) {
          return jsonResponse(
            {
              error: 'pages changed since these notes were edited',
              layout: currentLayout,
            },
            409,
          );
        }
      }
      await saveSlideNote(env, body.slideId, body.index, body.text);
      return jsonResponse({ ok: true, changed: true });
    }

    // ==========================================
    // Page speakers: /__speakers
    // ==========================================
    if (pathname === '/__speakers' && request.method === 'GET') {
      const slideId = searchParams.get('slideId') || '';
      if (!/^[a-z\d_-]+$/i.test(slideId)) return errorResponse('invalid slideId', 400);
      return jsonResponse(await getSlideSpeakers(env, slideId));
    }

    if (pathname === '/__speakers' && request.method === 'PUT') {
      const raw = await request.text();
      if (raw.length > 700000) return errorResponse('speakers too large', 413);
      let body: any;
      try {
        body = JSON.parse(raw);
      } catch {
        return errorResponse('invalid body', 400);
      }
      if (typeof body?.slideId !== 'string' || !/^[a-z\d_-]+$/i.test(body.slideId)) {
        return errorResponse('invalid slideId', 400);
      }
      const user = await getUserFromRequest(request, env);
      const perm = await canUserEditSlide(env, body.slideId, user);
      if (!perm.allowed) {
        return errorResponse(perm.reason || 'Permission denied', user ? 403 : 401);
      }
      return jsonResponse(await saveSlideSpeakers(env, body.slideId, body));
    }

    if (pathname === '/__motion/transition' && request.method === 'POST') {
      const body = (await request.json()) as {
        slideId?: string;
        page?: number | null;
        name?: string | null;
      };
      const user = await getUserFromRequest(request, env);
      const perm = await canUserEditSlide(env, body.slideId || '', user);
      if (!perm.allowed) return errorResponse(perm.reason || 'Permission denied', user ? 403 : 401);
      const page = body.page ?? null;
      const name = body.name ?? null;
      if (page !== null && (!Number.isInteger(page) || page < 0)) return errorResponse('Invalid page');
      if (name !== null && !TRANSITION_NAMES.includes(name)) return errorResponse('Unknown transition');
      const deck = await getSlide(env, body.slideId || '');
      if (!deck) return errorResponse('Presentation not found', 404);
      if (deck.renderMode === 'compiled') {
        try {
          const { entry, source } = entrySource(deck);
          const next = setTransitionInSource(source, page, name);
          if (next === null) return errorResponse('Could not set the transition in this file', 422);
          if (next !== source) {
            updateSources(deck, { [entry]: next });
            await saveSlide(env, deck);
          }
          return jsonResponse({ ok: true, changed: next !== source, slide: visibleDeck(deck) });
        } catch (err) {
          return errorResponse((err as Error).message, 422);
        }
      }
      if (page !== null && !deck.pages?.[page]) return errorResponse('Invalid page');
      const updated = await updateSlideTransition(env, deck.id, name ?? undefined, page ?? undefined);
      return jsonResponse({ ok: true, changed: true, slide: updated ? visibleDeck(updated) : undefined });
    }

    // ==========================================
    // Element Edits: /__edit, /__edit/batch, /__edit/restore, /__edit/revert-asset
    // ==========================================
    if (pathname === '/__edit' && request.method === 'POST') {
      const body = (await request.json()) as any;
      const user = await getUserFromRequest(request, env);
      const perm = await canUserEditSlide(env, body.slideId, user);
      if (!perm.allowed) {
        return errorResponse(perm.reason || 'Permission denied', user ? 403 : 401);
      }
      const compiled=await compiledEdits(env,pathname,body);
      if(compiled)return compiled;
      await saveSlideEdits(env, body.slideId, [body]);
      return jsonResponse({ ok: true, changed: true });
    }

    if (pathname === '/__edit/batch' && request.method === 'POST') {
      const body = (await request.json()) as any;
      const user = await getUserFromRequest(request, env);
      const perm = await canUserEditSlide(env, body.slideId, user);
      if (!perm.allowed) {
        return errorResponse(perm.reason || 'Permission denied', user ? 403 : 401);
      }
      const compiled=await compiledEdits(env,pathname,body);
      if(compiled)return compiled;
      const edits = body.edits || [];
      if (body.dryRun) {
        return jsonResponse({
          ok: true,
          changed: false,
          results: edits.map(() => ({ ok: true })),
        });
      }
      const saved = await saveSlideEdits(env, body.slideId, edits);
      const animated = edits.some((e: any) => e?.ops?.some((op: any) => op?.kind === 'set-animate'));
      return jsonResponse({
        ok: true,
        changed: true,
        results: edits.map(() => ({ ok: true })),
        slide: animated && saved ? visibleDeck(saved) : undefined,
      });
    }

    if (pathname === '/__edit/restore' && request.method === 'POST') {
      const body = (await request.json()) as any;
      const user = await getUserFromRequest(request, env);
      const perm = await canUserEditSlide(env, body.slideId || '', user);
      if (!perm.allowed) {
        return errorResponse(perm.reason || 'Permission denied', user ? 403 : 401);
      }
      const compiled=await compiledEdits(env,pathname,body);
      if(compiled)return compiled;
      return errorResponse('nothing to restore', 404);
    }

    if (pathname === '/__edit/revert-asset' && request.method === 'POST') {
      const body = (await request.json()) as any;
      const user = await getUserFromRequest(request, env);
      const perm = await canUserEditSlide(env, body.slideId || '', user);
      if (!perm.allowed) {
        return errorResponse(perm.reason || 'Permission denied', user ? 403 : 401);
      }
      const compiled=await compiledEdits(env,pathname,body);
      if(compiled)return compiled;
      return jsonResponse({ ok: true, changed: false });
    }

    // ==========================================
    // Official Comments Route: /__comments
    // ==========================================
    if (pathname === '/__comments' && request.method === 'GET') {
      const slideId = searchParams.get('slideId') || '';
      const comments = await getOfficialComments(env, slideId);
      return jsonResponse({ comments });
    }

    if (pathname === '/__comments/add' && request.method === 'POST') {
      try {
        const body = (await request.json()) as any;
        const slideId = body.slideId || '';
        if (!slideId || !body.text) {
          return errorResponse('missing slideId or text');
        }
        const commentId = `c_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const newComment: OfficialComment = {
          id: commentId,
          slideId,
          line: body.line || 1,
          column: body.column,
          text: body.text,
          hint: body.hint,
          rect: body.rect,
          page: body.page,
          createdAt: new Date().toISOString(),
          resolved: false,
        };
        await addOfficialComment(env, newComment);
        return jsonResponse({ id: commentId, line: newComment.line });
      } catch (err: any) {
        return errorResponse(err.message);
      }
    }

    const commentPutMatch = pathname.match(/^\/__comments\/([^/]+)$/);
    if (commentPutMatch && request.method === 'PUT') {
      const commentId = decodeURIComponent(commentPutMatch[1]);
      const body = (await request.json()) as any;
      await updateOfficialComment(env, body.slideId || '', commentId, body.text || '');
      return jsonResponse({ ok: true });
    }

    if (commentPutMatch && request.method === 'DELETE') {
      const commentId = decodeURIComponent(commentPutMatch[1]);
      const slideId = searchParams.get('slideId') || '';
      await deleteOfficialComment(env, slideId, commentId);
      return jsonResponse({ ok: true });
    }

    // ==========================================
    // Slide Data API
    // ==========================================
    if (pathname === '/api/slides' && request.method === 'GET') {
      const user = await getUserFromRequest(request, env);
      if (!user) return errorResponse('Authentication required', 401);
      const slides = await listSlides(env, user.email);
      return jsonResponse(slides);
    }

    if (pathname === '/api/slides/create' && request.method === 'POST') {
      const user = await getUserFromRequest(request, env);
      if (!user) return errorResponse('Authentication required', 401);
      try {
        const body = (await request.json()) as any;
        const newDeck = await composeSlide(env, user.email, body);
        return jsonResponse({ ok: true, slideId: newDeck.id, deck: newDeck });
      } catch (err: any) {
        return errorResponse(err.message, 400);
      }
    }

    if (pathname === '/api/compose/status' && request.method === 'GET') {
      const user = await getUserFromRequest(request, env);
      if (!user) return errorResponse('Authentication required', 401);
      return jsonResponse(await composeStatus(env, user.email));
    }

    if (pathname === '/api/compose/draft' && request.method === 'POST') {
      const user = await getUserFromRequest(request, env);
      if (!user) return errorResponse('Authentication required', 401);
      try {
        const body = (await request.json()) as any;
        return jsonResponse({ ok: true, ...(await draftOutline(env, user.email, body)) });
      } catch (err: any) {
        return errorResponse(err.message, err.status ?? 400);
      }
    }

    if (pathname === '/api/slides/import' && request.method === 'POST') {
      const user = await getUserFromRequest(request, env);
      if (!user) return errorResponse('Authentication required', 401);
      try {
        const body = (await request.json()) as any;
        const result = await importCompiledSlide(env, user.email, body);
        return jsonResponse({
          ok: true,
          slideId: result.slideId,
          replaced: result.replaced,
        });
      } catch (err: any) {
        return errorResponse(err.message || 'Failed to import presentation', 400);
      }
    }

    const publicShareMatch = pathname.match(/^\/api\/share\/([^/]+)$/);
    if (publicShareMatch && request.method === 'GET') {
      const token = decodeURIComponent(publicShareMatch[1]);
      const result = await getSharedSlideByToken(env, token);
      if (!result) {
        return jsonResponse(
          { error: 'Shared presentation not found or link has been revoked' },
          404,
          { 'Cache-Control': 'no-store' },
        );
      }
      return jsonResponse(
        {
          slideId: result.share.slideId,
          slide: result.slide,
          bundled: !result.slide,
          designOverride: result.designOverride,
        },
        200,
        { 'Cache-Control': 'no-store' },
      );
    }

    const slideGetMatch = pathname.match(/^\/api\/slides\/([^/]+)$/);
    if (slideGetMatch && request.method === 'GET') {
      const user = await getUserFromRequest(request, env);
      if (!user) return errorResponse('Authentication required', 401);
      const id = decodeURIComponent(slideGetMatch[1]);
      const slide = await getSlide(env, id);
      if (!slide) return errorResponse('Slide not found', 404);
      const ownerEmail = await getSlideOwner(env, id);
      if (ownerEmail.toLowerCase() !== user.email.toLowerCase()) {
        return errorResponse(
          'Permission denied: This presentation belongs to another user space',
          403,
        );
      }
      return jsonResponse(visibleDeck(slide));
    }

    // ==========================================
    // Live Viewport State (for MCP get_current_slide)
    // ==========================================
    if (pathname === '/api/current') {
      const user = await getUserFromRequest(request, env);
      if (request.method === 'POST') {
        const body = (await request.json()) as any;
        await saveUserCurrentSlide(env, user?.email || adminEmail(env), body);
        return jsonResponse({ ok: true });
      }
      if (request.method === 'GET') {
        const current = await getUserCurrentSlide(env, user?.email);
        return jsonResponse(current || {});
      }
    }

    if (pathname === '/api/current/nav') {
      const user = await getUserFromRequest(request, env);
      if (request.method === 'GET') {
        const nav = await getUserNavigationTarget(env, user?.email);
        return jsonResponse(nav || {});
      }
      if (request.method === 'POST') {
        const body = (await request.json()) as any;
        await setUserNavigationTarget(env, user?.email || adminEmail(env), body);
        return jsonResponse({ ok: true });
      }
    }

    // ==========================================
    // Static Assets & Official SPA Fallback
    // ==========================================
    if (pathname === '/' && (searchParams.has('response_type') || searchParams.has('client_id'))) {
      return new Response(null, {
        status: 302,
        headers: { Location: `${origin}/oauth/authorize${url.search}` },
      });
    }

    if (env.ASSETS) {
      const isStaticFile = pathname.startsWith('/assets/') || /\.[a-zA-Z0-9]+$/.test(pathname);
      if (!isStaticFile) {
        const rootReq = new Request(new URL('/', request.url), request);
        return withNoStoreHeaders(await env.ASSETS.fetch(rootReq));
      }
      const res = await env.ASSETS.fetch(request);
      if (res.status === 404 || pathname === '/index.html') {
        return withNoStoreHeaders(res);
      }
      return res;
    }

    return new Response('open-slide Cloudflare Worker running...', {
      headers: { 'Content-Type': 'text/plain' },
    });
  },
};
