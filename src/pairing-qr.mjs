import { networkInterfaces } from "node:os";
import qrcode from "qrcode-generator";

function interfacePriority(name) {
  if (/virtual|hyper-v|vmware|vethernet|vpn|tailscale|wireguard/i.test(name)) return 3;
  if (/wi[\s‑-]?fi|wireless|wlan/i.test(name)) return 0;
  if (/ethernet|lan/i.test(name)) return 1;
  return 2;
}

export function phoneAddresses(port, adapters = networkInterfaces()) {
  const suffix = port === 80 ? "" : ":" + port;
  return Object.entries(adapters)
    .flatMap(([name, addresses]) => addresses
      .filter((address) => address.family === "IPv4" && !address.internal)
      .map(({ address }) => ({
        name,
        url: "http://" + address + suffix,
        priority: interfacePriority(name) + (address.startsWith("169.254.") ? 4 : 0),
      })))
    .sort((left, right) => left.priority - right.priority);
}

export function renderPairingQr(url) {
  const qr = qrcode(0, "M");
  qr.addData(url);
  qr.make();
  const size = qr.getModuleCount();
  const quiet = 4;
  const dark = (row, col) => row >= 0 && col >= 0 && row < size && col < size
    && qr.isDark(row, col);
  const lines = [];
  for (let row = -quiet; row < size + quiet; row += 2) {
    let line = "";
    let lastColor;
    for (let col = -quiet; col < size + quiet; col += 1) {
      // The foreground and background color each fill one half of the cell.
      const color = (dark(row, col) ? 30 : 97) + ";" + (dark(row + 1, col) ? 40 : 107);
      if (color !== lastColor) {
        line += "\x1b[" + color + "m";
        lastColor = color;
      }
      line += "▀";
    }
    lines.push(line + "\x1b[0m");
  }
  return lines.join("\n");
}
