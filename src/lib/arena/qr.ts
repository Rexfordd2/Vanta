import QRCode from "qrcode";

export type ArenaQrMatrix = {
  size: number;
  modules: boolean[][];
};

export function buildArenaQrMatrix(text: string): ArenaQrMatrix {
  const qr = QRCode.create(text, { errorCorrectionLevel: "M" });
  const size = qr.modules.size;
  const modules: boolean[][] = [];
  for (let y = 0; y < size; y += 1) {
    const row: boolean[] = [];
    for (let x = 0; x < size; x += 1) {
      row.push(Boolean(qr.modules.get(x, y)));
    }
    modules.push(row);
  }
  return { size, modules };
}
