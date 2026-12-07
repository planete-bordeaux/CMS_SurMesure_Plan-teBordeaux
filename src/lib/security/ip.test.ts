import { describe, expect, it } from "vitest";
import { isPrivateAddress } from "./ip";

describe("isPrivateAddress", () => {
  it("refuse boucle locale, réseaux privés, métadonnées cloud et CGNAT", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1"]) {
      expect(isPrivateAddress(ip), ip).toBe(true);
    }
  });
  it("refuse les équivalents IPv6", () => {
    for (const ip of ["::1", "::", "fe80::1", "fd00::1", "fc00::1", "::ffff:10.0.0.1", "::ffff:7f00:1", "[::1]", "ff02::1"]) {
      expect(isPrivateAddress(ip), ip).toBe(true);
    }
  });
  it("refuse les traductions vers IPv4 (6to4, NAT64, Teredo) et la documentation", () => {
    for (const ip of ["2002:7f00:1::1", "2002:0a00:0001::", "64:ff9b::a00:1", "64:ff9b::7f00:1", "64:ff9b:1::1", "2001:0:4136:e378::1", "2001:db8::1"]) {
      expect(isPrivateAddress(ip), ip).toBe(true);
    }
  });

  it("accepte les adresses publiques", () => {
    for (const ip of ["93.184.216.34", "8.8.8.8", "172.32.0.1", "172.15.0.1", "2606:4700:4700::1111", "::ffff:8.8.8.8"]) {
      expect(isPrivateAddress(ip), ip).toBe(false);
    }
  });
});
