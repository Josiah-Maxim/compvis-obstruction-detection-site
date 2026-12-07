export type CategoryKey = "road" | "sidewalk" | "utilities" | "vehicles" | "context";

export type BoundingBox = [number, number, number, number];

export type Detection = {
  id: string;
  label: string;
  about: string;
  percent: number;
  box?: BoundingBox;
  size: "small" | "medium" | "large";
  position: string;
  category: CategoryKey;
};

export type AuditPhoto = {
  id: string;
  name: string;
  src: string;
  detections: Detection[];
};

export type BatchSource = "sample" | "live";

export type AuditBatch = {
  reportNo: string;
  stampedAt: string;
  source: BatchSource;
  photos: AuditPhoto[];
  skipped: { name: string; reason: string }[];
};

export type RawDetection = Omit<Detection, "id">;
export type RawPhoto = { name: string; detections: RawDetection[] };

export type AnalysisResult = {
  reportNo: string;
  stampedAt: string;
  source: "live";
  photos: RawPhoto[];
  skipped: { name: string; reason: string }[];
};

export type UploadIssue = { name: string; reason: string };

export type PreparedFile = { file: File; url: string };
