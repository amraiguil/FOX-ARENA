# FOX — design system

FOX speaks with quiet conviction, giving its worlds room to speak for themselves.

## Palette

| Token | Value | Purpose |
| --- | --- | --- |
| Paper | #F2EFE8 | Main page surfaces, space around typography, inverse text |
| Ink | #171714 | Text, navigation, dark sections |
| Vermilion | #C43B26 | The hero's single color block, selected states, keyboard focus |

Muted text is Ink at 68% on Paper, or Paper at 72% on Ink. Dividers use the foreground color at 18%. These are derived tones, not additional brand colors. Supplied game and story artwork retains its own colors.

## Typography

Display: **Bodoni Moda, 500**, optical size 72. Body: **Manrope, 400–700**. Both are self-hosted WOFF2 with SIL Open Font License files in `public/fonts`.

| Role | Weight | Desktop size / line-height | Mobile size / line-height | Tracking |
| --- | --- | --- | --- | --- |
| H1 | Bodoni Moda 500 | 144px / 136px | 64px / 61px | -0.045em |
| H2 | Bodoni Moda 500 | 64px / 68px | 40px / 44px | -0.025em |
| Body | Manrope 400 | 16px / 26px | 16px / 26px | 0 |
| Caption | Manrope 600 | 11px / 16px | 11px / 16px | 1.1px |

H1 scales fluidly between 64 and 144px, with the specified endpoints at 390px and 1440px. Below 360px it scales down to 56px to preserve the composition. Short desktop screens use a smaller H1 to keep the action in view. H2 scales from 40 to 64px. Utility interfaces may use Manrope headings for scanning.

## Spacing

Base unit: **8px**. Tokens: **8, 16, 24, 32, 48, 64, 80, 96, 128px**.

Desktop page inset: 64px; large screens: 80px; mobile: 24px. Headline to description: 32px. Description to action: 24px. Major section padding: 96–128px. Body measures stay under 65 characters.

## Signature hero

- Full viewport height, with a minimum height on very short devices so content remains readable.
- Headline: **A world worth entering.** Five words, set over three lines; the second line is indented.
- Subhead: **Play the arena. Watch the stories. Read the chapters.** One line on desktop; allowed to wrap on small screens.
- One action: **Explore FOX**, underlined, leading to the three-world selector.
- Asymmetric composition: headline occupies the left; one vermilion rectangle sits lower on the right. Its FOX wordmark is typographic, not an image. No hero imagery, gradients, glow, badges, or decorative coordinates.
- Navigation remains available; the hero itself contains one CTA.

## Motion and interaction

Entrance: opacity 0→1 plus translateY 10px→0, 720ms, `cubic-bezier(0.16, 1, 0.3, 1)`. Stagger: 90ms across eyebrow, headline, subhead, CTA, and color block. No scale, parallax, or looping hero animation. Reduced-motion preference displays everything immediately.

Hover: underline or color change, never glow. Focus: a 2px vermilion outline with 6px offset. Links remain visibly distinguishable. Actions use at least 44px hit targets.

## Continuity

Below the hero, the existing connected 3D Game / Anime / Manga selector remains functional on an Ink surface. Typography, page navigation, destinations, and footer follow the new system. Game visuals and the existing account, media-upload, and administration behavior are preserved.

Font sources: [Bodoni Moda](https://fonts.google.com/specimen/Bodoni+Moda) and [Manrope](https://fonts.google.com/specimen/Manrope).
