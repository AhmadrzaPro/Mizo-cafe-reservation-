// Where a café is: its coordinates and address, written out and as links to map apps. Kept apart
// from the 3D engine, so the booking page can show it without loading three.js.

/**
 * Where the café is: its coordinates, its town and province, and its address.
 * @typedef {{ lat: number, lng: number, place: string, address?: string, name?: string }} CafeLocation
 */

/**
 * A test location, in the middle of Gonbad-e Kavus in Golestan, until owners can set their own:
 * every café shows it.
 * @type {CafeLocation}
 */
export const TEST_LOCATION = {
  lat: 37.25,
  lng: 55.1672,
  place: "استان گلستان، گنبد کاووس",
  address: "مرکز شهر، نزدیک برج گنبد قابوس",
};

const fa = (/** @type {number} */ n) =>
  n.toLocaleString("fa-IR", { minimumFractionDigits: 2, maximumFractionDigits: 4 });
/** The coordinates in words: "عرض ۳۷٫۲۵ شمالی · طول ۵۵٫۱۶۷۲ شرقی". @param {CafeLocation} loc */
export const coordsText = (loc) =>
  `عرض ${fa(Math.abs(loc.lat))} ${loc.lat >= 0 ? "شمالی" : "جنوبی"} · طول ${fa(Math.abs(loc.lng))} ${loc.lng >= 0 ? "شرقی" : "غربی"}`;
/** Links that open the spot in a map app. @param {CafeLocation} loc */
export const mapLinks = (loc) => ({
  google: `https://www.google.com/maps/search/?api=1&query=${loc.lat},${loc.lng}`,
  osm: `https://www.openstreetmap.org/?mlat=${loc.lat}&mlon=${loc.lng}#map=15/${loc.lat}/${loc.lng}`,
});
