import { describe, expect, it } from "vitest";
import { DEPLOYED_SITE, emailLinkOrigin, isLocalHost } from "./site-url";

describe("links inside emails", () => {
  it("knows addresses that only work on this computer or this network", () => {
    for (const h of ["localhost", "app.localhost", "127.0.0.1", "[::1]", "0.0.0.0", "192.168.1.20", "10.0.0.5", "172.20.3.4"]) {
      expect(isLocalHost(h)).toBe(true);
    }
    for (const h of ["faculty-depthub.netlify.app", "172.32.0.1", "8.8.8.8", "deploy-preview-3--faculty-depthub.netlify.app"]) {
      expect(isLocalHost(h)).toBe(false);
    }
  });

  it("sends people from a local dev server to the deployed site", () => {
    expect(emailLinkOrigin({ hostname: "localhost", origin: "http://localhost:8080" }, "")).toBe(DEPLOYED_SITE);
    expect(emailLinkOrigin({ hostname: "192.168.1.20", origin: "http://192.168.1.20:8080" }, "")).toBe(DEPLOYED_SITE);
    expect(emailLinkOrigin({ hostname: "localhost", origin: "http://localhost:8080" }, "http://localhost:8080")).toBe("http://localhost:8080");
  });

  it("keeps the live site's own address", () => {
    expect(emailLinkOrigin({ hostname: "faculty-depthub.netlify.app", origin: "https://faculty-depthub.netlify.app" }, "")).toBe("https://faculty-depthub.netlify.app");
    expect(emailLinkOrigin({ hostname: "other.netlify.app", origin: "https://other.netlify.app" }, "https://faculty-depthub.netlify.app")).toBe("https://other.netlify.app");
  });
});
