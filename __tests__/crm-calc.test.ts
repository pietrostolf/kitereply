import { describe, expect, it } from "vitest";
import { dataBrasilia, estagio, indicado, moraFora, sinais, temperatura, type CrmResumo } from "@/lib/crm/calc";

const base: CrmResumo = { nome: "Ana", grupos: ["workshop_dez_pago"], comprou: ["Workshop dez"] };

describe("crm calc", () => {
  it("estágio pela compra mais alta", () => {
    expect(estagio(base)).toBe("Workshop");
    expect(estagio({ ...base, comprou: ["Workshop out", "Fashion Career Journey"] })).toBe("Aluna");
    expect(estagio({ ...base, comprou: ["CONVERSA DE CARREIRA"] })).toBe("Consultoria");
    expect(estagio({ ...base, comprou: [] })).toBe("Lead");
  });
  it("mora fora pelo país do Kiwify ou LinkedIn confirmado", () => {
    expect(moraFora({ ...base, pais_kiwify: "br" })).toBe(false);
    expect(moraFora({ ...base, pais_kiwify: "ca" })).toBe(true);
    expect(moraFora({ ...base, linkedin_certeza: "confirmado", linkedin_local: "Paris, France" })).toBe(true);
    expect(moraFora({ ...base, linkedin_certeza: "provavel", linkedin_local: "Ireland" })).toBe(false);
    expect(moraFora({ ...base, linkedin_certeza: "confirmado", linkedin_local: "Federal District, Brazil" })).toBe(false);
  });
  it("produto indicado", () => {
    expect(indicado(base)).toBe("Journey");
    expect(indicado({ ...base, pais_kiwify: "us" })).toBe("Bootcamp");
    expect(indicado({ ...base, comprou: ["Fashion Career Journey"] })).toBe("Consultoria");
    expect(indicado({ ...base, dificuldades: ["Meu inglês"] })).toBe("English");
    expect(indicado({ ...base, comprou: [] })).toBe("Workshop");
  });
  it("sinais vão de 0 a 100", () => {
    expect(sinais({ ...base, comprou: [], grupos: [] })).toBe(0);
    expect(sinais({ ...base, n_cliques: 3, n_mensagens_dm: 5, n_comentarios: 1, segue_mnm: true, na_comunidade: true, grupos: ["carrinho"], cidade_dos_sonhos: "Paris" })).toBe(90);
  });
  it("temperatura e datas de Brasília", () => {
    const agora = new Date("2026-12-18T22:00:00Z");
    expect(dataBrasilia("2026-12-17 17:55")?.toISOString()).toBe("2026-12-17T20:55:00.000Z");
    expect(temperatura(dataBrasilia("2026-12-17 17:55"), agora)).toBe("quente");
    expect(temperatura(dataBrasilia("2026-11-30"), agora)).toBe("morna");
    expect(temperatura(dataBrasilia("2024-11"), agora)).toBe("fria");
    expect(temperatura(null, agora)).toBe("fria");
  });
});
