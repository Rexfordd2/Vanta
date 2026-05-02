export type LoadUnit = "lb" | "kg";

export type LoadInput = {
  value: number | null;
  unit: LoadUnit | null;
  isBodyweight: boolean;
  notes?: string | null;
};

export const EMPTY_LOAD_INPUT: LoadInput = {
  value: null,
  unit: null,
  isBodyweight: false,
  notes: null,
};
