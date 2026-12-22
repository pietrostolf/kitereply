import { describe, expect, it } from "vitest";
import { dataBrasilia, ehAcaoDela, linkWhatsApp, ultimaAcaoDela, estagio, indicado, moraFora, sinais, temperatura, temSonho, type CrmResumo } from "@/lib/crm/calc";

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
  it("última ação conta só o que ela fez", () => {
    const tl = [
      { quando: "2026-12-10 09:00", fonte: "instagram_dm", tipo: "mensagem dela" },
      { quando: "2026-12-12 10:00", fonte: "kitereply", tipo: "clique no link da DM" },
      { quando: "2026-12-14 08:00", fonte: "kiwify", tipo: "pedido workshop dez: paid" },
      { quando: "2026-12-17 19:00", fonte: "instagram_dm", tipo: "mensagem da conta" },
      { quando: "2026-12-18 10:00", fonte: "kitereply", tipo: "DM automática" },
      { quando: "2026-12-19", fonte: "linkedin", tipo: "começou como Estilista @ X" },
    ];
    expect(ultimaAcaoDela(tl)).toBe("2026-12-12 10:00");
    expect(ultimaAcaoDela([{ quando: "2026-12-14", fonte: "kiwify", tipo: "pedido workshop dez: paid" }])).toBeNull();
    expect(ultimaAcaoDela([{ quando: "2026-12-16 06:47", fonte: "kiwify", tipo: "carrinho abandonado: Workshop" }])).toBe("2026-12-16 06:47");
  });
  it("WhatsApp põe o 55 em celular brasileiro sem DDI", () => {
    expect(linkWhatsApp("+55 (47) 99999-0000")).toBe("https://wa.me/5547999990000");
    expect(linkWhatsApp("(41) 99999-0000")).toBe("https://wa.me/5541999990000");
    expect(linkWhatsApp("041999990000")).toBe("https://wa.me/5541999990000");
    expect(linkWhatsApp("+1 514 555 0000")).toBe("https://wa.me/15145550000");
    expect(linkWhatsApp("123")).toBeNull();
  });
});

describe("fatos ditos pela pessoa", () => {
  it("sonho escrito na ficha conta como sonho", () => expect(temSonho({ nome: "x", grupos: [], comprou: [], sonho: "Morar em Paris" })).toBe(true));
  const base = { nome: "x", grupos: [], comprou: ["Workshop out"] };
  it("mora_fora vale mais que o país da cobrança", () => {
    expect(moraFora({ ...base, pais_kiwify: "br", mora_fora: true })).toBe(true);
    expect(moraFora({ ...base, pais_kiwify: "fr", mora_fora: false })).toBe(false);
  });
  it("WhatsApp dela e gravação aberta contam; enquete e presença não", () => {
    const ev = (fonte: string, tipo: string) => ({ quando: "2026-12-21", fonte, tipo });
    expect(ehAcaoDela(ev("whatsapp", "mensagem dela no grupo"))).toBe(true);
    expect(ehAcaoDela(ev("gravacao", "abriu a gravação do workshop"))).toBe(true);
    expect(ehAcaoDela(ev("whatsapp", "votou na enquete do grupo"))).toBe(false);
    expect(ehAcaoDela(ev("workshop", "participou do workshop ao vivo"))).toBe(false);
  });
});
