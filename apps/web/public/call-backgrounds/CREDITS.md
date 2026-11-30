# Call background images (#2563)

Built-in backgrounds for the call camera effect. Each image is 1920x1080 with a 320x180 `-thumb`.

| File | Label | Source | Licence |
|---|---|---|---|
| `mycelium-light.jpg` | Light | Hypha brand asset `public/brand/strategy-mycelium.png`, rendered with the member home banner's light treatment (`member-home-banner.css`: grayscale invert on paper, veil) | Hypha |
| `mycelium-dark.jpg` | Dark | Same asset, dark treatment (grayscale, screen blend on ink, veil) | Hypha |
| `mycelium-threads.jpg` | (not listed) | `mycelium-dark.jpg` without the wordmark; the thread texture of the space background | Hypha |

The light and dark images carry the Hypha wordmark (`public/brand/hypha-logo-black.png` / `-white.png`) at 50% opacity, in the same place and size as on the space background (`spaceCallBackgroundLayout`). `mycelium-threads.jpg` stays without it, or the mark would show twice there (#2791).

Rendered by screenshotting the banner CSS in Chrome at 1920x1080, so the images match the home page.
