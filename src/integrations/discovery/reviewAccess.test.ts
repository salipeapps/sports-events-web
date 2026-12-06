import { afterEach, describe, expect, it, vi } from "vitest";
import { getDiscoveryReviewAccess } from "./reviewAccess";
import { commandsEnabled } from "./commandApi";

vi.mock("server-only", () => ({}));
vi.mock("./commandApi", () => ({ commandsEnabled: vi.fn(() => false) }));
afterEach(() => vi.resetAllMocks());

describe("server-derived decision affordances", () => {
  it("keeps every write affordance closed while commands are disabled", () => {
    expect(getDiscoveryReviewAccess({ role: "admin", subject: "verified", displayName: "Admin" })).toMatchObject({
      canReject: true,
      rejectionEnabled: false,
      promotionEnabled: false,
    });
  });
  it("keeps reviewers from promotion regardless of the gates", () => {
    vi.mocked(commandsEnabled).mockReturnValue(true);
    expect(getDiscoveryReviewAccess({ role: "reviewer", subject: "verified", displayName: "Reviewer" })).toEqual({
      subject: "verified",
      canReject: true,
      canPromote: false,
      rejectionEnabled: true,
      promotionEnabled: true,
    });
  });
});
