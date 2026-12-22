export type ReverbMode =
  | "none"
  | "telephone"
  | "church"
  | "hall"
  | "cinema"
  | "dining"
  | "bathroom"
  | "room"
  | "stereo"
  | "matrix"
  | "matrix2"
  | "cardioid"
  | "magnetic"
  | "spring";

export type EqPreset = {
  id: string;
  name: string;
  values: number[];
};

export const EQ_PRESETS: EqPreset[] = [
  { id: "flat", name: "原声", values: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { id: "pop", name: "流行", values: [6, 5, -3, -2, 5, 4, -4, -3, 6, 4] },
  { id: "dance", name: "舞曲", values: [4, 3, -4, -6, 0, 0, 3, 4, 4, 5] },
  { id: "rock", name: "摇滚", values: [7, 6, 2, 1, -3, -4, 2, 1, 4, 5] },
  { id: "classical", name: "古典", values: [6, 7, 1, 2, -1, 1, -4, -6, -7, -8] },
  { id: "vocal", name: "人声", values: [-5, -6, -4, -3, 3, 4, 5, 4, -3, -3] },
  { id: "slow", name: "慢歌", values: [5, 4, 2, 0, -2, 0, 3, 6, 7, 8] },
  { id: "electronic", name: "电子乐", values: [6, 5, 0, -5, -4, 0, 6, 8, 8, 7] },
  { id: "subwoofer", name: "重低音", values: [8, 7, 5, 4, 0, 0, 0, 0, 0, 0] },
  { id: "soft", name: "柔和", values: [-5, -5, -4, -4, 3, 2, 4, 4, 0, 0] },
];

export type ReverbModeConfig = {
  id: ReverbMode;
  name: string;
  duration: number;
  decay: number;
  preDelay: number;
  feedback: number;
  damping: number;
  wet: number;
  telephone: boolean;
};

export const REVERB_MODES: ReverbModeConfig[] = [
  { id: "none", name: "关闭", duration: 0, decay: 2, preDelay: 0, feedback: 0, damping: 0.3, wet: 0, telephone: false },
  { id: "telephone", name: "电话", duration: 0.18, decay: 3.8, preDelay: 0.004, feedback: 0.24, damping: 0.56, wet: 34, telephone: true },
  { id: "church", name: "教堂", duration: 4.8, decay: 3.6, preDelay: 0.035, feedback: 0.94, damping: 0.08, wet: 48, telephone: false },
  { id: "hall", name: "大厅", duration: 3.2, decay: 3.1, preDelay: 0.024, feedback: 0.91, damping: 0.12, wet: 44, telephone: false },
  { id: "cinema", name: "电影院", duration: 2.3, decay: 2.7, preDelay: 0.018, feedback: 0.88, damping: 0.18, wet: 42, telephone: false },
  { id: "dining", name: "餐厅", duration: 1.2, decay: 2.3, preDelay: 0.012, feedback: 0.79, damping: 0.28, wet: 38, telephone: false },
  { id: "bathroom", name: "卫生间", duration: 0.72, decay: 2.1, preDelay: 0.006, feedback: 0.72, damping: 0.36, wet: 40, telephone: false },
  { id: "room", name: "室内", duration: 0.48, decay: 2.4, preDelay: 0.005, feedback: 0.66, damping: 0.4, wet: 36, telephone: false },
  { id: "stereo", name: "立体声", duration: 1.6, decay: 2.6, preDelay: 0.014, feedback: 0.84, damping: 0.2, wet: 40, telephone: false },
  { id: "matrix", name: "矩阵混响", duration: 1.9, decay: 2.8, preDelay: 0.016, feedback: 0.86, damping: 0.18, wet: 40, telephone: false },
  { id: "matrix2", name: "矩阵混响 2", duration: 2.4, decay: 3, preDelay: 0.02, feedback: 0.89, damping: 0.15, wet: 42, telephone: false },
  { id: "cardioid", name: "心形扩散", duration: 1.4, decay: 2.5, preDelay: 0.01, feedback: 0.82, damping: 0.24, wet: 38, telephone: false },
  { id: "magnetic", name: "磁性立体声", duration: 1.1, decay: 2.2, preDelay: 0.008, feedback: 0.76, damping: 0.3, wet: 34, telephone: false },
  { id: "spring", name: "反馈弹簧", duration: 0.9, decay: 1.8, preDelay: 0.003, feedback: 0.7, damping: 0.42, wet: 44, telephone: false },
];

export function getReverbMode(mode: ReverbMode): ReverbModeConfig {
  return REVERB_MODES.find((item) => item.id === mode) ?? REVERB_MODES[0];
}

export function formatFrequency(frequency: number): string {
  return frequency >= 1000 ? `${frequency / 1000}k` : `${frequency}`;
}
