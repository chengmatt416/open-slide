declare const __OPEN_SLIDE_SKILLS__: Record<string, string> | undefined;

/** Core's agent skills, keyed like `slide-authoring/SKILL.md`; embedded when the package is built. */
export function skills(): Record<string, string> {
  return typeof __OPEN_SLIDE_SKILLS__ === 'undefined' ? {} : __OPEN_SLIDE_SKILLS__;
}

export const HOSTED_NOTES = `# Working in a hosted open-slide workspace

You are editing an open-slide workspace through MCP. A deck is a folder \`slides/<id>/\` whose \`index.tsx\` default-exports an array of React page components drawn on a 1920×1080 canvas. Themes live in \`themes/<id>.md\` (+ \`<id>.demo.tsx\`), shared images in \`assets/\`, and a deck's own images in \`slides/<id>/assets/\`.

The skills below were written for coding agents on a desktop. Here, use these tools instead:

| The skills say | Use |
| --- | --- |
| \`Read\`, \`Write\`, \`Edit\`, \`Glob\`, \`Grep\`, \`ls\` | \`read_file\`, \`write_file\`, \`edit_file\`, \`glob\`, \`grep\`, \`list_files\` |
| Read \`node_modules/.open-slide/current.json\` | \`get_current_view\` — call it fresh every time the user says "this slide", "this page" or "this element" |
| Run the dev server, typecheck or build | \`check_deck\` compiles a deck; \`screenshot\` shows a rendered page |
| \`/__slides/<id>/…\` HTTP calls | \`manage_deck\` (duplicate, delete, retitle) |
| Download an image with curl | \`import_asset\` |
| \`git log\` / \`git checkout\` on a file | \`file_history\` / \`restore_file\` |

Differences from a local project:

- Decks can import only \`react\`, \`react-dom\`, \`@open-slide/core\` and files inside the workspace. There is no npm install; \`check_deck\` reports any other import.
- Every save goes live: editors open in a browser reload the deck as soon as you write it. Run \`check_deck\` after editing a deck so a syntax error doesn't sit on the user's screen.
- Paths are relative to the workspace root and must start with \`slides/\`, \`themes/\` or \`assets/\`.
- Every write keeps the previous version, so \`restore_file\` can undo a mistake.
`;

const TOPICS: Record<string, string[]> = {
  'slide-authoring': ['slide-authoring/SKILL.md'],
  'create-slide': ['create-slide/SKILL.md', 'slide-authoring/SKILL.md'],
  'create-theme': ['create-theme/SKILL.md'],
  'apply-comments': ['apply-comments/SKILL.md'],
  'current-slide': ['current-slide/SKILL.md'],
};

export function guideTopics(): string[] {
  const references = Object.keys(skills())
    .filter((key) => key.startsWith('slide-authoring/references/'))
    .map((key) => key.slice('slide-authoring/references/'.length, -'.md'.length));
  return [...Object.keys(TOPICS), ...references.map((name) => `reference/${name}`)];
}

export function guide(topic = 'slide-authoring'): string | null {
  const all = skills();
  const keys = topic.startsWith('reference/')
    ? [`slide-authoring/references/${topic.slice('reference/'.length)}.md`]
    : TOPICS[topic];
  if (!keys) return null;
  const parts = keys.map((key) => all[key]).filter((text): text is string => !!text);
  if (parts.length === 0 && topic !== 'slide-authoring') return null;
  const references = guideTopics().filter((t) => t.startsWith('reference/'));
  const footer = references.length
    ? `\n\n---\nMore detail: call \`guide\` with topic ${references.map((t) => `\`${t}\``).join(', ')}.`
    : '';
  return (
    [topic === 'slide-authoring' ? HOSTED_NOTES : '', ...parts]
      .filter(Boolean)
      .join('\n\n---\n\n') + footer
  );
}

export const PROMPTS = [
  {
    name: 'create-slide',
    title: 'Create a deck',
    description: 'Write a new deck from a topic or outline.',
    arguments: [{ name: 'request', description: 'What the deck is about', required: true }],
  },
  {
    name: 'apply-comments',
    title: 'Apply comments',
    description: 'Apply the comments left on a deck in the editor, then remove them.',
    arguments: [
      { name: 'slide_id', description: 'Deck id; leave empty for every deck', required: false },
    ],
  },
  {
    name: 'create-theme',
    title: 'Create a theme',
    description: 'Author a reusable theme and its demo.',
    arguments: [{ name: 'request', description: 'The look you want', required: true }],
  },
];

export function promptText(name: string, args: Record<string, string>): string | null {
  const body = guide(name);
  if (!body) return null;
  const ask =
    name === 'apply-comments'
      ? `Apply the pending comments${args.slide_id ? ` in slides/${args.slide_id}` : ' in every deck'}.`
      : (args.request ?? '');
  return `${HOSTED_NOTES}\n\n---\n\n${body}\n\n---\n\n${ask}`;
}
