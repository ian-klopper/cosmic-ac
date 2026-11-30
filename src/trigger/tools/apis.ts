/**
 * The registry behind `callApi`: the only APIs the agent can reach this way.
 *
 * The model picks an entry by name and supplies string params. It never sees
 * or chooses a host, a path or a key. Each entry says how to build its request
 * (`build`), how to cut the answer down to a few useful fields (`shape`) and
 * how long a result may be reused (`ttlMs`). Keys, when an API needs one, are
 * read from `process.env` inside `build` and never appear in a result.
 *
 * To add an API: add an entry here. Nothing else changes.
 */
import { ToolError } from "./safety.ts";

/** Fetch JSON for an extra request `build` needs (e.g. geocoding). Same host rules apply. */
export type GetJson = (url: URL) => Promise<unknown>;

export type ApiEntry = {
  /** One line the model reads to know when to use it. */
  description: string;
  /** Param names and what they mean, shown to the model. */
  params: Record<string, string>;
  /** Params that must be present. */
  required: string[];
  /** Only these hosts may be contacted for this API, whatever `build` returns. */
  hosts: string[];
  ttlMs: number;
  /** The request to make, plus anything `shape` needs from the lookups `build` did. */
  build(
    params: Record<string, string>,
    getJson: GetJson,
  ): Promise<{ url: URL; context?: unknown }>;
  /** Keep 5-20 fields: what the model needs, not the raw response. */
  shape(
    json: unknown,
    params: Record<string, string>,
    context?: unknown,
  ): unknown;
};

// WMO weather interpretation codes, as returned by Open-Meteo.
const WEATHER_CODES: Record<number, string> = {
  0: "clear sky",
  1: "mainly clear",
  2: "partly cloudy",
  3: "overcast",
  45: "fog",
  48: "rime fog",
  51: "light drizzle",
  53: "drizzle",
  55: "heavy drizzle",
  56: "freezing drizzle",
  57: "heavy freezing drizzle",
  61: "light rain",
  63: "rain",
  65: "heavy rain",
  66: "freezing rain",
  67: "heavy freezing rain",
  71: "light snow",
  73: "snow",
  75: "heavy snow",
  77: "snow grains",
  80: "light rain showers",
  81: "rain showers",
  82: "violent rain showers",
  85: "light snow showers",
  86: "heavy snow showers",
  95: "thunderstorm",
  96: "thunderstorm with hail",
  99: "thunderstorm with heavy hail",
};
const describeCode = (code: unknown) =>
  typeof code === "number" ? (WEATHER_CODES[code] ?? `code ${code}`) : null;

type Geocoding = {
  results?: {
    name: string;
    country?: string;
    admin1?: string;
    latitude: number;
    longitude: number;
  }[];
};

type Forecast = {
  timezone?: string;
  current_units?: Record<string, string>;
  current?: Record<string, number>;
  daily?: Record<string, (number | string)[]>;
};

/** Open-Meteo (https://open-meteo.com): free, no key. */
const weather: ApiEntry = {
  description:
    "Current weather and a 3-day forecast for a named place (Open-Meteo).",
  params: {
    location: 'Place name, e.g. "Lisbon" or "Portland, Oregon"',
    units: '"metric" (°C, km/h; default) or "imperial" (°F, mph)',
  },
  required: ["location"],
  hosts: ["geocoding-api.open-meteo.com", "api.open-meteo.com"],
  ttlMs: 10 * 60_000,

  async build(params, getJson) {
    // Open-Meteo's geocoder matches a bare name; "Lisbon, Portugal" finds nothing.
    const name = params.location.split(",")[0].trim();
    const geo = new URL("https://geocoding-api.open-meteo.com/v1/search");
    geo.searchParams.set("name", name);
    geo.searchParams.set("count", "1");
    geo.searchParams.set("language", "en");
    geo.searchParams.set("format", "json");
    const place = ((await getJson(geo)) as Geocoding).results?.[0];
    if (!place) {
      throw new ToolError(
        "not_found",
        `No place found for "${params.location}". Try a nearby city name.`,
      );
    }

    const imperial = params.units === "imperial";
    const url = new URL("https://api.open-meteo.com/v1/forecast");
    url.searchParams.set("latitude", String(place.latitude));
    url.searchParams.set("longitude", String(place.longitude));
    url.searchParams.set(
      "current",
      "temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,wind_speed_10m,is_day",
    );
    url.searchParams.set(
      "daily",
      "weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max",
    );
    url.searchParams.set("forecast_days", "3");
    url.searchParams.set("timezone", "auto");
    if (imperial) {
      url.searchParams.set("temperature_unit", "fahrenheit");
      url.searchParams.set("wind_speed_unit", "mph");
      url.searchParams.set("precipitation_unit", "inch");
    }
    return {
      url,
      context: [place.name, place.admin1, place.country]
        .filter(Boolean)
        .join(", "),
    };
  },

  shape(json, params, context) {
    const f = json as Forecast;
    const c = f.current ?? {};
    const u = f.current_units ?? {};
    const d = f.daily ?? {};
    const days = (d.time as string[] | undefined) ?? [];
    return {
      place: context,
      units: params.units === "imperial" ? "imperial" : "metric",
      timezone: f.timezone,
      current: {
        conditions: describeCode(c.weather_code),
        temperature: `${c.temperature_2m}${u.temperature_2m ?? ""}`,
        feelsLike: `${c.apparent_temperature}${u.apparent_temperature ?? ""}`,
        humidity: `${c.relative_humidity_2m}${u.relative_humidity_2m ?? ""}`,
        wind: `${c.wind_speed_10m}${u.wind_speed_10m ?? ""}`,
        precipitation: `${c.precipitation}${u.precipitation ?? ""}`,
        isDay: c.is_day === 1,
      },
      daily: days.map((date, i) => ({
        date,
        conditions: describeCode(d.weather_code?.[i]),
        high: d.temperature_2m_max?.[i],
        low: d.temperature_2m_min?.[i],
        precipitationSum: d.precipitation_sum?.[i],
        precipitationChance: d.precipitation_probability_max?.[i],
      })),
    };
  },
};

export const APIS = { weather } satisfies Record<string, ApiEntry>;
export type ApiName = keyof typeof APIS;
export const API_NAMES = Object.keys(APIS) as [ApiName, ...ApiName[]];
