#!/usr/bin/env node

/**
 * open-slide-mcp: Local stdio MCP bridge for open-slide Cloudflare Worker
 * Supports OAuth 2.0 Bearer Authentication
 *
 * Usage:
 *   node bin/open-slide-mcp.js --url https://<your-worker>.workers.dev --token <oauth_token>
 *   OPENSLIDE_URL=... OPENSLIDE_TOKEN=... node bin/open-slide-mcp.js
 */

import readline from 'node:readline';

const args = process.argv.slice(2);
let workerUrl = process.env.OPENSLIDE_URL || '';
let authToken = process.env.OPENSLIDE_TOKEN || process.env.OPENSLIDE_OAUTH_TOKEN || '';

for (let i = 0; i < args.length; i++) {
  if (args[i] === '--url' && args[i + 1]) {
    workerUrl = args[i + 1];
    i++;
  } else if (args[i] === '--token' && args[i + 1]) {
    authToken = args[i + 1];
    i++;
  }
}

if (!workerUrl) {
  process.stderr.write('open-slide-mcp: pass --url https://<your-worker>.workers.dev or set OPENSLIDE_URL.\n');
  process.exit(1);
}

// Strip trailing slash
workerUrl = workerUrl.replace(/\/+$/, '');
const mcpEndpoint = `${workerUrl}/mcp`;

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
  terminal: false,
});

rl.on('line', async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let id = null;

  try {
    const payload = JSON.parse(trimmed);
    id = payload.id ?? null;

    const headers = {
      'Content-Type': 'application/json',
    };

    if (authToken) {
      headers['Authorization'] = authToken.startsWith('Bearer ')
        ? authToken
        : `Bearer ${authToken}`;
    }

    const res = await fetch(mcpEndpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });

    if (res.status === 204) {
      return;
    }

    const data = await res.json();
    process.stdout.write(JSON.stringify(data) + '\n');
  } catch (err) {
    const errResponse = {
      jsonrpc: '2.0',
      id,
      error: {
        code: -32603,
        message: `MCP Bridge error: ${err.message}`,
      },
    };
    process.stdout.write(JSON.stringify(errResponse) + '\n');
  }
});

process.on('SIGINT', () => {
  process.exit(0);
});
