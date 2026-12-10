// Catálogo copiado LITERALMENTE dos enums da documentação da API
// (seção "Enums (catalog of valid IDs)"). A API não oferece endpoint de consulta
// de planos/pacotes; a documentação se declara a fonte da verdade.
// Não adicione, renomeie ou "corrija" IDs aqui sem confirmação do fornecedor.

export const PLANS = [
  { id: 2, name: 'Essencial 2 IPTV + 1 P2P' },
  { id: 5, name: 'Premium 1 IPTV + 2 Nexus' },
  { id: 10, name: 'Whot' },
  { id: 11, name: 'Ultra 1 Krator+' },
];

export const ADDONS = [
  { id: 7, name: 'Nexus' },
  { id: 8, name: 'IPTV e P2P' },
  { id: 9, name: 'Whot' },
  { id: 12, name: 'Krator' },
];

// Pacotes P2P (string, ObjectId de 24 hex).
// O item "5. Brasil + Portugal" aparece na documentação com o ID
// "69d5f7fdfd4fa0024094975" (23 caracteres), o que é inválido segundo a própria
// documentação. Fica marcado como indisponível até confirmação do fornecedor.
export const P2P_PACKAGES = [
  { group: 'Brasil', id: '64399dca5ea59e8a1de2b083', name: '1. Brasil' },
  { group: 'Brasil', id: '646d1492db22a7b1bc518941', name: '2. Brasil (+18)' },
  { group: 'Portugal', id: '64399ddfc8f60489be2e8fc5', name: '3. Portugal' },
  { group: 'Portugal', id: '646d14bc06e850b151d4675e', name: '4. Portugal (+18)' },
  { group: 'Brasil + Portugal', id: '69d5f7fdfd4fa0024094975', name: '5. Brasil + Portugal', unavailable: 'ID com 23 caracteres na documentação; aguardando confirmação do fornecedor' },
  { group: 'Uruguai', id: '64399df0871a4e89f97b8d81', name: '6. Uruguai' },
  { group: 'Uruguai', id: '646d14d85c2df2b15f760cd0', name: '7. Uruguai (+18)' },
  { group: 'República Dominicana', id: '64399dfde006f08959c23d8b', name: '8. República Dominicana' },
  { group: 'República Dominicana', id: '646d1539621370b23498049d', name: '9. República Dominicana (+18)' },
  { group: 'Argentina', id: '646d2b7b15c9b7b11598baef', name: '10. Argentina' },
  { group: 'Argentina', id: '646d1561529e92b20a646458', name: '11. Argentina (+18)' },
  { group: 'Venezuela', id: '6462a77d75d585b1541c8bdf', name: '12. Venezuela' },
  { group: 'Venezuela', id: '646d1551200bf0b16dba50d3', name: '13. Venezuela (+18)' },
  { group: 'Colômbia', id: '646d2e2d9f6176b1d5674101', name: '14. Colômbia' },
  { group: 'Colômbia', id: '64810270c89ed6a620de78fe', name: '15. Colômbia (+18)' },
  { group: 'Paraguai', id: '6480cee6556b165b7f3f7670', name: '16. Paraguai' },
  { group: 'Paraguai', id: '6480e279c03bd7a57debca30', name: '17. Paraguai (+18)' },
  { group: 'Peru', id: '647fc3ce3537090f240bc36b', name: '18. Peru' },
  { group: 'Peru', id: '6480dd39aad4065c2030c726', name: '19. Peru (+18)' },
  { group: 'México', id: '646d2e0615c9b7b11598baf0', name: '20. México' },
  { group: 'México', id: '648102b26e5c04a5b4bdae06', name: '21. México (+18)' },
  { group: 'Espanha', id: '646d2dd8c89a82b2081d51fe', name: '22. Espanha' },
  { group: 'Espanha', id: '648102cc21c828a59049927b', name: '23. Espanha (+18)' },
  { group: 'Estados Unidos', id: '646d2ce9d6c8ecb174517ec6', name: '24. Estados Unidos' },
  { group: 'Estados Unidos', id: '646d156d200bf0b16dba50d4', name: '25. Estados Unidos (+18)' },
  { group: 'Pacotes Especiais', id: '667a0f479ab1ca5452bf15ad', name: '26. Pacote Completo' },
  { group: 'Pacotes Especiais', id: '5da17892133a1d61888029aa', name: '27. Pacote Completo (+18)' },
  { group: 'Pacotes Especiais', id: '64681d659455040ee6ff4c52', name: '28. Câmeras (Play Store)' },
  { group: 'Pacotes Especiais', id: '64b9ce3689aaac1f86acb99b', name: '29. Vazio' },
];

export const IPTV_PACKAGES = [
  { group: 'Brasil', id: 30, name: '1. Brasil' },
  { group: 'Brasil', id: 70, name: '2. Brasil (+18)' },
  { group: 'Brasil', id: 101, name: '101. Brasil s/ 4K' },
  { group: 'Brasil', id: 102, name: '102. Brasil s/ 4K (+18)' },
  { group: 'Brasil', id: 104, name: '103. Brasil s/ Cinema' },
  { group: 'Brasil', id: 105, name: '104. Brasil s/ Cinema (+18)' },
  { group: 'Brasil', id: 108, name: '996. Brasil (s/ jogos e s/ adultos)' },
  { group: 'Brasil', id: 97, name: '29. Brasil + Canais Inter' },
  { group: 'Brasil', id: 96, name: '30. Brasil + Canais Inter (+18)' },
  { group: 'Portugal', id: 98, name: '33. Portugal' },
  { group: 'Portugal', id: 99, name: '34. Portugal (+18)' },
  { group: 'Portugal', id: 33, name: '3. Portugal + Brasil' },
  { group: 'Portugal', id: 84, name: '4. Portugal + Brasil (+18)' },
  { group: 'Uruguai', id: 48, name: '5. Uruguai' },
  { group: 'Uruguai', id: 73, name: '6. Uruguai (+18)' },
  { group: 'República Dominicana', id: 36, name: '7. República Dominicana' },
  { group: 'República Dominicana', id: 78, name: '8. República Dominicana (+18)' },
  { group: 'Argentina', id: 42, name: '9. Argentina' },
  { group: 'Argentina', id: 79, name: '10. Argentina (+18)' },
  { group: 'Venezuela', id: 53, name: '11. Venezuela' },
  { group: 'Venezuela', id: 75, name: '12. Venezuela (+18)' },
  { group: 'Colômbia', id: 56, name: '13. Colômbia' },
  { group: 'Colômbia', id: 81, name: '14. Colômbia (+18)' },
  { group: 'Bolívia', id: 106, name: '15. Bolivia' },
  { group: 'Bolívia', id: 107, name: '16. Bolivia (+18)' },
  { group: 'Paraguai', id: 47, name: '17. Paraguai' },
  { group: 'Paraguai', id: 77, name: '18. Paraguai (+18)' },
  { group: 'Peru', id: 92, name: '19. Peru' },
  { group: 'Peru', id: 93, name: '20. Peru (+18)' },
  { group: 'México', id: 41, name: '21. México' },
  { group: 'México', id: 76, name: '22. México (+18)' },
  { group: 'Espanha', id: 62, name: '23. Espanha' },
  { group: 'Espanha', id: 80, name: '24. Espanha (+18)' },
  { group: 'Estados Unidos', id: 65, name: '25. Estados Unidos' },
  { group: 'Estados Unidos', id: 83, name: '26. Estados Unidos (+18)' },
  { group: 'Cuba', id: 87, name: '27. Cuba' },
  { group: 'Cuba', id: 94, name: '28. Cuba (+18)' },
  { group: 'Pacotes Regionais', id: 68, name: '31. Latinos' },
  { group: 'Pacotes Regionais', id: 74, name: '32. Latinos (+18)' },
  { group: 'Pacotes Regionais', id: 109, name: 'Internacional - Reestream' },
  { group: 'Pacotes Especiais', id: 69, name: '99. Completo' },
  { group: 'Pacotes Especiais', id: 95, name: '100. Completo (+18)' },
  { group: 'Pacotes Especiais', id: 111, name: '1001. Lite' },
  { group: 'Pacotes Especiais', id: 71, name: '999. Câmeras (Play Store)' },
  { group: 'Pacotes Especiais', id: 103, name: '1000. Sem Conteúdo' },
];

export const KRATOR_PACKAGES = [{ id: '1', name: 'Pacote Completo' }];
export const NEXUS_PACKAGES = [{ id: 1, name: 'Pacote Completo' }];

const planIds = new Set(PLANS.map((p) => p.id));
const addonIds = new Set(ADDONS.map((a) => a.id));
const p2pIds = new Set(P2P_PACKAGES.filter((p) => !p.unavailable).map((p) => p.id));
const iptvIds = new Set(IPTV_PACKAGES.map((p) => p.id));
const kratorIds = new Set(KRATOR_PACKAGES.map((p) => p.id));

export const isValidPlan = (id) => planIds.has(id);
export const isValidAddon = (id) => addonIds.has(id);
export const isValidP2P = (id) => p2pIds.has(id);
export const isValidIPTV = (id) => iptvIds.has(id);
export const isValidKrator = (id) => kratorIds.has(id);

export const planName = (id) => PLANS.find((p) => p.id === id)?.name ?? null;
export const iptvName = (id) => IPTV_PACKAGES.find((p) => p.id === id)?.name ?? null;
export const p2pName = (id) => P2P_PACKAGES.find((p) => p.id === id)?.name ?? null;

// ---------- Pacotes COMBINADOS (um nome -> IPTV + P2P do mesmo país/variante) ----------
// O cliente escolhe UM pacote pelo nome e o sistema troca os DOIS (IPTV e P2P) de uma
// vez. IMPORTANTE: na API do fornecedor cada linha tem UM pacote IPTV + UM pacote P2P
// (só "addons" é lista). Por isso o cliente escolhe um pacote por vez; "Todos os
// pacotes (Completo)" é o pacote que já inclui tudo. Lista curada à mão (com os IDs do
// catálogo acima) para garantir que IPTV e P2P sempre batem — sem krator+, whot e nexus
// (serviços à parte) e sem os pacotes técnicos (vazio, câmeras, sem conteúdo).
const stripNum = (s) => String(s || '').replace(/^\s*\d+\.\s*/, '').trim();
export const COMBINED_PACKAGES = [
  // Todos os pacotes inclusos (vem primeiro: é o "tudo liberado").
  { key: 'completo', name: 'Todos os pacotes (Completo)', group: 'Todos os pacotes', iptv: 69, p2p: '667a0f479ab1ca5452bf15ad' },
  { key: 'completo-18', name: 'Todos os pacotes (Completo) + Adultos', group: 'Todos os pacotes', iptv: 95, p2p: '5da17892133a1d61888029aa' },
  // Brasil
  { key: 'brasil', name: 'Brasil', group: 'Brasil', iptv: 30, p2p: '64399dca5ea59e8a1de2b083' },
  { key: 'brasil-18', name: 'Brasil + Adultos', group: 'Brasil', iptv: 70, p2p: '646d1492db22a7b1bc518941' },
  // Portugal
  { key: 'portugal', name: 'Portugal', group: 'Portugal', iptv: 98, p2p: '64399ddfc8f60489be2e8fc5' },
  { key: 'portugal-18', name: 'Portugal + Adultos', group: 'Portugal', iptv: 99, p2p: '646d14bc06e850b151d4675e' },
  // Uruguai
  { key: 'uruguai', name: 'Uruguai', group: 'Uruguai', iptv: 48, p2p: '64399df0871a4e89f97b8d81' },
  { key: 'uruguai-18', name: 'Uruguai + Adultos', group: 'Uruguai', iptv: 73, p2p: '646d14d85c2df2b15f760cd0' },
  // República Dominicana
  { key: 'rep-dominicana', name: 'República Dominicana', group: 'República Dominicana', iptv: 36, p2p: '64399dfde006f08959c23d8b' },
  { key: 'rep-dominicana-18', name: 'República Dominicana + Adultos', group: 'República Dominicana', iptv: 78, p2p: '646d1539621370b23498049d' },
  // Argentina
  { key: 'argentina', name: 'Argentina', group: 'Argentina', iptv: 42, p2p: '646d2b7b15c9b7b11598baef' },
  { key: 'argentina-18', name: 'Argentina + Adultos', group: 'Argentina', iptv: 79, p2p: '646d1561529e92b20a646458' },
  // Venezuela
  { key: 'venezuela', name: 'Venezuela', group: 'Venezuela', iptv: 53, p2p: '6462a77d75d585b1541c8bdf' },
  { key: 'venezuela-18', name: 'Venezuela + Adultos', group: 'Venezuela', iptv: 75, p2p: '646d1551200bf0b16dba50d3' },
  // Colômbia
  { key: 'colombia', name: 'Colômbia', group: 'Colômbia', iptv: 56, p2p: '646d2e2d9f6176b1d5674101' },
  { key: 'colombia-18', name: 'Colômbia + Adultos', group: 'Colômbia', iptv: 81, p2p: '64810270c89ed6a620de78fe' },
  // Paraguai
  { key: 'paraguai', name: 'Paraguai', group: 'Paraguai', iptv: 47, p2p: '6480cee6556b165b7f3f7670' },
  { key: 'paraguai-18', name: 'Paraguai + Adultos', group: 'Paraguai', iptv: 77, p2p: '6480e279c03bd7a57debca30' },
  // Peru
  { key: 'peru', name: 'Peru', group: 'Peru', iptv: 92, p2p: '647fc3ce3537090f240bc36b' },
  { key: 'peru-18', name: 'Peru + Adultos', group: 'Peru', iptv: 93, p2p: '6480dd39aad4065c2030c726' },
  // México
  { key: 'mexico', name: 'México', group: 'México', iptv: 41, p2p: '646d2e0615c9b7b11598baf0' },
  { key: 'mexico-18', name: 'México + Adultos', group: 'México', iptv: 76, p2p: '648102b26e5c04a5b4bdae06' },
  // Espanha
  { key: 'espanha', name: 'Espanha', group: 'Espanha', iptv: 62, p2p: '646d2dd8c89a82b2081d51fe' },
  { key: 'espanha-18', name: 'Espanha + Adultos', group: 'Espanha', iptv: 80, p2p: '648102cc21c828a59049927b' },
  // Estados Unidos
  { key: 'eua', name: 'Estados Unidos', group: 'Estados Unidos', iptv: 65, p2p: '646d2ce9d6c8ecb174517ec6' },
  { key: 'eua-18', name: 'Estados Unidos + Adultos', group: 'Estados Unidos', iptv: 83, p2p: '646d156d200bf0b16dba50d4' },
];
export const combinedByKey = (key) => COMBINED_PACKAGES.find((c) => c.key === String(key || '').toLowerCase()) || null;
export const combinedByIptv = (id) => COMBINED_PACKAGES.find((c) => c.iptv === Number(id)) || null;
// Nome único do pacote atual do cliente (prioriza o combinado; senão cai no IPTV/P2P).
export const combinedName = (iptvId, p2pId) => {
  const c = combinedByIptv(iptvId);
  if (c) return c.name;
  return (iptvName(Number(iptvId)) ? stripNum(iptvName(Number(iptvId))) : null)
      || (p2pName(String(p2pId)) ? stripNum(p2pName(String(p2pId))) : null) || null;
};

export function catalogSnapshot() {
  return {
    source: 'Enums da documentação da API (não há endpoint de consulta de planos)',
    plans: PLANS,
    addons: ADDONS,
    p2pPackages: P2P_PACKAGES,
    iptvPackages: IPTV_PACKAGES,
    kratorPackages: KRATOR_PACKAGES,
    nexusPackages: NEXUS_PACKAGES,
  };
}
