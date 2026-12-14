// Maps, Weather, News, Stocks, Podcasts, TV, Books, and App Store.
// Live data comes through server actions (weather/finance verticals, web
// search, Apple's public catalog) — nothing here is simulated.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
Bookmark,
Cloud,
CloudRain,
CloudSnow,
Compass,
Droplets,
ExternalLink,
LoaderCircle,
MapPin,
Navigation,
Pause,
Play,
Plus,
RefreshCw,
Search,
Star,
Sun,
Sunrise,
Sunset,
Trash2,
TrendingDown,
TrendingUp,
Wind,
} from "lucide-react";
import { MapViewer } from "./shims";
import fairbanksMap from "./assets/fairbanks-map.png";
import { AppIcon, INSTALLED_APPS, MirroredContextMenu, MirroredIcon, mirroredHostLabel, type AppId, type AppProps, type MirroredApp } from "./os";
import {
EmptyState,
SearchBox,
SidebarLabel,
SidebarRow,
catalog,
catalogSearch,
uid,
useStored,
} from "./apps3";
import { api } from "./api";
import { actionFields } from "./shims";

const FIELDS = actionFields();

// ---------- catalog art / media through the server proxy ----------

const blobCache = new Map<string, string>();
export function mediaBlobUrl(url: string): Promise<string> {
  const cached = blobCache.get(url);
  if (cached) return Promise.resolve(cached);
  return api.musicPreview({ url }).then((res) => {
    if (!res.ok) throw new Error("media");
    const binary = atob(res.dataBase64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const objectUrl = URL.createObjectURL(
      new Blob([bytes], { type: res.contentType || "application/octet-stream" }),
    );
    blobCache.set(url, objectUrl);
    return objectUrl;
  });
}

export function Art({
  src,
  alt,
  className,
}: {
  src?: string;
  alt: string;
  className: string;
}) {
  const [url, setUrl] = useState<string | null>(() =>
    src ? (blobCache.get(src) ?? null) : null,
  );
  useEffect(() => {
    let live = true;
    if (!src || url) return;
    mediaBlobUrl(src)
      .then((u) => live && setUrl(u))
      .catch(() => live && setUrl(src));
    return () => {
      live = false;
    };
  }, [src, url]);
  if (!url)
    return (
      <span
        aria-hidden
        className={`${className} flex items-center justify-center bg-black/10 text-[var(--win-dim)] dark:bg-white/10`}
      >
        <Compass size={22} />
      </span>
    );
  return <img src={url} alt={alt} className={`${className} object-cover`} loading="lazy" />;
}

interface CatalogItem {
  trackId?: number;
  collectionId?: number;
  trackName?: string;
  collectionName?: string;
  artistName?: string;
  artworkUrl100?: string;
  artworkUrl60?: string;
  previewUrl?: string;
  trackViewUrl?: string;
  collectionViewUrl?: string;
  description?: string;
  longDescription?: string;
  shortDescription?: string;
  trackPrice?: number;
  collectionPrice?: number;
  currency?: string;
  primaryGenreName?: string;
  releaseDate?: string;
  trackTimeMillis?: number;
  formattedPrice?: string;
  averageUserRating?: number;
  userRatingCount?: number;
  kind?: string;
  wrapperType?: string;
  genres?: string[];
  feedUrl?: string;
}

const itemTitle = (i: CatalogItem) => i.trackName ?? i.collectionName ?? "Untitled";
const itemId = (i: CatalogItem) => String(i.trackId ?? i.collectionId ?? itemTitle(i));
const bigArt = (i: CatalogItem) =>
  i.artworkUrl100?.replace("100x100", "400x400") ?? i.artworkUrl60;
export const cleanText = (value?: string) =>
  (value ?? "")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
const priceLabel = (i: CatalogItem) =>
  i.formattedPrice ??
  (i.trackPrice !== undefined
    ? `$${i.trackPrice.toFixed(2)}`
    : i.collectionPrice !== undefined
      ? `$${i.collectionPrice.toFixed(2)}`
      : "");

// ---------- Maps ----------

interface SavedPlace {
  id: string;
  name: string;
  address: string;
  category?: string;
  lat?: number;
  lng?: number;
}

const FAIRBANKS = { lat: 64.84527, lng: -147.72213 };
const FAIRBANKS_PLACES: SavedPlace[] = [
  { id: "fbx", name: "Fairbanks", address: "Fairbanks, AK", lat: 64.84527, lng: -147.72213 },
  { id: "ghp", name: "Golden Heart Plaza", address: "1st Ave, Fairbanks, AK 99701", lat: 64.84397, lng: -147.71863 },
  { id: "pp", name: "Pioneer Park", address: "2240 Airport Way, Fairbanks, AK 99701", lat: 64.83711, lng: -147.77341 },
  { id: "cf", name: "Creamer's Field", address: "1300 College Rd, Fairbanks, AK 99701", lat: 64.8618, lng: -147.74097 },
];

const milesBetween = (
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
) => {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.sqrt(h));
};

export function MapsApp({ os }: AppProps) {
  const [store, setStore] = useStored<{ places: SavedPlace[] }>(os, "app.maps.v1", {
    places: [],
  });
  const [selected, setSelected] = useState<SavedPlace>(FAIRBANKS_PLACES[0]!);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SavedPlace[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [searched, setSearched] = useState(false);
  const [mapFailed, setMapFailed] = useState(false);
  const [addName, setAddName] = useState("");
  const [addAddress, setAddAddress] = useState("");
  const [adding, setAdding] = useState(false);
  const [currentLoc, setCurrentLoc] = useState<{ lat: number; lng: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [locError, setLocError] = useState("");
  // Camera is state, memoized into the map props below: passing a fresh
  // center/pins object on every render redraws the map and throws away
  // the user's pan/zoom, which made the map feel broken.
  const [camera, setCamera] = useState<{ lat: number; lng: number; zoom: number }>({
    ...FAIRBANKS,
    zoom: 12,
  });

  const favorites = [...FAIRBANKS_PLACES, ...store.places];
  const isSaved = store.places.some((p) => p.id === selected.id);
  const isBuiltin = FAIRBANKS_PLACES.some((p) => p.id === selected.id);

  const pinPlaces = useMemo(() => {
    const byId = new Map<string, SavedPlace>();
    for (const p of [...favorites, ...results]) {
      if (p.lat !== undefined && p.lng !== undefined) byId.set(p.id, p);
    }
    if (
      selected.lat !== undefined &&
      selected.lng !== undefined &&
      !byId.has(selected.id)
    ) {
      byId.set(selected.id, selected);
    }
    const list = [...byId.values()];
    if (currentLoc) {
      list.push({
        id: "__me",
        name: "Your location",
        address: "",
        lat: currentLoc.lat,
        lng: currentLoc.lng,
      });
    }
    return list;
    // favorites/results identity changes only when their data does
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store.places, results, selected, currentLoc]);
  const pins = useMemo(
    () => pinPlaces.map((p) => ({ label: p.name, lat: p.lat!, lng: p.lng! })),
    [pinPlaces],
  );
  const center = useMemo(
    () => ({ lat: camera.lat, lng: camera.lng }),
    [camera.lat, camera.lng],
  );
  const selectedPin = pinPlaces.findIndex((p) => p.id === selected.id);

  const focusPlace = (p: SavedPlace, zoom = 14) => {
    setSelected(p);
    if (p.lat !== undefined && p.lng !== undefined) {
      setCamera({ lat: p.lat, lng: p.lng, zoom });
    }
  };

  const search = async () => {
    const q = query.trim();
    if (!q || searching) return;
    setSearching(true);
    setSearchError("");
    try {
      const near = currentLoc ?? FAIRBANKS;
      const res = await api.searchPlaces({
        query: q,
        nearLat: near.lat,
        nearLng: near.lng,
      });
      setSearched(true);
      if (!res.ok) {
        setResults([]);
        setSearchError(res.error || "Place search failed. Try again.");
        return;
      }
      const places: SavedPlace[] = res.places.map((p) => ({
        id: p.id,
        name: p.name,
        address: p.address,
        category: p.category,
        lat: p.lat,
        lng: p.lng,
      }));
      setResults(places);
      if (places[0]) focusPlace(places[0]);
    } catch {
      setSearched(true);
      setResults([]);
      setSearchError("Place search failed. Check Wi-Fi and try again.");
    } finally {
      setSearching(false);
    }
  };

  const locate = () => {
    if (!("geolocation" in navigator)) {
      setLocError("This browser doesn't share location.");
      return;
    }
    setLocating(true);
    setLocError("");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const here = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setCurrentLoc(here);
        setCamera({ ...here, zoom: 14 });
        setSelected({
          id: "__me",
          name: "Your location",
          address: `${here.lat.toFixed(5)}, ${here.lng.toFixed(5)}`,
          lat: here.lat,
          lng: here.lng,
        });
      },
      () => {
        setLocating(false);
        setLocError(
          "Location wasn't shared — allow location for this site to see where you are. The map stays on Fairbanks.",
        );
      },
      { timeout: 12000, maximumAge: 60000 },
    );
  };

  const savePlace = (p: SavedPlace) => {
    if (store.places.some((s) => s.id === p.id)) return;
    setStore((s) => ({ places: [...s.places, p] }));
    os.notify("Maps", `Saved ${p.name} to Favorites.`);
  };

  const addPlace = async () => {
    const name = addName.trim();
    if (!name || adding) return;
    setAdding(true);
    const address = addAddress.trim();
    let place: SavedPlace = {
      id: uid(),
      name,
      address: address || "Fairbanks, AK",
    };
    // Resolve coordinates so the favorite actually pins on the map.
    try {
      const res = await api.searchPlaces({
        query: address ? `${name} ${address}` : name,
        nearLat: FAIRBANKS.lat,
        nearLng: FAIRBANKS.lng,
      });
      const hit = res.places[0];
      if (res.ok && hit) {
        place = {
          ...place,
          address: address || hit.address,
          category: hit.category,
          lat: hit.lat,
          lng: hit.lng,
        };
      }
    } catch {
      /* saved without a pin; directions still work by name */
    }
    setStore((s) => ({ places: [...s.places, place] }));
    focusPlace(place);
    setAddName("");
    setAddAddress("");
    setAdding(false);
  };

  const directionsUrl = (p: SavedPlace) => {
    const dest =
      p.lat !== undefined && p.lng !== undefined
        ? `${p.lat},${p.lng}`
        : `${p.name} ${p.address}`;
    const origin = currentLoc
      ? `&origin=${currentLoc.lat},${currentLoc.lng}`
      : "";
    return `https://www.google.com/maps/dir/?api=1${origin}&destination=${encodeURIComponent(dest)}`;
  };
  const distance =
    selected.lat !== undefined && selected.lng !== undefined
      ? milesBetween(currentLoc ?? FAIRBANKS, {
          lat: selected.lat,
          lng: selected.lng,
        })
      : null;

  return (
    <div className="flex h-full text-[13px] text-[var(--win-text)]">
      <aside className="mac-sidebar flex w-[268px] shrink-0 flex-col border-r border-[var(--win-border)] px-2.5 py-3 max-sm:w-[46%]">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void search();
          }}
        >
          <SearchBox label="Search Maps" value={query} onChange={setQuery} placeholder="Search Maps" />
        </form>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {searching && (
            <p className="flex items-center gap-2 px-2 py-3 text-[var(--win-dim)]">
              <LoaderCircle size={15} className="animate-spin" /> Searching places…
            </p>
          )}
          {searchError && (
            <p role="alert" className="px-2 py-3 font-medium text-[#ff453a]">
              {searchError}
            </p>
          )}
          {searched && !searching && results.length === 0 && !searchError && (
            <p className="px-2 py-3 leading-relaxed text-[var(--win-dim)]">
              No places found for “{query.trim()}”. Try a business name or
              address near Fairbanks.
            </p>
          )}
          {results.length > 0 && (
            <>
              <div className="flex items-center justify-between pr-1">
                <SidebarLabel>Results</SidebarLabel>
                <button
                  type="button"
                  className="text-[11.5px] font-medium text-[var(--accent)] hover:underline"
                  onClick={() => {
                    setResults([]);
                    setSearched(false);
                  }}
                >
                  Clear
                </button>
              </div>
              {results.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => focusPlace(p)}
                  aria-pressed={selected.id === p.id}
                  className={`mb-0.5 w-full rounded-[9px] px-2.5 py-2 text-left ${
                    selected.id === p.id
                      ? "bg-[var(--accent)] text-white"
                      : "hover:bg-black/5 dark:hover:bg-white/5"
                  }`}
                >
                  <span className="flex items-start gap-1.5">
                    <MapPin size={14} strokeWidth={2} className="mt-0.5 shrink-0" />
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{p.name}</span>
                      <span className="block truncate text-[12px] opacity-70">
                        {p.address || p.category || "Fairbanks, AK"}
                      </span>
                    </span>
                  </span>
                </button>
              ))}
            </>
          )}
          <SidebarLabel>Favorites</SidebarLabel>
          {favorites.map((p) => (
            <SidebarRow
              key={p.id}
              active={selected.id === p.id}
              onClick={() => focusPlace(p, p.id === "fbx" ? 12 : 14)}
              icon={<MapPin size={16} strokeWidth={1.9} />}
              label={p.name}
            />
          ))}
          <SidebarLabel>Add a place</SidebarLabel>
          <div className="flex flex-col gap-1.5 px-1 pb-2">
            <input
              aria-label="Place name"
              value={addName}
              onChange={(e) => setAddName(e.target.value)}
              placeholder="Name"
              className="mac-searchfield h-[28px] px-2.5 placeholder:text-[var(--win-dim)]"
            />
            <input
              aria-label="Place address"
              value={addAddress}
              onChange={(e) => setAddAddress(e.target.value)}
              placeholder="Address"
              className="mac-searchfield h-[28px] px-2.5 placeholder:text-[var(--win-dim)]"
            />
            <button
              type="button"
              disabled={!addName.trim() || adding}
              className="mac-btn px-3 py-[4px] font-medium disabled:opacity-40"
              onClick={() => void addPlace()}
            >
              {adding ? "Finding it…" : "Add to Favorites"}
            </button>
          </div>
        </div>
      </aside>

      <div className="relative min-w-0 flex-1">
        {mapFailed ? (
          <div className="flex h-full flex-col">
            <div className="relative min-h-0 flex-1 overflow-hidden">
              <img
                src={fairbanksMap}
                alt="Map of Fairbanks, Alaska with pins for Fairbanks, Golden Heart Plaza, Pioneer Park, and Creamer's Field"
                width={900}
                height={640}
                className="h-full w-full object-cover"
              />
              <p className="mac-menu absolute left-3 top-3 z-10 max-w-[86%] !rounded-[12px] px-3 py-2 text-[12px] leading-snug">
                The interactive map couldn't start in this browser, so
                here's Fairbanks with your favorite places pinned. Search,
                favorites, and directions still work.
              </p>
            </div>
            <p className="px-3 py-1.5 text-[11px] text-[var(--win-dim)]">
              <a
                href="https://www.facebook.com/maps/attribution_terms"
                target="_blank"
                rel="noopener noreferrer"
                className="hover:underline"
              >
                © OpenStreetMap contributors, Map Data Legal Notices
              </a>
            </p>
          </div>
        ) : (
          <MapViewer
            places={pins}
            center={center}
            zoom={camera.zoom}
            baseStyle={os.dark ? "dark" : "light"}
            selectedIndex={selectedPin >= 0 ? selectedPin : null}
            onSelectPlace={(i) => {
              if (i === null) return;
              const place = pinPlaces[i];
              if (place) setSelected(place);
            }}
            onUnavailable={() => setMapFailed(true)}
            className="h-full w-full"
            style={{ height: "100%" }}
          />
        )}
        <div className="absolute right-3 top-3 z-10 flex flex-col gap-1.5">
          <button
            type="button"
            aria-label="Zoom in"
            disabled={mapFailed}
            className="mac-menu flex h-9 w-9 items-center justify-center text-[17px] font-semibold disabled:opacity-40"
            onClick={() =>
              setCamera((c) => ({ ...c, zoom: Math.min(18, c.zoom + 1) }))
            }
          >
            +
          </button>
          <button
            type="button"
            aria-label="Zoom out"
            disabled={mapFailed}
            className="mac-menu flex h-9 w-9 items-center justify-center text-[17px] font-semibold disabled:opacity-40"
            onClick={() =>
              setCamera((c) => ({ ...c, zoom: Math.max(3, c.zoom - 1) }))
            }
          >
            −
          </button>
          <button
            type="button"
            aria-label="Show my location"
            className="mac-menu flex h-9 w-9 items-center justify-center disabled:opacity-40"
            disabled={locating}
            onClick={locate}
          >
            {locating ? (
              <LoaderCircle size={16} className="animate-spin" />
            ) : (
              <Navigation size={16} strokeWidth={2} />
            )}
          </button>
          <button
            type="button"
            aria-label="Back to Fairbanks"
            className="mac-menu flex h-9 w-9 items-center justify-center"
            onClick={() => {
              setCamera({ ...FAIRBANKS, zoom: 12 });
              setSelected(FAIRBANKS_PLACES[0]!);
            }}
          >
            <Compass size={16} strokeWidth={2} />
          </button>
        </div>
        {locError && (
          <p
            role="alert"
            className="mac-menu absolute left-3 top-3 z-10 max-w-[70%] !rounded-[12px] px-3 py-2 text-[12px] font-medium leading-snug text-[#ff453a]"
          >
            {locError}
          </p>
        )}
        <div className={`mac-menu absolute left-3 z-10 w-[min(330px,86%)] !rounded-[16px] p-3.5 ${mapFailed ? "bottom-10" : "bottom-3"}`}>
          <p className="text-[15px] font-bold leading-tight">{selected.name}</p>
          <p className="mt-0.5 text-[12.5px] leading-snug text-[var(--win-dim)]">
            {selected.address}
            {selected.category ? ` · ${selected.category}` : ""}
            {distance !== null && selected.id !== "__me"
              ? ` · ${distance < 0.1 ? "right here" : `${distance.toFixed(distance < 10 ? 1 : 0)} mi from ${currentLoc ? "you" : "downtown Fairbanks"}`}`
              : ""}
          </p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <a
              href={directionsUrl(selected)}
              target="_blank"
              rel="noopener noreferrer"
              className="mac-btn mac-btn-primary flex items-center gap-1.5 px-3.5 py-[5px] font-semibold"
            >
              <Navigation size={13} /> Directions
            </a>
            {!isSaved && !isBuiltin && selected.id !== "__me" && (
              <button
                type="button"
                className="mac-btn flex items-center gap-1.5 px-3 py-[5px] font-medium"
                onClick={() => savePlace(selected)}
              >
                <Star size={13} /> Save
              </button>
            )}
            {isSaved && (
              <button
                type="button"
                className="mac-btn px-3 py-[5px] font-medium text-[#ff453a]"
                onClick={() => {
                  setStore((s) => ({
                    places: s.places.filter((p) => p.id !== selected.id),
                  }));
                  setSelected(FAIRBANKS_PLACES[0]!);
                }}
              >
                Remove
              </button>
            )}
            <a
              href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                selected.lat !== undefined
                  ? `${selected.name} ${selected.address}`
                  : `${selected.name} ${selected.address}`,
              )}`}
              target="_blank"
              rel="noopener noreferrer"
              className="mac-btn flex items-center gap-1 px-3 py-[5px] font-medium"
            >
              Open in maps <ExternalLink size={12} />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------- Weather ----------

type WeatherData = Awaited<ReturnType<typeof api.getWeather>>;

const weatherIcon = (desc: string, size = 22) => {
  const d = desc.toLowerCase();
  if (d.includes("snow")) return <CloudSnow size={size} />;
  if (d.includes("rain") || d.includes("shower") || d.includes("drizzle"))
    return <CloudRain size={size} />;
  if (d.includes("clear") || d.includes("sunny")) return <Sun size={size} />;
  return <Cloud size={size} />;
};

export function WeatherApp({ os }: AppProps) {
  const [store, setStore] = useStored<{ locations: string[] }>(os, "app.weather.v1", {
    locations: ["Fairbanks, Alaska"],
  });
  const [active, setActive] = useState(store.locations[0] ?? "Fairbanks, Alaska");
  const [data, setData] = useState<WeatherData | null>(null);
  const [loading, setLoading] = useState(false);
  const [addQuery, setAddQuery] = useState("");

  const wifiOn = (os.settings["wifi"] ?? "on") === "on";
  const load = useCallback(
    async (q: string) => {
      if (!wifiOn) {
        setData(null);
        return;
      }
      setLoading(true);
      try {
        setData(await api.getWeather({ query: q }));
      } catch {
        setData(null);
      } finally {
        setLoading(false);
      }
    },
    [wifiOn],
  );

  useEffect(() => {
    void load(active);
  }, [active, load]);

  const temps = (data?.daily ?? [])
    .flatMap((d) => [d.low, d.high])
    .filter((t): t is number => t !== null);
  const minT = temps.length ? Math.min(...temps) : 0;
  const maxT = temps.length ? Math.max(...temps) : 1;

  return (
    <div className="flex h-full text-[13px] text-white">
      <aside className="flex w-[216px] shrink-0 flex-col bg-[#1c3a5e]/95 px-2.5 py-3 max-sm:w-32 max-sm:px-1.5">
        <p className="px-2 pb-2 text-[15px] font-bold">Weather</p>
        {store.locations.map((loc) => (
          <button
            key={loc}
            type="button"
            onClick={() => setActive(loc)}
            aria-pressed={active === loc}
            className={`mb-1.5 rounded-[12px] px-3 py-2.5 text-left ${
              active === loc ? "bg-white/22" : "bg-white/10 hover:bg-white/16"
            }`}
          >
            <span className="block truncate font-semibold">{loc}</span>
            {active === loc && data?.ok && (
              <span className="text-[12px] text-white/75">
                {data.temperature !== null ? `${Math.round(data.temperature)}° · ` : ""}
                {data.description}
              </span>
            )}
          </button>
        ))}
        <form
          className="mt-auto flex gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            const q = addQuery.trim();
            if (!q) return;
            if (!store.locations.includes(q))
              setStore((s) => ({ locations: [...s.locations, q] }));
            setActive(q);
            setAddQuery("");
          }}
        >
          <input
            {...FIELDS.getWeather.query}
            aria-label="Add location"
            value={addQuery}
            onChange={(e) => setAddQuery(e.target.value)}
            placeholder="Add city…"
            className="h-[30px] min-w-0 flex-1 rounded-[8px] bg-white/16 px-2.5 outline-none placeholder:text-white/55"
          />
          <button type="submit" aria-label="Add location" className="flex h-[30px] w-[32px] shrink-0 items-center justify-center rounded-[8px] bg-white/16 hover:bg-white/26">
            <Plus size={16} />
          </button>
        </form>
      </aside>

      <div className="min-w-0 flex-1 overflow-y-auto bg-gradient-to-b from-[#2a5a94] via-[#1f4a7d] to-[#173a63] px-6 py-6">
        {loading && !data ? (
          <p className="flex items-center gap-2 py-10 text-white/80">
            <LoaderCircle size={18} className="animate-spin" /> Loading weather for {active}…
          </p>
        ) : !data?.ok ? (
          <div className="py-10 text-center">
            <p className="text-[16px] font-semibold">
              {wifiOn ? "Weather unavailable" : "Wi-Fi is off"}
            </p>
            <p className="mt-1 text-white/75">
              {wifiOn
                ? `Couldn't load conditions for ${active} just now.`
                : "Turn Wi-Fi on in Control Center to load weather."}
            </p>
            <button
              type="button"
              className="mt-4 rounded-full bg-white/20 px-4 py-1.5 font-medium hover:bg-white/30"
              onClick={() => void load(active)}
            >
              Try again
            </button>
          </div>
        ) : (
          <>
            <div className="text-center">
              <p className="text-[26px] font-semibold leading-tight">{data.location}</p>
              <p className="text-[84px] font-thin leading-none tracking-[-0.03em]">
                {data.temperature !== null ? `${Math.round(data.temperature)}°` : "—"}
              </p>
              <p className="mt-1 flex items-center justify-center gap-1.5 text-[15px] font-medium">
                {weatherIcon(data.description, 18)} {data.description}
              </p>
              <p className="mt-0.5 text-white/80">
                {data.high !== null && `H:${Math.round(data.high)}° `}
                {data.low !== null && `L:${Math.round(data.low)}°`}
                {data.feelsLike !== null && ` · Feels like ${Math.round(data.feelsLike)}°`}
              </p>
              {data.summary && (
                <p className="mx-auto mt-2 max-w-md text-[12.5px] leading-relaxed text-white/75">
                  {data.summary}
                </p>
              )}
              <button
                type="button"
                onClick={() => void load(active)}
                className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-white/16 px-3.5 py-1 text-[12px] font-medium hover:bg-white/26"
              >
                <RefreshCw size={12} className={loading ? "animate-spin" : ""} /> Refresh
              </button>
            </div>

            {data.alerts.length > 0 && (
              <div className="mt-5 rounded-[14px] bg-[#ff9f0a]/25 p-3.5 text-[12.5px] leading-relaxed">
                {data.alerts.map((a, i) => (
                  <p key={i}>{a}</p>
                ))}
              </div>
            )}

            {data.hourly.length > 0 && (
              <section className="mt-6 rounded-[16px] bg-white/14 p-4 backdrop-blur">
                <p className="mb-3 text-[11px] font-semibold uppercase tracking-wide text-white/65">
                  Hourly Forecast
                </p>
                <div className="flex gap-5 overflow-x-auto pb-1">
                  {data.hourly.map((h, i) => (
                    <div key={i} className="flex shrink-0 flex-col items-center gap-1.5">
                      <span className="text-[12px] font-medium text-white/85">
                        {h.time}
                      </span>
                      {weatherIcon(h.description, 20)}
                      <span className="text-[15px] font-semibold">
                        {h.temperature !== null ? `${Math.round(h.temperature)}°` : "—"}
                      </span>
                      {h.precipChance !== null && h.precipChance > 0 && (
                        <span className="text-[11px] font-medium text-[#7ec8ff]">
                          {Math.round(h.precipChance)}%
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            )}

            {data.daily.length > 0 && (
              <section className="mt-3 rounded-[16px] bg-white/14 p-4 backdrop-blur">
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-white/65">
                  {data.daily.length}-Day Forecast
                </p>
                {data.daily.map((d, i) => (
                  <div
                    key={i}
                    className="flex items-center gap-3 border-b border-white/12 py-2 last:border-0"
                  >
                    <span className="w-14 shrink-0 font-medium">
                      {i === 0
                        ? "Today"
                        : d.date
                          ? new Date(`${d.date}T00:00:00`).toLocaleDateString("en-US", { weekday: "short" })
                          : ""}
                    </span>
                    <span className="flex w-16 shrink-0 items-center gap-1 text-white/85">
                      {weatherIcon(d.summary, 17)}
                      {d.precipChance !== null && d.precipChance > 0 && (
                        <span className="text-[11px] font-medium text-[#7ec8ff]">
                          {Math.round(d.precipChance)}%
                        </span>
                      )}
                    </span>
                    <span className="w-9 shrink-0 text-right font-medium text-white/75">
                      {d.low !== null ? `${Math.round(d.low)}°` : "—"}
                    </span>
                    <span className="relative h-[5px] min-w-10 flex-1 rounded-full bg-black/25">
                      {d.low !== null && d.high !== null && (
                        <span
                          className="absolute h-full rounded-full bg-gradient-to-r from-[#64d2ff] to-[#ffd60a]"
                          style={{
                            left: `${((d.low - minT) / Math.max(1, maxT - minT)) * 100}%`,
                            width: `${Math.max(6, ((d.high - d.low) / Math.max(1, maxT - minT)) * 100)}%`,
                          }}
                        />
                      )}
                    </span>
                    <span className="w-9 shrink-0 font-semibold">
                      {d.high !== null ? `${Math.round(d.high)}°` : "—"}
                    </span>
                  </div>
                ))}
              </section>
            )}

            <section className="mt-3 grid grid-cols-2 gap-3 pb-2 md:grid-cols-4">
              {[
                { label: "Humidity", icon: <Droplets size={16} />, value: data.humidity !== null ? `${Math.round(data.humidity)}%` : "—" },
                { label: "Wind", icon: <Wind size={16} />, value: data.wind || "—" },
                { label: "UV Index", icon: <Sun size={16} />, value: data.uvIndex !== null ? String(Math.round(data.uvIndex)) : "—" },
                { label: "Precipitation", icon: <CloudRain size={16} />, value: data.precipChance !== null ? `${Math.round(data.precipChance)}% chance` : "—" },
                { label: "Sunrise", icon: <Sunrise size={16} />, value: data.sunrise || "—" },
                { label: "Sunset", icon: <Sunset size={16} />, value: data.sunset || "—" },
              ].map((tile) => (
                <div key={tile.label} className="rounded-[16px] bg-white/14 p-3.5 backdrop-blur">
                  <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-white/65">
                    {tile.icon} {tile.label}
                  </p>
                  <p className="mt-1.5 text-[19px] font-semibold leading-tight">{tile.value}</p>
                </div>
              ))}
            </section>
          </>
        )}
      </div>
    </div>
  );
}

// ---------- News ----------

interface Story {
  title: string;
  url: string;
  source: string;
  snippet: string;
}

export function NewsApp({ os }: AppProps) {
  const [store, setStore] = useStored<{ saved: Story[]; topics: string[] }>(
    os,
    "app.news.v1",
    { saved: [], topics: ["Alaska", "Technology", "Science", "Sports"] },
  );
  const [topic, setTopic] = useState("Top Stories");
  const [stories, setStories] = useState<Story[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);

  const load = useCallback(async (t: string) => {
    if (t === "Saved") return;
    setLoading(true);
    setError(false);
    try {
      const res = await api.webSearch({
        query: t === "Top Stories" ? "top news headlines today" : `${t} news today`,
      });
      setStories(res.results.slice(0, 14));
      setUpdatedAt(new Date());
      if (res.results.length === 0) setError(true);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(topic);
  }, [topic, load]);

  const shown = topic === "Saved" ? store.saved : stories;
  const isSaved = (s: Story) => store.saved.some((x) => x.url === s.url);

  return (
    <div className="flex h-full text-[13px] text-[var(--win-text)]">
      <aside className="mac-sidebar flex w-[204px] shrink-0 flex-col border-r border-[var(--win-border)] px-2.5 py-3 max-sm:w-32 max-sm:px-1.5">
        <p className="px-2 pb-2 text-[17px] font-bold">
          News
        </p>
        <SidebarRow active={topic === "Top Stories"} onClick={() => setTopic("Top Stories")} icon={<Star size={16} strokeWidth={1.9} />} label="Top Stories" />
        <SidebarRow active={topic === "Saved"} onClick={() => setTopic("Saved")} icon={<Bookmark size={16} strokeWidth={1.9} />} label="Saved Stories" badge={store.saved.length} />
        <SidebarLabel>Following</SidebarLabel>
        {store.topics.map((t) => (
          <SidebarRow
            key={t}
            active={topic === t}
            onClick={() => setTopic(t)}
            icon={<Search size={16} strokeWidth={1.9} />}
            label={t}
          />
        ))}
      </aside>
      <div className="min-w-0 flex-1 overflow-y-auto px-6 py-5">
        <div className="mb-4 flex items-baseline gap-3">
          <h2 className="text-[24px] font-bold tracking-tight">{topic}</h2>
          <span className="text-[var(--win-dim)]">
            {new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}
            {updatedAt && topic !== "Saved"
              ? ` · Updated ${updatedAt.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`
              : ""}
          </span>
          <span className="flex-1" />
          {topic !== "Saved" && (
            <button
              type="button"
              onClick={() => void load(topic)}
              className="mac-btn flex items-center gap-1.5 px-3 py-[4px] font-medium"
            >
              <RefreshCw size={13} className={loading ? "animate-spin" : ""} /> Refresh
            </button>
          )}
        </div>
        {loading && stories.length === 0 ? (
          <p className="flex items-center gap-2 py-10 text-[var(--win-dim)]">
            <LoaderCircle size={17} className="animate-spin" /> Loading headlines…
          </p>
        ) : error && topic !== "Saved" ? (
          <EmptyState
            icon={<Search size={48} strokeWidth={1.2} />}
            title="Headlines unavailable"
            body="News couldn't load just now. Try Refresh in a moment."
          />
        ) : shown.length === 0 ? (
          <EmptyState
            icon={<Bookmark size={48} strokeWidth={1.2} />}
            title="No saved stories"
            body="Bookmark a story and it will wait for you here."
          />
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {shown.map((s, i) => (
              <article
                key={s.url}
                className={`rounded-[16px] bg-black/5 p-4 dark:bg-white/6 ${i === 0 && topic !== "Saved" ? "md:col-span-2" : ""}`}
              >
                <p className="text-[11px] font-bold uppercase tracking-wide text-[#e0234e]">
                  {s.source || "News"}
                </p>
                <h3 className={`mt-1 font-bold leading-snug ${i === 0 && topic !== "Saved" ? "text-[21px]" : "text-[16px]"}`}>
                  {s.title}
                </h3>
                {s.snippet && (
                  <p className="mt-1.5 line-clamp-3 leading-relaxed text-[var(--win-dim)]">
                    {s.snippet}
                  </p>
                )}
                <div className="mt-3 flex gap-2">
                  <a
                    aria-label={`Read story: ${s.title}`}
                    href={s.url}
                    target="_blank"
                    rel="noreferrer"
                    className="mac-btn flex items-center gap-1 px-3 py-[4px] font-medium"
                  >
                    Read <ExternalLink size={12} />
                  </a>
                  <button
                    type="button"
                    aria-label={`${isSaved(s) ? "Remove saved story" : "Save story"}: ${s.title}`}
                    aria-pressed={isSaved(s)}
                    className="mac-btn flex items-center gap-1 px-3 py-[4px] font-medium"
                    onClick={() =>
                      setStore((st) => ({
                        ...st,
                        saved: isSaved(s)
                          ? st.saved.filter((x) => x.url !== s.url)
                          : [s, ...st.saved],
                      }))
                    }
                  >
                    <Bookmark size={13} fill={isSaved(s) ? "currentColor" : "none"} />
                    {isSaved(s) ? "Saved" : "Save"}
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ---------- Stocks ----------

type Quote = Awaited<ReturnType<typeof api.getQuotes>>["quotes"][number];

export function StocksApp({ os }: AppProps) {
  const [store, setStore] = useStored<{ symbols: string[] }>(os, "app.stocks.v1", {
    symbols: ["AAPL", "MSFT", "NVDA", "AMZN", "GOOG"],
  });
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [addSymbol, setAddSymbol] = useState("");

  const load = useCallback(async (symbols: string[]) => {
    if (symbols.length === 0) {
      setQuotes([]);
      return;
    }
    setLoading(true);
    try {
      const res = await api.getQuotes({ symbols });
      setQuotes(res.quotes);
    } catch {
      /* keep last quotes */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(store.symbols);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store.symbols.join(",")]);

  const active = quotes.find((q) => q.symbol === selected) ?? quotes[0] ?? null;
  const points = (active?.history ?? [])
    .map((p) => p.close)
    .filter((c): c is number => c !== null);
  const up = (active?.change ?? 0) >= 0;

  const chart = () => {
    if (points.length < 2) return null;
    const w = 560;
    const h = 150;
    const min = Math.min(...points);
    const max = Math.max(...points);
    const span = Math.max(0.01, max - min);
    const coords = points.map(
      (p, i) =>
        `${(i / (points.length - 1)) * w},${h - 8 - ((p - min) / span) * (h - 16)}`,
    );
    return (
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full" role="img" aria-label={`${active?.symbol} price chart`}>
        <polygon
          points={`0,${h} ${coords.join(" ")} ${w},${h}`}
          fill={up ? "rgba(48,209,88,0.16)" : "rgba(255,69,58,0.16)"}
        />
        <polyline
          points={coords.join(" ")}
          fill="none"
          stroke={up ? "#30d158" : "#ff453a"}
          strokeWidth="2.4"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      </svg>
    );
  };

  const asOfLabel = (value: string) => {
    const d = new Date(value);
    return Number.isNaN(d.getTime())
      ? value || "—"
      : d.toLocaleString("en-US", {
          month: "short",
          day: "numeric",
          hour: "numeric",
          minute: "2-digit",
        });
  };
  const money = (n: number | null) =>
    n === null
      ? "—"
      : n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return (
    <div className="flex h-full bg-[#141416] text-[13px] text-white">
      <div className="flex w-[290px] shrink-0 flex-col border-r border-white/10 max-sm:w-[48%]">
        <div className="flex items-center gap-2 px-4 pb-2 pt-4">
          <h2 className="flex-1 text-[19px] font-bold">Stocks</h2>
          <button
            type="button"
            aria-label="Refresh quotes"
            onClick={() => void load(store.symbols)}
            className="flex h-7 w-7 items-center justify-center rounded-full bg-white/10 hover:bg-white/20"
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
          </button>
        </div>
        <form
          className="flex gap-1.5 px-3 pb-2"
          onSubmit={(e) => {
            e.preventDefault();
            const sym = addSymbol.trim().toUpperCase();
            if (!sym || store.symbols.includes(sym)) return;
            setStore((s) => ({ symbols: [...s.symbols, sym] }));
            setSelected(sym);
            setAddSymbol("");
          }}
        >
          <input
            aria-label="Add ticker symbol"
            value={addSymbol}
            onChange={(e) => setAddSymbol(e.target.value.toUpperCase())}
            placeholder="Add symbol (e.g. TSLA)"
            className="h-[30px] min-w-0 flex-1 rounded-[8px] bg-white/12 px-2.5 outline-none placeholder:text-white/45"
          />
          <button type="submit" aria-label="Add symbol" className="flex h-[30px] w-[32px] shrink-0 items-center justify-center rounded-[8px] bg-white/12 hover:bg-white/22">
            <Plus size={16} />
          </button>
        </form>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
          {quotes.length === 0 && (
            <p className="flex items-center gap-2 px-2 py-6 text-white/60">
              {loading ? (
                <>
                  <LoaderCircle size={15} className="animate-spin" /> Loading quotes…
                </>
              ) : (
                "No symbols on your watchlist."
              )}
            </p>
          )}
          {quotes.map((q) => {
            const qUp = (q.change ?? 0) >= 0;
            return (
              <button
                key={q.symbol}
                type="button"
                onClick={() => setSelected(q.symbol)}
                className={`mb-0.5 flex w-full items-center gap-2 rounded-[10px] px-3 py-2.5 text-left ${
                  active?.symbol === q.symbol ? "bg-white/14" : "hover:bg-white/7"
                }`}
              >
                <span className="min-w-0 flex-1">
                  <span className="block font-bold">{q.symbol}</span>
                  <span className="block truncate text-[11.5px] text-white/55">{q.name}</span>
                </span>
                <span className="text-right">
                  <span className="block font-semibold tabular-nums">{money(q.price)}</span>
                  <span
                    className={`mt-0.5 inline-block rounded-[5px] px-1.5 py-px text-[11.5px] font-semibold tabular-nums text-white ${
                      qUp ? "bg-[#248a3d]" : "bg-[#d70015]"
                    }`}
                  >
                    {q.changePercent !== null
                      ? `${qUp ? "+" : ""}${q.changePercent.toFixed(2)}%`
                      : "—"}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="min-w-0 flex-1 overflow-y-auto px-6 py-5">
        {active ? (
          <>
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-medium text-white/60">{active.name}</p>
                <p className="text-[34px] font-bold leading-tight tracking-tight">
                  {active.symbol}
                </p>
                <p className="text-[30px] font-light leading-tight tabular-nums">
                  {money(active.price)}{" "}
                  <span className="text-[15px] text-white/55">{active.currency}</span>
                </p>
                <p className={`flex items-center gap-1 font-semibold tabular-nums ${up ? "text-[#30d158]" : "text-[#ff453a]"}`}>
                  {up ? <TrendingUp size={16} /> : <TrendingDown size={16} />}
                  {active.change !== null && `${up ? "+" : ""}${money(active.change)}`}
                  {active.changePercent !== null &&
                    ` (${up ? "+" : ""}${active.changePercent.toFixed(2)}%)`}
                  <span className="font-normal text-white/50">Today</span>
                </p>
              </div>
              <button
                type="button"
                className="flex shrink-0 items-center gap-1 rounded-full bg-white/12 px-3 py-1.5 text-[12px] font-medium hover:bg-white/22"
                onClick={() => {
                  setStore((s) => ({
                    symbols: s.symbols.filter((x) => x !== active.symbol),
                  }));
                  setSelected(null);
                }}
              >
                <Trash2 size={13} /> Remove
              </button>
            </div>
            <div className="mt-4 rounded-[16px] bg-white/6 p-3">{chart() ?? (
              <p className="py-10 text-center text-white/55">No chart data for {active.symbol}.</p>
            )}</div>
            <div className="mt-4 grid grid-cols-2 gap-x-8 md:grid-cols-3">
              {[
                ["Open range", `${money(active.low)} – ${money(active.high)}`],
                ["52-week high", money(active.week52High)],
                ["52-week low", money(active.week52Low)],
                [
                  "Market cap",
                  active.marketCap !== null
                    ? `$${(active.marketCap / 1e9).toLocaleString("en-US", { maximumFractionDigits: 1 })}B`
                    : "—",
                ],
                ["Market", active.marketStatus || "—"],
                ["As of", asOfLabel(active.asOf)],
              ].map(([label, value]) => (
                <div key={label} className="border-b border-white/10 py-2.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-white/50">
                    {label}
                  </p>
                  <p className="mt-0.5 font-semibold tabular-nums">{value}</p>
                </div>
              ))}
            </div>
            {active.summary && (
              <p className="mt-4 leading-relaxed text-white/70">{active.summary}</p>
            )}
          </>
        ) : (
          <p className="py-12 text-center text-white/60">
            Add a ticker symbol to build your watchlist.
          </p>
        )}
      </div>
    </div>
  );
}

// ---------- Podcasts ----------

export function PodcastsApp({ os }: AppProps) {
  const [store, setStore] = useStored<{ subscribed: CatalogItem[] }>(
    os,
    "app.podcasts.v1",
    { subscribed: [] },
  );
  const [view, setView] = useState<"listen" | "library" | "search">("listen");
  const [featured, setFeatured] = useState<CatalogItem[]>([]);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<CatalogItem[]>([]);
  const [show, setShow] = useState<CatalogItem | null>(null);
  const [episodes, setEpisodes] = useState<CatalogItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [playing, setPlaying] = useState<CatalogItem | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const lastErrorToastRef = useRef(0);
  // A failed episode can surface through both the play() rejection and the
  // audio error event; tell the user once, not twice.
  const notifyEpisodeError = () => {
    const now = Date.now();
    if (now - lastErrorToastRef.current < 3000) return;
    lastErrorToastRef.current = now;
    os.notify("Podcasts", "That episode couldn't start playing just now.");
  };

  useEffect(() => {
    void catalog<CatalogItem>(catalogSearch("podcast", "podcast", 18)).then(setFeatured);
  }, []);

  const openShow = async (item: CatalogItem) => {
    setShow(item);
    setEpisodes([]);
    setLoading(true);
    const id = item.collectionId ?? item.trackId;
    const eps = id
      ? await catalog<CatalogItem>(
          `lookup?id=${id}&entity=podcastEpisode&limit=30&country=US`,
        )
      : [];
    setEpisodes(eps.filter((e) => e.kind === "podcast-episode" || e.previewUrl));
    setLoading(false);
  };

  const playEpisode = async (ep: CatalogItem) => {
    if (!ep.previewUrl) return;
    setPlaying(ep);
    setIsPlaying(false);
    const audio = audioRef.current;
    if (!audio) return;
    // Episode files are full-length audio; stream them directly instead of
    // downloading the whole episode through the media proxy first.
    if (audio.src !== ep.previewUrl) audio.src = ep.previewUrl;
    try {
      await audio.play();
      setIsPlaying(true);
    } catch {
      setIsPlaying(false);
      notifyEpisodeError();
    }
  };

  const isSubscribed = (item: CatalogItem) =>
    store.subscribed.some((s) => itemId(s) === itemId(item));

  const showGrid = (items: CatalogItem[]) => (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(128px,1fr))] gap-x-4 gap-y-6">
      {items.map((item) => (
        <button
          key={itemId(item)}
          type="button"
          onClick={() => void openShow(item)}
          className="text-left"
        >
          <Art
            src={bigArt(item)}
            alt={itemTitle(item)}
            className="aspect-square w-full rounded-[10px] shadow-md"
          />
          <span className="mt-2 line-clamp-2 block font-medium leading-tight">
            {itemTitle(item)}
          </span>
          <span className="block truncate text-[12px] text-[var(--win-dim)]">
            {item.artistName}
          </span>
        </button>
      ))}
    </div>
  );

  return (
    <div className="flex h-full text-[13px] text-[var(--win-text)]">
      <aside className="mac-sidebar flex w-[204px] shrink-0 flex-col border-r border-[var(--win-border)] px-2.5 py-3 max-sm:w-32 max-sm:px-1.5">
        <p className="px-2 pb-2 text-[17px] font-bold text-[#7d2ae8]">Podcasts</p>
        <SidebarRow active={view === "listen" && !show} onClick={() => { setView("listen"); setShow(null); }} icon={<Play size={16} strokeWidth={1.9} />} label="Listen Now" />
        <SidebarRow active={view === "library" && !show} onClick={() => { setView("library"); setShow(null); }} icon={<Bookmark size={16} strokeWidth={1.9} />} label="Library" badge={store.subscribed.length} />
        <SidebarRow active={view === "search" && !show} onClick={() => { setView("search"); setShow(null); }} icon={<Search size={16} strokeWidth={1.9} />} label="Search" />
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
          {show ? (
            <>
              <button type="button" className="mb-4 font-medium text-[#7d2ae8]" onClick={() => setShow(null)}>
                ‹ Back
              </button>
              <div className="flex gap-5">
                <Art src={bigArt(show)} alt={itemTitle(show)} className="h-40 w-40 shrink-0 rounded-[12px] shadow-lg max-sm:h-28 max-sm:w-28" />
                <div className="min-w-0">
                  <h2 className="text-[22px] font-bold leading-tight">{itemTitle(show)}</h2>
                  <p className="mt-1 font-medium text-[#7d2ae8]">{show.artistName}</p>
                  <p className="mt-2 line-clamp-4 leading-relaxed text-[var(--win-dim)]">
                    {cleanText(show.description) || show.primaryGenreName || ""}
                  </p>
                  <button
                    type="button"
                    aria-pressed={isSubscribed(show)}
                    className={`mt-3 rounded-full px-4 py-1.5 font-semibold text-white ${isSubscribed(show) ? "bg-[#8e8e93]" : "bg-[#7d2ae8] hover:brightness-110"}`}
                    onClick={() =>
                      setStore((s) => ({
                        subscribed: isSubscribed(show)
                          ? s.subscribed.filter((x) => itemId(x) !== itemId(show))
                          : [show, ...s.subscribed],
                      }))
                    }
                  >
                    {isSubscribed(show) ? "Following" : "Follow"}
                  </button>
                </div>
              </div>
              <h3 className="mb-2 mt-7 text-[17px] font-bold">Episodes</h3>
              {loading ? (
                <p className="flex items-center gap-2 py-6 text-[var(--win-dim)]">
                  <LoaderCircle size={16} className="animate-spin" /> Loading episodes…
                </p>
              ) : episodes.length === 0 ? (
                <p className="py-6 text-[var(--win-dim)]">
                  No playable episodes listed for this show.
                </p>
              ) : (
                episodes.map((ep) => (
                  <div key={itemId(ep)} className="flex items-center gap-3 border-b border-[var(--win-border)] py-3">
                    <button
                      type="button"
                      aria-label={`Play ${itemTitle(ep)}`}
                      onClick={() => void playEpisode(ep)}
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#7d2ae8] text-white transition hover:brightness-110"
                    >
                      <Play size={16} fill="currentColor" />
                    </button>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{itemTitle(ep)}</p>
                      <p className="line-clamp-2 text-[12px] leading-snug text-[var(--win-dim)]">
                        {cleanText(ep.description)}
                      </p>
                      <p className="mt-0.5 text-[11.5px] text-[var(--win-dim)]">
                        {ep.releaseDate
                          ? new Date(ep.releaseDate).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
                          : ""}
                        {ep.trackTimeMillis
                          ? ` · ${Math.round(ep.trackTimeMillis / 60000)} min`
                          : ""}
                      </p>
                    </div>
                  </div>
                ))
              )}
            </>
          ) : view === "search" ? (
            <>
              <h2 className="mb-4 text-[24px] font-bold tracking-tight">Search</h2>
              <form
                className="mb-6 max-w-md"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!query.trim()) return;
                  setLoading(true);
                  setResults(await catalog<CatalogItem>(catalogSearch(query, "podcast")));
                  setLoading(false);
                }}
              >
                <SearchBox label="Search podcasts" value={query} onChange={setQuery} placeholder="Shows, hosts, topics" />
              </form>
              {loading ? (
                <p className="flex items-center gap-2 text-[var(--win-dim)]">
                  <LoaderCircle size={16} className="animate-spin" /> Searching…
                </p>
              ) : (
                showGrid(results)
              )}
            </>
          ) : view === "library" ? (
            <>
              <h2 className="mb-5 text-[24px] font-bold tracking-tight">Library</h2>
              {store.subscribed.length === 0 ? (
                <EmptyState
                  icon={<Bookmark size={48} strokeWidth={1.2} />}
                  title="No shows followed yet"
                  body="Follow a show and it will live here."
                />
              ) : (
                showGrid(store.subscribed)
              )}
            </>
          ) : (
            <>
              <h2 className="mb-1 text-[24px] font-bold tracking-tight">Listen Now</h2>
              <p className="mb-5 text-[var(--win-dim)]">Popular shows from Apple Podcasts.</p>
              {featured.length === 0 ? (
                <p className="flex items-center gap-2 text-[var(--win-dim)]">
                  <LoaderCircle size={16} className="animate-spin" /> Loading shows…
                </p>
              ) : (
                showGrid(featured)
              )}
            </>
          )}
        </div>
        {playing && (
          <div className="mac-toolbar flex items-center gap-3 px-4 py-2.5">
            <Art src={bigArt(playing)} alt="" className="h-11 w-11 rounded-[7px]" />
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">{itemTitle(playing)}</p>
              <p className="truncate text-[12px] text-[var(--win-dim)]">
                {playing.collectionName ?? playing.artistName}
              </p>
            </div>
            <button
              type="button"
              aria-label={isPlaying ? "Pause episode" : "Play episode"}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-[#7d2ae8] text-white hover:brightness-110"
              onClick={() => {
                const audio = audioRef.current;
                if (!audio) return;
                if (audio.paused) {
                  void audio.play().catch(() => {
                    setIsPlaying(false);
                    notifyEpisodeError();
                  });
                } else audio.pause();
              }}
            >
              {isPlaying ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" />}
            </button>
          </div>
        )}
        <audio
          ref={audioRef}
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          onEnded={() => setIsPlaying(false)}
          onError={() => {
            if (playing) {
              setIsPlaying(false);
              notifyEpisodeError();
            }
          }}
        />
      </div>
    </div>
  );
}

// ---------- TV ----------

export function TvApp({ os }: AppProps) {
  const [store, setStore] = useStored<{ watchlist: CatalogItem[] }>(os, "app.tv.v1", {
    watchlist: [],
  });
  const [view, setView] = useState<"watch" | "library" | "search">("watch");
  const [featured, setFeatured] = useState<CatalogItem[]>([]);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<CatalogItem[]>([]);
  const [detail, setDetail] = useState<CatalogItem | null>(null);
  const [trailerSrc, setTrailerSrc] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [featuredLoading, setFeaturedLoading] = useState(true);
  const [searched, setSearched] = useState(false);

  useEffect(() => {
    let live = true;
    void catalog<CatalogItem>(catalogSearch("the", "tvEpisode", 30))
      .then((items) => {
        if (!live) return;
        const seen = new Set<string>();
        setFeatured(
          items.filter((item) => {
            const key = item.collectionName ?? itemTitle(item);
            if (seen.has(key) || !item.previewUrl) return false;
            seen.add(key);
            return true;
          }).slice(0, 18),
        );
      })
      .finally(() => live && setFeaturedLoading(false));
    return () => {
      live = false;
    };
  }, []);

  const inWatchlist = (item: CatalogItem) =>
    store.watchlist.some((x) => itemId(x) === itemId(item));

  const posterGrid = (items: CatalogItem[]) => (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(124px,1fr))] gap-x-4 gap-y-6">
      {items.map((item) => (
        <button
          key={itemId(item)}
          type="button"
          onClick={() => {
            setDetail(item);
            setTrailerSrc(null);
          }}
          className="text-left"
        >
          <Art
            src={bigArt(item)}
            alt={itemTitle(item)}
            className="aspect-[2/3] w-full rounded-[9px] shadow-md"
          />
          <span className="mt-2 line-clamp-2 block font-medium leading-tight">
            {itemTitle(item)}
          </span>
          <span className="block text-[12px] text-white/55">
            {item.primaryGenreName}
            {item.releaseDate ? ` · ${new Date(item.releaseDate).getFullYear()}` : ""}
          </span>
        </button>
      ))}
    </div>
  );

  const playTrailer = (item: CatalogItem) => {
    if (!item.previewUrl) return;
    setTrailerSrc(item.previewUrl);
  };

  return (
    <div className="flex h-full bg-[#141416] text-[13px] text-white">
      <aside className="flex w-[204px] shrink-0 flex-col border-r border-white/10 px-2.5 py-3 max-sm:w-32 max-sm:px-1.5">
        <p className="px-2 pb-2 text-[17px] font-bold">Apple TV</p>
        <SidebarRow active={view === "watch" && !detail} onClick={() => { setView("watch"); setDetail(null); }} icon={<Play size={16} strokeWidth={1.9} />} label="Watch Now" />
        <SidebarRow active={view === "library" && !detail} onClick={() => { setView("library"); setDetail(null); }} icon={<Bookmark size={16} strokeWidth={1.9} />} label="Library" badge={store.watchlist.length} />
        <SidebarRow active={view === "search" && !detail} onClick={() => { setView("search"); setDetail(null); }} icon={<Search size={16} strokeWidth={1.9} />} label="Search" />
      </aside>
      <div className="min-w-0 flex-1 overflow-y-auto px-6 py-5">
        {detail ? (
          <>
            <button type="button" className="mb-4 font-medium text-[#64d2ff]" onClick={() => setDetail(null)}>
              ‹ Back
            </button>
            {trailerSrc ? (
              <video
                src={trailerSrc}
                controls
                autoPlay
                className="mb-5 aspect-video w-full rounded-[12px] bg-black"
                aria-label={`${itemTitle(detail)} preview`}
                onError={() => {
                  setTrailerSrc(null);
                  os.notify("TV", "That preview couldn't load just now.");
                }}
              />
            ) : null}
            <div className="flex gap-5">
              <Art src={bigArt(detail)} alt={itemTitle(detail)} className="aspect-[2/3] w-40 shrink-0 rounded-[10px] shadow-lg max-sm:w-28" />
              <div className="min-w-0">
                <h2 className="text-[24px] font-bold leading-tight">{itemTitle(detail)}</h2>
                {detail.collectionName && detail.collectionName !== itemTitle(detail) && (
                  <p className="mt-0.5 font-medium text-[#64d2ff]">{detail.collectionName}</p>
                )}
                <p className="mt-1 text-white/60">
                  {detail.primaryGenreName}
                  {detail.releaseDate
                    ? ` · ${new Date(detail.releaseDate).getFullYear()}`
                    : ""}
                  {detail.trackTimeMillis
                    ? ` · ${Math.round(detail.trackTimeMillis / 60000)} min`
                    : ""}
                  {priceLabel(detail) ? ` · ${priceLabel(detail)}` : ""}
                </p>
                <p className="mt-3 line-clamp-6 leading-relaxed text-white/75">
                  {cleanText(detail.longDescription ?? detail.description ?? detail.shortDescription)}
                </p>
                <div className="mt-4 flex flex-wrap gap-2">
                  {detail.previewUrl && !trailerSrc && (
                    <button
                      type="button"
                      className="flex items-center gap-1.5 rounded-full bg-white px-4 py-1.5 font-semibold text-black hover:bg-white/85"
                      onClick={() => playTrailer(detail)}
                    >
                      <Play size={14} fill="currentColor" /> Play Preview
                    </button>
                  )}
                  <button
                    type="button"
                    aria-pressed={inWatchlist(detail)}
                    className="rounded-full bg-white/16 px-4 py-1.5 font-semibold hover:bg-white/26"
                    onClick={() =>
                      setStore((s) => ({
                        watchlist: inWatchlist(detail)
                          ? s.watchlist.filter((x) => itemId(x) !== itemId(detail))
                          : [detail, ...s.watchlist],
                      }))
                    }
                  >
                    {inWatchlist(detail) ? "In Up Next" : "Add to Up Next"}
                  </button>
                  {detail.trackViewUrl && (
                    <a
                      href={detail.trackViewUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center gap-1 rounded-full bg-white/16 px-4 py-1.5 font-semibold hover:bg-white/26"
                    >
                      View in Store <ExternalLink size={12} />
                    </a>
                  )}
                </div>
              </div>
            </div>
          </>
        ) : view === "search" ? (
          <>
            <h2 className="mb-4 text-[24px] font-bold tracking-tight">Search</h2>
            <form
              className="mb-6 max-w-md"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!query.trim()) return;
                setLoading(true);
                try {
                  const [episodes, seasons] = await Promise.all([
                    catalog<CatalogItem>(catalogSearch(query, "tvEpisode", 16)),
                    catalog<CatalogItem>(catalogSearch(query, "tvSeason", 10)),
                  ]);
                  const seen = new Set<string>();
                  setResults(
                    [...episodes, ...seasons].filter((item) => {
                      const key = itemId(item);
                      if (seen.has(key)) return false;
                      seen.add(key);
                      return true;
                    }),
                  );
                } finally {
                  setSearched(true);
                  setLoading(false);
                }
              }}
            >
              <label className="relative block">
                <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-white/50" />
                <input
                  aria-label="Search shows and episodes"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Shows and episodes"
                  className="h-[34px] w-full rounded-[9px] bg-white/14 pl-9 pr-3 outline-none placeholder:text-white/45"
                />
              </label>
            </form>
            {loading ? (
              <p className="flex items-center gap-2 text-white/60">
                <LoaderCircle size={16} className="animate-spin" /> Searching…
              </p>
            ) : searched && results.length === 0 ? (
              <p className="py-10 text-center text-white/60">
                No shows or episodes matched “{query}”.
              </p>
            ) : (
              posterGrid(results)
            )}
          </>
        ) : view === "library" ? (
          <>
            <h2 className="mb-5 text-[24px] font-bold tracking-tight">Library</h2>
            {store.watchlist.length === 0 ? (
              <p className="py-10 text-center text-white/60">
                Nothing in Up Next yet. Add a show or episode and it will wait here.
              </p>
            ) : (
              posterGrid(store.watchlist)
            )}
          </>
        ) : (
          <>
            <h2 className="mb-1 text-[24px] font-bold tracking-tight">Watch Now</h2>
            <p className="mb-5 text-white/60">Shows and episodes from the Apple TV store, with previews.</p>
            {featuredLoading ? (
              <p className="flex items-center gap-2 text-white/60">
                <LoaderCircle size={16} className="animate-spin" /> Loading…
              </p>
            ) : featured.length === 0 ? (
              <p className="py-10 text-center text-white/60">
                Shows couldn't load just now. Try Search, or reopen TV in a moment.
              </p>
            ) : (
              posterGrid(featured)
            )}
          </>
        )}
      </div>
    </div>
  );
}

// ---------- Books ----------

export function BooksApp({ os }: AppProps) {
  const [store, setStore] = useStored<{ reading: CatalogItem[]; bookmarks: Record<string, number> }>(
    os,
    "app.books.v1",
    { reading: [], bookmarks: {} },
  );
  const [view, setView] = useState<"store" | "library" | "mine">("store");
  const [featured, setFeatured] = useState<CatalogItem[]>([]);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<CatalogItem[]>([]);
  const [detail, setDetail] = useState<CatalogItem | null>(null);
  const [readingPath, setReadingPath] = useState<string | null>(null);
  const [fontSize, setFontSize] = useState(17);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    void catalog<CatalogItem>(catalogSearch("bestseller", "ebook", 18)).then(setFeatured);
  }, []);

  const myBooks = os.files.filter(
    (f) =>
      f.kind === "file" &&
      f.content.length > 0 &&
      f.path.startsWith(os.home + "/") &&
      !f.path.split("/").some((part) => part.startsWith(".")),
  );
  const readingFile = myBooks.find((f) => f.path === readingPath) ?? null;
  const inReading = (item: CatalogItem) =>
    store.reading.some((x) => itemId(x) === itemId(item));

  const bookGrid = (items: CatalogItem[]) => (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(118px,1fr))] gap-x-4 gap-y-6">
      {items.map((item) => (
        <button
          key={itemId(item)}
          type="button"
          onClick={() => setDetail(item)}
          className="text-left"
        >
          <Art
            src={bigArt(item)}
            alt={itemTitle(item)}
            className="aspect-[2/3] w-full rounded-[5px] shadow-[0_6px_16px_rgba(0,0,0,0.3)]"
          />
          <span className="mt-2 line-clamp-2 block font-medium leading-tight">
            {itemTitle(item)}
          </span>
          <span className="block truncate text-[12px] text-[var(--win-dim)]">
            {item.artistName}
          </span>
        </button>
      ))}
    </div>
  );

  return (
    <div className="flex h-full text-[13px] text-[var(--win-text)]">
      <aside className="mac-sidebar flex w-[204px] shrink-0 flex-col border-r border-[var(--win-border)] px-2.5 py-3 max-sm:w-32 max-sm:px-1.5">
        <p className="px-2 pb-2 text-[17px] font-bold text-[#f56300]">Books</p>
        <SidebarRow active={view === "store" && !detail && !readingFile} onClick={() => { setView("store"); setDetail(null); setReadingPath(null); }} icon={<Search size={16} strokeWidth={1.9} />} label="Book Store" />
        <SidebarRow active={view === "library" && !detail && !readingFile} onClick={() => { setView("library"); setDetail(null); setReadingPath(null); }} icon={<Bookmark size={16} strokeWidth={1.9} />} label="Want to Read" badge={store.reading.length} />
        <SidebarRow active={view === "mine" && !detail} onClick={() => { setView("mine"); setDetail(null); }} icon={<Star size={16} strokeWidth={1.9} />} label="On This Mac" badge={myBooks.length} />
      </aside>
      <div className="min-w-0 flex-1 overflow-y-auto px-6 py-5">
        {readingFile ? (
          <div className="mx-auto max-w-[640px]">
            <div className="mb-4 flex items-center gap-2">
              <button type="button" className="font-medium text-[#f56300]" onClick={() => setReadingPath(null)}>
                ‹ Library
              </button>
              <span className="flex-1" />
              <button type="button" aria-label="Smaller text" className="mac-btn px-2.5 py-[3px] text-[12px] font-medium" onClick={() => setFontSize((s) => Math.max(13, s - 1))}>
                A−
              </button>
              <button type="button" aria-label="Bigger text" className="mac-btn px-2.5 py-[3px] text-[12px] font-medium" onClick={() => setFontSize((s) => Math.min(24, s + 1))}>
                A+
              </button>
            </div>
            <h2 className="mb-5 text-center text-[21px] font-bold">
              {readingFile.name.replace(/\.[^.]+$/, "")}
            </h2>
            <div
              className="whitespace-pre-wrap rounded-[4px] bg-[#fdfaf2] px-8 py-8 font-[Georgia,serif] leading-[1.75] text-[#2c2c2e] shadow-md dark:bg-[#2a2620] dark:text-[#e8e2d4]"
              style={{ fontSize }}
            >
              {readingFile.content}
            </div>
          </div>
        ) : detail ? (
          <>
            <button type="button" className="mb-4 font-medium text-[#f56300]" onClick={() => setDetail(null)}>
              ‹ Back
            </button>
            <div className="flex gap-5">
              <Art src={bigArt(detail)} alt={itemTitle(detail)} className="aspect-[2/3] w-40 shrink-0 rounded-[6px] shadow-lg max-sm:w-28" />
              <div className="min-w-0">
                <h2 className="text-[23px] font-bold leading-tight">{itemTitle(detail)}</h2>
                <p className="mt-1 font-medium text-[#f56300]">{detail.artistName}</p>
                <p className="mt-1 text-[var(--win-dim)]">
                  {detail.primaryGenreName}
                  {detail.formattedPrice ? ` · ${detail.formattedPrice}` : ""}
                  {detail.averageUserRating
                    ? ` · ★ ${detail.averageUserRating.toFixed(1)}`
                    : ""}
                </p>
                <p className="mt-3 line-clamp-[8] leading-relaxed text-[var(--win-dim)]">
                  {cleanText(detail.description)}
                </p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <button
                    type="button"
                    aria-pressed={inReading(detail)}
                    className="rounded-full bg-[#f56300] px-4 py-1.5 font-semibold text-white hover:brightness-110"
                    onClick={() =>
                      setStore((s) => ({
                        ...s,
                        reading: inReading(detail)
                          ? s.reading.filter((x) => itemId(x) !== itemId(detail))
                          : [detail, ...s.reading],
                      }))
                    }
                  >
                    {inReading(detail) ? "In Want to Read" : "Want to Read"}
                  </button>
                  {detail.trackViewUrl && (
                    <a
                      href={detail.trackViewUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="mac-btn flex items-center gap-1 px-4 py-1.5 font-semibold"
                    >
                      Get Sample <ExternalLink size={12} />
                    </a>
                  )}
                </div>
              </div>
            </div>
          </>
        ) : view === "mine" ? (
          <>
            <h2 className="mb-1 text-[24px] font-bold tracking-tight">On This Mac</h2>
            <p className="mb-5 text-[var(--win-dim)]">
              Text files from your home folder, ready to read.
            </p>
            {myBooks.length === 0 ? (
              <EmptyState
                icon={<Bookmark size={48} strokeWidth={1.2} />}
                title="No books on this Mac"
                body="Write something in TextEdit or Notes and it will appear here."
              />
            ) : (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(128px,1fr))] gap-x-4 gap-y-6">
                {myBooks.map((f) => (
                  <button key={f.path} type="button" onClick={() => setReadingPath(f.path)} className="text-left">
                    <span className="flex aspect-[2/3] w-full flex-col justify-between rounded-[5px] bg-gradient-to-br from-[#5a7d6a] to-[#2e4a3e] p-3 text-white shadow-md">
                      <span className="line-clamp-4 font-[Georgia,serif] text-[15px] font-semibold leading-snug">
                        {f.name.replace(/\.[^.]+$/, "")}
                      </span>
                      <span className="text-[11px] text-white/70">{os.userName}</span>
                    </span>
                    <span className="mt-2 block truncate font-medium">{f.name}</span>
                  </button>
                ))}
              </div>
            )}
          </>
        ) : view === "library" ? (
          <>
            <h2 className="mb-5 text-[24px] font-bold tracking-tight">Want to Read</h2>
            {store.reading.length === 0 ? (
              <EmptyState
                icon={<Bookmark size={48} strokeWidth={1.2} />}
                title="Nothing saved yet"
                body="Find a book in the store and tap Want to Read."
              />
            ) : (
              bookGrid(store.reading)
            )}
          </>
        ) : (
          <>
            <h2 className="mb-4 text-[24px] font-bold tracking-tight">Book Store</h2>
            <form
              className="mb-6 max-w-md"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!query.trim()) return;
                setLoading(true);
                setResults(await catalog<CatalogItem>(catalogSearch(query, "ebook")));
                setLoading(false);
              }}
            >
              <SearchBox label="Search books" value={query} onChange={setQuery} placeholder="Titles, authors, topics" />
            </form>
            {loading ? (
              <p className="flex items-center gap-2 text-[var(--win-dim)]">
                <LoaderCircle size={16} className="animate-spin" /> Searching…
              </p>
            ) : results.length > 0 ? (
              bookGrid(results)
            ) : featured.length === 0 ? (
              <p className="flex items-center gap-2 text-[var(--win-dim)]">
                <LoaderCircle size={16} className="animate-spin" /> Loading books…
              </p>
            ) : (
              bookGrid(featured)
            )}
          </>
        )}
      </div>
    </div>
  );
}

// ---------- App Store ----------

export function AppStoreApp({ os }: AppProps) {
  const [mirroredMenu, setMirroredMenu] = useState<{ app: MirroredApp; x: number; y: number } | null>(null);
  const [view, setView] = useState<"discover" | "search" | "installed">("discover");
  const [featured, setFeatured] = useState<CatalogItem[]>([]);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<CatalogItem[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    void catalog<CatalogItem>(catalogSearch("productivity", "software", 18)).then(setFeatured);
  }, []);

  const installed = INSTALLED_APPS;

  const appRow = (item: CatalogItem) => (
    <div key={itemId(item)} className="flex items-center gap-3.5 border-b border-[var(--win-border)] py-3">
      <Art src={bigArt(item)} alt={itemTitle(item)} className="h-[58px] w-[58px] shrink-0 rounded-[13px] shadow" />
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold">{itemTitle(item)}</p>
        <p className="truncate text-[12px] text-[var(--win-dim)]">
          {item.primaryGenreName} · {item.artistName}
        </p>
        {item.averageUserRating ? (
          <p className="text-[12px] text-[var(--win-dim)]">
            ★ {item.averageUserRating.toFixed(1)}
            {item.userRatingCount
              ? ` (${item.userRatingCount.toLocaleString()})`
              : ""}
          </p>
        ) : null}
      </div>
      {item.trackViewUrl ? (
        <a
          aria-label={`Get ${itemTitle(item)} on the App Store`}
          href={item.trackViewUrl}
          target="_blank"
          rel="noreferrer"
          className="shrink-0 rounded-full bg-black/8 px-4 py-1 font-bold text-[#147ce5] hover:bg-black/14 dark:bg-white/12 dark:hover:bg-white/20"
        >
          {item.formattedPrice && item.formattedPrice !== "Free"
            ? item.formattedPrice
            : "GET"}
        </a>
      ) : null}
    </div>
  );

  return (
    <div className="flex h-full text-[13px] text-[var(--win-text)]">
      <aside className="mac-sidebar flex w-[204px] shrink-0 flex-col border-r border-[var(--win-border)] px-2.5 py-3 max-sm:w-32 max-sm:px-1.5">
        <p className="px-2 pb-2 text-[17px] font-bold">App Store</p>
        <SidebarRow active={view === "discover"} onClick={() => setView("discover")} icon={<Star size={16} strokeWidth={1.9} />} label="Discover" />
        <SidebarRow active={view === "installed"} onClick={() => setView("installed")} icon={<Bookmark size={16} strokeWidth={1.9} />} label="On This Mac" badge={installed.length + os.mirroredApps.length} />
        <SidebarRow active={view === "search"} onClick={() => setView("search")} icon={<Search size={16} strokeWidth={1.9} />} label="Search" />
      </aside>
      <div className="min-w-0 flex-1 overflow-y-auto px-6 py-5">
        {view === "installed" ? (
          <>
            <h2 className="mb-1 text-[24px] font-bold tracking-tight">On This Mac</h2>
            <p className="mb-4 text-[var(--win-dim)]">
              Every app installed in Mac-and-chOS. Open one right from here.
            </p>
            <div className="grid gap-x-8 md:grid-cols-2">
              {installed.map((a) => (
                <div key={a.id} className="flex items-center gap-3.5 border-b border-[var(--win-border)] py-3">
                  <AppIcon app={a.id} size={52} />
                  <p className="min-w-0 flex-1 truncate font-semibold">{a.name}</p>
                  <button
                    type="button"
                    aria-label={`Open ${a.name}`}
                    onClick={() => os.openApp(a.id)}
                    className="shrink-0 rounded-full bg-black/8 px-4 py-1 font-bold text-[#147ce5] hover:bg-black/14 dark:bg-white/12 dark:hover:bg-white/20"
                  >
                    OPEN
                  </button>
                </div>
              ))}
              {os.mirroredApps.map((a) => (
                <div
                  key={a.id}
                  className="flex items-center gap-3.5 border-b border-[var(--win-border)] py-3"
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setMirroredMenu({ app: a, x: e.clientX, y: e.clientY });
                  }}
                >
                  <MirroredIcon app={a} size={52} />
                  <p className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{a.name}</span>
                    <span className="block text-[12px] text-[var(--win-dim)]">
                      {os.launchingMirroredIds.has(a.id)
                        ? "Opening…"
                        : os.runningMirroredIds.has(a.id)
                          ? "Running"
                          : `From ${mirroredHostLabel(os.hostPlatform)}`}
                    </span>
                  </p>
                  <button
                    type="button"
                    aria-label={`Open ${a.name}`}
                    onClick={() => os.openMirroredApp(a)}
                    className="shrink-0 rounded-full bg-black/8 px-4 py-1 font-bold text-[#147ce5] hover:bg-black/14 dark:bg-white/12 dark:hover:bg-white/20"
                  >
                    {os.launchingMirroredIds.has(a.id) ? "OPENING…" : "OPEN"}
                  </button>
                </div>
              ))}
            </div>
          </>
        ) : view === "search" ? (
          <>
            <h2 className="mb-4 text-[24px] font-bold tracking-tight">Search</h2>
            <form
              className="mb-4 max-w-md"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!query.trim()) return;
                setLoading(true);
                setResults(await catalog<CatalogItem>(catalogSearch(query, "software")));
                setLoading(false);
              }}
            >
              <SearchBox label="Search the App Store" value={query} onChange={setQuery} placeholder="Apps, games, developers" />
            </form>
            {loading ? (
              <p className="flex items-center gap-2 text-[var(--win-dim)]">
                <LoaderCircle size={16} className="animate-spin" /> Searching…
              </p>
            ) : (
              <div className="grid gap-x-8 md:grid-cols-2">{results.map(appRow)}</div>
            )}
          </>
        ) : (
          <>
            <h2 className="mb-1 text-[24px] font-bold tracking-tight">Discover</h2>
            <p className="mb-4 text-[var(--win-dim)]">
              Real apps from Apple's store. GET opens the store page; apps in
              “On This Mac” open right here.
            </p>
            {featured.length === 0 ? (
              <p className="flex items-center gap-2 text-[var(--win-dim)]">
                <LoaderCircle size={16} className="animate-spin" /> Loading apps…
              </p>
            ) : (
              <div className="grid gap-x-8 md:grid-cols-2">{featured.map(appRow)}</div>
            )}
          </>
        )}
      </div>
      {mirroredMenu && (
        <MirroredContextMenu
          app={mirroredMenu.app}
          x={mirroredMenu.x}
          y={mirroredMenu.y}
          canLaunch={os.canLaunchLocalApps}
          hostPlatform={os.hostPlatform}
          onOpen={() => os.openMirroredApp(mirroredMenu.app)}
          onReveal={() => void os.revealMirroredApp(mirroredMenu.app)}
          onRemove={() => {
            os.removeMirroredApp(mirroredMenu.app.id);
            os.notify("Applications", `Removed ${mirroredMenu.app.name} from Launchpad.`);
          }}
          onClose={() => setMirroredMenu(null)}
        />
      )}
    </div>
  );
}

export type { AppId };
