import { resolveScheme } from "../src/ThemeContext";
import { categoryStyles, palettes } from "../src/theme";

describe("resolveScheme", () => {
  it("uses the user's choice when they picked one", () => {
    expect(resolveScheme("light", "dark")).toBe("light");
    expect(resolveScheme("dark", "light")).toBe("dark");
  });
  it("follows the phone for 'system', dark when it doesn't say", () => {
    expect(resolveScheme("system", "light")).toBe("light");
    expect(resolveScheme("system", "dark")).toBe("dark");
    expect(resolveScheme("system", null)).toBe("dark");
  });
});

describe("palettes", () => {
  it("define the same colours in both themes", () => {
    expect(Object.keys(palettes.light).sort()).toEqual(Object.keys(palettes.dark).sort());
    expect(Object.keys(categoryStyles.light).sort()).toEqual(Object.keys(categoryStyles.dark).sort());
  });
});
