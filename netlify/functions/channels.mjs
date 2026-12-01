// Netlify Function -> GET /api/channels
// Pulls each creator's avatar + latest uploads straight from YouTube (no API key needed).
// To add or remove a protagonist, edit this list. If auto-detection ever fails for one,
// paste their channel ID (starts with UC...) into channelId.
const CREATORS = [
  { name: "Fariks",       handle: "fariks13",     channelId: "UC8b_hca7id_88TazmGWZuoA" },
  { name: "Rewolwerixxx", handle: "Rewolwerixxx", channelId: "UCMBfO6tX3uEViEy2yD58Q-w" },
  { name: "L3V3L_MC",     handle: "l3v3lmc",      channelId: "UCqE4oWRwppfGhrrcrzeqfnw" },
];

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const CACHE_SECONDS = 300; // new uploads show up within ~5 minutes

const decode = (s = "") =>
  s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
   .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&apos;/g, "'");

async function getChannelPage(handle) {
  const res = await fetch(`https://www.youtube.com/@${handle}`, {
    headers: {
      "User-Agent": UA,
      "Accept-Language": "en-US,en;q=0.9",
      Cookie: "CONSENT=YES+1; SOCS=CAI",
    },
  });
  const html = await res.text();
  const id =
    html.match(/<link rel="canonical" href="https:\/\/www\.youtube\.com\/channel\/(UC[\w-]{22})"/)?.[1] ||
    html.match(/"externalId":"(UC[\w-]{22})"/)?.[1] ||
    html.match(/"channelId":"(UC[\w-]{22})"/)?.[1] ||
    null;
  let avatar = html.match(/<meta property="og:image" content="([^"]+)"/)?.[1] || null;
  if (avatar) avatar = decode(avatar).replace(/=s\d+/, "=s240");
  return { id, avatar };
}

async function getVideos(channelId) {
  const res = await fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`, {
    headers: { "User-Agent": UA },
  });
  if (!res.ok) return [];
  const xml = await res.text();
  const entries = xml.split("<entry>").slice(1);
  return entries.slice(0, 12).map((e) => {
    const id = e.match(/<yt:videoId>([^<]+)<\/yt:videoId>/)?.[1];
    return {
      id,
      title: decode(e.match(/<title>([^<]*)<\/title>/)?.[1] || ""),
      published: e.match(/<published>([^<]+)<\/published>/)?.[1] || null,
      url: `https://www.youtube.com/watch?v=${id}`,
      thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
    };
  }).filter((v) => v.id);
}

async function loadCreator(c) {
  const out = {
    name: c.name,
    url: `https://www.youtube.com/@${c.handle}`,
    avatar: null,
    videos: [],
    error: null,
  };
  try {
    // Avatar lookup is best-effort; uploads still load from the pinned channel ID if it fails.
    const page = await getChannelPage(c.handle).catch(() => ({ id: null, avatar: null }));
    out.avatar = page.avatar;
    const id = c.channelId || page.id;
    if (!id) throw new Error("channel id not found");
    out.videos = await getVideos(id);
  } catch (err) {
    out.error = String(err.message || err);
  }
  return out;
}

export default async function handler() {
  const creators = await Promise.all(CREATORS.map(loadCreator));
  const ok = creators.some((c) => c.videos.length > 0);
  const ttl = ok ? CACHE_SECONDS : 30;

  return new Response(JSON.stringify({ updatedAt: new Date().toISOString(), creators }), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=0, must-revalidate",
      // Netlify's CDN keeps the answer for a few minutes, so YouTube isn't hit on every visit
      "Netlify-CDN-Cache-Control": `public, s-maxage=${ttl}, stale-while-revalidate=${ttl * 2}`,
    },
  });
}

export const config = { path: "/api/channels" };
