import { buildDetection } from "./classes";
import type { AuditBatch, RawDetection } from "./types";

const det = (name: string, percent: number, box: [number, number, number, number]): RawDetection => {
  const detection = buildDetection({ name, percent, box });
  return detection;
};

// Illustrative detections on two locally served street photos. The interface
// stamps every sample view, print sheet and export so this is never mistaken
// for output from the connected model.
const PHOTO_ONE: RawDetection[] = [
  det("Broken Road Sign", 82, [0.138, 0.098, 0.3, 0.7]),
  det("Garbage on Public Place", 74, [0.344, 0.638, 0.69, 0.874]),
  det("Traffic Cone", 61, [0.787, 0.578, 0.857, 0.804]),
  det("Electrical Pole", 47, [0.462, 0.0, 0.5, 0.612]),
  det("Guard Rail", 33, [0.738, 0.657, 0.995, 0.782]),
];

const PHOTO_TWO: RawDetection[] = [
  det("Sidewalk Vendor", 71, [0.506, 0.075, 0.95, 0.84]),
  det("Bike", 64, [0.115, 0.498, 0.306, 0.92]),
  det("Plant Pot", 58, [0.831, 0.667, 0.925, 0.888]),
  det("Bicycle Rack", 43, [0.09, 0.645, 0.153, 0.863]),
  det("Bench", 38, [0.428, 0.417, 0.506, 0.542]),
  det("Electrical Box", 31, [0.222, 0.212, 0.359, 0.471]),
  det("Electrical Pole", 26, [0.706, 0.0, 0.744, 0.55]),
];

export const SAMPLE_BATCH: AuditBatch = {
  reportNo: "KK-20261207-4C1A9",
  stampedAt: "07 Dec 2026, 09:42",
  source: "sample",
  skipped: [],
  photos: [
    {
      id: "sample-01",
      name: "audit_1120_curb.jpg",
      src: "/samples/field-audit-01.jpg",
      detections: PHOTO_ONE.map((detection, index) => ({ ...detection, id: `sample-01-${index}` })),
    },
    {
      id: "sample-02",
      name: "audit_1121_vendor_row.jpg",
      src: "/samples/field-audit-02.jpg",
      detections: PHOTO_TWO.map((detection, index) => ({ ...detection, id: `sample-02-${index}` })),
    },
  ],
};
