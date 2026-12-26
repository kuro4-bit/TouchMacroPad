#!/data/data/com.termux/files/usr/bin/node
import { createSocket } from "node:dgram";
import { once } from "node:events";
import { isIPv4 } from "node:net";

const profile = /* generated wake profile */ null;
const mac = profile?.mac ?? process.argv[2];
const broadcast = profile?.broadcast ?? process.argv[3];

async function wake() {
  const hex = mac?.replace(/[:-]/g, "");
  if (!hex || !/^[0-9a-f]{12}$/i.test(hex) || !isIPv4(broadcast ?? "")) {
    throw new Error("Cần địa chỉ MAC và địa chỉ broadcast IPv4 của PC.");
  }

  const address = Buffer.from(hex, "hex");
  const packet = Buffer.alloc(102, 0xff);
  for (let offset = 6; offset < packet.length; offset += address.length) {
    address.copy(packet, offset);
  }

  const socket = createSocket("udp4");
  const listening = once(socket, "listening");
  socket.bind(0);
  await listening;
  try {
    socket.setBroadcast(true);
    await new Promise((resolve, reject) => {
      socket.send(packet, 9, broadcast, (error) => error ? reject(error) : resolve());
    });
    console.log("Đã gửi lệnh đánh thức PC. Hãy đợi vài giây rồi mở Touch Macro Pad.");
  } finally {
    socket.close();
  }
}

try {
  await wake();
} catch (error) {
  console.error("Không gửi được lệnh đánh thức. " + error.message);
  process.exitCode = 1;
}
