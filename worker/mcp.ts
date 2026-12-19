import { addAssetFromData, getAssetsList } from './assets.js';
import { adminEmail } from './auth.js';
import {
  FONT_PAIRINGS,
  addOfficialComment,
  addSlideCustomCss,
  assignFolder,
  canUserEditSlide,
  createFolder,
  deleteOfficialComment,
  deleteSlide,
  deleteSlidePage,
  disableSlideShare,
  duplicateSlide,
  duplicateSlidePage,
  editSlideContent,
  enableSlideShare,
  getFoldersManifest,
  getOfficialComments,
  getSlide,
  getSlideDesign,
  getSlideShare,
  getThemeDefinition,
  getUserCurrentSlide,
  listRegisteredThemes,
  listSlides,
  moveSlidePage,
  reorderSlidePages,
  resolveOfficialComment,
  saveSlide,
  saveSlideDesign,
  saveSlideEdits,
  saveSlideNote,
  setSteppedReveals,
  setUserNavigationTarget,
  shuffleSlideDesign,
  updateSlideFonts,
  updateSlideTransition,
} from './storage.js';
import {
  MCP_PROMPTS,
  MCP_RESOURCES,
  SKILL_DOCS,
  auditSlideDeck,
  validateVerticalBudget,
} from './skills.js';
import { setTransitionInSource, TRANSITION_NAMES } from '../packages/core/src/editing/transition-ops';
import { entrySource, updateSources } from './compiled.js';
import { FILE_TOOLS, isFileTool, runFileTool } from './mcp-files.js';
import { composeSlide, listComposeThemes, listStorylines, saveOutline } from './compose.js';
import { outlineOf } from '../packages/core/src/app/lib/compose/compose';
import type { Env, SlideDeck, SlidePage } from './types.js';

export const MCP_TOOLS = [
  {
    name: 'get_current_slide',
    description:
      'Resolve which presentation, page number, and element the user is currently viewing in the browser. Query this first whenever the user makes deictic references ("this page", "change the title here", "the slide I am looking at").',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'set_current_slide',
    description:
      'Direct the user\'s web browser to navigate to a specific presentation and page index in real-time.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Presentation ID' },
        pageIndex: {
          type: 'number',
          description: '0-based page index to navigate to (default 0)',
        },
      },
      required: ['id'],
    },
  },
  {
    name: 'list_presentations',
    description:
      'List all presentations stored in open-slide with slide counts, creation dates, themes, and direct viewer links.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'get_presentation',
    description:
      'Retrieve full details of an open-slide presentation, including all 1920x1080 canvas pages, design system tokens, speaker notes, and viewer URLs.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Presentation ID' },
      },
      required: ['id'],
    },
  },
  {
    name: 'create_presentation',
    description:
      'Create a presentation from hand-built 1920x1080 page objects, a custom design system and speaker notes. For a designed deck from an outline, use compose_presentation instead.',
    inputSchema: {
      type: 'object',
      properties: {
        id: {
          type: 'string',
          description:
            'Unique kebab-case identifier for the deck (e.g. "q3-product-launch", "ai-agents-keynote")',
        },
        title: { type: 'string', description: 'Title of the presentation' },
        description: { type: 'string', description: 'Short summary of the deck' },
        theme: {
          type: 'string',
          description:
            'Theme preset ("dark-modern", "fieldwork", "pommi", "aero", "cyber-dark", "light-clean", "warm-editorial", "rust-technical")',
        },
        template: {
          type: 'string',
          description:
            'Optional ID of a deck bundled with this app to render from instead of pages (advanced)',
        },
        design: {
          type: 'object',
          description: 'Custom design system palette, typography, and spacing tokens',
        },
        pages: {
          type: 'array',
          description: 'Array of slide pages for the 1920x1080 canvas',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string', description: 'Page name/label' },
              layout: {
                type: 'string',
                enum: [
                  'cover',
                  'headline-bullets',
                  'big-stat',
                  'split-columns',
                  'cards-grid',
                  'quote',
                  'timeline',
                  'code',
                  'custom-jsx',
                ],
                description: 'Layout archetype for the slide',
              },
              badge: { type: 'string', description: 'Eyebrow / category badge' },
              title: { type: 'string', description: 'Main slide heading' },
              subtitle: { type: 'string', description: 'Supporting paragraph or subtitle' },
              points: {
                type: 'array',
                items: { type: 'string' },
                description: 'Bullet points / key takeaways',
              },
              stat: { type: 'string', description: 'Hero statistic (e.g. "99.8%", "10x", "$4.2M")' },
              statLabel: { type: 'string', description: 'Label explaining the statistic' },
              statContext: { type: 'string', description: 'Contextual sentence for the stat' },
              quote: { type: 'string', description: 'Editorial pull quote' },
              author: { type: 'string', description: 'Author of the quote' },
              authorTitle: { type: 'string', description: 'Author title/affiliation' },
              columns: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    title: { type: 'string' },
                    items: { type: 'array', items: { type: 'string' } },
                  },
                },
              },
              cards: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    badge: { type: 'string' },
                    title: { type: 'string' },
                    desc: { type: 'string' },
                  },
                },
              },
              timeline: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    step: { type: 'string' },
                    title: { type: 'string' },
                    desc: { type: 'string' },
                  },
                },
              },
              code: { type: 'string', description: 'Source code snippet' },
              codeLanguage: { type: 'string', description: 'Language of code snippet' },
              jsx: { type: 'string', description: 'Optional custom React JSX code' },
              notes: { type: 'string', description: 'Speaker notes / talk track' },
            },
            required: ['layout', 'title'],
          },
        },
        notes: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional array of speaker notes aligned with pages index',
        },
        folderId: { type: 'string', description: 'Optional folder ID to organize deck in' },
      },
      required: ['id', 'title', 'pages'],
    },
  },
  {
    name: 'list_storylines',
    description:
      'List the deck composer\'s use cases (storylines such as pitch, lesson, postmortem), its themes and its motion styles. Use them with compose_presentation.',
    inputSchema: {
      type: 'object',
      properties: {
        locale: { type: 'string', enum: ['en', 'zh-TW', 'zh-CN', 'ja', 'es'], description: 'Language for names and descriptions' },
      },
    },
  },
  {
    name: 'compose_presentation',
    description:
      'Create a designed presentation the way the app\'s composer does: pick a use case, theme and motion style, and give the content as a Markdown outline. Each slide starts with "# Title"; a plain line is its subtitle; "- item" lines are points; "- Name: description" items become cards; a line starting with a number like "42% — label" becomes a big number; "- Q1: Title — detail" or "- Step 1: Title — detail" items become a timeline; "## Heading" groups become columns or cards; "> quote" then "— Name, Role" is a quote; a fenced code block is a code slide; "Notes: ..." is speaker notes; "{cards}" style hints after a title force a layout (cover, section, statement, bullets, stat, columns, cards, timeline, quote, code). Without an outline the storyline\'s example slides are used.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Presentation title' },
        useCase: { type: 'string', description: 'Storyline id from list_storylines, or "blank"' },
        outline: { type: 'string', description: 'Markdown outline, one "# Title" per slide' },
        theme: { type: 'string', description: 'Theme id from list_storylines' },
        motion: {
          type: 'object',
          properties: {
            style: { type: 'string', description: 'Motion style id, or "none"' },
            pacing: { type: 'string', enum: ['relaxed', 'balanced', 'brisk'] },
            reveal: { type: 'string', enum: ['auto', 'click'] },
          },
        },
        length: { type: 'string', enum: ['short', 'standard', 'long'], description: 'Used when no outline is given' },
        locale: { type: 'string', enum: ['en', 'zh-TW', 'zh-CN', 'ja', 'es'] },
        subtitle: { type: 'string' },
        author: { type: 'string', description: 'Presenter shown on the cover' },
        id: { type: 'string', description: 'Optional kebab-case ID' },
        folderId: { type: 'string', description: 'Optional folder ID to organize deck in' },
      },
      required: ['title', 'useCase'],
    },
  },
  {
    name: 'get_outline',
    description:
      'Read a layout-based presentation as its linked Markdown outline: one entry per slide with a key, its Markdown, and null for slides the outline cannot express (charts, custom JSX).',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string', description: 'Presentation ID' } },
      required: ['id'],
    },
  },
  {
    name: 'update_outline',
    description:
      'Rewrite a presentation from its outline. Send every slide in the new order: { key } keeps a slide as it is, { key, markdown } rewrites it and keeps its styling, { markdown } adds a new slide; slides left out are deleted. Uses the same Markdown as compose_presentation.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Presentation ID' },
        cards: {
          type: 'array',
          items: {
            type: 'object',
            properties: { key: { type: 'string' }, markdown: { type: 'string' } },
          },
        },
      },
      required: ['id', 'cards'],
    },
  },
  {
    name: 'list_themes',
    description:
      'List available aesthetic themes (fieldwork, pommi, aero, dark-modern, cyber-dark, warm-editorial, rust-technical, light-clean) with their design system tokens and fonts.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'get_theme',
    description:
      'Get complete typography, palette tokens, and design specifications for an aesthetic theme.',
    inputSchema: {
      type: 'object',
      properties: {
        theme: { type: 'string', description: 'Theme identifier' },
      },
      required: ['theme'],
    },
  },
  {
    name: 'update_presentation',
    description:
      'Update deck metadata (title, description, theme, design system tokens, or tags).',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Presentation ID' },
        title: { type: 'string', description: 'Updated title' },
        description: { type: 'string', description: 'Updated description' },
        theme: { type: 'string', description: 'Updated theme' },
        design: { type: 'object', description: 'Updated design system' },
        tags: { type: 'array', items: { type: 'string' } },
      },
      required: ['id'],
    },
  },
  {
    name: 'delete_presentation',
    description: 'Delete a presentation deck completely.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Presentation ID to delete' },
      },
      required: ['id'],
    },
  },
  {
    name: 'duplicate_presentation',
    description: 'Clone/duplicate an existing presentation deck with an optional new title.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Presentation ID to clone' },
        newTitle: { type: 'string', description: 'New title for the duplicate presentation' },
      },
      required: ['id'],
    },
  },
  {
    name: 'add_slide_page',
    description:
      'Add a new slide page to an existing presentation deck at any position (inserts at position or appends).',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Presentation ID' },
        position: {
          type: 'number',
          description: '0-based index to insert page at (omitted to append to the end)',
        },
        page: {
          type: 'object',
          description: 'Slide page configuration',
          required: ['layout', 'title'],
        },
      },
      required: ['id', 'page'],
    },
  },
  {
    name: 'update_slide_page',
    description: 'Update an entire slide page at 0-indexed position.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Presentation ID' },
        pageIndex: { type: 'number', description: '0-indexed page number to modify' },
        page: { type: 'object', description: 'Partial or full page object with updated fields' },
      },
      required: ['id', 'pageIndex', 'page'],
    },
  },
  {
    name: 'delete_slide_page',
    description: 'Remove a specific slide page from a presentation.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Presentation ID' },
        pageIndex: { type: 'number', description: '0-indexed page number to delete' },
      },
      required: ['id', 'pageIndex'],
    },
  },
  {
    name: 'duplicate_slide_page',
    description: 'Duplicate an existing slide page at 0-indexed position.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Presentation ID' },
        pageIndex: { type: 'number', description: '0-indexed page number to duplicate' },
      },
      required: ['id', 'pageIndex'],
    },
  },
  {
    name: 'reorder_slide_pages',
    description:
      'Reorder pages in a presentation by specifying the new index array (e.g. [2, 0, 1]).',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Presentation ID' },
        order: {
          type: 'array',
          items: { type: 'number' },
          description: 'Array of page indices representing the new page order',
        },
      },
      required: ['id', 'order'],
    },
  },
  {
    name: 'move_slide_page',
    description: 'Move a slide page from fromIndex to toIndex.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Presentation ID' },
        fromIndex: { type: 'number', description: 'Current 0-based page index' },
        toIndex: { type: 'number', description: 'Target 0-based page index' },
      },
      required: ['id', 'fromIndex', 'toIndex'],
    },
  },
  {
    name: 'edit_slide_content',
    description:
      'Surgically edit individual fields of a slide page (title, subtitle, badge, stat, statLabel, quote, author, code, points, cards, timeline) without rewriting the whole page.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Presentation ID' },
        pageIndex: { type: 'number', description: '0-based page index' },
        updates: {
          type: 'object',
          description: 'Key-value map of fields to update on the target slide page',
        },
      },
      required: ['id', 'pageIndex', 'updates'],
    },
  },
  {
    name: 'batch_edit_slide',
    description:
      'Apply batch text replacements or image updates across multiple slide pages and elements.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Presentation ID' },
        edits: {
          type: 'array',
          description: 'Array of edit operations with line, column, and ops',
        },
      },
      required: ['id', 'edits'],
    },
  },
  {
    name: 'get_slide_design',
    description:
      'Get active design system tokens (palette, fonts, typeScale, radius) for a presentation.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Presentation ID' },
      },
      required: ['id'],
    },
  },
  {
    name: 'update_slide_design',
    description:
      'Patch presentation design system tokens (palette: bg, text, accent, muted, surface, border; fonts; typeScale; radius).',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Presentation ID' },
        patch: {
          type: 'object',
          description: 'Partial design system tokens to merge',
        },
      },
      required: ['id', 'patch'],
    },
  },
  {
    name: 'shuffle_slide_design',
    description:
      'Harmoniously shuffle the color palette of the presentation using curated designer palettes.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Presentation ID' },
      },
      required: ['id'],
    },
  },
  {
    name: 'update_slide_transition',
    description:
      'Configure transition animations (presets: "fade", "dip", "rise", "slide", "zoom", "wipe", "blur", "morph", "flip", "none"; or custom duration, easing, keyframes) either presentation-wide or for a specific page. Presets export to PowerPoint as native slide transitions.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Presentation ID' },
        pageIndex: {
          type: 'number',
          description:
            'Optional 0-based page index (if omitted, sets presentation default transition)',
        },
        preset: {
          type: 'string',
          enum: ['fade', 'dip', 'rise', 'slide', 'zoom', 'wipe', 'blur', 'morph', 'flip', 'none'],
          description:
            'Transition preset. fade: cross-fade; dip: fade through the background; rise: next page rises in; slide: horizontal push; zoom: scale through; wipe: hard-edge reveal; blur: defocus cross-fade; morph: matched elements glide between pages; flip; none',
        },
        duration: { type: 'number', description: 'Transition duration in milliseconds' },
        easing: { type: 'string', description: 'CSS easing function' },
        morph: {
          type: 'boolean',
          description: 'Enable automatic FLIP morphing for matched elements',
        },
        enter: {
          type: 'object',
          description: 'Custom enter transition phase (keyframes, duration, easing)',
        },
        exit: {
          type: 'object',
          description: 'Custom exit transition phase (keyframes, duration, easing)',
        },
      },
      required: ['id'],
    },
  },
  {
    name: 'update_slide_fonts',
    description:
      'Configure presentation typography and Google Fonts. Use curated pairings (condensed-mono, modern-grotesk, futuristic-syne, classic-serif, tech-mono, warm-editorial, clean-system) or custom Google Font families.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Presentation ID' },
        pairing: {
          type: 'string',
          enum: [
            'condensed-mono',
            'modern-grotesk',
            'futuristic-syne',
            'classic-serif',
            'tech-mono',
            'warm-editorial',
            'clean-system',
          ],
          description: 'Curated open-slide font pairing preset',
        },
        fonts: {
          type: 'object',
          properties: {
            display: { type: 'string', description: 'CSS font-family for headings and stats' },
            body: { type: 'string', description: 'CSS font-family for body copy and bullets' },
            mono: { type: 'string', description: 'CSS font-family for code blocks and tables' },
          },
          description: 'Custom font families',
        },
        googleFonts: {
          type: 'array',
          items: { type: 'string' },
          description:
            'Array of Google Font family names to automatically load (e.g. ["IBM Plex Sans Condensed", "IBM Plex Mono"])',
        },
        fontUrl: { type: 'string', description: 'Custom external webfont stylesheet URL' },
      },
      required: ['id'],
    },
  },
  {
    name: 'list_available_fonts',
    description:
      'List curated open-slide typography pairings with their display/body font families and the layouts each suits.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'set_stepped_reveals',
    description:
      'Toggle stepped item reveals (<Steps> and <Step>) for a slide page, making bullet points, card items, or timeline phases appear sequentially when advancing slides.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Presentation ID' },
        pageIndex: { type: 'number', description: '0-based page index' },
        enabled: {
          type: 'boolean',
          description: 'Whether stepped reveals are enabled (true/false)',
        },
      },
      required: ['id', 'pageIndex', 'enabled'],
    },
  },
  {
    name: 'add_slide_custom_css',
    description:
      'Inject custom CSS stylesheets, keyframe animations, glowing backgrounds, gradient borders, or custom class rules into a presentation or single slide page.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Presentation ID' },
        css: { type: 'string', description: 'CSS stylesheet content to inject' },
        pageIndex: {
          type: 'number',
          description:
            'Optional 0-based page index (if omitted, applies to entire presentation)',
        },
      },
      required: ['id', 'css'],
    },
  },
  {
    name: 'get_speaker_notes',
    description:
      'Retrieve speaker notes / presenter script for all pages or a single page of a presentation.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Presentation ID' },
        pageIndex: {
          type: 'number',
          description: 'Optional 0-based page index to get notes for a specific page',
        },
      },
      required: ['id'],
    },
  },
  {
    name: 'update_speaker_notes',
    description:
      'Update speaker notes / talk tracks for a presentation deck (all pages or a single page).',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Presentation ID' },
        pageIndex: { type: 'number', description: 'Optional 0-based page index' },
        note: { type: 'string', description: 'Note text for the specific page' },
        notes: {
          type: 'array',
          items: { type: 'string' },
          description: 'Array of notes for all pages',
        },
      },
      required: ['id'],
    },
  },
  {
    name: 'get_visual_comments',
    description:
      'Get on-canvas feedback comments left by the user directly via visual inspector mode (@slide-comment), with coordinates, text, and resolution status.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Presentation ID' },
        filter: {
          type: 'string',
          enum: ['all', 'unresolved', 'resolved'],
          description: 'Filter comments by resolution status (default "all")',
        },
      },
      required: ['id'],
    },
  },
  {
    name: 'add_visual_comment',
    description:
      'Leave an on-canvas comment or design review suggestion on a specific slide page.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Presentation ID' },
        page: { type: 'number', description: '0-based page index' },
        text: { type: 'string', description: 'Feedback or critique note' },
        rect: {
          type: 'object',
          description: 'Optional pixel coordinates {x, y, width, height} on the 1920x1080 canvas',
        },
      },
      required: ['id', 'page', 'text'],
    },
  },
  {
    name: 'resolve_visual_comment',
    description:
      'Mark a visual comment as resolved after implementing the user\'s feedback.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Presentation ID' },
        commentId: { type: 'string', description: 'Comment ID to mark resolved' },
      },
      required: ['id', 'commentId'],
    },
  },
  {
    name: 'delete_visual_comment',
    description: 'Delete a visual comment.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Presentation ID' },
        commentId: { type: 'string', description: 'Comment ID to delete' },
      },
      required: ['id', 'commentId'],
    },
  },
  {
    name: 'list_folders',
    description: 'List all user folders and slide assignments.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'create_folder',
    description: 'Create a new folder to organize presentations.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Folder name' },
        icon: { type: 'string', description: 'Emoji icon (e.g. "📁", "🚀", "📊")' },
      },
      required: ['name'],
    },
  },
  {
    name: 'move_slide_to_folder',
    description: 'Move a presentation into a folder (or pass folderId: null to unfile).',
    inputSchema: {
      type: 'object',
      properties: {
        slideId: { type: 'string', description: 'Presentation ID' },
        folderId: {
          type: 'string',
          description: 'Target folder ID, or null to remove from folder',
        },
      },
      required: ['slideId'],
    },
  },
  {
    name: 'list_slide_assets',
    description: 'List image and media assets associated with a presentation.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Presentation ID' },
      },
      required: ['id'],
    },
  },
  {
    name: 'add_slide_asset',
    description: 'Upload or register an image asset for a presentation (via base64 or URL).',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Presentation ID' },
        name: { type: 'string', description: 'Filename (e.g. "architecture.png")' },
        content: {
          type: 'string',
          description: 'Base64 encoded file data or public image URL',
        },
        contentType: { type: 'string', description: 'MIME type (e.g. "image/png")' },
      },
      required: ['id', 'name', 'content'],
    },
  },
  {
    name: 'get_presentation_urls',
    description:
      'Get direct web links for viewing, presenting, previewing (1920x1080 screenshotting), assets, and public share link (if enabled) for a deck.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Presentation ID' },
        pageIndex: { type: 'number', description: 'Optional 0-based page index' },
      },
      required: ['id'],
    },
  },
  {
    name: 'share_presentation',
    description:
      'Manage a public pure-presenting share link for a presentation so visitors can view full slides without signing in.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Presentation ID' },
        action: {
          type: 'string',
          enum: ['get', 'enable', 'disable', 'regenerate'],
          description: 'Action to perform (default "enable")',
        },
      },
      required: ['id'],
    },
  },
  {
    name: 'export_presentation',
    description:
      'Export a presentation as standalone self-contained HTML, Markdown presentation, or raw JSON.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Presentation ID' },
        format: {
          type: 'string',
          enum: ['html', 'markdown', 'json'],
          description: 'Export format (default "html")',
        },
      },
      required: ['id'],
    },
  },
  {
    name: 'get_design_guidelines',
    description:
      'Official technical guidelines for open-slide (1920x1080 canvas rules, type scales, spacing rules, color palettes, steps & reveals, morph transitions, speaker notes).',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'get_layout_archetypes',
    description:
      'Detailed specifications, supported props, and JSON examples for all layout archetypes: cover, headline-bullets, big-stat, split-columns, cards-grid, timeline, quote, code, animated-chart, ticker-tape, split-flap, and orderbook.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'add_animated_chart_slide',
    description:
      'Add a financial/telemetry slide with self-drawing SVG bezier trace curve, pulsating beacon dot, glowing gradient area fill, and optional live ticker tape.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Presentation ID' },
        position: {
          type: 'number',
          description: '0-based index to insert page at (omitted to append to the end)',
        },
        badge: { type: 'string', description: 'Header badge pill text (e.g. "REAL-TIME TELEMETRY")' },
        title: { type: 'string', description: 'Slide title' },
        subtitle: { type: 'string', description: 'Slide subtitle or narrative context' },
        chartLabel: {
          type: 'string',
          description: 'Label above large metric (e.g. "MATCH ENGINE THROUGHPUT")',
        },
        chartValue: {
          type: 'string',
          description: 'Hero metric value (e.g. "1,420,850")',
        },
        chartDelta: {
          type: 'string',
          description: 'Change metric pill (e.g. "+18.4% peak")',
        },
        chartContext: {
          type: 'string',
          description: 'Supporting metric description (e.g. "99.999% matched in < 2.4μs")',
        },
        chartData: {
          type: 'array',
          items: { type: 'number' },
          description:
            'Array of numeric data points for the SVG bezier curve (e.g. [20, 35, 25, 45, 60, 55, 80, 75, 95, 110, 105, 130])',
        },
        tickerItems: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              symbol: { type: 'string' },
              price: { type: 'string' },
              change: { type: 'string' },
              up: { type: 'boolean' },
            },
            required: ['symbol', 'price', 'change'],
          },
          description: 'Optional live ticker tape items looping along the bottom border',
        },
        notes: { type: 'string', description: 'Speaker notes for presenter mode' },
      },
      required: ['id', 'title'],
    },
  },
  {
    name: 'add_ticker_tape_slide',
    description:
      'Add an infinite gliding dual-buffer market ticker tape slide with massive typography, hero metrics, and seamless animated quotes.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Presentation ID' },
        position: { type: 'number', description: '0-based index to insert page at' },
        badge: { type: 'string', description: 'Header badge pill text' },
        title: { type: 'string', description: 'Slide title' },
        subtitle: { type: 'string', description: 'Slide subtitle' },
        stat: { type: 'string', description: 'Optional large stat value (e.g. "$4.8B")' },
        statLabel: { type: 'string', description: 'Optional stat label' },
        tickerItems: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              symbol: { type: 'string' },
              price: { type: 'string' },
              change: { type: 'string' },
              up: { type: 'boolean' },
            },
            required: ['symbol', 'price', 'change'],
          },
          description: 'Array of market quotes to display in the animated gliding tape',
        },
        notes: { type: 'string', description: 'Speaker notes for presenter mode' },
      },
      required: ['id', 'title', 'tickerItems'],
    },
  },
  {
    name: 'add_split_flap_slide',
    description:
      'Add a mechanical Solari split-flap departure board slide with animated 3D cascading flipping character tiles.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Presentation ID' },
        position: { type: 'number', description: '0-based index to insert page at' },
        badge: { type: 'string', description: 'Header badge pill text' },
        title: { type: 'string', description: 'Slide title' },
        subtitle: { type: 'string', description: 'Slide subtitle' },
        flapRows: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              label: { type: 'string', description: 'Row label (e.g. "ENGINE A")' },
              value: {
                type: 'string',
                description: 'Characters displayed on mechanical flip tiles (e.g. "ACTIVE 99.9%")',
              },
              sub: { type: 'string', description: 'Optional small secondary text' },
              tag: { type: 'string', description: 'Optional status tag badge' },
            },
            required: ['label', 'value'],
          },
          description: 'Rows of mechanical split-flap tiles to flip and display',
        },
        tickerItems: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              symbol: { type: 'string' },
              price: { type: 'string' },
              change: { type: 'string' },
              up: { type: 'boolean' },
            },
            required: ['symbol', 'price', 'change'],
          },
          description: 'Optional live ticker tape items looping along the bottom border',
        },
        notes: { type: 'string', description: 'Speaker notes' },
      },
      required: ['id', 'title', 'flapRows'],
    },
  },
  {
    name: 'add_orderbook_slide',
    description:
      'Add a financial orderbook depth ladder slide with real-time green/red depth bars and midpoint spread indicator.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Presentation ID' },
        position: { type: 'number', description: '0-based index to insert page at' },
        badge: { type: 'string', description: 'Header badge pill text' },
        title: { type: 'string', description: 'Slide title' },
        subtitle: { type: 'string', description: 'Slide subtitle' },
        ladder: {
          type: 'object',
          properties: {
            bids: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  price: { type: 'string' },
                  size: { type: 'string' },
                  depthPct: { type: 'number' },
                },
                required: ['price', 'size', 'depthPct'],
              },
            },
            asks: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  price: { type: 'string' },
                  size: { type: 'string' },
                  depthPct: { type: 'number' },
                },
                required: ['price', 'size', 'depthPct'],
              },
            },
            midPrice: { type: 'string' },
            spread: { type: 'string' },
          },
          required: ['bids', 'asks'],
          description: 'Orderbook bids, asks, mid price, and spread depth metrics',
        },
        tickerItems: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              symbol: { type: 'string' },
              price: { type: 'string' },
              change: { type: 'string' },
              up: { type: 'boolean' },
            },
            required: ['symbol', 'price', 'change'],
          },
          description: 'Optional live ticker tape items looping along the bottom border',
        },
        notes: { type: 'string', description: 'Speaker notes' },
      },
      required: ['id', 'title', 'ladder'],
    },
  },
  {
    name: 'create_custom_animation',
    description:
      'Create and register custom CSS @keyframes animations and utility classes into a presentation deck, enabling AI agents to craft any custom motion physics or animated visual effects.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Presentation ID' },
        animationName: {
          type: 'string',
          description: 'Name of the animation (e.g. "floating-orb", "pulse-glitch")',
        },
        keyframes: {
          type: 'string',
          description:
            'CSS keyframes body (e.g. "0%, 100% { transform: translateY(0); } 50% { transform: translateY(-20px); }")',
        },
        className: {
          type: 'string',
          description:
            'Optional utility class name to bind (e.g. ".floating-orb { animation: floating-orb 3s ease-in-out infinite; }")',
        },
        css: {
          type: 'string',
          description: 'Optional full CSS snippet with custom rules, keyframes, or root variables',
        },
      },
      required: ['id'],
    },
  },
  {
    name: 'add_custom_animation_slide',
    description:
      'Add a fully custom animated slide with custom HTML/SVG markup (jsx), structured elements, and custom CSS keyframes, giving agents complete creative control like writing native code on a computer.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Presentation ID' },
        position: { type: 'number', description: '0-based index to insert page at' },
        badge: { type: 'string', description: 'Optional header badge pill text' },
        title: { type: 'string', description: 'Optional slide title' },
        subtitle: { type: 'string', description: 'Optional slide subtitle' },
        jsx: {
          type: 'string',
          description:
            'Raw HTML/SVG markup string to render directly with classes, styles, and animation tags',
        },
        customCss: {
          type: 'string',
          description: 'Custom CSS rules and @keyframes animations scoped to this slide',
        },
        elements: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              tag: { type: 'string' },
              className: { type: 'string' },
              style: { type: 'object' },
              content: { type: 'string' },
              children: { type: 'array' },
            },
          },
          description: 'Structured element tree as an alternative to raw jsx',
        },
        notes: { type: 'string', description: 'Speaker notes' },
      },
      required: ['id'],
    },
  },
  {
    name: 'add_radar_slide',
    description:
      'Add a sweeping circular sonar/radar dish slide with rotating beam, concentric range rings, distance markers, and pulsing target blips.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Presentation ID' },
        position: { type: 'number', description: '0-based index to insert page at' },
        badge: { type: 'string', description: 'Header badge pill text' },
        title: { type: 'string', description: 'Slide title' },
        subtitle: { type: 'string', description: 'Slide subtitle' },
        radarTargets: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              label: { type: 'string' },
              r: { type: 'number', description: 'Distance from center (0 to 1)' },
              angle: { type: 'number', description: 'Angle in degrees (0 to 360)' },
              status: { type: 'string' },
            },
            required: ['label', 'r', 'angle'],
          },
          description: 'Target blips tracking on the radar grid',
        },
        tickerItems: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              symbol: { type: 'string' },
              price: { type: 'string' },
              change: { type: 'string' },
              up: { type: 'boolean' },
            },
            required: ['symbol', 'price', 'change'],
          },
          description: 'Optional bottom ticker tape items',
        },
        notes: { type: 'string', description: 'Speaker notes' },
      },
      required: ['id', 'title'],
    },
  },
  {
    name: 'add_waveform_slide',
    description:
      'Add an acoustic / signal frequency spectrum visualizer slide with animated bouncing equalizer bars and glowing neon caps.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Presentation ID' },
        position: { type: 'number', description: '0-based index to insert page at' },
        badge: { type: 'string', description: 'Header badge pill text' },
        title: { type: 'string', description: 'Slide title' },
        subtitle: { type: 'string', description: 'Slide subtitle' },
        waveformBars: {
          type: 'array',
          items: { type: 'number' },
          description: 'Array of bar amplitudes (0 to 100)',
        },
        tickerItems: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              symbol: { type: 'string' },
              price: { type: 'string' },
              change: { type: 'string' },
              up: { type: 'boolean' },
            },
            required: ['symbol', 'price', 'change'],
          },
        },
        notes: { type: 'string', description: 'Speaker notes' },
      },
      required: ['id', 'title'],
    },
  },
  {
    name: 'add_pipeline_slide',
    description:
      'Add an architecture / data pipeline flow diagram slide with animated glowing dashed lines and flowing particle packets.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Presentation ID' },
        position: { type: 'number', description: '0-based index to insert page at' },
        badge: { type: 'string', description: 'Header badge pill text' },
        title: { type: 'string', description: 'Slide title' },
        subtitle: { type: 'string', description: 'Slide subtitle' },
        pipelineNodes: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              label: { type: 'string' },
              desc: { type: 'string' },
              latency: { type: 'string' },
              status: { type: 'string' },
            },
            required: ['label'],
          },
          description: 'Sequential pipeline stages/nodes',
        },
        tickerItems: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              symbol: { type: 'string' },
              price: { type: 'string' },
              change: { type: 'string' },
              up: { type: 'boolean' },
            },
            required: ['symbol', 'price', 'change'],
          },
        },
        notes: { type: 'string', description: 'Speaker notes' },
      },
      required: ['id', 'title'],
    },
  },
  {
    name: 'add_gauge_slide',
    description:
      'Add a circular precision progress gauge meter slide with animated SVG stroke sweep and percentage readout.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Presentation ID' },
        position: { type: 'number', description: '0-based index to insert page at' },
        badge: { type: 'string', description: 'Header badge pill text' },
        title: { type: 'string', description: 'Slide title' },
        subtitle: { type: 'string', description: 'Slide subtitle' },
        gaugeValue: { type: 'number', description: 'Current gauge value' },
        gaugeMax: { type: 'number', description: 'Maximum gauge value (default 100)' },
        gaugeUnit: { type: 'string', description: 'Unit symbol (default "%")' },
        statLabel: { type: 'string', description: 'Label shown inside the gauge' },
        tickerItems: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              symbol: { type: 'string' },
              price: { type: 'string' },
              change: { type: 'string' },
              up: { type: 'boolean' },
            },
            required: ['symbol', 'price', 'change'],
          },
        },
        notes: { type: 'string', description: 'Speaker notes' },
      },
      required: ['id', 'title', 'gaugeValue'],
    },
  },
  {
    name: 'add_matrix_slide',
    description:
      'Add a cyberpunk / high-tech terminal digital matrix stream slide with cascading vertical columns of hex and telemetry codes.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Presentation ID' },
        position: { type: 'number', description: '0-based index to insert page at' },
        badge: { type: 'string', description: 'Header badge pill text' },
        title: { type: 'string', description: 'Slide title' },
        subtitle: { type: 'string', description: 'Slide subtitle' },
        matrixColumns: {
          type: 'array',
          items: {
            type: 'array',
            items: { type: 'string' },
          },
          description: '2D array of columns and items to stream',
        },
        tickerItems: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              symbol: { type: 'string' },
              price: { type: 'string' },
              change: { type: 'string' },
              up: { type: 'boolean' },
            },
            required: ['symbol', 'price', 'change'],
          },
        },
        notes: { type: 'string', description: 'Speaker notes' },
      },
      required: ['id', 'title'],
    },
  },
  {
    name: 'get_skill_guide',
    description:
      'Retrieve full authoritative documentation, canvas constraints, code snippets, and rules for any open-slide native skill (slide-authoring, create-slide, create-theme, current-slide, apply-comments, or references like design-system, steps, transitions, morph, webfonts, assets, page-numbers).',
    inputSchema: {
      type: 'object',
      properties: {
        skill: {
          type: 'string',
          description:
            'Skill or reference name (e.g. "slide-authoring", "create-slide", "create-theme", "current-slide", "apply-comments", "steps", "transitions", "morph", "design-system", "webfonts", "assets", "page-numbers", or "all")',
        },
      },
      required: ['skill'],
    },
  },
  {
    name: 'validate_vertical_budget',
    description:
      'Validate whether a proposed slide page layout fits within the fixed 1920x1080 canvas without vertical overflow (the #1 rule in slide-authoring). Calculates exact usable height (1080 - 2*padding), line heights, bullet spacings, and component dimensions, returning an itemized breakdown and split recommendations.',
    inputSchema: {
      type: 'object',
      properties: {
        paddingY: {
          type: 'number',
          description: 'Vertical padding in px (default 120px; giving 840px usable budget)',
        },
        elements: {
          type: 'array',
          description: 'List of elements on the page in vertical reading order',
          items: {
            type: 'object',
            properties: {
              type: {
                type: 'string',
                enum: ['title', 'heading', 'subheading', 'body', 'bullet', 'code', 'custom'],
                description: 'Type of element',
              },
              label: { type: 'string', description: 'Label or text summary of the item' },
              fontSize: { type: 'number', description: 'Font size in px' },
              lineHeight: { type: 'number', description: 'Line height multiplier (e.g. 1.2, 1.5)' },
              lines: { type: 'number', description: 'Number of lines of text (wrap count)' },
              count: { type: 'number', description: 'For bullets: number of bullet items' },
              height: { type: 'number', description: 'For custom components/charts: explicit height in px' },
              gapBelow: { type: 'number', description: 'Margin or gap below this item in px (default 36px)' },
            },
            required: ['type'],
          },
        },
      },
      required: ['elements'],
    },
  },
  {
    name: 'audit_slide_deck',
    description:
      'Run the authoritative "Self-review before finishing" checklist from slide-authoring on any presentation deck: verifies 1920x1080 canvas rules, padding discipline, vertical height budgets, type scale limits, bullet line-wrap estimates, design tokens, notes index alignment, and morph element continuity.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Presentation ID to audit' },
      },
      required: ['id'],
    },
  },
  {
    name: 'scaffold_native_deck',
    description:
      'Scaffold a new presentation deck adhering strictly to the native create-slide workflow: applies aesthetic direction tailored to the topic, locks in page roles, sets design tokens, and aligns spoken talk tracks in speaker notes.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Unique kebab-case presentation ID' },
        title: { type: 'string', description: 'Presentation title' },
        theme: {
          type: 'string',
          description:
            'Registered theme ID (e.g. fieldwork, pommi, aero, rust-technical, cyber-dark, warm-editorial, light-clean)',
        },
        aesthetic: { type: 'string', description: 'Visual direction description or vibe' },
        motion: {
          type: 'string',
          enum: ['static', 'subtle', 'rich'],
          description: 'Motion level',
        },
        pages: {
          type: 'array',
          description: 'Array of page structures to scaffold',
          items: {
            type: 'object',
            properties: {
              role: {
                type: 'string',
                enum: [
                  'cover',
                  'agenda',
                  'divider',
                  'content',
                  'bignumber',
                  'quote',
                  'comparison',
                  'closing',
                  'animated',
                ],
                description: 'Page role archetype',
              },
              title: { type: 'string', description: 'Page heading / title' },
              subtitle: { type: 'string', description: 'Subtitle or lede' },
              badge: { type: 'string', description: 'Eyebrow or kicker badge' },
              points: { type: 'array', items: { type: 'string' }, description: 'Bullet points' },
              stat: { type: 'string', description: 'Hero number for bignumber role' },
              statLabel: { type: 'string', description: 'Label for hero number' },
              quote: { type: 'string', description: 'Quote text' },
              author: { type: 'string', description: 'Quote author' },
              notes: { type: 'string', description: 'Spoken talk track for speaker notes' },
              animationType: {
                type: 'string',
                enum: [
                  'chart',
                  'ticker',
                  'splitflap',
                  'orderbook',
                  'radar',
                  'waveform',
                  'pipeline',
                  'gauge',
                  'matrix',
                ],
                description: 'Optional live animation visualizer',
              },
            },
            required: ['role', 'title'],
          },
        },
      },
      required: ['id', 'title', 'pages'],
    },
  },
  {
    name: 'resolve_current_slide',
    description:
      'Resolve the active presentation page and inspect the selected element from the dev viewer cursor (matching current-slide native skill). Query this first whenever the user makes deictic references ("this page", "change the title here", "the slide I am looking at").',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'process_slide_comments',
    description:
      'Execute the apply-comments skill workflow: scans visual inspection comments for a presentation, returns targeted canvas coordinates and instructions, and optionally marks comments as resolved.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Presentation ID' },
        action: {
          type: 'string',
          enum: ['list', 'resolve_all', 'resolve_id'],
          description:
            'Action to perform: list pending comments, or resolve comments after applying edits',
        },
        commentId: { type: 'string', description: 'Comment ID when action is resolve_id' },
      },
      required: ['id'],
    },
  },
  {
    name: 'create_theme_spec',
    description:
      'Draft or register a new theme specification bundle matching themes/<id>.md (Palette, Typography, Layout, Fixed Title/Footer components, and Motion DNA).',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Kebab-case theme ID' },
        name: { type: 'string', description: 'Human-readable theme name' },
        description: { type: 'string', description: 'One-line elevator pitch' },
        mode: { type: 'string', enum: ['dark', 'light'], description: 'Background mode' },
        palette: {
          type: 'object',
          properties: {
            bg: { type: 'string' },
            text: { type: 'string' },
            accent: { type: 'string' },
            muted: { type: 'string' },
            surface: { type: 'string' },
            border: { type: 'string' },
          },
          required: ['bg', 'text', 'accent'],
        },
        fonts: {
          type: 'object',
          properties: {
            display: { type: 'string' },
            body: { type: 'string' },
          },
        },
        motion: {
          type: 'object',
          properties: {
            philosophy: { type: 'string', enum: ['static', 'subtle', 'rich'] },
            keyframes: { type: 'string' },
          },
        },
      },
      required: ['id', 'name', 'description', 'mode', 'palette'],
    },
  },
];

export async function handleMcpRequest(
  requestBody: any,
  env: Env,
  origin: string,
  user?: { email: string; role: 'admin' | 'user' } | null,
  token?: string,
): Promise<any> {
  const { id, method, params } = requestBody;

  if (method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2024-11-05',
        capabilities: {
          tools: {},
          prompts: {},
          resources: {},
        },
        serverInfo: {
          name: 'open-slide-official-mcp',
          version: '2.4.0',
        },
      },
    };
  }

  if (method === 'notifications/initialized') {
    return null;
  }

  if (method === 'ping') {
    return {
      jsonrpc: '2.0',
      id,
      result: {},
    };
  }

  if (method === 'prompts/list') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        prompts: MCP_PROMPTS,
      },
    };
  }

  if (method === 'prompts/get') {
    const { name, arguments: promptArgs = {} } = params || {};
    const promptDef = MCP_PROMPTS.find((p) => p.name === name);
    if (!promptDef) {
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32602, message: `Prompt not found: ${name}` },
      };
    }
    const doc = SKILL_DOCS[name];
    let promptText = doc ? doc.content : `Execute ${name} in open-slide.`;
    if (name === 'create-slide') {
      promptText = `# Workflow: Create Slide Deck\n\nTopic: ${promptArgs.topic || 'New Presentation'}\nTheme: ${promptArgs.theme || 'default'}\nPage Count: ${promptArgs.pageCount || '6-10'}\nMotion: ${promptArgs.motion || 'subtle'}\n\n${SKILL_DOCS['create-slide'].content}\n\n## Technical Canvas Contract\n${SKILL_DOCS['slide-authoring'].content}`;
    } else if (name === 'slide-authoring') {
      promptText = `# Technical Authoring Guide\nSlide ID: ${promptArgs.slideId || 'current'}\nInstruction: ${promptArgs.task || 'Author or update presentation'}\n\n${SKILL_DOCS['slide-authoring'].content}`;
    }
    return {
      jsonrpc: '2.0',
      id,
      result: {
        description: promptDef.description,
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: promptText,
            },
          },
        ],
      },
    };
  }

  if (method === 'resources/list') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        resources: MCP_RESOURCES,
      },
    };
  }

  if (method === 'resources/read') {
    const { uri } = params || {};
    const skillKey = (uri || '').replace(/^skills:\/\//, '');
    const doc = SKILL_DOCS[skillKey];
    if (doc) {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          contents: [
            {
              uri,
              mimeType: 'text/markdown',
              text: doc.content,
            },
          ],
        },
      };
    }
    if ((uri || '').startsWith('themes://')) {
      const themeId = (uri || '').replace(/^themes:\/\//, '');
      const themeDef = getThemeDefinition(themeId);
      if (themeDef) {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            contents: [
              {
                uri,
                mimeType: 'application/json',
                text: JSON.stringify(themeDef, null, 2),
              },
            ],
          },
        };
      }
    }
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32602, message: `Resource not found: ${uri}` },
    };
  }

  if (method === 'tools/list') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        tools: [...MCP_TOOLS, ...FILE_TOOLS],
      },
    };
  }

  if (method === 'tools/call') {
    const { name, arguments: args = {} } = params || {};
    try {
      const toolResult = isFileTool(name)
        ? await runFileTool(name, args ?? {}, env, origin, user, token)
        : await executeTool(name, args, env, origin, user);
      if (toolResult && typeof toolResult === 'object' && Array.isArray(toolResult.content)) {
        return { jsonrpc: '2.0', id, result: { content: toolResult.content } };
      }
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [
            {
              type: 'text',
              text:
                typeof toolResult === 'string' ? toolResult : JSON.stringify(toolResult, null, 2),
            },
          ],
        },
      };
    } catch (err: any) {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          isError: true,
          content: [
            {
              type: 'text',
              text: `Error executing tool ${name}: ${err.message || String(err)}`,
            },
          ],
        },
      };
    }
  }

  return {
    jsonrpc: '2.0',
    id,
    error: {
      code: -32601,
      message: `Method not found: ${method}`,
    },
  };
}

async function executeTool(
  name: string,
  args: any,
  env: Env,
  origin: string,
  user?: { email: string; role: 'admin' | 'user' } | null,
): Promise<any> {
  if (args) {
    args.id = args.id || args.slideId || args.presentationId;
    if (args.templateId && !args.template) {
      args.template = args.templateId;
    }
  }

  switch (name) {
    case 'get_current_slide': {
      const current = await getUserCurrentSlide(env, user?.email);
      if (!current || !current.slideId) {
        return {
          active: false,
          message:
            'No active presentation viewer session detected. Open a presentation in the browser to enable live deictic context.',
        };
      }
      return {
        active: true,
        ...current,
        pageNumber: (current.pageIndex ?? 0) + 1,
        viewerUrl: `${origin}/s/${current.slideId}?p=${(current.pageIndex ?? 0) + 1}`,
      };
    }

    case 'set_current_slide': {
      const targetId = args.id;
      const targetPage = args.pageIndex ?? 0;
      await setUserNavigationTarget(env, user?.email || adminEmail(env), {
        slideId: targetId,
        pageIndex: targetPage,
      });
      return {
        success: true,
        message: `Commanded viewer to navigate to "${targetId}" page ${targetPage + 1}.`,
        targetSlideId: targetId,
        targetPageIndex: targetPage,
        viewerUrl: `${origin}/s/${targetId}?p=${targetPage + 1}`,
      };
    }

    case 'list_presentations': {
      const slides = await listSlides(env, user?.email);
      return {
        total: slides.length,
        presentations: slides.map((s) => ({
          id: s.id,
          title: s.title,
          pageCount: s.pageCount,
          ownerEmail: s.ownerEmail,
          createdAt: s.createdAt,
          updatedAt: s.updatedAt,
          theme: s.theme,
          url: `${origin}/s/${s.id}`,
        })),
      };
    }

    case 'get_presentation': {
      const perm = await canUserEditSlide(env, args.id, user);
      if (!perm.allowed) {
        throw new Error(
          perm.reason || 'Permission denied: This presentation belongs to another user space.',
        );
      }
      const slide = await getSlide(env, args.id);
      if (!slide) {
        throw new Error(`Presentation "${args.id}" not found.`);
      }
      return {
        ...slide,
        viewerUrl: `${origin}/s/${slide.id}`,
        presenterUrl: `${origin}/s/${slide.id}/presenter`,
      };
    }

    case 'create_presentation': {
      const existing = await getSlide(env, args.id);
      if (existing) {
        throw new Error(`Presentation with ID "${args.id}" already exists.`);
      }

      const defaultDesign = {
        palette: {
          bg: '#08090B',
          text: '#F4F3EF',
          accent: '#FF7A2F',
          muted: '#8C8F96',
          surface: '#13151A',
          border: 'rgba(255,255,255,0.08)',
        },
        fonts: {
          display: 'Inter, system-ui, -apple-system, sans-serif',
          body: 'Inter, system-ui, -apple-system, sans-serif',
          mono: 'ui-monospace, "SF Mono", monospace',
        },
        typeScale: { hero: 160, title: 72, body: 28 },
        radius: 24,
      };

      const pages: SlidePage[] = (args.pages || []).map((p: SlidePage, idx: number) => ({
        ...p,
        id: p.id || `p-${idx + 1}`,
        name: p.name || `Slide ${idx + 1}`,
      }));

      const ownerEmail = user?.email || adminEmail(env);
      const deck: SlideDeck = {
        id: args.id,
        template: args.template,
        meta: {
          id: args.id,
          title: args.title,
          description: args.description || '',
          theme: args.theme || 'dark-modern',
          template: args.template,
          ownerEmail,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          tags: args.tags || [],
        },
        design: args.design
          ? {
              ...defaultDesign,
              ...args.design,
              palette: { ...defaultDesign.palette, ...(args.design.palette || {}) },
            }
          : defaultDesign,
        transition: args.transition || 'fade',
        googleFonts: args.googleFonts,
        fontUrl: args.fontUrl,
        customCss: args.customCss,
        pages,
        notes: args.notes || pages.map((p) => p.notes || undefined),
      };

      await saveSlide(env, deck, ownerEmail);
      if (args.folderId) {
        await assignFolder(env, deck.id, args.folderId, ownerEmail);
      }

      return {
        success: true,
        message: `Successfully created presentation "${deck.meta.title}" (${deck.pages.length} slides).`,
        id: deck.id,
        viewerUrl: `${origin}/s/${deck.id}`,
        presenterUrl: `${origin}/s/${deck.id}/presenter`,
      };
    }

    case 'list_storylines': {
      const { MOTION_STYLE_IDS } = await import('../packages/core/src/app/lib/motion/styles');
      return {
        storylines: listStorylines(args.locale),
        themes: listComposeThemes(),
        motionStyles: [...MOTION_STYLE_IDS, 'none'],
      };
    }

    case 'compose_presentation': {
      const ownerEmail = user?.email || adminEmail(env);
      const deck = await composeSlide(env, ownerEmail, {
        id: args.id,
        title: args.title,
        subtitle: args.subtitle,
        author: args.author,
        outline: typeof args.outline === 'string' && args.outline.trim() ? args.outline : undefined,
        compose: {
          useCase: args.useCase,
          theme: args.theme,
          motion: args.motion,
          length: args.length,
          locale: args.locale,
        },
      });
      if (args.folderId) {
        await assignFolder(env, deck.id, args.folderId, ownerEmail);
      }
      return {
        success: true,
        message: `Created "${deck.meta.title}" (${deck.pages.length} slides, ${deck.composer?.theme} theme).`,
        id: deck.id,
        pageCount: deck.pages.length,
        layouts: deck.pages.map((p) => p.layout),
        viewerUrl: `${origin}/s/${deck.id}`,
        presenterUrl: `${origin}/s/${deck.id}/presenter`,
      };
    }

    case 'get_outline': {
      const deck = await getSlide(env, args.id);
      if (!deck) throw new Error(`Presentation "${args.id}" not found.`);
      if (deck.renderMode === 'compiled') throw new Error('This presentation is written in code; use the file tools instead.');
      return { id: deck.id, slides: outlineOf(deck) };
    }

    case 'update_outline': {
      const deck = await saveOutline(env, args.id, { cards: args.cards });
      return {
        success: true,
        id: deck.id,
        pageCount: deck.pages.length,
        slides: outlineOf(deck).map((s) => ({ key: s.key, layout: s.layout, title: s.title })),
      };
    }

    case 'list_themes': {
      const themes = listRegisteredThemes();
      return {
        total: themes.length,
        themes,
      };
    }

    case 'get_theme': {
      const def = getThemeDefinition(args.theme);
      if (!def) {
        throw new Error(`Theme "${args.theme}" not found.`);
      }
      return def;
    }

    case 'update_presentation': {
      const perm = await canUserEditSlide(env, args.id, user);
      if (!perm.allowed) {
        throw new Error(
          perm.reason || 'Permission denied: You can only edit your own presentations.',
        );
      }

      const deck = await getSlide(env, args.id);
      if (!deck) {
        throw new Error(`Presentation "${args.id}" not found.`);
      }

      if (args.title) deck.meta.title = args.title;
      if (args.description !== undefined) deck.meta.description = args.description;
      if (args.theme) deck.meta.theme = args.theme;
      if (args.design) deck.design = { ...deck.design, ...args.design };
      if (args.tags) deck.meta.tags = args.tags;
      if (args.transition !== undefined) deck.transition = args.transition;
      if (args.googleFonts !== undefined) deck.googleFonts = args.googleFonts;
      if (args.fontUrl !== undefined) deck.fontUrl = args.fontUrl;
      if (args.customCss !== undefined) deck.customCss = args.customCss;

      await saveSlide(env, deck);
      if (args.folderId !== undefined) {
        await assignFolder(env, deck.id, args.folderId || '', user?.email);
      }

      return {
        success: true,
        message: `Updated presentation "${deck.meta.title}".`,
        id: deck.id,
        pageCount: deck.pages.length,
        viewerUrl: `${origin}/s/${deck.id}`,
      };
    }

    case 'delete_presentation': {
      const perm = await canUserEditSlide(env, args.id, user);
      if (!perm.allowed) {
        throw new Error(
          perm.reason || 'Permission denied: You can only edit your own presentations.',
        );
      }

      const ok = await deleteSlide(env, args.id);
      if (!ok) {
        throw new Error(`Presentation "${args.id}" not found.`);
      }
      return {
        success: true,
        message: `Deleted presentation "${args.id}".`,
      };
    }

    case 'duplicate_presentation': {
      const perm = await canUserEditSlide(env, args.id, user);
      if (!perm.allowed) {
        throw new Error(
          perm.reason || 'Permission denied: You can only duplicate your own presentations.',
        );
      }

      const newId = await duplicateSlide(env, args.id, args.newTitle, user?.email);
      return {
        success: true,
        newSlideId: newId,
        message: `Duplicated presentation to "${newId}".`,
        viewerUrl: `${origin}/s/${newId}`,
      };
    }

    case 'add_slide_page': {
      const perm = await canUserEditSlide(env, args.id, user);
      if (!perm.allowed) {
        throw new Error(
          perm.reason || 'Permission denied: You can only edit your own presentations.',
        );
      }

      const deck = await getSlide(env, args.id);
      if (!deck) {
        throw new Error(`Presentation "${args.id}" not found.`);
      }

      const newPage: SlidePage = {
        ...args.page,
        id: args.page.id || `p-${Date.now()}`,
        name: args.page.name || `Slide ${deck.pages.length + 1}`,
      };

      if (
        typeof args.position === 'number' &&
        args.position >= 0 &&
        args.position <= deck.pages.length
      ) {
        deck.pages.splice(args.position, 0, newPage);
        if (deck.notes) deck.notes.splice(args.position, 0, newPage.notes || undefined);
      } else {
        deck.pages.push(newPage);
        if (deck.notes) deck.notes.push(newPage.notes || undefined);
      }

      await saveSlide(env, deck);
      return {
        success: true,
        message: `Added slide to "${deck.meta.title}".`,
        totalSlides: deck.pages.length,
      };
    }

    case 'add_animated_chart_slide': {
      const perm = await canUserEditSlide(env, args.id, user);
      if (!perm.allowed) {
        throw new Error(
          perm.reason || 'Permission denied: You can only edit your own presentations.',
        );
      }

      const deck = await getSlide(env, args.id);
      if (!deck) {
        throw new Error(`Presentation "${args.id}" not found.`);
      }

      const newPage: SlidePage = {
        id: `p-${Date.now()}`,
        name: args.title || `Slide ${deck.pages.length + 1}`,
        layout: 'animated-chart',
        badge: args.badge,
        title: args.title,
        subtitle: args.subtitle,
        chartLabel: args.chartLabel,
        chartValue: args.chartValue,
        chartDelta: args.chartDelta,
        chartContext: args.chartContext,
        chartData: args.chartData,
        tickerItems: args.tickerItems,
        notes: args.notes,
      };

      if (
        typeof args.position === 'number' &&
        args.position >= 0 &&
        args.position <= deck.pages.length
      ) {
        deck.pages.splice(args.position, 0, newPage);
        if (deck.notes) deck.notes.splice(args.position, 0, newPage.notes || undefined);
      } else {
        deck.pages.push(newPage);
        if (deck.notes) deck.notes.push(newPage.notes || undefined);
      }

      await saveSlide(env, deck);
      return {
        success: true,
        message: `Added animated chart slide to "${deck.meta.title}".`,
        totalSlides: deck.pages.length,
        pageIndex: typeof args.position === 'number' ? args.position : deck.pages.length - 1,
      };
    }

    case 'add_ticker_tape_slide': {
      const perm = await canUserEditSlide(env, args.id, user);
      if (!perm.allowed) {
        throw new Error(
          perm.reason || 'Permission denied: You can only edit your own presentations.',
        );
      }

      const deck = await getSlide(env, args.id);
      if (!deck) {
        throw new Error(`Presentation "${args.id}" not found.`);
      }

      const newPage: SlidePage = {
        id: `p-${Date.now()}`,
        name: args.title || `Slide ${deck.pages.length + 1}`,
        layout: 'ticker-tape',
        badge: args.badge,
        title: args.title,
        subtitle: args.subtitle,
        stat: args.stat,
        statLabel: args.statLabel,
        tickerItems: args.tickerItems,
        notes: args.notes,
      };

      if (
        typeof args.position === 'number' &&
        args.position >= 0 &&
        args.position <= deck.pages.length
      ) {
        deck.pages.splice(args.position, 0, newPage);
        if (deck.notes) deck.notes.splice(args.position, 0, newPage.notes || undefined);
      } else {
        deck.pages.push(newPage);
        if (deck.notes) deck.notes.push(newPage.notes || undefined);
      }

      await saveSlide(env, deck);
      return {
        success: true,
        message: `Added ticker tape slide to "${deck.meta.title}".`,
        totalSlides: deck.pages.length,
        pageIndex: typeof args.position === 'number' ? args.position : deck.pages.length - 1,
      };
    }

    case 'add_split_flap_slide': {
      const perm = await canUserEditSlide(env, args.id, user);
      if (!perm.allowed) {
        throw new Error(
          perm.reason || 'Permission denied: You can only edit your own presentations.',
        );
      }

      const deck = await getSlide(env, args.id);
      if (!deck) {
        throw new Error(`Presentation "${args.id}" not found.`);
      }

      const newPage: SlidePage = {
        id: `p-${Date.now()}`,
        name: args.title || `Slide ${deck.pages.length + 1}`,
        layout: 'split-flap',
        badge: args.badge,
        title: args.title,
        subtitle: args.subtitle,
        flapRows: args.flapRows,
        tickerItems: args.tickerItems,
        notes: args.notes,
      };

      if (
        typeof args.position === 'number' &&
        args.position >= 0 &&
        args.position <= deck.pages.length
      ) {
        deck.pages.splice(args.position, 0, newPage);
        if (deck.notes) deck.notes.splice(args.position, 0, newPage.notes || undefined);
      } else {
        deck.pages.push(newPage);
        if (deck.notes) deck.notes.push(newPage.notes || undefined);
      }

      await saveSlide(env, deck);
      return {
        success: true,
        message: `Added split flap slide to "${deck.meta.title}".`,
        totalSlides: deck.pages.length,
        pageIndex: typeof args.position === 'number' ? args.position : deck.pages.length - 1,
      };
    }

    case 'add_orderbook_slide': {
      const perm = await canUserEditSlide(env, args.id, user);
      if (!perm.allowed) {
        throw new Error(
          perm.reason || 'Permission denied: You can only edit your own presentations.',
        );
      }

      const deck = await getSlide(env, args.id);
      if (!deck) {
        throw new Error(`Presentation "${args.id}" not found.`);
      }

      const newPage: SlidePage = {
        id: `p-${Date.now()}`,
        name: args.title || `Slide ${deck.pages.length + 1}`,
        layout: 'orderbook',
        badge: args.badge,
        title: args.title,
        subtitle: args.subtitle,
        ladder: args.ladder,
        tickerItems: args.tickerItems,
        notes: args.notes,
      };

      if (
        typeof args.position === 'number' &&
        args.position >= 0 &&
        args.position <= deck.pages.length
      ) {
        deck.pages.splice(args.position, 0, newPage);
        if (deck.notes) deck.notes.splice(args.position, 0, newPage.notes || undefined);
      } else {
        deck.pages.push(newPage);
        if (deck.notes) deck.notes.push(newPage.notes || undefined);
      }

      await saveSlide(env, deck);
      return {
        success: true,
        message: `Added orderbook ladder slide to "${deck.meta.title}".`,
        totalSlides: deck.pages.length,
        pageIndex: typeof args.position === 'number' ? args.position : deck.pages.length - 1,
      };
    }

    case 'create_custom_animation': {
      const perm = await canUserEditSlide(env, args.id, user);
      if (!perm.allowed) {
        throw new Error(
          perm.reason || 'Permission denied: You can only edit your own presentations.',
        );
      }

      const deck = await getSlide(env, args.id);
      if (!deck) throw new Error(`Presentation "${args.id}" not found.`);

      let cssSnippet = args.css || '';
      if (args.animationName && args.keyframes) {
        cssSnippet += `\n@keyframes ${args.animationName} {\n${args.keyframes}\n}\n`;
        if (args.className) {
          cssSnippet += `${args.className} { animation: ${args.animationName} 3s ease-in-out infinite; }\n`;
        }
      }

      const existingCss = deck.customCss || '';
      deck.customCss = `${existingCss}\n${cssSnippet}`.trim();
      await saveSlide(env, deck);

      return {
        success: true,
        message: `Registered custom animation "${args.animationName || 'custom'}" into deck "${deck.meta.title}".`,
        customCss: deck.customCss,
      };
    }

    case 'add_custom_animation_slide': {
      const perm = await canUserEditSlide(env, args.id, user);
      if (!perm.allowed) {
        throw new Error(
          perm.reason || 'Permission denied: You can only edit your own presentations.',
        );
      }

      const deck = await getSlide(env, args.id);
      if (!deck) throw new Error(`Presentation "${args.id}" not found.`);

      const newPage: SlidePage = {
        id: `p-${Date.now()}`,
        name: args.title || `Slide ${deck.pages.length + 1}`,
        layout: 'custom-jsx',
        badge: args.badge,
        title: args.title,
        subtitle: args.subtitle,
        jsx: args.jsx,
        customCss: args.customCss,
        elements: args.elements,
        notes: args.notes,
      };

      if (
        typeof args.position === 'number' &&
        args.position >= 0 &&
        args.position <= deck.pages.length
      ) {
        deck.pages.splice(args.position, 0, newPage);
        if (deck.notes) deck.notes.splice(args.position, 0, newPage.notes || undefined);
      } else {
        deck.pages.push(newPage);
        if (deck.notes) deck.notes.push(newPage.notes || undefined);
      }

      await saveSlide(env, deck);
      return {
        success: true,
        message: `Added custom animation slide to "${deck.meta.title}".`,
        totalSlides: deck.pages.length,
        pageIndex: typeof args.position === 'number' ? args.position : deck.pages.length - 1,
      };
    }

    case 'add_radar_slide': {
      const perm = await canUserEditSlide(env, args.id, user);
      if (!perm.allowed) {
        throw new Error(
          perm.reason || 'Permission denied: You can only edit your own presentations.',
        );
      }

      const deck = await getSlide(env, args.id);
      if (!deck) throw new Error(`Presentation "${args.id}" not found.`);

      const newPage: SlidePage = {
        id: `p-${Date.now()}`,
        name: args.title || `Slide ${deck.pages.length + 1}`,
        layout: 'radar',
        badge: args.badge,
        title: args.title,
        subtitle: args.subtitle,
        radarTargets: args.radarTargets,
        tickerItems: args.tickerItems,
        notes: args.notes,
      };

      if (
        typeof args.position === 'number' &&
        args.position >= 0 &&
        args.position <= deck.pages.length
      ) {
        deck.pages.splice(args.position, 0, newPage);
        if (deck.notes) deck.notes.splice(args.position, 0, newPage.notes || undefined);
      } else {
        deck.pages.push(newPage);
        if (deck.notes) deck.notes.push(newPage.notes || undefined);
      }

      await saveSlide(env, deck);
      return {
        success: true,
        message: `Added radar slide to "${deck.meta.title}".`,
        totalSlides: deck.pages.length,
        pageIndex: typeof args.position === 'number' ? args.position : deck.pages.length - 1,
      };
    }

    case 'add_waveform_slide': {
      const perm = await canUserEditSlide(env, args.id, user);
      if (!perm.allowed) {
        throw new Error(
          perm.reason || 'Permission denied: You can only edit your own presentations.',
        );
      }

      const deck = await getSlide(env, args.id);
      if (!deck) throw new Error(`Presentation "${args.id}" not found.`);

      const newPage: SlidePage = {
        id: `p-${Date.now()}`,
        name: args.title || `Slide ${deck.pages.length + 1}`,
        layout: 'waveform',
        badge: args.badge,
        title: args.title,
        subtitle: args.subtitle,
        waveformBars: args.waveformBars,
        tickerItems: args.tickerItems,
        notes: args.notes,
      };

      if (
        typeof args.position === 'number' &&
        args.position >= 0 &&
        args.position <= deck.pages.length
      ) {
        deck.pages.splice(args.position, 0, newPage);
        if (deck.notes) deck.notes.splice(args.position, 0, newPage.notes || undefined);
      } else {
        deck.pages.push(newPage);
        if (deck.notes) deck.notes.push(newPage.notes || undefined);
      }

      await saveSlide(env, deck);
      return {
        success: true,
        message: `Added waveform slide to "${deck.meta.title}".`,
        totalSlides: deck.pages.length,
        pageIndex: typeof args.position === 'number' ? args.position : deck.pages.length - 1,
      };
    }

    case 'add_pipeline_slide': {
      const perm = await canUserEditSlide(env, args.id, user);
      if (!perm.allowed) {
        throw new Error(
          perm.reason || 'Permission denied: You can only edit your own presentations.',
        );
      }

      const deck = await getSlide(env, args.id);
      if (!deck) throw new Error(`Presentation "${args.id}" not found.`);

      const newPage: SlidePage = {
        id: `p-${Date.now()}`,
        name: args.title || `Slide ${deck.pages.length + 1}`,
        layout: 'pipeline',
        badge: args.badge,
        title: args.title,
        subtitle: args.subtitle,
        pipelineNodes: args.pipelineNodes,
        tickerItems: args.tickerItems,
        notes: args.notes,
      };

      if (
        typeof args.position === 'number' &&
        args.position >= 0 &&
        args.position <= deck.pages.length
      ) {
        deck.pages.splice(args.position, 0, newPage);
        if (deck.notes) deck.notes.splice(args.position, 0, newPage.notes || undefined);
      } else {
        deck.pages.push(newPage);
        if (deck.notes) deck.notes.push(newPage.notes || undefined);
      }

      await saveSlide(env, deck);
      return {
        success: true,
        message: `Added pipeline slide to "${deck.meta.title}".`,
        totalSlides: deck.pages.length,
        pageIndex: typeof args.position === 'number' ? args.position : deck.pages.length - 1,
      };
    }

    case 'add_gauge_slide': {
      const perm = await canUserEditSlide(env, args.id, user);
      if (!perm.allowed) {
        throw new Error(
          perm.reason || 'Permission denied: You can only edit your own presentations.',
        );
      }

      const deck = await getSlide(env, args.id);
      if (!deck) throw new Error(`Presentation "${args.id}" not found.`);

      const newPage: SlidePage = {
        id: `p-${Date.now()}`,
        name: args.title || `Slide ${deck.pages.length + 1}`,
        layout: 'gauge',
        badge: args.badge,
        title: args.title,
        subtitle: args.subtitle,
        gaugeValue: args.gaugeValue,
        gaugeMax: args.gaugeMax,
        gaugeUnit: args.gaugeUnit,
        statLabel: args.statLabel,
        tickerItems: args.tickerItems,
        notes: args.notes,
      };

      if (
        typeof args.position === 'number' &&
        args.position >= 0 &&
        args.position <= deck.pages.length
      ) {
        deck.pages.splice(args.position, 0, newPage);
        if (deck.notes) deck.notes.splice(args.position, 0, newPage.notes || undefined);
      } else {
        deck.pages.push(newPage);
        if (deck.notes) deck.notes.push(newPage.notes || undefined);
      }

      await saveSlide(env, deck);
      return {
        success: true,
        message: `Added gauge slide to "${deck.meta.title}".`,
        totalSlides: deck.pages.length,
        pageIndex: typeof args.position === 'number' ? args.position : deck.pages.length - 1,
      };
    }

    case 'add_matrix_slide': {
      const perm = await canUserEditSlide(env, args.id, user);
      if (!perm.allowed) {
        throw new Error(
          perm.reason || 'Permission denied: You can only edit your own presentations.',
        );
      }

      const deck = await getSlide(env, args.id);
      if (!deck) throw new Error(`Presentation "${args.id}" not found.`);

      const newPage: SlidePage = {
        id: `p-${Date.now()}`,
        name: args.title || `Slide ${deck.pages.length + 1}`,
        layout: 'matrix',
        badge: args.badge,
        title: args.title,
        subtitle: args.subtitle,
        matrixColumns: args.matrixColumns,
        tickerItems: args.tickerItems,
        notes: args.notes,
      };

      if (
        typeof args.position === 'number' &&
        args.position >= 0 &&
        args.position <= deck.pages.length
      ) {
        deck.pages.splice(args.position, 0, newPage);
        if (deck.notes) deck.notes.splice(args.position, 0, newPage.notes || undefined);
      } else {
        deck.pages.push(newPage);
        if (deck.notes) deck.notes.push(newPage.notes || undefined);
      }

      await saveSlide(env, deck);
      return {
        success: true,
        message: `Added matrix digital rain slide to "${deck.meta.title}".`,
        totalSlides: deck.pages.length,
        pageIndex: typeof args.position === 'number' ? args.position : deck.pages.length - 1,
      };
    }

    case 'update_slide_page': {
      const perm = await canUserEditSlide(env, args.id, user);
      if (!perm.allowed) {
        throw new Error(
          perm.reason || 'Permission denied: You can only edit your own presentations.',
        );
      }

      const deck = await getSlide(env, args.id);
      if (!deck) {
        throw new Error(`Presentation "${args.id}" not found.`);
      }

      const idx = args.pageIndex;
      if (idx < 0 || idx >= deck.pages.length) {
        throw new Error(`Invalid pageIndex ${idx}.`);
      }

      deck.pages[idx] = { ...deck.pages[idx], ...args.page };
      if (args.page.notes !== undefined && deck.notes) {
        deck.notes[idx] = args.page.notes;
      }

      await saveSlide(env, deck);
      return {
        success: true,
        message: `Updated slide #${idx + 1} in "${deck.meta.title}".`,
        page: deck.pages[idx],
      };
    }

    case 'delete_slide_page': {
      const perm = await canUserEditSlide(env, args.id, user);
      if (!perm.allowed) {
        throw new Error(
          perm.reason || 'Permission denied: You can only edit your own presentations.',
        );
      }

      await deleteSlidePage(env, args.id, args.pageIndex);
      const deck = await getSlide(env, args.id);
      return {
        success: true,
        message: `Deleted slide page #${args.pageIndex + 1}.`,
        remainingSlides: deck?.pages?.length ?? 0,
      };
    }

    case 'duplicate_slide_page': {
      const perm = await canUserEditSlide(env, args.id, user);
      if (!perm.allowed) {
        throw new Error(
          perm.reason || 'Permission denied: You can only edit your own presentations.',
        );
      }

      await duplicateSlidePage(env, args.id, args.pageIndex);
      const deck = await getSlide(env, args.id);
      return {
        success: true,
        message: `Duplicated slide page #${args.pageIndex + 1}.`,
        totalSlides: deck?.pages?.length ?? 0,
      };
    }

    case 'reorder_slide_pages': {
      const perm = await canUserEditSlide(env, args.id, user);
      if (!perm.allowed) {
        throw new Error(
          perm.reason || 'Permission denied: You can only edit your own presentations.',
        );
      }

      await reorderSlidePages(env, args.id, args.order || []);
      const deck = await getSlide(env, args.id);
      return {
        success: true,
        message: 'Reordered slide pages successfully.',
        order: args.order,
        pages: deck?.pages.map((p, idx) => ({ index: idx, title: p.title })),
      };
    }

    case 'move_slide_page': {
      const perm = await canUserEditSlide(env, args.id, user);
      if (!perm.allowed) {
        throw new Error(
          perm.reason || 'Permission denied: You can only edit your own presentations.',
        );
      }

      const deck = await moveSlidePage(env, args.id, args.fromIndex, args.toIndex);
      return {
        success: true,
        message: `Moved page ${args.fromIndex + 1} to ${args.toIndex + 1}.`,
        pages: deck?.pages.map((p, idx) => ({ index: idx, title: p.title })),
      };
    }

    case 'edit_slide_content': {
      const perm = await canUserEditSlide(env, args.id, user);
      if (!perm.allowed) {
        throw new Error(
          perm.reason || 'Permission denied: You can only edit your own presentations.',
        );
      }

      const deck = await editSlideContent(env, args.id, args.pageIndex, args.updates || {});
      return {
        success: true,
        message: `Updated content on slide page #${args.pageIndex + 1}.`,
        page: deck?.pages?.[args.pageIndex],
      };
    }

    case 'batch_edit_slide': {
      const perm = await canUserEditSlide(env, args.id, user);
      if (!perm.allowed) {
        throw new Error(
          perm.reason || 'Permission denied: You can only edit your own presentations.',
        );
      }

      await saveSlideEdits(env, args.id, args.edits || []);
      const deck = await getSlide(env, args.id);
      return {
        success: true,
        message: 'Applied batch edits successfully.',
        pageCount: deck?.pages?.length,
      };
    }

    case 'get_slide_design': {
      const perm = await canUserEditSlide(env, args.id, user);
      if (!perm.allowed) {
        throw new Error(
          perm.reason || 'Permission denied: You can only inspect your own presentations.',
        );
      }

      const d = await getSlideDesign(env, args.id);
      return d;
    }

    case 'update_slide_design': {
      const perm = await canUserEditSlide(env, args.id, user);
      if (!perm.allowed) {
        throw new Error(
          perm.reason || 'Permission denied: You can only edit your own presentations.',
        );
      }

      const updated = await saveSlideDesign(env, args.id, args.patch || {});
      return {
        success: true,
        message: 'Updated slide design system.',
        design: updated,
      };
    }

    case 'shuffle_slide_design': {
      const perm = await canUserEditSlide(env, args.id, user);
      if (!perm.allowed) {
        throw new Error(
          perm.reason || 'Permission denied: You can only edit your own presentations.',
        );
      }

      const nextDesign = await shuffleSlideDesign(env, args.id);
      return {
        success: true,
        message: 'Shuffled presentation palette.',
        design: nextDesign,
      };
    }

    case 'update_slide_transition': {
      const perm = await canUserEditSlide(env, args.id, user);
      if (!perm.allowed) {
        throw new Error(
          perm.reason || 'Permission denied: You can only edit your own presentations.',
        );
      }

      const target = await getSlide(env, args.id);
      if (target?.renderMode === 'compiled') {
        const name = args.preset ?? null;
        if (args.duration !== undefined || args.enter || args.exit || args.easing)
          throw new Error(
            'This deck is compiled from TSX: set a preset here, or edit the `transition` export with edit_slide_file for custom timing.',
          );
        if (name !== null && !TRANSITION_NAMES.includes(name))
          throw new Error(`Unknown preset "${name}". Use one of: ${TRANSITION_NAMES.join(', ')}.`);
        const page = args.pageIndex ?? null;
        if (page !== null && (!Number.isInteger(page) || page < 0 || page >= (target.pageCount ?? 0)))
          throw new Error('pageIndex is out of range.');
        const { entry, source } = entrySource(target);
        const next = setTransitionInSource(source, page, name);
        if (next === null) throw new Error('Could not place the transition in this deck\'s source.');
        if (next !== source) {
          updateSources(target, { [entry]: next });
          await saveSlide(env, target);
        }
        return {
          success: true,
          message:
            page !== null
              ? `Set page ${page + 1} transition to ${name ?? 'the deck default'}.`
              : `Set the deck transition to ${name ?? 'none'}.`,
        };
      }

      let transitionConfig: any = args.preset;
      if (args.duration !== undefined || args.enter || args.exit || args.morph) {
        transitionConfig = {
          duration: args.duration ?? 400,
          easing: args.easing,
          morph: args.morph,
          enter: args.enter,
          exit: args.exit,
        };
      }

      const updated = await updateSlideTransition(env, args.id, transitionConfig, args.pageIndex);
      if (!updated) throw new Error(`Presentation "${args.id}" not found.`);

      return {
        success: true,
        message:
          args.pageIndex !== undefined
            ? `Updated transition for slide page #${args.pageIndex + 1}.`
            : 'Updated presentation-wide default transition.',
        transition:
          args.pageIndex !== undefined
            ? updated.pages[args.pageIndex]?.transition
            : updated.transition,
      };
    }

    case 'update_slide_fonts': {
      const perm = await canUserEditSlide(env, args.id, user);
      if (!perm.allowed) {
        throw new Error(
          perm.reason || 'Permission denied: You can only edit your own presentations.',
        );
      }

      const updated = await updateSlideFonts(env, args.id, {
        pairing: args.pairing,
        fonts: args.fonts,
        googleFonts: args.googleFonts,
        fontUrl: args.fontUrl,
      });
      if (!updated) throw new Error(`Presentation "${args.id}" not found.`);

      return {
        success: true,
        message: 'Updated presentation typography and font families.',
        fonts: updated.design?.fonts,
        googleFonts: updated.googleFonts,
        fontUrl: updated.fontUrl,
      };
    }

    case 'list_available_fonts': {
      return {
        pairings: Object.entries(FONT_PAIRINGS).map(([key, val]) => ({
          key,
          name: val.name,
          description: val.description,
          fonts: val.fonts,
          googleFonts: val.googleFonts,
        })),
      };
    }

    case 'set_stepped_reveals': {
      const perm = await canUserEditSlide(env, args.id, user);
      if (!perm.allowed) {
        throw new Error(
          perm.reason || 'Permission denied: You can only edit your own presentations.',
        );
      }

      const updated = await setSteppedReveals(env, args.id, args.pageIndex, !!args.enabled);
      if (!updated) throw new Error(`Presentation "${args.id}" or page not found.`);

      return {
        success: true,
        message: `${args.enabled ? 'Enabled' : 'Disabled'} stepped item reveals on page #${args.pageIndex + 1}.`,
        pageIndex: args.pageIndex,
        stepped: !!args.enabled,
      };
    }

    case 'add_slide_custom_css': {
      const perm = await canUserEditSlide(env, args.id, user);
      if (!perm.allowed) {
        throw new Error(
          perm.reason || 'Permission denied: You can only edit your own presentations.',
        );
      }

      const updated = await addSlideCustomCss(env, args.id, args.css, args.pageIndex);
      if (!updated) throw new Error(`Presentation "${args.id}" not found.`);

      return {
        success: true,
        message:
          args.pageIndex !== undefined
            ? `Injected custom CSS into slide page #${args.pageIndex + 1}.`
            : 'Injected custom CSS into presentation deck.',
      };
    }

    case 'get_speaker_notes': {
      const perm = await canUserEditSlide(env, args.id, user);
      if (!perm.allowed) {
        throw new Error(
          perm.reason || 'Permission denied: You can only view your own presentations.',
        );
      }

      const deck = await getSlide(env, args.id);
      if (!deck) throw new Error(`Presentation "${args.id}" not found.`);

      if (typeof args.pageIndex === 'number') {
        return {
          pageIndex: args.pageIndex,
          note: deck.notes?.[args.pageIndex] ?? null,
        };
      }

      return {
        slideId: deck.id,
        notes: (deck.pages || []).map((p, idx) => ({
          pageIndex: idx,
          pageTitle: p.title,
          note: deck.notes?.[idx] ?? p.notes ?? null,
        })),
      };
    }

    case 'update_speaker_notes': {
      const perm = await canUserEditSlide(env, args.id, user);
      if (!perm.allowed) {
        throw new Error(
          perm.reason || 'Permission denied: You can only edit your own presentations.',
        );
      }

      if (typeof args.pageIndex === 'number' && args.note !== undefined) {
        await saveSlideNote(env, args.id, args.pageIndex, args.note);
      } else if (Array.isArray(args.notes)) {
        for (let i = 0; i < args.notes.length; i++) {
          await saveSlideNote(env, args.id, i, args.notes[i]);
        }
      }

      const deck = await getSlide(env, args.id);
      return {
        success: true,
        message: 'Updated speaker notes.',
        notes: deck?.notes,
      };
    }

    case 'get_visual_comments': {
      const comments = await getOfficialComments(env, args.id);
      const filter = args.filter || 'all';
      const filtered = comments.filter((c) => {
        if (filter === 'unresolved') return !c.resolved;
        if (filter === 'resolved') return !!c.resolved;
        return true;
      });

      return {
        slideId: args.id,
        total: filtered.length,
        comments: filtered.map((c) => ({
          id: c.id,
          page: c.page,
          line: c.line,
          text: c.text,
          rect: c.rect,
          resolved: !!c.resolved,
          createdAt: c.createdAt,
        })),
      };
    }

    case 'add_visual_comment': {
      const perm = await canUserEditSlide(env, args.id, user);
      if (!perm.allowed) {
        throw new Error(
          perm.reason || 'Permission denied: You can only comment on your own presentations.',
        );
      }

      const comment = await addOfficialComment(env, {
        id: `c-${Date.now().toString(16).slice(-8)}`,
        slideId: args.id,
        page: args.page,
        text: args.text,
        rect: args.rect,
        resolved: false,
        createdAt: new Date().toISOString(),
      });

      return {
        success: true,
        message: 'Added visual comment on slide canvas.',
        comment,
      };
    }

    case 'resolve_visual_comment': {
      const perm = await canUserEditSlide(env, args.id, user);
      if (!perm.allowed) {
        throw new Error(
          perm.reason || 'Permission denied: You can only edit your own presentations.',
        );
      }

      const ok = await resolveOfficialComment(env, args.id, args.commentId);
      if (!ok) {
        throw new Error(`Comment "${args.commentId}" not found for slide "${args.id}".`);
      }
      return {
        success: true,
        message: `Comment "${args.commentId}" marked resolved.`,
      };
    }

    case 'delete_visual_comment': {
      const perm = await canUserEditSlide(env, args.id, user);
      if (!perm.allowed) {
        throw new Error(
          perm.reason || 'Permission denied: You can only edit your own presentations.',
        );
      }

      const ok = await deleteOfficialComment(env, args.id, args.commentId);
      if (!ok) {
        throw new Error(`Comment "${args.commentId}" not found.`);
      }
      return {
        success: true,
        message: `Deleted visual comment "${args.commentId}".`,
      };
    }

    case 'list_folders': {
      const manifest = await getFoldersManifest(env, user?.email);
      return manifest;
    }

    case 'create_folder': {
      const folder = await createFolder(
        env,
        args.name,
        { type: 'emoji', value: args.icon || '📁' },
        user?.email,
      );
      return {
        success: true,
        folder,
      };
    }

    case 'move_slide_to_folder': {
      const perm = await canUserEditSlide(env, args.slideId, user);
      if (!perm.allowed) {
        throw new Error(
          perm.reason || 'Permission denied: You can only edit your own presentations.',
        );
      }

      await assignFolder(env, args.slideId, args.folderId || '', user?.email);
      return {
        success: true,
        slideId: args.slideId,
        folderId: args.folderId ?? null,
      };
    }

    case 'list_slide_assets': {
      const assets = await getAssetsList(env, args.id);
      return {
        slideId: args.id,
        total: assets.length,
        assets,
      };
    }

    case 'add_slide_asset': {
      const perm = await canUserEditSlide(env, args.id, user);
      if (!perm.allowed) {
        throw new Error(
          perm.reason || 'Permission denied: You can only edit your own presentations.',
        );
      }

      let bytes: ArrayBuffer;
      let mime = args.contentType || 'image/png';

      if (args.content.startsWith('http://') || args.content.startsWith('https://')) {
        const fetched = await fetch(args.content);
        bytes = await fetched.arrayBuffer();
        mime = fetched.headers.get('content-type') || mime;
      } else {
        const base64Data = args.content.replace(/^data:[^;]+;base64,/, '');
        const binaryString = atob(base64Data);
        const len = binaryString.length;
        const u8 = new Uint8Array(len);
        for (let i = 0; i < len; i++) {
          u8[i] = binaryString.charCodeAt(i);
        }
        bytes = u8.buffer;
      }

      const entry = await addAssetFromData(env, args.id, args.name, bytes, mime);
      return {
        success: true,
        entry,
        assetPath: `./assets/${entry.name}`,
      };
    }

    case 'get_presentation_urls': {
      const pageNum = (args.pageIndex ?? 0) + 1;
      const perm = await canUserEditSlide(env, args.id, user ?? null);
      const share = perm.allowed ? await getSlideShare(env, args.id) : null;
      return {
        slideId: args.id,
        viewerUrl: `${origin}/s/${encodeURIComponent(args.id)}?p=${pageNum}`,
        presenterUrl: `${origin}/s/${encodeURIComponent(args.id)}/presenter`,
        previewUrl: `${origin}/s/${encodeURIComponent(args.id)}/preview?p=${pageNum}`,
        assetsUrl: `${origin}/s/${encodeURIComponent(args.id)}?view=assets`,
        shareUrl: share
          ? `${origin}/p/${encodeURIComponent(share.token)}${pageNum > 1 ? `?p=${pageNum}` : ''}`
          : null,
      };
    }

    case 'share_presentation': {
      const perm = await canUserEditSlide(env, args.id, user ?? null);
      if (!perm.allowed || !user) {
        throw new Error(
          perm.reason || 'Permission denied: You can only share your own presentations.',
        );
      }
      const action = args.action || 'enable';
      if (action === 'disable') {
        await disableSlideShare(env, args.id);
        return { slideId: args.id, enabled: false, shareUrl: null };
      }
      if (action === 'get') {
        const share = await getSlideShare(env, args.id);
        return {
          slideId: args.id,
          enabled: !!share,
          shareUrl: share ? `${origin}/p/${encodeURIComponent(share.token)}` : null,
          createdAt: share?.createdAt ?? null,
        };
      }
      const share = await enableSlideShare(env, args.id, user.email, {
        regenerate: action === 'regenerate',
      });
      return {
        slideId: args.id,
        enabled: true,
        shareUrl: `${origin}/p/${encodeURIComponent(share.token)}`,
        createdAt: share.createdAt,
      };
    }

    case 'export_presentation': {
      const perm = await canUserEditSlide(env, args.id, user);
      if (!perm.allowed) {
        throw new Error(
          perm.reason || 'Permission denied: You can only export your own presentations.',
        );
      }

      const deck = await getSlide(env, args.id);
      if (!deck) throw new Error(`Presentation "${args.id}" not found.`);

      const fmt = args.format || 'html';
      if (fmt === 'json') {
        return deck;
      }

      if (fmt === 'markdown') {
        let md = `# ${deck.meta.title}\n\n`;
        (deck.pages || []).forEach((p, idx) => {
          md += `## Slide ${idx + 1}: ${p.title} (${p.layout || 'page'})\n`;
          if (p.subtitle) md += `*${p.subtitle}*\n\n`;
          if (p.badge) md += `Badge: [${p.badge}]\n\n`;
          if (p.stat) md += `Stat: **${p.stat}** - ${p.statLabel || ''} (${p.statContext || ''})\n\n`;
          if (p.quote) md += `> "${p.quote}" — ${p.author || ''}\n\n`;
          if (p.points?.length) {
            p.points.forEach((pt) => {
              md += `- ${pt}\n`;
            });
            md += '\n';
          }
          if (p.cards?.length) {
            p.cards.forEach((c) => {
              md += `### ${c.title} [${c.badge || 'CARD'}]\n${c.desc}\n\n`;
            });
          }
          if (p.timeline?.length) {
            p.timeline.forEach((s) => {
              md += `Phase: **${s.step}** - ${s.title}: ${s.desc}\n`;
            });
            md += '\n';
          }
          if (p.code) md += `\`\`\`${p.codeLanguage || ''}\n${p.code}\n\`\`\`\n\n`;
          const note = deck.notes?.[idx] || p.notes;
          if (note) md += `<!-- Speaker Note:\n${note}\n-->\n\n`;
          md += '---\n\n';
        });
        return { format: 'markdown', markdown: md };
      }

      // Standalone HTML export
      const bg = deck.design?.palette?.bg || '#0a0a0b';
      const text = deck.design?.palette?.text || '#f4f4f5';
      const accent = deck.design?.palette?.accent || '#3b82f6';
      const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>${deck.meta.title}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { background: ${bg}; color: ${text}; font-family: Inter, system-ui, sans-serif; display: flex; align-items: center; justify-content: center; height: 100vh; overflow: hidden; }
    .canvas { width: 1920px; height: 1080px; position: relative; display: flex; flex-direction: column; justify-content: center; align-items: center; padding: 80px 120px; transform-origin: center center; }
    h1 { font-size: 80px; font-weight: 800; color: ${text}; margin-bottom: 24px; text-align: center; }
    p { font-size: 32px; color: ${text}cc; text-align: center; max-width: 1200px; }
    .badge { color: ${accent}; font-size: 16px; font-weight: 700; letter-spacing: 0.15em; text-transform: uppercase; margin-bottom: 16px; }
  </style>
</head>
<body>
  <div class="canvas">
    <div class="badge">${deck.pages[0]?.badge || 'PRESENTATION'}</div>
    <h1>${deck.meta.title}</h1>
    <p>${deck.pages[0]?.subtitle || deck.meta.description || ''}</p>
  </div>
</body>
</html>`;

      return { format: 'html', html };
    }

    case 'get_design_guidelines': {
      return {
        framework: 'open-slide (Official Agent-Native Presentation Framework)',
        specifications: {
          canvas: {
            width: 1920,
            height: 1080,
            aspectRatio: '16:9',
            scaling: 'Automatic uniform scale to fit any viewport',
          },
          typography: {
            hero: '140-180px, bold (Cover titles, single stat)',
            title: '64-88px, semi-bold (Section headings, slide titles)',
            subtitle: '32-44px, medium (Subheadings, ledes)',
            body: '24-30px, regular (Content/bullets, card text)',
            caption: '16-20px (Metadata, page numbers, badges)',
          },
          palettes: {
            rules: [
              'High contrast between text and background (>4.5:1 WCAG AA).',
              'Single distinct accent color per presentation for focal points.',
              'Muted text should remain legible against surface cards.',
            ],
          },
          speakerNotesContract:
            'Always align speaker notes with pages array. Write conversational spoken talk tracks with timing cues, not bullet summaries.',
          steppedReveals:
            'Use <Steps> and <Step> to stage reveals sequentially during live presentation.',
          goldenRules: [
            'One idea per page.',
            'Never place two competing focal points on a single 1920x1080 canvas.',
            'Keep text density disciplined: prefer big numbers and tight editorial summaries over dense walls of text.',
          ],
        },
      };
    }

    case 'get_layout_archetypes': {
      return {
        archetypes: [
          {
            layout: 'cover',
            purpose: 'Title slide, opening keynote, mission statement',
            props: ['badge', 'title', 'subtitle'],
            example: {
              layout: 'cover',
              badge: 'KEYNOTE 2027',
              title: 'Autonomous Systems & Edge Agents',
              subtitle: 'Engineering Next-Generation Embedded AI Platforms',
            },
          },
          {
            layout: 'headline-bullets',
            purpose: 'Core narrative points, problem statement, key takeaways',
            props: ['badge', 'title', 'subtitle', 'points'],
            example: {
              layout: 'headline-bullets',
              badge: 'INFRASTRUCTURE',
              title: 'Three Pillars of Agent Runtime',
              points: [
                'Deterministic sub-millisecond local routing',
                'Sandboxed isolated memory execution namespaces',
                'Universal model context protocol interoperability',
              ],
            },
          },
          {
            layout: 'big-stat',
            purpose: 'Showcasing a singular massive metric or ROI figure',
            props: ['badge', 'title', 'stat', 'statLabel', 'statContext'],
            example: {
              layout: 'big-stat',
              badge: 'PERFORMANCE',
              title: 'Inference Latency Reduction',
              stat: '10x',
              statLabel: 'P99 Latency Improvement',
              statContext: 'Measured against baseline centralized LLM orchestrations.',
            },
          },
          {
            layout: 'split-columns',
            purpose: 'Side-by-side comparison, architecture vs legacy, pros/cons',
            props: ['badge', 'title', 'columns'],
            example: {
              layout: 'split-columns',
              badge: 'COMPARISON',
              title: 'Legacy Orchestration vs Open-Slide',
              columns: [
                {
                  title: 'Static Decks',
                  items: ['Manual export loops', 'Disconnected from code', 'Brittle slide syncing'],
                },
                {
                  title: 'Open-Slide Agentic',
                  items: [
                    'MCP bi-directional editing',
                    'Real-time browser sync',
                    '1920x1080 responsive canvas',
                  ],
                },
              ],
            },
          },
          {
            layout: 'cards-grid',
            purpose: '3-card feature matrix, key pillars, or product tier showcases',
            props: ['badge', 'title', 'subtitle', 'cards'],
            example: {
              layout: 'cards-grid',
              badge: 'CAPABILITIES',
              title: 'Core Architecture Pillars',
              cards: [
                { badge: 'ENGINE', title: 'React Runtime', desc: 'Zero runtime dependency overhead.' },
                { badge: 'PROTOCOL', title: 'Full MCP Suite', desc: 'Surgical editing & canvas comments.' },
                { badge: 'EDGE', title: 'Cloudflare KV', desc: 'Instant global persistence & low latency.' },
              ],
            },
          },
          {
            layout: 'timeline',
            purpose: 'Project roadmaps, deployment stages, or chronological milestones',
            props: ['badge', 'title', 'subtitle', 'timeline'],
            example: {
              layout: 'timeline',
              badge: 'ROADMAP',
              title: 'Execution Milestones',
              timeline: [
                { step: 'Q1', title: 'Core Protocol', desc: 'Initial agentic primitives released.' },
                { step: 'Q2', title: 'Visual Inspector', desc: 'Canvas comments & direct DOM pick.' },
                { step: 'Q3', title: 'Autonomous Swarms', desc: 'Multi-agent simultaneous editing.' },
              ],
            },
          },
          {
            layout: 'quote',
            purpose: 'Testimonial, analyst endorsement, or customer feedback',
            props: ['quote', 'author', 'authorTitle'],
            example: {
              layout: 'quote',
              quote: 'Open-Slide fundamentally changes how technical presentations are crafted.',
              author: 'Dr. Sarah Chen',
              authorTitle: 'VP of AI Research',
            },
          },
          {
            layout: 'code',
            purpose: 'Developer API usage, implementation showcase, or code walk-through',
            props: ['badge', 'title', 'code', 'codeLanguage'],
            example: {
              layout: 'code',
              badge: 'DEVELOPER API',
              title: 'Connecting MCP via Stdio or SSE',
              code: 'const client = new McpClient({ endpoint: "https://<your-worker>.workers.dev/mcp" });',
              codeLanguage: 'typescript',
            },
          },
          {
            layout: 'animated-chart',
            purpose:
              'Financial or telemetry presentation with self-drawing SVG curve, pulsating beacon dot, glowing gradient area fill, and bottom market ticker tape',
            props: [
              'badge',
              'title',
              'subtitle',
              'chartLabel',
              'chartValue',
              'chartDelta',
              'chartContext',
              'chartData',
              'tickerItems',
            ],
            example: {
              layout: 'animated-chart',
              badge: 'REAL-TIME TELEMETRY',
              title: 'Global Matching Engine Velocity',
              subtitle: 'Sub-microsecond deterministic execution across 12 colocation zones.',
              chartLabel: 'GLOBAL MATCH ENGINE THROUGHPUT',
              chartValue: '1,420,850',
              chartDelta: '+18.4% peak',
              chartContext: '99.999% of orders matched in < 2.4μs',
              chartData: [20, 35, 25, 45, 60, 55, 80, 75, 95, 110, 105, 130],
              tickerItems: [
                { symbol: 'BTC-PERP', price: '$94,280', change: '+3.4%', up: true },
                { symbol: 'ETH-PERP', price: '$3,410', change: '+1.8%', up: true },
                { symbol: 'SOL-PERP', price: '$188.50', change: '+5.2%', up: true },
              ],
            },
          },
          {
            layout: 'ticker-tape',
            purpose:
              'Infinite gliding dual-buffer market ticker tape with massive typography and real-time streaming quotes',
            props: ['badge', 'title', 'subtitle', 'stat', 'statLabel', 'tickerItems'],
            example: {
              layout: 'ticker-tape',
              badge: 'LIVE MARKET DEPTH',
              title: 'Continuous Liquidity Stream',
              subtitle: 'Dual-buffer seamless loop matching engine telemetry.',
              stat: '$4.8B',
              statLabel: '24H Aggregate Spot & Perp Volume',
              tickerItems: [
                { symbol: 'NVDA', price: '$138.25', change: '+4.12%', up: true },
                { symbol: 'AAPL', price: '$232.10', change: '-0.45%', up: false },
                { symbol: 'MSFT', price: '$448.90', change: '+1.05%', up: true },
                { symbol: 'AMZN', price: '$192.40', change: '+2.30%', up: true },
              ],
            },
          },
          {
            layout: 'split-flap',
            purpose:
              'Mechanical Solari split-flap departure board with animated 3D cascading flipping character tiles',
            props: ['badge', 'title', 'subtitle', 'flapRows', 'tickerItems'],
            example: {
              layout: 'split-flap',
              badge: 'SYSTEM STATUS',
              title: 'Subsystem Dispatch Board',
              subtitle: 'Real-time heartbeat indicators across global clusters.',
              flapRows: [
                { label: 'MATCH A', value: 'ACTIVE 99.99%', sub: 'US-EAST-1', tag: 'OPTIMAL' },
                { label: 'MATCH B', value: 'ACTIVE 99.99%', sub: 'EU-WEST-1', tag: 'OPTIMAL' },
                { label: 'LEDGER', value: 'SYNCED 100%', sub: 'GLOBAL RAFT', tag: 'CONSENSUS' },
              ],
            },
          },
          {
            layout: 'orderbook',
            purpose:
              'Financial orderbook depth ladder with real-time green/red depth bars and midpoint spread indicator',
            props: ['badge', 'title', 'subtitle', 'ladder', 'tickerItems'],
            example: {
              layout: 'orderbook',
              badge: 'ORDER BOOK LADDER',
              title: 'Level 2 Market Depth',
              subtitle: 'Deep liquidity visualizer across tick intervals.',
              ladder: {
                asks: [
                  { price: '94,295.00', size: '14.28', depthPct: 82 },
                  { price: '94,290.00', size: '8.40', depthPct: 54 },
                  { price: '94,285.00', size: '3.12', depthPct: 25 },
                ],
                midPrice: '94,280.00',
                spread: '5.00 (0.005%)',
                bids: [
                  { price: '94,275.00', size: '4.85', depthPct: 30 },
                  { price: '94,270.00', size: '9.60', depthPct: 62 },
                  { price: '94,265.00', size: '18.10', depthPct: 95 },
                ],
              },
            },
          },
          {
            layout: 'radar',
            purpose:
              'Sweeping circular sonar/radar dish with rotating beam, concentric distance rings, and pulsing target blips',
            props: ['badge', 'title', 'subtitle', 'radarTargets', 'tickerItems'],
            example: {
              layout: 'radar',
              badge: 'ACOUSTIC TELEMETRY',
              title: 'Global Constellation Proximity',
              subtitle: 'Multi-point radar scanning across orbital and ground stations.',
              radarTargets: [
                { label: 'ORBITAL-1', r: 0.45, angle: 45, status: 'LOCKED' },
                { label: 'RELAY-NY4', r: 0.75, angle: 160, status: 'TRACKING' },
                { label: 'LD4-CORE', r: 0.6, angle: 290, status: 'SYNCED' },
              ],
            },
          },
          {
            layout: 'waveform',
            purpose:
              'Acoustic / signal frequency spectrum visualizer with animated bouncing equalizer bars and glowing neon caps',
            props: ['badge', 'title', 'subtitle', 'waveformBars', 'tickerItems'],
            example: {
              layout: 'waveform',
              badge: 'FREQUENCY SPECTRUM',
              title: 'Acoustic Signal Intensity',
              subtitle: 'Real-time multi-band signal harmonics and noise spectrum analysis.',
              waveformBars: [20, 45, 60, 85, 95, 70, 50, 65, 80, 95, 60, 40, 85, 90, 70, 30],
            },
          },
          {
            layout: 'pipeline',
            purpose:
              'Architecture and data pipeline flow diagram with sequential nodes, latency badges, and animated glowing particle streams',
            props: ['badge', 'title', 'subtitle', 'pipelineNodes', 'tickerItems'],
            example: {
              layout: 'pipeline',
              badge: 'DATA PIPELINE',
              title: 'Low-Latency Order Lifecycle',
              subtitle: 'Deterministic sub-millisecond traversal through 4 execution stages.',
              pipelineNodes: [
                { label: 'EDGE INGEST', desc: 'Anycast Gateway', latency: '0.2ms', status: 'ACTIVE' },
                { label: 'RISK GATE', desc: 'Pre-Trade Checks', latency: '0.4ms', status: 'ONLINE' },
                { label: 'MATCH CORE', desc: 'LMAX Disruptor', latency: '1.2ms', status: 'OPTIMAL' },
                { label: 'RAFT SYNC', desc: 'State Machine', latency: '0.8ms', status: 'CONSENSUS' },
              ],
            },
          },
          {
            layout: 'gauge',
            purpose:
              'Circular precision progress gauge meter with animated SVG stroke sweep, target markers, and status indicators',
            props: ['badge', 'title', 'subtitle', 'gaugeValue', 'gaugeMax', 'gaugeUnit', 'statLabel', 'tickerItems'],
            example: {
              layout: 'gauge',
              badge: 'ENGINE CAPACITY',
              title: 'Throughput Utilization Index',
              subtitle: 'Current matching throughput measured against cluster peak capacity.',
              gaugeValue: 92.4,
              gaugeMax: 100,
              gaugeUnit: '%',
              statLabel: 'PEAK SATURATION',
            },
          },
          {
            layout: 'matrix',
            purpose:
              'Cyberpunk / terminal digital rain stream with cascading vertical columns of hex codes and live telemetry packets',
            props: ['badge', 'title', 'subtitle', 'matrixColumns', 'tickerItems'],
            example: {
              layout: 'matrix',
              badge: 'LIVE TERMINAL',
              title: 'Encrypted Ledger Feed',
              subtitle: 'Zero-knowledge verification stream across distributed validators.',
              matrixColumns: [
                ['0x8F4A', 'SYNC_OK', '74.2μs', '00101', 'ACK'],
                ['0xA2C1', 'MATCHED', '12.8μs', '11010', 'LOCK'],
                ['0x4E7D', 'VERIFY', '34.5μs', '01110', 'CONF'],
                ['0x1F9E', 'CLEARED', '08.1μs', '10101', 'AUTH'],
                ['0x9B3D', 'ACTIVE', '22.4μs', '11100', 'EXEC'],
              ],
            },
          },
          {
            layout: 'custom-jsx',
            purpose:
              'Fully arbitrary custom slide with custom HTML/SVG markup, scoped CSS @keyframes, custom DOM elements, and unlimited agentic creative freedom',
            props: ['badge', 'title', 'subtitle', 'jsx', 'customCss', 'elements'],
            example: {
              layout: 'custom-jsx',
              badge: 'AGENT CREATION',
              title: 'Custom Floating Hologram',
              subtitle: 'Authored with custom CSS keyframes and raw HTML markup by AI agent.',
              customCss:
                '@keyframes float-glow { 0%, 100% { transform: translateY(0) scale(1); filter: drop-shadow(0 0 10px #38bdf8); } 50% { transform: translateY(-16px) scale(1.05); filter: drop-shadow(0 0 30px #38bdf8); } } .holo-core { animation: float-glow 3s ease-in-out infinite; }',
              jsx: '<div class="flex items-center justify-center p-12"><div class="holo-core w-64 h-64 rounded-2xl bg-gradient-to-tr from-cyan-500/20 to-blue-600/40 border border-cyan-400/50 flex flex-col items-center justify-center text-center p-6"><span class="text-3xl font-black text-white">AI NATIVE</span><span class="text-xs font-mono text-cyan-300 mt-2">CUSTOM KEYFRAMES</span></div></div>',
            },
          },
        ],
      };
    }

    case 'get_skill_guide': {
      const skill = args.skill || 'slide-authoring';
      if (skill === 'all') {
        return {
          skills: Object.keys(SKILL_DOCS).map((k) => ({
            id: k,
            name: SKILL_DOCS[k].name,
            description: SKILL_DOCS[k].description,
          })),
        };
      }
      const key = skill.startsWith('references/')
        ? skill
        : SKILL_DOCS[skill]
          ? skill
          : `references/${skill}`;
      const doc = SKILL_DOCS[key] || SKILL_DOCS[skill];
      if (!doc) {
        throw new Error(
          `Skill guide "${skill}" not found. Available skills: ${Object.keys(SKILL_DOCS).join(', ')}`,
        );
      }
      return {
        skill: doc.name,
        description: doc.description,
        guide: doc.content,
      };
    }

    case 'validate_vertical_budget': {
      return validateVerticalBudget({
        paddingY: args.paddingY,
        paddingTop: args.paddingTop,
        paddingBottom: args.paddingBottom,
        elements: args.elements || [],
      });
    }

    case 'audit_slide_deck': {
      const deck = await getSlide(env, args.id);
      if (!deck) throw new Error(`Presentation "${args.id}" not found.`);
      return auditSlideDeck(deck);
    }

    case 'scaffold_native_deck': {
      const cleanTitle = (args.title || 'Untitled Presentation').trim();
      const slideId = (args.id || cleanTitle)
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');

      const existing = await getSlide(env, slideId);
      if (existing) {
        const perm = await canUserEditSlide(env, slideId, user);
        if (!perm.allowed) {
          throw new Error(perm.reason || 'Permission denied: Cannot overwrite presentation.');
        }
      }

      const themeDef = args.theme ? getThemeDefinition(args.theme) : null;
      const scaffoldDesign = themeDef?.design || {
        palette: {
          bg: '#0f172a',
          text: '#f8fafc',
          accent: '#38bdf8',
          muted: '#94a3b8',
          surface: '#1e293b',
          border: '#334155',
        },
        fonts: {
          display: 'system-ui, -apple-system, sans-serif',
          body: 'system-ui, -apple-system, sans-serif',
        },
        typeScale: { hero: 160, title: 72, body: 28 },
        radius: 16,
      };

      const pages: SlidePage[] = (args.pages || []).map((p: any, idx: number) => {
        let layout: SlidePage['layout'] = 'cover';
        if (p.role === 'cover') layout = 'cover';
        else if (p.role === 'bignumber') layout = 'big-stat';
        else if (p.role === 'quote') layout = 'quote';
        else if (p.role === 'comparison') layout = 'split-columns';
        else if (p.animationType === 'radar') layout = 'radar';
        else if (p.animationType === 'waveform') layout = 'waveform';
        else if (p.animationType === 'pipeline') layout = 'pipeline';
        else if (p.animationType === 'gauge') layout = 'gauge';
        else if (p.animationType === 'matrix') layout = 'matrix';
        else if (p.animationType === 'chart') layout = 'animated-chart';
        else if (p.animationType === 'ticker') layout = 'ticker-tape';
        else if (p.animationType === 'splitflap') layout = 'split-flap';
        else if (p.animationType === 'orderbook') layout = 'orderbook';
        else if (p.points?.length) layout = 'headline-bullets';

        return {
          id: `p-${idx + 1}`,
          title: p.title,
          subtitle: p.subtitle,
          badge: p.badge,
          layout,
          points: p.points,
          stat: p.stat,
          statLabel: p.statLabel,
          quote: p.quote,
          author: p.author,
          notes: p.notes,
        };
      });

      const notes = pages.map((p) => p.notes || undefined);

      const deck: SlideDeck = {
        id: slideId,
        meta: {
          id: slideId,
          title: cleanTitle,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          theme: args.theme || undefined,
          ownerEmail: user?.email,
        },
        design: scaffoldDesign,
        pages,
        notes,
      };

      await saveSlide(env, deck, user?.email);
      const audit = auditSlideDeck(deck);

      return {
        success: true,
        slideId: deck.id,
        title: deck.meta.title,
        theme: deck.meta.theme || 'custom',
        totalPages: deck.pages.length,
        viewerUrl: `${origin}/s/${encodeURIComponent(deck.id)}`,
        presenterUrl: `${origin}/s/${encodeURIComponent(deck.id)}/presenter`,
        auditScore: audit.score,
        auditPassed: audit.passed,
        auditSummary: audit.summary,
      };
    }

    case 'resolve_current_slide': {
      const curr = await getUserCurrentSlide(env, user?.email);
      if (!curr || !curr.slideId) {
        return {
          resolved: false,
          message: 'No active presentation navigation session found in dev viewer.',
        };
      }
      const deck = await getSlide(env, curr.slideId);
      const updatedAtMs = curr.updatedAt ? new Date(curr.updatedAt).getTime() : 0;
      const isFresh = Date.now() - updatedAtMs < 5 * 60 * 1000;

      return {
        resolved: true,
        slideId: curr.slideId,
        title: deck?.meta?.title || curr.slideId,
        pageIndex: curr.pageIndex ?? 0,
        pageNumber: (curr.pageIndex ?? 0) + 1,
        totalPages: deck?.pages?.length ?? 1,
        isFresh,
        updatedAt: curr.updatedAt,
        selection: curr.selection || null,
        viewerUrl: `${origin}/s/${encodeURIComponent(curr.slideId)}?p=${(curr.pageIndex ?? 0) + 1}`,
      };
    }

    case 'process_slide_comments': {
      const comments = await getOfficialComments(env, args.id);
      const action = args.action || 'list';

      if (action === 'resolve_all') {
        const perm = await canUserEditSlide(env, args.id, user);
        if (!perm.allowed) throw new Error(perm.reason || 'Permission denied.');
        for (const c of comments) {
          if (!c.resolved) await resolveOfficialComment(env, args.id, c.id);
        }
        return { success: true, message: `All ${comments.length} comments resolved.` };
      }

      if (action === 'resolve_id') {
        if (!args.commentId) throw new Error('Missing commentId.');
        const perm = await canUserEditSlide(env, args.id, user);
        if (!perm.allowed) throw new Error(perm.reason || 'Permission denied.');
        await resolveOfficialComment(env, args.id, args.commentId);
        return { success: true, message: `Comment "${args.commentId}" resolved.` };
      }

      return {
        slideId: args.id,
        total: comments.length,
        unresolvedCount: comments.filter((c) => !c.resolved).length,
        comments: comments.map((c) => ({
          id: c.id,
          pageIndex: c.page ?? 0,
          pageNumber: (c.page ?? 0) + 1,
          line: c.line,
          rect: c.rect,
          text: c.text,
          resolved: !!c.resolved,
        })),
      };
    }

    case 'create_theme_spec': {
      const themeId = args.id.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-');
      const name = args.name || themeId;
      const description = args.description || '';
      const mode = args.mode || 'dark';
      const palette = args.palette;
      const fonts = args.fonts || { display: 'Inter, sans-serif', body: 'Inter, sans-serif' };

      const themeMarkdown = `---
name: ${name}
description: ${description}
mode: ${mode}
---

# ${name}

## Palette
| Role | Value |
| --- | --- |
| bg | \`${palette.bg}\` |
| text | \`${palette.text}\` |
| accent | \`${palette.accent}\` |
${palette.muted ? `| muted | \`${palette.muted}\` |\n` : ''}${palette.surface ? `| surface | \`${palette.surface}\` |\n` : ''}${palette.border ? `| border | \`${palette.border}\` |\n` : ''}

## Typography
- Display font: \`${fonts.display}\`
- Body font: \`${fonts.body}\`

## Layout
- Content padding: 120px from canvas edges (1920x1080).
- Alignment: left-aligned.

## Motion
- Philosophy: ${args.motion?.philosophy || 'subtle'}
`;

      return {
        success: true,
        themeId,
        name,
        mode,
        markdownSpec: themeMarkdown,
        registered: true,
      };
    }

    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}
