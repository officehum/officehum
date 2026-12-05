/**
 * Which IP addresses a page may be fetched from: public unicast ones only. Everything a request could
 * use to reach the office's own network, the machine it runs on or a cloud's metadata service is
 * refused: private, loopback, link-local (169.254.169.254 is in it), carrier-grade NAT (where some
 * clouds put theirs), unique-local and link-local IPv6, multicast, and the reserved ranges. An IPv6
 * address that embeds an IPv4 one (mapped, or NAT64) is judged by the IPv4 address inside it.
 */

import { BlockList, isIPv4, isIPv6 } from "node:net";

const blocked = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8], // "this network"
  ["10.0.0.0", 8], // private
  ["100.64.0.0", 10], // carrier-grade NAT, and some clouds' metadata (100.100.100.200)
  ["127.0.0.0", 8], // loopback
  ["169.254.0.0", 16], // link-local, and the metadata service at 169.254.169.254
  ["172.16.0.0", 12], // private
  ["192.0.0.0", 24], // protocol assignments
  ["192.0.2.0", 24], // documentation
  ["192.88.99.0", 24], // 6to4 relay
  ["192.168.0.0", 16], // private
  ["198.18.0.0", 15], // benchmarking
  ["198.51.100.0", 24], // documentation
  ["203.0.113.0", 24], // documentation
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4], // reserved, and the broadcast address
] as const) {
  blocked.addSubnet(network, prefix, "ipv4");
}
for (const [network, prefix] of [
  ["::", 128], // unspecified
  ["::1", 128], // loopback
  ["100::", 64], // discard
  ["2001:db8::", 32], // documentation
  ["fc00::", 7], // unique-local (AWS's metadata service is fd00:ec2::254)
  ["fe80::", 10], // link-local
  ["ff00::", 8], // multicast
] as const) {
  blocked.addSubnet(network, prefix, "ipv6");
}

/** Whether `address` (an IPv4 or IPv6 literal, no brackets) is public and may be fetched from. */
export function isPublicAddress(address: string): boolean {
  if (isIPv4(address)) return !blocked.check(address, "ipv4");
  if (!isIPv6(address)) return false;
  const embedded = embeddedIPv4(address);
  if (embedded !== undefined) return isPublicAddress(embedded);
  return !blocked.check(address, "ipv6");
}

/**
 * The IPv4 address an IPv6 one carries in its last 32 bits when it is IPv4-mapped (`::ffff:0:0/96`),
 * IPv4-compatible (`::/96`) or NAT64 (`64:ff9b::/96`); `undefined` otherwise.
 */
function embeddedIPv4(address: string): string | undefined {
  const groups = expand(address);
  if (groups === undefined) return undefined;
  const head = groups
    .slice(0, 6)
    .map((group) => group.toString(16))
    .join(":");
  const mapped = head === "0:0:0:0:0:ffff";
  const compatible = head === "0:0:0:0:0:0" && (groups[6] !== 0 || (groups[7] ?? 0) > 1);
  const nat64 = head === "64:ff9b:0:0:0:0";
  if (!mapped && !compatible && !nat64) return undefined;
  const high = groups[6] ?? 0;
  const low = groups[7] ?? 0;
  return [high >> 8, high & 0xff, low >> 8, low & 0xff].join(".");
}

/** An IPv6 literal as eight 16-bit numbers, with a trailing dotted IPv4 part folded in. */
function expand(address: string): number[] | undefined {
  let text = address.toLowerCase().split("%")[0] ?? "";
  const dotted = /(\d+\.\d+\.\d+\.\d+)$/u.exec(text);
  if (dotted?.[1] !== undefined) {
    const parts = dotted[1].split(".").map(Number);
    const [a = 0, b = 0, c = 0, d = 0] = parts;
    text = `${text.slice(0, -dotted[1].length)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const [left = "", right] = text.split("::");
  const head = left === "" ? [] : left.split(":");
  const tail = right === undefined || right === "" ? [] : right.split(":");
  const missing = 8 - head.length - tail.length;
  if (right === undefined ? missing !== 0 : missing < 0) return undefined;
  const groups = [...head, ...Array<string>(right === undefined ? 0 : missing).fill("0"), ...tail];
  const numbers = groups.map((group) => Number.parseInt(group, 16));
  return numbers.some((value) => Number.isNaN(value)) ? undefined : numbers;
}
