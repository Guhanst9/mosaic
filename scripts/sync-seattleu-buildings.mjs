import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SOURCE_URL = "https://public.seattleu.edu/map/kml/buildings-f.kml";
const OUTPUT_PATH = resolve(dirname(fileURLToPath(import.meta.url)), "../data/seattleu-buildings.json");

const STABLE_IDS = {
  "1313 East Columbia Building": "seattleu-public-safety",
  "Student Center": "seattleu-student-center",
  "Lemieux Library and McGoldrick Learning Commons": "seattleu-lemieux",
  "Pigott Building": "seattleu-pigott",
  "James C. Pigott Pavilion for Leadership": "seattleu-pigott-pavilion",
  "Bannan Engineering Building": "seattleu-bannan-engineering",
  "Bannan Science Building": "seattleu-bannan-science",
  "Jim and Janet Sinegal Center for Science and Innovation": "seattleu-sinegal",
  "Sullivan Hall School of Law": "seattleu-sullivan",
  "Chapel of St. Ignatius": "seattleu-chapel",
  "Redhawk Center": "seattleu-redhawk",
  "Bellarmine Residence Hall": "seattleu-bellarmine",
  "Campion Residence Hall": "seattleu-campion",
  "Xavier Residence Hall": "seattleu-xavier"
};

const EXTRA_ALIASES = {
  "1313 East Columbia Building": ["1313 E Columbia", "Public Safety", "Seattle U Public Safety", "SU Public Safety"],
  "Jim and Janet Sinegal Center for Science and Innovation": ["Sinegal", "Sinegal Center", "SINE", "CSI"],
  "Lemieux Library and McGoldrick Learning Commons": ["Lemieux", "Lemieux Library", "McGoldrick", "Learning Commons"],
  "James C. Pigott Pavilion for Leadership": ["Pigott Pavilion", "Pavilion for Leadership"],
  "O'Brien Center": ["OBrien Center", "O Brien Center"],
  "Cornish Main Campus": ["Cornish", "Cornish College", "Cornish Main"],
  "Cornish Notion Building": ["Notion Building", "Cornish Notion"],
  "Cornish The Annex": ["The Annex", "Cornish Annex"],
  "Cornish Lui Building": ["Lui Building", "Cornish Lui"],
  "Cornish Playhouse": ["Playhouse", "Cornish Playhaus"],
  "Cornish Scene Shop": ["Scene Shop"],
  "Raisbeck Performance Hall": ["Raisbeck", "Raisbeck Hall", "Raisbeck Performance"],
  "Raisbeck Auditorium": ["Raisbeck Auditorium"],
  "John and Judy Harding Building": ["Harding Building", "Harding"],
  "Seattle University Park": ["Seattle U Park", "SU Park"],
  "Student Center": ["Seattle U Student Center", "SU Student Center", "Student Centre"]
};

const PRIORITY_BUILDINGS = new Set([
  "1313 East Columbia Building",
  "Student Center",
  "Lemieux Library and McGoldrick Learning Commons",
  "Pigott Building",
  "Bannan Engineering Building",
  "Bannan Science Building",
  "Jim and Janet Sinegal Center for Science and Innovation",
  "Redhawk Center"
]);

function decodeEntities(value = "") {
  return value
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&")
    .replaceAll("&quot;", "\"")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .trim();
}

function slugify(value) {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function extendedValue(block, key) {
  const match = block.match(new RegExp(`<Data name="${key}">[\\s\\S]*?<value>([\\s\\S]*?)<\\/value>`));
  return decodeEntities(match?.[1]);
}

function parseCoordinates(value) {
  const coordinates = [];
  const coordinatePattern = /(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)(?:\s*,\s*(-?\d+(?:\.\d+)?))?/g;
  for (const match of value.matchAll(coordinatePattern)) {
    coordinates.push([Number(match[1]), Number(match[2])]);
  }
  if (coordinates.length < 3) throw new Error("Polygon ring has fewer than three coordinates");
  const first = coordinates[0];
  const last = coordinates.at(-1);
  if (first[0] !== last[0] || first[1] !== last[1]) coordinates.push([...first]);
  return coordinates;
}

function parseRing(boundaryBlock) {
  const coordinateText = boundaryBlock.match(/<coordinates>([\s\S]*?)<\/coordinates>/)?.[1];
  if (!coordinateText) throw new Error("Polygon boundary is missing coordinates");
  return parseCoordinates(coordinateText);
}

function parsePolygon(polygonBlock) {
  const outer = polygonBlock.match(/<outerBoundaryIs>([\s\S]*?)<\/outerBoundaryIs>/)?.[1];
  if (!outer) throw new Error("Polygon is missing an outer boundary");
  const holes = [...polygonBlock.matchAll(/<innerBoundaryIs>([\s\S]*?)<\/innerBoundaryIs>/g)]
    .map(match => parseRing(match[1]));
  return [parseRing(outer), ...holes];
}

function ringAreaAndCentroid(ring) {
  let crossSum = 0;
  let xSum = 0;
  let ySum = 0;
  for (let index = 0; index < ring.length - 1; index += 1) {
    const [x1, y1] = ring[index];
    const [x2, y2] = ring[index + 1];
    const cross = x1 * y2 - x2 * y1;
    crossSum += cross;
    xSum += (x1 + x2) * cross;
    ySum += (y1 + y2) * cross;
  }
  const area = crossSum / 2;
  if (Math.abs(area) < 1e-12) {
    const points = ring.slice(0, -1);
    return {
      area: 0,
      centroid: [
        points.reduce((sum, point) => sum + point[0], 0) / points.length,
        points.reduce((sum, point) => sum + point[1], 0) / points.length
      ]
    };
  }
  return { area: Math.abs(area), centroid: [xSum / (6 * area), ySum / (6 * area)] };
}

function pointInRing([x, y], ring) {
  let inside = false;
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index, index += 1) {
    const [currentX, currentY] = ring[index];
    const [previousX, previousY] = ring[previous];
    if ((currentY > y) !== (previousY > y) && x < ((previousX - currentX) * (y - currentY)) / (previousY - currentY) + currentX) {
      inside = !inside;
    }
  }
  return inside;
}

function pointInPolygon(point, polygon) {
  return pointInRing(point, polygon[0]) && !polygon.slice(1).some(hole => pointInRing(point, hole));
}

function interiorPointForPolygon(polygon) {
  const centroid = ringAreaAndCentroid(polygon[0]).centroid;
  if (pointInPolygon(centroid, polygon)) return centroid;
  const xValues = polygon[0].map(point => point[0]);
  const yValues = polygon[0].map(point => point[1]);
  const minX = Math.min(...xValues);
  const maxX = Math.max(...xValues);
  const minY = Math.min(...yValues);
  const maxY = Math.max(...yValues);
  const candidates = [];
  for (let row = 0; row < 64; row += 1) {
    for (let column = 0; column < 64; column += 1) {
      const point = [minX + (maxX - minX) * ((column + 0.5) / 64), minY + (maxY - minY) * ((row + 0.5) / 64)];
      if (pointInPolygon(point, polygon)) candidates.push(point);
    }
  }
  if (!candidates.length) throw new Error("Could not calculate an interior point for building polygon");
  return candidates.sort((left, right) =>
    Math.hypot(left[0] - centroid[0], left[1] - centroid[1]) - Math.hypot(right[0] - centroid[0], right[1] - centroid[1])
  )[0];
}

function centroidForGeometry(geometry) {
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  const largestPolygon = polygons
    .map(polygon => ({ polygon, area: ringAreaAndCentroid(polygon[0]).area }))
    .sort((a, b) => b.area - a.area)[0].polygon;
  return interiorPointForPolygon(largestPolygon);
}

function campusAreaFor(name) {
  if (name === "Cornish Playhouse" || name === "Cornish Scene Shop") return "seattle-center";
  if (name.startsWith("Cornish ") || ["Behnke Family Gallery", "Raisbeck Performance Hall", "Raisbeck Auditorium", "Beebe Building"].includes(name)) {
    return "cornish-main";
  }
  return "first-hill";
}

function addressFor(name, campusArea) {
  if (name === "1313 East Columbia Building") return "1313 E Columbia St, Seattle, WA 98122";
  if (name === "1401 East Jefferson Building") return "1401 E Jefferson St, Seattle, WA 98122";
  if (name === "1103 East Madison Building") return "1103 E Madison St, Seattle, WA 98122";
  if (campusArea === "seattle-center") return `${name}, Seattle Center, Seattle, WA`;
  if (campusArea === "cornish-main") return `${name}, Cornish College of the Arts, Seattle, WA`;
  return `${name}, Seattle University, Seattle, WA 98122`;
}

function parsePlacemark(block) {
  const name = decodeEntities(block.match(/<name>([\s\S]*?)<\/name>/)?.[1]);
  if (!name) throw new Error("Placemark is missing a name");
  const polygons = [...block.matchAll(/<Polygon>([\s\S]*?)<\/Polygon>/g)].map(match => parsePolygon(match[1]));
  if (!polygons.length) throw new Error(`${name} has no polygon geometry`);
  const geometry = polygons.length === 1
    ? { type: "Polygon", coordinates: polygons[0] }
    : { type: "MultiPolygon", coordinates: polygons };
  const [lon, lat] = centroidForGeometry(geometry);
  const abbreviation = extendedValue(block, "abbreviation");
  const rawCategory = extendedValue(block, "category").toLowerCase();
  const category = rawCategory === "recreational" ? "recreation" : rawCategory;
  if (!["academic", "residential", "recreation", "administrative"].includes(category)) {
    throw new Error(`${name} has unsupported category: ${rawCategory || "missing"}`);
  }
  const campusArea = campusAreaFor(name);
  const aliases = [...new Set([
    abbreviation,
    name.replace(/\b(Building|Residence Hall|Hall)\b/gi, "").replace(/\s+/g, " ").trim(),
    ...(EXTRA_ALIASES[name] ?? [])
  ].filter(Boolean))];

  return {
    type: "Feature",
    id: STABLE_IDS[name] ?? `seattleu-${slugify(name)}`,
    properties: {
      id: STABLE_IDS[name] ?? `seattleu-${slugify(name)}`,
      name,
      abbreviation,
      category,
      campusArea,
      address: addressFor(name, campusArea),
      aliases,
      priority: PRIORITY_BUILDINGS.has(name),
      centroid: [lon, lat]
    },
    geometry
  };
}

const response = await fetch(SOURCE_URL, { headers: { "user-agent": "MOSAIC campus directory sync" } });
if (!response.ok) throw new Error(`Seattle U KML download failed: ${response.status} ${response.statusText}`);
const kml = await response.text();
const placemarks = [...kml.matchAll(/<Placemark>([\s\S]*?)<\/Placemark>/g)].map(match => parsePlacemark(match[1]));
if (placemarks.length !== 48) throw new Error(`Expected 48 Seattle U buildings, received ${placemarks.length}`);

const snapshot = {
  type: "FeatureCollection",
  source: {
    url: SOURCE_URL,
    retrievedAt: new Date().toISOString(),
    etag: response.headers.get("etag")?.replaceAll("\"", "") ?? null,
    lastModified: response.headers.get("last-modified") ?? null
  },
  features: placemarks
};

await mkdir(dirname(OUTPUT_PATH), { recursive: true });
await writeFile(OUTPUT_PATH, `${JSON.stringify(snapshot, null, 2)}\n`, "utf8");
console.log(`Wrote ${placemarks.length} Seattle U buildings to ${OUTPUT_PATH}`);
