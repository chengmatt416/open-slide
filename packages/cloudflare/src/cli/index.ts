#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

const ROOTS = ['slides', 'themes', 'assets'];
const SEED_DIR = '__open-slide-seed';
const COMPATIBILITY_DATE = '2026-10-01';
const LIVE_UPGRADE = `To turn on live sessions, add to wrangler.jsonc:
  "durable_objects": { "bindings": [..., { "name": "LIVE", "class_name": "LiveSession" }] },
  "migrations": [..., { "tag": "v2", "new_sqlite_classes": ["LiveSession"] }]`;

const HELP = `open-slide-cloudflare — host an open-slide workspace on Cloudflare Workers

Usage:
  open-slide-cloudflare init            Add wrangler.jsonc and a local setup token
  open-slide-cloudflare dev [args]      Build, then run it locally with wrangler dev
  open-slide-cloudflare deploy [args]   Build, then deploy with wrangler deploy
  open-slide-cloudflare build           Build the hosted editor into dist/
  open-slide-cloudflare push --url <url> [--delete]
                                        Upload local slides/, themes/ and assets/
  open-slide-cloudflare pull --url <url> [--delete]
                                        Download the workspace's files here

push and pull read an access token from --token or OPEN_SLIDE_TOKEN; create
one on the account page (/__auth/account).
`;

type Flags = { values: Map<string, string>; switches: Set<string>; rest: string[] };

function parseFlags(args: string[]): Flags {
  const values = new Map<string, string>();
  const switches = new Set<string>();
  const rest: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--url' || a === '--token') values.set(a.slice(2), args[++i] ?? '');
    else if (a === '--delete') switches.add(a.slice(2));
    else rest.push(a);
  }
  return { values, switches, rest };
}

function run(command: string, args: string[], opts: { capture?: boolean; input?: string } = {}) {
  return new Promise<string>((resolve, reject) => {
    const child = spawn(process.platform === 'win32' ? `${command}.cmd` : command, args, {
      stdio: [
        opts.input === undefined ? 'inherit' : 'pipe',
        opts.capture ? 'pipe' : 'inherit',
        'inherit',
      ],
    });
    let out = '';
    child.stdout?.on('data', (chunk: Buffer) => {
      out += chunk.toString();
      process.stdout.write(chunk);
    });
    if (opts.input !== undefined) child.stdin?.end(opts.input);
    child.on('error', reject);
    child.on('exit', (code) =>
      code === 0
        ? resolve(out)
        : reject(new Error(`${command} ${args.join(' ')} exited with ${code}`)),
    );
  });
}

async function walk(root: string, dir = ''): Promise<string[]> {
  const abs = path.join(root, dir);
  if (!existsSync(abs)) return [];
  const out: string[] = [];
  for (const entry of await fs.readdir(abs, { withFileTypes: true })) {
    const rel = dir ? `${dir}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules') out.push(...(await walk(root, rel)));
    } else if (entry.isFile() && entry.name !== '.DS_Store') out.push(rel);
  }
  return out;
}

async function localFiles(cwd: string): Promise<string[]> {
  const all = await Promise.all(ROOTS.map(async (root) => (await walk(cwd, root)).sort()));
  return all.flat();
}

const sha256 = (data: Buffer | Uint8Array) => createHash('sha256').update(data).digest('hex');

function projectName(pkg: { name?: string }): string {
  const name = (pkg.name ?? path.basename(process.cwd())).replace(/^@[^/]+\//, '');
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 54) || 'open-slide'
  );
}

async function init(cwd: string): Promise<void> {
  const pkgPath = path.join(cwd, 'package.json');
  if (!existsSync(pkgPath) || !existsSync(path.join(cwd, 'slides'))) {
    throw new Error('Run this in an open-slide project (a folder with package.json and slides/).');
  }
  const pkg = JSON.parse(await fs.readFile(pkgPath, 'utf8')) as { name?: string };
  const name = projectName(pkg);
  const wrangler = path.join(cwd, 'wrangler.jsonc');
  if (existsSync(wrangler)) {
    console.log('wrangler.jsonc already exists; leaving it as it is.');
    if (!(await fs.readFile(wrangler, 'utf8')).includes('LiveSession')) console.log(LIVE_UPGRADE);
  } else {
    const config = {
      $schema: 'node_modules/wrangler/config-schema.json',
      name,
      main: 'node_modules/@open-slide/cloudflare/dist/worker.js',
      compatibility_date: COMPATIBILITY_DATE,
      compatibility_flags: ['nodejs_compat'],
      assets: {
        directory: 'dist',
        binding: 'ASSETS',
        run_worker_first: true,
        not_found_handling: 'single-page-application',
      },
      durable_objects: {
        bindings: [
          { name: 'WORKSPACE', class_name: 'Workspace' },
          { name: 'LIVE', class_name: 'LiveSession' },
        ],
      },
      migrations: [
        { tag: 'v1', new_sqlite_classes: ['Workspace'] },
        { tag: 'v2', new_sqlite_classes: ['LiveSession'] },
      ],
      vars: { OPEN_SLIDE_NAME: pkg.name ?? name },
    };
    await fs.writeFile(wrangler, `${JSON.stringify(config, null, 2)}\n`);
    console.log('Wrote wrangler.jsonc.');
  }

  const devVars = path.join(cwd, '.dev.vars');
  if (!existsSync(devVars)) {
    await fs.writeFile(
      devVars,
      `OPEN_SLIDE_SETUP_TOKEN=${randomBytes(24).toString('base64url')}\n`,
    );
    console.log('Wrote .dev.vars with a setup token for local development.');
  }

  const gitignore = path.join(cwd, '.gitignore');
  const current = existsSync(gitignore) ? await fs.readFile(gitignore, 'utf8') : '';
  const missing = ['.dev.vars', '.wrangler/', 'dist/'].filter(
    (line) => !current.split(/\r?\n/).includes(line),
  );
  if (missing.length) {
    await fs.writeFile(
      gitignore,
      `${current}${current && !current.endsWith('\n') ? '\n' : ''}${missing.join('\n')}\n`,
    );
    console.log(`Added ${missing.join(', ')} to .gitignore.`);
  }
  console.log(`
Next:
  npx open-slide-cloudflare dev       try it at http://localhost:8787
  npx open-slide-cloudflare deploy    put it on Cloudflare
`);
}

async function build(cwd: string): Promise<void> {
  await run('npx', ['open-slide', 'build', '--hosted']);
  const seedDir = path.join(cwd, 'dist', SEED_DIR);
  await fs.rm(seedDir, { recursive: true, force: true });
  await fs.mkdir(seedDir, { recursive: true });
  const files = await localFiles(cwd);
  const manifest = await Promise.all(
    files.map(async (file, i) => {
      await fs.copyFile(path.join(cwd, file), path.join(seedDir, String(i)));
      return { path: file, key: String(i) };
    }),
  );
  await fs.writeFile(path.join(seedDir, 'manifest.json'), JSON.stringify({ files: manifest }));
  console.log(`Seeded ${files.length} file(s) for a new workspace; an existing one keeps its own.`);
}

async function ensureSetupToken(deployOutput: string): Promise<void> {
  const listed = await run('npx', ['wrangler', 'secret', 'list', '--format', 'json'], {
    capture: true,
  }).catch(() => '[]');
  const hasToken = /"OPEN_SLIDE_SETUP_TOKEN"/.test(listed);
  if (hasToken) return;
  const token = randomBytes(24).toString('base64url');
  await run('npx', ['wrangler', 'secret', 'put', 'OPEN_SLIDE_SETUP_TOKEN'], {
    input: token,
    capture: true,
  });
  const url = deployOutput.match(/https:\/\/[^\s]+\.workers\.dev/)?.[0] ?? 'https://<your worker>';
  console.log(`
Create the owner account at:
  ${url}/__auth/setup#token=${token}
The link works until someone signs up; keep it private.
`);
}

function remote(flags: Flags) {
  const base = flags.values.get('url');
  const token = flags.values.get('token') ?? process.env.OPEN_SLIDE_TOKEN;
  if (!base) throw new Error('Pass the workspace URL with --url.');
  if (!token) throw new Error('Pass an access token with --token or OPEN_SLIDE_TOKEN.');
  const origin = new URL(base).origin;
  const call = async (method: string, file?: string, body?: Uint8Array) => {
    const url = `${origin}/__workspace/files${file ? `/${file.split('/').map(encodeURIComponent).join('/')}` : ''}`;
    const res = await fetch(url, { method, headers: { authorization: `Bearer ${token}` }, body });
    if (!res.ok) throw new Error(`${method} ${url}: HTTP ${res.status} ${await res.text()}`);
    return res;
  };
  return { origin, call };
}

async function push(cwd: string, flags: Flags): Promise<void> {
  const { origin, call } = remote(flags);
  const remoteFiles = (
    (await (await call('GET')).json()) as { files: { path: string; sha256: string }[] }
  ).files;
  const hashes = new Map(remoteFiles.map((f) => [f.path, f.sha256]));
  const files = await localFiles(cwd);
  let uploaded = 0;
  for (const file of files) {
    const data = await fs.readFile(path.join(cwd, file));
    if (hashes.get(file) === sha256(data)) continue;
    await call('PUT', file, data);
    uploaded++;
  }
  let removed = 0;
  if (flags.switches.has('delete')) {
    const local = new Set(files);
    for (const f of remoteFiles) {
      if (!local.has(f.path)) {
        await call('DELETE', f.path);
        removed++;
      }
    }
  }
  console.log(
    `Pushed to ${origin}: ${uploaded} uploaded, ${removed} deleted, ${files.length - uploaded} unchanged.`,
  );
}

async function pull(cwd: string, flags: Flags): Promise<void> {
  const { origin, call } = remote(flags);
  const remoteFiles = (
    (await (await call('GET')).json()) as { files: { path: string; sha256: string }[] }
  ).files;
  let downloaded = 0;
  for (const f of remoteFiles) {
    const target = path.join(cwd, f.path);
    if (!target.startsWith(cwd + path.sep)) continue;
    if (existsSync(target) && sha256(await fs.readFile(target)) === f.sha256) continue;
    const data = new Uint8Array(await (await call('GET', f.path)).arrayBuffer());
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, data);
    downloaded++;
  }
  let removed = 0;
  if (flags.switches.has('delete')) {
    const remoteSet = new Set(remoteFiles.map((f) => f.path));
    for (const file of await localFiles(cwd)) {
      if (!remoteSet.has(file)) {
        await fs.rm(path.join(cwd, file));
        removed++;
      }
    }
  }
  console.log(`Pulled from ${origin}: ${downloaded} downloaded, ${removed} deleted.`);
}

async function main(argv: string[]): Promise<void> {
  const [command, ...args] = argv;
  const cwd = process.cwd();
  const flags = parseFlags(args);
  switch (command) {
    case 'init':
      return init(cwd);
    case 'build':
      return build(cwd);
    case 'dev':
      await build(cwd);
      await run('npx', ['wrangler', 'dev', ...flags.rest]);
      return;
    case 'deploy': {
      await build(cwd);
      const output = await run('npx', ['wrangler', 'deploy', ...flags.rest], { capture: true });
      await ensureSetupToken(output);
      return;
    }
    case 'push':
      return push(cwd, flags);
    case 'pull':
      return pull(cwd, flags);
    case undefined:
    case '-h':
    case '--help':
    case 'help':
      console.log(HELP);
      return;
    default:
      throw new Error(`Unknown command "${command}".\n\n${HELP}`);
  }
}

main(process.argv.slice(2)).catch((err: Error) => {
  console.error(err.message);
  process.exit(1);
});
