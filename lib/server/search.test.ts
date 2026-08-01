import { describe, expect, it } from "vitest";
import { rankLocalFacilities } from "./search";
import { SEATTLEU_WORKSPACE_ID } from "../workspaces";

describe("campus facility fallback search", () => {
  it.each([
    ["Lemuex", "Lemieux Library and McGoldrick Learning Commons"],
    ["Raisbek", "Raisbeck Performance Hall"],
    ["O Brien", "O'Brien Center"],
    ["Cornish playhaus", "Cornish Playhouse"]
  ])("resolves typo %s", (query, expectedName) => {
    expect(rankLocalFacilities(query, SEATTLEU_WORKSPACE_ID, 1)[0]?.name).toBe(expectedName);
  });

  it("does not leak facilities into the default workspace", () => {
    expect(rankLocalFacilities("Lemieux", "default")).toEqual([]);
  });

  it("does not invent a campus facility for an unrelated landmark", () => {
    expect(rankLocalFacilities("Flood water is rising near Cedar Bridge", SEATTLEU_WORKSPACE_ID)).toEqual([]);
  });
});
