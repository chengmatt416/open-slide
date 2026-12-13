import { guide, PROMPTS, promptText, skills } from './guide.ts';
import { runTool, TOOLS, type ToolContext } from './tools.ts';

declare const __OPEN_SLIDE_CLOUDFLARE_VERSION__: string | undefined;

const VERSION =
  typeof __OPEN_SLIDE_CLOUDFLARE_VERSION__ === 'undefined'
    ? '0.0.0'
    : __OPEN_SLIDE_CLOUDFLARE_VERSION__;

export const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

const INSTRUCTIONS =
  'This server edits an open-slide workspace: each deck is React code in slides/<id>/index.tsx, drawn on a 1920×1080 canvas. Call `guide` before writing or restyling slides. When the user says "this slide", "this page" or "this element", call `get_current_view` first; they move between turns. Run `check_deck` after editing a deck, and `screenshot` to see a page.';

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'POST, GET, DELETE, OPTIONS',
  'access-control-allow-headers':
    'authorization, content-type, mcp-protocol-version, mcp-session-id',
  'access-control-expose-headers': 'www-authenticate, mcp-session-id',
};

type Message = { jsonrpc?: unknown; id?: unknown; method?: unknown; params?: unknown };

class RpcError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
  }
}

const SKILL_URI = 'open-slide://guide/';

function resources() {
  const topics = [
    'slide-authoring',
    'create-slide',
    'create-theme',
    'apply-comments',
    'current-slide',
  ];
  const references = Object.keys(skills())
    .filter((k) => k.startsWith('slide-authoring/references/'))
    .map((k) => `reference/${k.slice('slide-authoring/references/'.length, -'.md'.length)}`);
  return [...topics, ...references].map((topic) => ({
    uri: `${SKILL_URI}${topic}`,
    name: topic,
    title: `open-slide guide: ${topic}`,
    mimeType: 'text/markdown',
  }));
}

async function dispatch(message: Message, ctx: ToolContext): Promise<unknown> {
  const params = (message.params ?? {}) as Record<string, unknown>;
  switch (message.method) {
    case 'initialize': {
      const requested = typeof params.protocolVersion === 'string' ? params.protocolVersion : '';
      return {
        protocolVersion: PROTOCOL_VERSIONS.includes(requested) ? requested : PROTOCOL_VERSIONS[0],
        capabilities: {
          tools: { listChanged: false },
          resources: { listChanged: false },
          prompts: { listChanged: false },
        },
        serverInfo: { name: 'open-slide', title: 'open-slide', version: VERSION },
        instructions: INSTRUCTIONS,
      };
    }
    case 'ping':
      return {};
    case 'tools/list':
      return {
        tools: TOOLS.map(({ name, title, description, inputSchema, annotations }) => ({
          name,
          title,
          description,
          inputSchema,
          annotations: { title, ...annotations },
        })),
      };
    case 'tools/call': {
      if (typeof params.name !== 'string')
        throw new RpcError(-32602, 'tools/call needs a tool name.');
      const args = params.arguments;
      if (
        args !== undefined &&
        (typeof args !== 'object' || args === null || Array.isArray(args))
      ) {
        throw new RpcError(-32602, 'Tool arguments must be an object.');
      }
      return runTool(params.name, (args ?? {}) as Record<string, unknown>, ctx);
    }
    case 'resources/list':
      return { resources: resources() };
    case 'resources/templates/list':
      return { resourceTemplates: [] };
    case 'resources/read': {
      const uri = typeof params.uri === 'string' ? params.uri : '';
      const body = uri.startsWith(SKILL_URI) ? guide(uri.slice(SKILL_URI.length)) : null;
      if (!body) throw new RpcError(-32002, `Resource not found: ${uri}`);
      return { contents: [{ uri, mimeType: 'text/markdown', text: body }] };
    }
    case 'prompts/list':
      return { prompts: PROMPTS };
    case 'prompts/get': {
      const name = typeof params.name === 'string' ? params.name : '';
      const args = (params.arguments ?? {}) as Record<string, string>;
      const body = PROMPTS.some((p) => p.name === name) ? promptText(name, args) : null;
      if (!body) throw new RpcError(-32602, `Unknown prompt: ${name}`);
      return { messages: [{ role: 'user', content: { type: 'text', text: body } }] };
    }
    case 'logging/setLevel':
      return {};
    default:
      throw new RpcError(-32601, `Method not found: ${String(message.method)}`);
  }
}

async function answer(message: Message, ctx: ToolContext): Promise<unknown | null> {
  const isRequest = message.id !== undefined && message.id !== null;
  if (message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
    return isRequest
      ? { jsonrpc: '2.0', id: message.id, error: { code: -32600, message: 'Invalid request.' } }
      : null;
  }
  if (!isRequest) return null;
  try {
    return { jsonrpc: '2.0', id: message.id, result: await dispatch(message, ctx) };
  } catch (err) {
    const code = err instanceof RpcError ? err.code : -32603;
    const text = err instanceof Error ? err.message : 'Internal error.';
    return { jsonrpc: '2.0', id: message.id, error: { code, message: text } };
  }
}

export function mcpPreflight(): Response {
  return new Response(null, { status: 204, headers: CORS });
}

export async function handleMcp(request: Request, ctx: ToolContext): Promise<Response> {
  if (request.method === 'OPTIONS') return mcpPreflight();
  if (request.method !== 'POST') {
    return new Response(null, { status: 405, headers: { allow: 'POST, OPTIONS', ...CORS } });
  }
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return Response.json(
      { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error.' } },
      { status: 400, headers: CORS },
    );
  }
  const messages = Array.isArray(payload) ? payload : [payload];
  const replies = [];
  for (const message of messages) {
    const reply = await answer((message ?? {}) as Message, ctx);
    if (reply) replies.push(reply);
  }
  if (replies.length === 0) return new Response(null, { status: 202, headers: CORS });
  return Response.json(Array.isArray(payload) ? replies : replies[0], {
    headers: { 'cache-control': 'no-store', ...CORS },
  });
}
