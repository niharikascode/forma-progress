/* Anime-style illustrations used across the app.
   Source: Pixabay (Pixabay Content License: free for commercial and web use,
   no attribution required). Only cropped, resized copies are shipped. */

export type Character = { name: string; role: string; src: string };

export const CHARACTERS = {
  coordinator: {
    name: "Kai",
    role: "your coordinator",
    src: "/characters/coordinator.webp",
  },
  web: { name: "Yuki", role: "web agent", src: "/characters/web-agent.webp" },
  snow: { name: "Haru", role: "agent", src: "/characters/buddy-snow.webp" },
  rain: { name: "Rin", role: "agent", src: "/characters/buddy-rain.webp" },
} satisfies Record<string, Character>;

/** Picks a character for an agent name shown in the app (activity feed, agents). */
export function characterFor(actor: string): Character {
  const a = actor.toLowerCase();
  if (a.includes("novnc") || a.includes("web") || a.includes("browser"))
    return CHARACTERS.web;
  if (a.includes("coordinator") || a.includes("bridge"))
    return CHARACTERS.coordinator;
  // Stable choice for any other agent name.
  const others = [CHARACTERS.snow, CHARACTERS.rain];
  let h = 0;
  for (const c of a) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return others[h % others.length];
}

export function Avatar({
  character,
  size = 32,
}: {
  character: Character;
  size?: number;
}) {
  return (
    // Small decorative portraits; next/image adds nothing for these.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      className="anime-avatar"
      src={character.src}
      alt={`${character.name}, ${character.role}`}
      width={size}
      height={size}
      loading="lazy"
    />
  );
}

/** Wide illustration with a soft fade, placed above a page heading. */
export function AnimeBanner({
  src,
  caption,
}: {
  src: string;
  caption?: string;
}) {
  return (
    <div className="anime-banner" aria-hidden={!caption}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="" loading="eager" />
      {caption && <span className="anime-banner-caption">{caption}</span>}
    </div>
  );
}
