import { describe, expect, it } from "vitest";
import { formatBRL, formatDate, parseBRLToCents } from "./format";

describe("formatBRL", () => {
  it("formata centavos em reais", () => {
    expect(formatBRL(10500)).toContain("105,00");
    expect(formatBRL(500)).toContain("5,00");
    expect(formatBRL(0)).toContain("0,00");
  });
});

describe("parseBRLToCents", () => {
  it("converte texto em centavos", () => {
    expect(parseBRLToCents("5,00")).toBe(500);
    expect(parseBRLToCents("R$ 105,00")).toBe(10500);
    expect(parseBRLToCents("90")).toBe(9000);
  });
});

describe("formatDate", () => {
  it("formata em DD/MM/AAAA", () => {
    expect(formatDate(new Date("2026-12-09T12:00:00-03:00"))).toBe("09/12/2026");
  });
});
