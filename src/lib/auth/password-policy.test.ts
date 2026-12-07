import { describe, expect, it } from "vitest";
import { passwordProblem } from "./password-policy";

describe("passwordProblem", () => {
  it("refuse les mots de passe courts, courants ou répétés", () => {
    expect(passwordProblem("court1!")).toMatch(/Au moins 14/);
    expect(passwordProblem("azertyuiopazerty")).toBeTruthy();
  });
  it("refuse les mots de passe évidents", () => {
    expect(passwordProblem("aaaaaaaaaaaaaaaa")).toMatch(/répété/);
    expect(passwordProblem("1234567890123456")).toMatch(/suites/);
    expect(passwordProblem("lucas.lecoq@triaina.fr", { email: "lucas.lecoq@triaina.fr" })).toMatch(/e-mail/);
  });
  it("accepte une phrase de passe longue, même sans symbole", () => {
    expect(passwordProblem("le lac gele au petit matin de mars")).toBeNull();
  });
  it("accepte un mot de passe mélangé de 14 caractères", () => {
    expect(passwordProblem("Vx7-pTq2-mLz9ab")).toBeNull();
  });
  it("exige deux sortes de caractères en dessous de 20", () => {
    expect(passwordProblem("zqvxwjkpmbnlhfdt")).toMatch(/deux sortes/);
  });
});
