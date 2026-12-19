# Element animations (`data-animate` / `animate()`)

PowerPoint-style animations on any element: entrances, emphasis, exits and motion, each played on a click, with the previous animation, or after it. They run in present mode, embeds and the presenter view. The editor canvas, thumbnails and PDF/HTML exports show every element where it was written. PPTX export keeps them as PowerPoint animations, each mapped to PowerPoint's nearest built-in effect; an element drawn as several shapes animates as one group.

```tsx
import { animate } from '@open-slide/core';

<h2 data-animate="fade trigger=after">Shows as the page opens</h2>
<div {...animate({ effect: 'fly-in', from: 'left' })}>First click</div>
<div data-animate="zoom trigger=with delay=150">Same click, slightly later</div>
<div data-animate="pulse; fade-out">Second click pulses it, third removes it</div>
```

`data-animate` holds one or more animations separated by `;`. Each is an effect name followed by `key=value` options. `animate(...)` builds the same string with types; spread its result onto the element.

## Effects

| Kind | Effects |
| --- | --- |
| Entrance | `appear`, `fade`, `fly-in`, `float-in`, `rise-up`, `wipe`, `split`, `circle`, `zoom`, `grow-turn`, `swivel`, `flip`, `bounce`, `drop`, `blur-in`, `spin-in` |
| Emphasis | `pulse`, `grow`, `spin`, `teeter`, `shake`, `jump`, `flash`, `glow`, `highlight` |
| Exit | `disappear`, `fade-out`, `fly-out`, `float-out`, `sink-down`, `wipe-out`, `split-out`, `circle-out`, `zoom-out`, `shrink-turn`, `swivel-out`, `flip-out`, `blur-out`, `spin-out` |
| Motion | `move` (with `x=` / `y=` in canvas pixels; the offset stays until the page is left) |

An element whose first animation is an entrance starts hidden. An exit leaves it hidden. `grow` and `move` keep their new scale and position.

## Shader effects

| Kind | Effects |
| --- | --- |
| Entrance | `dissolve`, `burn`, `pixelate`, `ripple`, `glitch`, `melt` |
| Emphasis | `shimmer`, `wobble` |
| Exit | `dissolve-out`, `burn-out`, `pixelate-out`, `ripple-out`, `glitch-out`, `melt-out` |

These are drawn by WebGPU shaders through [vgpu](https://github.com/vercel-labs/vgpu) when the project installs it (`npm install vgpu`, then restart `open-slide dev`). Without vgpu, or in a browser without WebGPU, each plays a CSS approximation instead, so a deck never depends on either. While a shader effect runs, a canvas copy of the element plays in its place.

## Options

| Option | Values | Default |
| --- | --- | --- |
| `trigger` | `click` (new click), `with` (starts with the previous animation), `after` (starts when the previous one ends) | `click` |
| `from` / `to` | `fly-*`: `bottom`, `left`, `right`, `top`, `top-left`, `top-right`, `bottom-left`, `bottom-right`. `float-*`: `bottom`, `top`. `wipe*`: `left`, `right`, `top`, `bottom`. `split*`: `vertical`, `horizontal` | first listed |
| `duration`, `delay` | milliseconds (`600`, `600ms`) or seconds (`0.6s`) | per effect / `0` |
| `easing` | `linear`, `ease`, `ease-in`, `ease-out`, `ease-in-out`, `smooth`, `accelerate`, `back`, `cubic-bezier(a,b,c,d)` without spaces, `steps(n)` | per effect |
| `order` | integer; ordered animations play first, the rest follow in document order | document order |
| `repeat` | emphasis play count, 1–20 | `1` |
| `scale` | `grow` target scale | `1.25` |
| `color` | `glow` color, `shimmer` light, `dissolve` edge or `burn` embers (`#hex` or a named color) | per effect |

## Rules

- **Order is document order.** Each `click` animation is one `→`. `with`/`after` animations join the click before them. Animations that come before the first `click` play by themselves when the page opens.
- **`<Steps>` go first.** On a page with both, every `<Step>` reveals before the first `data-animate` click.
- **Jumping in shows the end state**, the same as `<Steps>`: entering a page backwards or from the overview shows every animation as played. Entering it forwards starts from the beginning. A page must still read correctly in its end state.
- Animations use the `translate`, `scale` and `rotate` properties, plus `opacity`, `clip-path` and `filter` while they run, so an element's own `transform` is kept. Don't set inline `visibility`, `translate` or `scale` on an animated element.
- Use them to stage attention, as with `<Steps>`, not on every element. One entrance per idea is plenty.
