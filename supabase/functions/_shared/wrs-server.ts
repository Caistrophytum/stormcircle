// Compatibility entry point for existing notification code. All parsing and
// scoring now lives in the same modules used by the website and Discord bot.
export { wrsFromSounding } from "./wrs.ts";
export { fetchSounding } from "./weather.ts";
