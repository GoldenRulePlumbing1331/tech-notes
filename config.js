/* Golden Rule voice tools — one place for every Apps Script web-app URL.
 * Each tool is its own Apps Script project. After you deploy one (Deploy → Web app → /exec URL),
 * paste the URL here. A tool with an empty URL shows as "not connected yet" on the home page.
 * Settings only — the shared code is in gr-common.js (loaded right after this file on every page). */
window.GR_ENDPOINTS = {
  notes:    "https://script.google.com/macros/s/AKfycbzmZAs9GmVh6srwcwMabNf2LKEjMH1lumMvy5vlB1AKVbMMjQnGfTmN0z67UpTQc4JC_w/exec",
  newJob:   "https://script.google.com/macros/s/AKfycbzEWKwytSekz0nzDibpQRIpVN3EVKD3tn_kM20YF_EBcMuIaqL2jZCEcyptUoiAs6Vrgw/exec",
  dispatch: "https://script.google.com/macros/s/AKfycbwM3Jj1HXMY1KOllTpQ_Jrg08aKlz-tag0ATXNfJb_s-X2WGKgGjBmn1W38-K3C25JB/exec",
  estimate: "https://script.google.com/macros/s/AKfycbx_RjHAhmNt7V0rGnyJIh1O6oo3JXsghWEY1pKofPGGbG1nk6ZG7FU3df7JVe_1Ajc2/exec",
  order:    "https://script.google.com/macros/s/AKfycbyu92e88bcaTG5Ps_g-PWp23ApU5DHSgPTVj7sBX_uBByR1_WcxYitp6A58HHc6bCiO6w/exec",
  clock:    "https://script.google.com/macros/s/AKfycbwXCjTUxbcjvUuSWFBO7vsGDZtkZSCwEgUtNgoLjKBy9HvfrGmK5Yyj3WfRIYbWiPZQDQ/exec",
  jobInputs: "https://script.google.com/macros/s/AKfycbzoVcs67ro58JNElJG0zAPONOKx0HOhW8TjeJNB5j3LBILQJhc8m-KpD85VnqGPLLnd/exec"
};

/* Counter texting for the Order tool (the West Chester branch says "call or text" this number). */
window.GR_COUNTER = { name: "Weinstein West Chester", sms: "6104360880" };

/* Board → Map. The shop is one of the places distances can be measured from. */
window.GR_SHOP = { name: "Golden Rule shop", address: "1331 Pottstown Pike, West Chester, PA 19380" };

/* Board → Map → "Stores": home stores a tech can call, get directions to, or open the page of.
 * One line per store. To add one, copy a line and change it:
 *   brand / tag  — the chain, and the 2–3 letters shown on its map pin
 *   address      — full street address (used for Directions, and to find the pin when there is no lat/lng)
 *   phone        — main store number;  pro — the Pro Desk, when the store has one (optional)
 *   url          — that location's own page (optional: without it the Website button searches for the store)
 *   lat / lng    — optional; left out, the address is looked up once on each phone and remembered
 *   geo          — optional plain street address for that lookup, when `address` has a suite or unit in it
 * Phones and pages were taken from each chain's store pages / listings in Dec 2026 — worth a glance if one changes. */
window.GR_STORES = [
  { brand: "Home Depot", tag: "HD", name: "Home Depot — Frazer", address: "690 Lancaster Pike, Frazer, PA 19355", phone: "6107220707", pro: "6107222400", url: "https://www.homedepot.com/l/4119" },
  { brand: "Home Depot", tag: "HD", name: "Home Depot — Downingtown", address: "965 E Lancaster Ave, Downingtown, PA 19335", phone: "6105183330", pro: "6105186180", url: "https://www.homedepot.com/l/4137" },
  { brand: "Home Depot", tag: "HD", name: "Home Depot — Glen Mills", address: "200 Hatton Drive, Glen Mills, PA 19342", phone: "6104594278", pro: "6104596302", url: "https://www.homedepot.com/l/4121" },
  { brand: "Home Depot", tag: "HD", name: "Home Depot — Parkesburg", address: "500 Commons Drive, Parkesburg, PA 19365", phone: "6108575207", url: "https://www.homedepot.com/l/west-sadsbury/pa/parkesburg/19365/8955" },
  { brand: "Lowe's", tag: "Lo", name: "Lowe's — Downingtown", address: "1250 Cornerstone Blvd, Downingtown, PA 19335", phone: "6103437000", pro: "6103437029", url: "https://www.lowes.com/store/PA-Downingtown/1729" },
  { brand: "Lowe's", tag: "Lo", name: "Lowe's — Avondale", address: "561 Hepburn Road, Avondale, PA 19311", phone: "6108069033", url: "https://www.lowes.com/store/PA-Avondale/2405" },
  { brand: "Lowe's", tag: "Lo", name: "Lowe's — Pottstown", address: "1136 Town Square Road, Pottstown, PA 19465", phone: "6104276000", url: "https://www.lowes.com/store/PA-Pottstown/1886" },
  { brand: "Ace Hardware", tag: "Ace", name: "Ace Hardware of West Chester", address: "720 W Strasburg Rd, West Chester, PA 19382", phone: "6103444811", url: "https://www.acehardware.com/store-details/14671", lat: 39.9591, lng: -75.6203 },
  { brand: "Ace Hardware", tag: "Ace", name: "Brandywine Ace Pet & Farm", address: "1150 Pocopson Rd, West Chester, PA 19382", phone: "6107933080", lat: 39.900206, lng: -75.625849 },
  { brand: "Ace Hardware", tag: "Ace", name: "Aubuchon Ace Hardware — Exton", address: "205 W Lincoln Hwy, Exton, PA 19341", phone: "4847139626", url: "https://www.acehardware.com/store-details/19598" },
  { brand: "Ace Hardware", tag: "Ace", name: "Kennett Square Ace Hardware", address: "350 Scarlett Rd, Kennett Square, PA 19348", phone: "6104845115", url: "https://www.acehardware.com/store-details/17883", lat: 39.840081, lng: -75.731879 },
  { brand: "Ace Hardware", tag: "Ace", name: "Phoenixville Ace Hardware", address: "542A Kimberton Rd, Phoenixville, PA 19460", phone: "6109337733", lat: 40.130002, lng: -75.552494 }
];
