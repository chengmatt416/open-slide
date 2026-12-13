export type ThemeFrontmatter = {
  name: string;
  description: string;
  mode: 'dark' | 'light' | null;
};

const FM_RE = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/;

export function parseThemeFrontmatter(
  raw: string,
  themeId: string,
): { fm: ThemeFrontmatter; body: string } {
  const match = raw.match(FM_RE);
  const fmText = match ? match[1] : '';
  const body = match ? match[2] : raw;

  const data: Record<string, string> = {};
  for (const line of fmText.split(/\r?\n/)) {
    const m = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    let value = m[2].trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    data[m[1]] = value;
  }

  return {
    fm: {
      name: data.name || themeId,
      description: data.description || '',
      mode: data.mode === 'dark' || data.mode === 'light' ? data.mode : null,
    },
    body: body.trim(),
  };
}
