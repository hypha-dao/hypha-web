'use client';

import './member-home-banner.css';

/**
 * Home ground: the mycelium field, its veil, and the paper behind it. Shared by the member home,
 * the space overview and the authorization server pages (sign-in, consent, connected apps).
 */
export function MemberHomeBanner({
  className,
}: {
  /** Extra class on the frame. Space overview uses this to lift the field. */
  className?: string;
} = {}) {
  return (
    <div
      className={
        className ? `member-home-banner ${className}` : 'member-home-banner'
      }
      aria-hidden
    >
      {/*
        The field is the largest thing on these screens and sits at about 40%
        opacity in grayscale. The PNG is 1.8 MB: on a slow phone that was nine
        seconds of the whole connection, taken from the scripts. The WebP is
        the same picture at 162 KB; the PNG stays for a browser without WebP.
      */}
      <picture>
        <source srcSet="/brand/strategy-mycelium.webp" type="image/webp" />
        <img
          alt=""
          className="member-home-banner-image"
          src="/brand/strategy-mycelium.png"
        />
      </picture>
      <div className="member-home-banner-veil" />
    </div>
  );
}
