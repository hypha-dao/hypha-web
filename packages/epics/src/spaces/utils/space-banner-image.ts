import { toNextImageOptimizerSrc } from '../../common/optimize-remote-image';

/**
 * CSS `sizes` for the compact DHO hero photo — keep in sync with preload.
 * The lead `<Image>` sits in `inset-[-10%]` (~120% of the banner). HTML
 * `sizes` cannot use `var()`, and the sidebars are not a fixed width
 * (icon rail vs expanded vs overlay, resizable). Request 120% of the
 * viewport minus padding (`px-4` / `sm:px-5`) so the srcset stays sharp.
 */
export const SPACE_BANNER_IMAGE_SIZES =
  '(max-width: 639px) calc(120vw - 2.4rem), calc(120vw - 3rem)';

export const SPACE_BANNER_IMAGE_QUALITY = 70;

/**
 * Width the compact hero photo is requested at. The `<Image>` there is
 * `unoptimized` with one fixed optimizer URL, so there is no `srcset`: every
 * screen asks for this width.
 */
export const SPACE_BANNER_IMAGE_WIDTH = 1920;

/**
 * The one URL the compact hero photo is loaded from. The space layout
 * preloads this same URL. A preload built from a `srcset` picks another width
 * on most screens (3840 on a high-density desktop, 828 on a small phone), and
 * that image is then downloaded next to this one and never shown.
 */
export function spaceBannerImageSrc(src: string): string {
  return toNextImageOptimizerSrc(
    src,
    SPACE_BANNER_IMAGE_WIDTH,
    SPACE_BANNER_IMAGE_QUALITY,
  );
}
