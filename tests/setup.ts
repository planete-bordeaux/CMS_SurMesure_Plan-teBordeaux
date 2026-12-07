// `server-only` lève une erreur hors du bundler Next : on la neutralise pour les tests.
import { vi } from "vitest";

vi.mock("server-only", () => ({}));
