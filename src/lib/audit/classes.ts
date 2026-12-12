import type { BoundingBox, CategoryKey, Detection, RawDetection } from "./types";

export const CATEGORY_ORDER: CategoryKey[] = ["road", "sidewalk", "utilities", "vehicles", "context"];

export const CATEGORY_LABEL: Record<CategoryKey, string> = {
  road: "Road Obstructions",
  sidewalk: "Sidewalk Obstructions",
  utilities: "Utilities",
  vehicles: "Vehicles",
  context: "People & Context",
};

type ClassDefinition = { label: string; about: string; category: CategoryKey };

// Keys mirror the 26-class YOLO vocabulary (plus the model's "Teraffic Barrel" alias).
const CLASS_TABLE: Record<string, ClassDefinition> = {
  bike: { label: "Bike", about: "A bicycle or similar two-wheeled pedal vehicle.", category: "vehicles" },
  building: { label: "Building", about: "A building or part of a structure.", category: "context" },
  car: { label: "Car", about: "A passenger car or similar light vehicle.", category: "vehicles" },
  person: { label: "Person", about: "A pedestrian or other person in the scene.", category: "context" },
  stairs: { label: "Stairs", about: "A set of steps or a staircase.", category: "context" },
  "traffic sign": { label: "Traffic Sign", about: "A road sign giving instructions or warnings.", category: "utilities" },
  "electrical pole": { label: "Electrical Pole", about: "A pole carrying power or utility lines.", category: "utilities" },
  road: { label: "Road", about: "A paved road surface.", category: "road" },
  motorcycle: { label: "Motorcycle", about: "A motorcycle or motorized two-wheeler.", category: "vehicles" },
  dustbin: { label: "Dustbin", about: "A trash can or waste bin.", category: "sidewalk" },
  dog: { label: "Dog", about: "A dog in the scene.", category: "context" },
  manhole: { label: "Manhole", about: "A manhole cover or utility access hatch.", category: "road" },
  tree: { label: "Tree", about: "A tree growing along or near the street.", category: "context" },
  "guard rail": { label: "Guard Rail", about: "A barrier along a road or walkway.", category: "road" },
  "pedestrian crosswalk": { label: "Pedestrian Crosswalk", about: "A marked crossing for pedestrians.", category: "road" },
  truck: { label: "Truck", about: "A truck or other heavy goods vehicle.", category: "vehicles" },
  bus: { label: "Bus", about: "A bus or large passenger vehicle.", category: "vehicles" },
  bench: { label: "Bench", about: "A public bench or seating.", category: "sidewalk" },
  "traffic cone": { label: "Traffic Cone", about: "A cone used to mark obstructions or redirect traffic.", category: "road" },
  "fire hydrant": { label: "Fire Hydrant", about: "A hydrant for firefighting water supply.", category: "utilities" },
  "traffic barrel": { label: "Traffic Barrel", about: "A barrel used to mark work zones or obstructions.", category: "road" },
  "teraffic barrel": { label: "Traffic Barrel", about: "A barrel used to mark work zones or obstructions.", category: "road" },
  "plant pot": { label: "Plant Pot", about: "A pot or planter holding plants.", category: "sidewalk" },
  "electrical box": { label: "Electrical Box", about: "A utility or electrical cabinet.", category: "utilities" },
  chair: { label: "Chair", about: "A chair or similar seat.", category: "sidewalk" },
  "bicycle rack": { label: "Bicycle Rack", about: "A rack for parking bicycles.", category: "sidewalk" },
  "broken road sign": { label: "Broken Road Sign", about: "A damaged, tilted, or obstructed road sign.", category: "road" },
  "fallen tree": { label: "Fallen Tree", about: "A fallen tree or large branch blocking the path.", category: "road" },
  "garbage on public place": {
    label: "Garbage on Public Place",
    about: "Scattered trash or waste debris obstructing the walkway.",
    category: "road",
  },
  "sidewalk vendor": { label: "Sidewalk Vendor", about: "A vendor or stall selling goods on the sidewalk.", category: "sidewalk" },
  "damaged electric wires poles": {
    label: "Damaged Electric Wires/Poles",
    about: "Damaged electrical lines or a leaning utility pole.",
    category: "utilities",
  },
  pothole: { label: "Pothole", about: "A depression or damaged section in the roadway.", category: "road" },
  tricycle: { label: "Tricycle", about: "A three-wheeled vehicle that may occupy pedestrian space.", category: "vehicles" },
};

const TITLE_CASE = (value: string) =>
  value
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/\b[a-z]/g, (letter) => letter.toUpperCase())
    .trim();

const normalizeKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export function resolveClass(name: string): ClassDefinition {
  const known = CLASS_TABLE[normalizeKey(name)];
  if (known) return known;
  return { label: TITLE_CASE(name), about: "Detected by the model; no description is registered for this class yet.", category: "context" };
}

export function describeBox(box?: BoundingBox): Pick<Detection, "size" | "position"> {
  if (!box) return { size: "small", position: "unknown" };
  const [x1, y1, x2, y2] = box;
  const cx = (x1 + x2) / 2;
  const cy = (y1 + y2) / 2;
  const col = cx < 1 / 3 ? "left" : cx > 2 / 3 ? "right" : "center";
  const row = cy < 1 / 3 ? "top" : cy > 2 / 3 ? "bottom" : "middle";
  const position = row === "middle" && col === "center" ? "Center" : `${row}-${col}`.replace(/\b[a-z]/g, (c) => c.toUpperCase());
  const area = Math.max(0, (x2 - x1) * (y2 - y1));
  const size = area < 0.02 ? "small" : area < 0.15 ? "medium" : "large";
  return { size, position };
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

export function buildDetection(raw: {
  name: string;
  about?: string;
  percent?: number;
  confidence?: number;
  box?: number[];
  size?: string;
  position?: string;
}, fallbackName?: string): RawDetection {
  const resolved = resolveClass(raw.name || fallbackName || "Unknown object");
  const hasBox =
    Array.isArray(raw.box) &&
    raw.box.length === 4 &&
    raw.box.every((value) => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1);
  const box = hasBox
    ? (raw.box!.map(clamp01) as BoundingBox)
    : undefined;

  const rawScore = typeof raw.percent === "number" ? raw.percent : typeof raw.confidence === "number" ? raw.confidence : 0;
  const percent = Math.round(Math.min(100, Math.max(0, rawScore <= 1 ? rawScore * 100 : rawScore)));
  const geometry = describeBox(box);

  const serverSize = raw.size?.toLowerCase();
  const size = serverSize === "small" || serverSize === "medium" || serverSize === "large" ? serverSize : geometry.size;
  const position = raw.position ? TITLE_CASE(raw.position) : geometry.position;

  return {
    label: resolved.label,
    about: raw.about || resolved.about,
    category: resolved.category,
    percent,
    box,
    size,
    position,
  };
}

export function stampFor(percent: number) {
  return percent >= 40 ? "HIGH" : "VERIFY";
}

export function isHighPriority(detection: Pick<Detection, "category" | "percent">) {
  return detection.percent >= 40 && (detection.category === "road" || detection.category === "sidewalk");
}

/** Unique classes for the public vocabulary index, grouped by category order. */
export const CLASS_INDEX = Object.values(CLASS_TABLE)
  .filter((definition, index, list) => list.findIndex((item) => item.label === definition.label) === index)
  .sort((a, b) => {
    const categoryDelta = CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category);
    return categoryDelta !== 0 ? categoryDelta : a.label.localeCompare(b.label);
  });
