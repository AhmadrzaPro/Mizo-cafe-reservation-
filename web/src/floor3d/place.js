// Where a café is: its coordinates and address, written out and as links to map apps. Kept apart
// from the 3D engine, so the booking page can show it without loading three.js.

/**
 * Where the café is: its coordinates, its town and province, and its address. With `approx`, the
 * coordinates are only the town's: they place the pin on the map of Iran, but are not shown, and
 * map apps are asked for the address instead.
 * @typedef {{ lat: number, lng: number, place: string, address?: string, name?: string, approx?: boolean }} CafeLocation
 */

/**
 * A test location, on Daneshjoo Boulevard in Gonbad-e Kavus, Golestan, until owners can set their
 * own: every café shows it. The coordinates are the town's.
 * @type {CafeLocation}
 */
export const TEST_LOCATION = {
  lat: 37.25,
  lng: 55.1672,
  place: "استان گلستان، گنبد کاووس",
  address: "گنبد کاووس، بلوار دانشجو",
  approx: true,
};

const fa = (/** @type {number} */ n) =>
  n.toLocaleString("fa-IR", { minimumFractionDigits: 2, maximumFractionDigits: 4 });
/** The coordinates in words: "عرض ۳۷٫۲۵ شمالی · طول ۵۵٫۱۶۷۲ شرقی". @param {CafeLocation} loc */
export const coordsText = (loc) =>
  `عرض ${fa(Math.abs(loc.lat))} ${loc.lat >= 0 ? "شمالی" : "جنوبی"} · طول ${fa(Math.abs(loc.lng))} ${loc.lng >= 0 ? "شرقی" : "غربی"}`;
/** The line under the town: the address, or else the coordinates. @param {CafeLocation} loc */
export const detailText = (loc) =>
  loc.approx ? loc.address || "" : [loc.address, coordsText(loc)].filter(Boolean).join(" · ");
/**
 * Links that open the café in a map app: at its coordinates, or a search for its address when
 * they are only the town's. @param {CafeLocation} loc
 */
export function mapLinks(loc) {
  if (loc.approx && loc.address) {
    const q = encodeURIComponent(loc.address);
    return {
      google: `https://www.google.com/maps/search/?api=1&query=${q}`,
      osm: `https://www.openstreetmap.org/search?query=${q}`,
    };
  }
  return {
    google: `https://www.google.com/maps/search/?api=1&query=${loc.lat},${loc.lng}`,
    osm: `https://www.openstreetmap.org/?mlat=${loc.lat}&mlon=${loc.lng}#map=15/${loc.lat}/${loc.lng}`,
  };
}
