export type LossItem = {
  severity: "degraded" | "dropped";
  code: string;
  detail: string;
};

export type LossReport = {
  format: string;
  direction: "import" | "export";
  items: LossItem[];
};

export function loss(format: string, direction: LossReport["direction"], items: LossItem[] = []): LossReport {
  return { format, direction, items };
}
