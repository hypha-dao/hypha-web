# Space theme

**Status:** Implementing  
**Related:** [#675](https://github.com/hypha-dao/hypha-web/issues/675) (colour fields on space configuration — this replaces that approach)  
**Reference:** [Hypha Energy Hub](https://hypha-energy-hub.lovable.app/) and the Rue Verte screenshots

## The feature

One control on **Space configuration**, called **Theme**.

It changes the colours and the button shape inside that space. Energy also uses the Hypha Energy fonts. A brand theme can also take fonts, card corners, label case, a button gradient, and a dark palette from its references. The screens and the navigation stay.

A member picks one of three looks:

| Look           | What it is                                                                                                                                                            |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Hypha**      | Today's look. Square buttons. Accent still comes from the space images.                                                                                               |
| **Energy**     | The Hypha Energy look, for any space.                                                                                                                                 |
| **Your brand** | The member adds a link, up to four screenshots, or a short note with colours or a brand guide. AI proposes the theme. They preview it on the real space and apply it. |

That is the whole interface. There is no colour picker, no radius slider, and no list of hues.

## Defaults

- A space with energy enabled, and no saved theme, opens on **Energy**.
- Every other space with no saved theme stays on **Hypha** (today's image-sampled accent).
- Choosing a look saves it. An energy community that picks Hypha or a brand theme is not switched back.

Any space can use any of the three. Energy is the starting look for energy communities, not a feature locked to them.

## What a theme stores

A template or the AI writes the stored values. The member never edits them one by one.

| Value        | Energy template | Hypha template                             |
| ------------ | --------------- | ------------------------------------------ |
| Accent       | `#6ccb3f`       | Sampled from the banner and logo, as today |
| Accent deep  | `#3d7821`       | Derived from that sample                   |
| Paper        | `#f4f1e8`       | `#fbfaf8`                                  |
| Ink          | `#0b1410`       | Today's ink                                |
| Button shape | Square, 0       | Square, 0                                  |

Light mode uses the light paper and ink. Dark mode swaps paper and ink unless a brand theme names a dark page and dark text. A named dark page is used only in dark mode. Cards lift off that dark page. The member does not edit those by hand. Brand ink, and a named dark page, stay dark enough for the white labels on call screens. In dark mode, switches and loading bars follow that dark page and dark text.

The Energy template also sets type: Hanken Grotesk for text and titles, Space Mono for the small uppercase labels. Hypha keeps Manrope, Sora, and IBM Plex Mono. A brand theme can set a heading face and a body face from its references. If the references name no font, Hypha type stays.

These Energy colours are the live tokens on the Energy Hub (`--hypha`, `--hypha-deep`, `--bone`, `--forest`). Cards, panels, and buttons are square (`--radius: 0`). A resting outline is the ink line, forest at 15% (`--line`). A selected or hovered outline uses the accent. Hypha stays square. A brand theme can be soft when its references show a modest corner, or pill when they show fully rounded ends. A pill brand also rounds tabs, tags, and badges. Compact buttons take that shape. Choice cards, media tiles, and other stacked controls keep the card shape, so a square tile does not become a circle. Soft cards are 16 px. A lead image clips to that corner, so the picture does not paint over the curve. The space banner follows the same card corner. Sentence case drops the uppercase labels and the wide tracking on the menu, the tabs, and compact buttons. A primary button can be a gradient when the references show one. Button text stays the ink, so it remains readable. A named selection colour marks the current page and the active tab with an underline. Light mode uses the selection that reads on the light page. Dark mode uses the selection that reads on the dark page. The accent stays on the main action. A brand look also paints a main action that still uses the inverted ink fill, such as New Quest and Confirm vote. Hypha and Energy keep that inverted fill. A selected toggle or chip uses the named toggle surface, or a tint of the selection, and the accent stays on the main action. Named card, line, muted text, search, and toggle colours paint those surfaces when the references name them. A delete or remove confirm stays on the card with ink text. The status badge sits on the brand surface and follows the brand corner.

## What else is required, and what is not

These come with the theme. They are not extra settings:

- Solid buttons keep the accent fill, or a brand gradient when the references show one. The label is the ink. On Energy that is `#0b1410` on `#6ccb3f`.
- Selected navigation uses a pale tint of the accent as its fill, or of the selection colour when the brand names one. The label stays ink on paper, and paper on ink in dark mode.
- Key figures and the focus ring use a contrast-adjusted shade of the accent for that surface. On Energy in light mode that is accent deep `#3d7821` on paper `#f4f1e8`, which clears 4.5:1. In dark mode they use the accent `#6ccb3f` on ink `#0b1410`. The bright accent is not used as text on the light paper.
- The AI must pass a contrast check before the member sees a preview. If the brand colour fails, the AI adjusts the button fill or the text on it and says so in one line. Brand ink is also the call canvas, so white call labels must clear 4.5:1 on it. A button gradient is kept only when the label stays readable across the fill. On a custom dark page, accent text is adjusted when the bright accent fails 4.5:1.
- Preview paints the space behind the panel immediately. **Apply** saves. Closing without Apply discards.
- **Reset** returns the space to its default (Energy if energy is enabled, otherwise Hypha).

Left out, on purpose:

- A manual font picker, layout, navigation items
- Logo and banner (already on space configuration)
- A colour picker, a radius slider, custom CSS, per-screen themes
- A separate mobile palette
- Making this a proposal. The same people who can edit space configuration can set the theme, and it applies immediately.

## How it fits the current app

Space colour today is not saved. `SpaceAccentFromImages` samples the banner and logo in the browser and sets `--space-accent*` on `[data-space-accent-scope]`. Buttons are `rounded-none` in `packages/ui/src/button.tsx`. Radius tokens in `packages/ui-utils` are `0`.

Implementation stays inside that:

1. Add one `theme` jsonb column on `spaces`. Empty means "use the default above".
2. When an Energy or brand theme is saved, it replaces image sampling for that space. A saved Hypha look keeps sampling from the banner and logo, so its accent follows image changes.
3. Paint it with the existing space-accent variables, scoped to the space. Generate the accent scale from one hex with the helpers in `extract-space-accent.ts`.
4. Soft and pill radii are space-scoped, not a new button component. They apply inside the space and on themed portals marked with the space accent. Application chrome, including the header, the side menu, and the phone bar, stays square. Menus and the page frame stay as they are.
5. **Your brand** is one server action. It accepts the images, one `https` link, or the note, and returns the colours, button shape, and any brand extras named in the references. Button shape is square, soft, or pill. Pill is fully rounded ends. If they do not show a corner, it stays square. The uploads are reference material for that call. They are not published and they do not replace the banner or logo. The link fetch allows public `https` only.

## If this has to be split

Ship the whole control. The save path is the same for a template and for a brand theme.

If it must be cut:

1. **Hypha** and **Energy** only, with the energy-community default.
2. **Your brand** after that.

## Acceptance

- **AC-1** Given an energy community with no saved theme, when a member opens the space, then it uses the Energy colours, the Energy fonts, square buttons, and the Energy line on card outlines.
- **AC-2** Given any other space with no saved theme, when a member opens it, then it looks as it does today.
- **AC-3** Given a member who can edit space configuration, when they choose Hypha or Energy and apply, then that look is saved and survives reload.
- **AC-4** Given screenshots, one link, or a colour note, when the member asks for a brand theme, then they see one preview on the real space and can apply or discard it.
- **AC-5** Given a brand colour that would fail contrast, when the AI proposes a theme, then the preview is already adjusted, and buttons, key figures, and the focus ring stay readable in light and dark.
- **AC-6** Given any theme, when the member moves through the space, then screen structure and navigation stay. Hypha keeps today's fonts, square cards, and uppercase labels. A brand theme uses the heading and body faces, card corners, label case, button gradient, and dark palette from its references when those are named. Energy uses Hanken Grotesk, with Space Mono on the small uppercase labels. Energy cards stay square, and their resting outline is the Energy line. Banner and logo stay the space images.
