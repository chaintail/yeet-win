# YEET brand

One page. Tokens are in `tokens.css`. Every part is on `kit.html` (open it from a server at the repo root).

## Logo

| File | Use |
|---|---|
| `logo.svg` | The yeet.win wordmark in white. On ink and on blue. |
| `logo-ink.svg` | The wordmark in ink. On yellow and on light surfaces. |
| `mark.svg` | The Y that ends in a bolt, yellow. Small spaces: chips, wheel hub, watermarks. |
| `app-icon.svg` | The mark on blue, rounded. The logo chip on the site, the connector tile in ChatGPT. |
| `favicon.svg` | The favicon. Square, full bleed, no rounded corners. Yellow on blue in a dark browser theme, blue on yellow in a light one. The mark fills the height but 1 px top and bottom at 16 px. |
| `app-icon-maskable.svg` | The same, full bleed, for maskable PWA icons. |

- The wordmark is lowercase "yeet" with ".win" at half size on the same baseline. Do not redraw it, recolour it beyond white or ink, outline it, or put it on a photo.
- Keep clear space of one "e" height around it. Smallest size: 20 px tall.
- The app icon is yellow on blue. No border, no drop shadow. The favicon alone swaps to blue on yellow in a light browser theme.
- Home-screen and PWA icons are one version, yellow on blue, square and opaque (the OS rounds them).
- The wordmark is outlined from Archivo Italic (wdth 125, wght 900). No font file ships. `tools/outline.py` rebuilds the wordmark and the display outlines in `apps/landing/type-data.js` from the Archivo variable font.

## Colour

| Token | Hex | Use |
|---|---|---|
| `--ink-950` | `#06071C` | The ground. Dark first. |
| `--ink` | `#0F1240` | Text on yellow, green, pink and white. |
| `--blue` | `#2430FF` | The right side of the ground, the app icon, blue cards. |
| `--yellow` | `#FFE03A` | The brand colour: logo mark, XP, highlights, chips, "Let's win". |
| `--yeet` | `#22E27A` | The YEET button. Nothing else. |
| `--skeet` | `#FF4D8D` | The SKEET button. Nothing else. |
| `--sky` / `--paper` | `#EEF0FF` / `#FFFFFF` | Light cards. |
| `--text` / `--muted` | `#F4F5FF` / `#A9AEDD` | Text on the ground. |

The ground is dark on the left and blue on the right. The wheel sits cut off at the right edge, under that gradient. Small four-point stars twinkle on it, white and sometimes yellow.

## Type

- Display: Archivo Italic, widest and heaviest, set as outlines by `ui.js` (`data-type` on a heading). Tight leading (`--leading-display`). White, with one yellow word at most per heading.
- Body: the system sans (`--font-body`). 17 px, 1.5 leading.
- Numbers in tables and routes: the system mono (`--font-mono`).
- Sentences are short and plain. Say what the button does.

## Buttons

- Two actions, two words, two colours. **YEET** is green and buys. **SKEET** is pink and sells.
- The labels are exactly `YEET` and `SKEET`. Capitals. No "Yeet it", no icon in front, no other wording. The bolt follows YEET; SKEET has its own small target icon, never a bolt.
- They sit side by side, YEET on the left, the same size.
- Yellow is the brand colour, not an action colour. A yellow button is for the brand's own calls (Copy, Add to ChatGPT, Start winning).
- **Flat.** One solid fill, no border, no gradient across the face, no glossy highlight. At most a very soft shadow below for contrast (`--btn-shadow`).
- **Edge shimmer.** Most of the time the button is still. Every 5 to 11 seconds a thin line of light (`--btn-shimmer`, 1.5 px) runs along part of the edge, around one corner or along one side, for `--dur-btn-shimmer`, then it is gone. It starts at a random point each time.
- Ink text on all three. Radius `--r-btn` (18 px), 22 px on big buttons. No hard offset shadow, no thick border, no slant.

## Motion

Nothing sits still, and nothing shouts.

- **Enter and leave.** Everything arrives with an animation and leaves with one. Words slide in from the left with a lean and sharpen (`--dur-in`, `--ease-out`). They leave faster than they came (`--dur-out`, `--ease-in`). Stagger by `--stagger`.
- **Buttons.** Flat and still. Now and then a thin light runs part of the edge and fades (see Buttons).
- **Numbers.** A dollar value that changes pulses once (`.num-pulse`): it grows and brightens, then settles. The bigger the change, the bigger the pulse (`--pulse` from 1.04 to 1.22). Percentages do not pulse.
- **Scroll-in.** Blocks below the fold slide in from the left and glide up as they enter (`.mr` / `.in`), staggered by `--stagger`.
- **The word.** YEET and SKEET stretch from narrow to wide and back (`--dur-stretch`), out of step with each other. The button does not change size.
- **Cards and boxes.** A line of light crosses the top edge now and then (`--dur-edge`).
- **Chat input.** Typed "@yeet" starts as plain letters, then turns into a yellow chip.
- **A trade in progress.** Dashes run along the wire from USDC to NEAR Intents to the wallet.
- **Press.** A button moves down 2 px and shrinks 1.5%. No bouncing buttons.
- **Reduced motion.** With `prefers-reduced-motion`, loops stop, entrances are instant, and SKEET goes straight to the white page.

## Cards in ChatGPT

The chat cards (`packages/widget`) are built from these parts. `index.mjs` reads `tokens.css`, the display outlines, `logo.svg` and `mark.svg` when it builds a card. A card loads no font, no image and nothing from the network.

- Headings are display outlines, with one yellow word at most.
- YEET is green and SKEET is pink, both with the living fill. On a YEET basket the word gets wider as the amount goes up and narrower as it goes down.
- Each holding has two buttons side by side: YEET more, then SKEET.
- A running trade shows the wire. A finished trade and the holdings card can make the share picture, 1200 by 630. It carries the logo, the coins and yeet.win, and never an address or a balance.
- The win code has six slots (`packages/widget/src/win-code.js` and `win-code.css`, for any page). Filled slots sit on the left. The rest stay empty.
- A card enters from the left with a lean. What leaves fades out. With reduced motion nothing moves.

## Files the site serves

`apps/landing/tokens.css` is a copy of `brand/tokens.css`. `apps/landing/icons/logo.svg`, `mark.svg` and `app-icon.svg` are copies of the files here. Edit here, then copy.

`tools/icons.py` builds `favicon.svg` and every raster icon: `favicon.ico`, `favicon-16/32.png` and their `-light` twins, `apple-touch-icon.png`, `icon-192/512.png`, `icon-maskable-512.png`. Run `python3 -I brand/tools/icons.py` (needs rsvg-convert and Pillow).
