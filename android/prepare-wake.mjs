import { mkdir, readFile, writeFile } from "node:fs/promises";
import { networkInterfaces } from "node:os";

const name = process.argv[2] ?? "Wi-Fi 4";
const local = networkInterfaces()[name]?.find((item) =>
  item.family === "IPv4" && !item.internal && !item.address.startsWith("169.254."));

if (!local || local.mac === "00:00:00:00:00:00") {
  console.error("Không tìm thấy IPv4 và MAC đang hoạt động cho bộ điều hợp " + name + ".");
  process.exitCode = 1;
} else {
  const mask = local.netmask.split(".").map(Number);
  const broadcast = local.address.split(".").map((octet, index) => Number(octet) | (255 ^ mask[index])).join(".");
  const template = await readFile(new URL("./wake.mjs", import.meta.url), "utf8");
  const profile = { mac: local.mac, broadcast };
  const script = template.replace(/\r\n/g, "\n")
    .replace("/* generated wake profile */ null", JSON.stringify(profile));
  const output = new URL("./generated/", import.meta.url);
  await mkdir(output, { recursive: true });
  await writeFile(new URL("Mo-may-Touch-Macro-Pad.mjs", output), script);
  console.log("Đã tạo android/generated/Mo-may-Touch-Macro-Pad.mjs cho bộ điều hợp " + name + ".");
}
