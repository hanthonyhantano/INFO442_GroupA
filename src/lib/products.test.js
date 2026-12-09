import { expect, it } from "vitest";
import { PRODUCTS, contentFor } from "./products";

it("provides different educational copy for every catalog cut, including live aliases", () => {
  const names = [...PRODUCTS.map(({ name }) => name), "Skirt steak"];
  const paragraphs = names.map((name) => contentFor(name.toUpperCase()).underrated);
  for (const paragraph of paragraphs) {
    expect(paragraph).toEqual(expect.any(String));
    expect(paragraph).not.toMatch(/lorem ipsum/i);
  }
  expect(new Set(paragraphs).size).toBe(names.length);
  expect(contentFor("Beef cheek").underrated).toBe(contentFor("Beef Cheeks").underrated);
  expect(contentFor("Cross-cut shank").underrated).toBe(contentFor("Beef Shank").underrated);
});

it("uses cut guide notes for a new named listing and omits empty placeholder copy", () => {
  expect(contentFor("Rancher's roast", "Chuck").underrated).toContain("shoulder");
  expect(contentFor("Rancher's roast").underrated).toBeNull();
});
