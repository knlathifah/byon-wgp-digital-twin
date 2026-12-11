/** Single place to change the SDK version, the credit line and the geography. */
export const SDK_VERSION = "5.2";
export const SDK = `https://js.arcgis.com/${SDK_VERSION}/@arcgis/core`;

export const CREDIT = {
  name: "Khadijah Nurul Lathifah",
  role: "GIS Analyst · combat sports enthusiast",
  link: "",
};

/** Indonesia Arena: centre of the OSM footprint's minimum bounding box. */
export const ARENA = {
  lon: 106.80052,
  lat: -6.21483,
  /** long axis of the footprint, degrees counter-clockwise from east */
  rotation: 2,
};

/** Fight day start, 12:00 WIB (used for the countdown and default scene time). */
export const FIGHT_NIGHT = "2026-12-12T12:00:00+07:00";
export const TZ = "Asia/Jakarta";
