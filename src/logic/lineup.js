// Atualização 0.2 — escalação e formação (formato híbrido).
//
// O jogador escolhe a formação e o jogo monta automaticamente os 11
// melhores disponíveis para cada posição; depois ele pode trocar qualquer
// titular por um reserva do mesmo setor. Suspenso sai sozinho do 11 e o
// reserva entra. Os clubes da IA também têm formação (fixa por clube, para
// o pré-jogo ser uma leitura do duelo) e montam o 11 automático deles.
//
// Efeito de cada formação é pequeno e visível (ataque/defesa em xG, meio em
// pontos de posse), validado em simulação em massa: nenhuma formação é
// botão de vitória, favorito continua favorito e zebra continua possível.
import { teams as CLUBS } from "../data/teams.js";

// Setor de cada posição específica — a troca titular/reserva só acontece
// dentro do mesmo setor.
export const sectorOf = (pos) =>
  pos === "GOL" ? "GOL"
  : pos === "LD" || pos === "ZAG" || pos === "LE" || pos === "DEF" ? "DEF"
  : pos === "VOL" || pos === "MEI" ? "MEI"
  : "ATA";

export const SECTOR_LABELS = { GOL: "Goleiro", DEF: "Defesa", MEI: "Meio-campo", ATA: "Ataque" };

// Posições que podem ocupar cada vaga, em ordem de preferência. A vaga
// prefere sempre quem é da posição; só improvisa se o elenco não tiver
// ninguém disponível dela (ex.: terceiro zagueiro no 3-5-2, segundo
// atacante no 4-4-2).
const ACCEPTS = {
  GOL: ["GOL"],
  LD: ["LD", "ZAG", "LE", "VOL"],
  ZAG: ["ZAG", "LD", "LE", "VOL"],
  LE: ["LE", "ZAG", "LD", "VOL"],
  VOL: ["VOL", "MEI", "LD", "LE", "ZAG"],
  MEI: ["MEI", "VOL", "PON", "ATA"],
  PON: ["PON", "ATA", "MEI", "LD", "LE"],
  ATA: ["ATA", "PON", "MEI"],
  // Alas do 3-5-2: ponta que volta ou lateral que avança.
  ALA_D: ["PON", "LD", "MEI", "LE"],
  ALA_E: ["PON", "LE", "MEI", "LD"],
};

// Vaga: [chave, posição exibida, aceita?, setor da vaga]. O setor da vaga
// define quem pode entrar numa troca manual (mesmo setor do titular).
const slot = (key, pos, accepts = pos) => ({ key, pos, accepts, sector: sectorOf(pos === "ALA" ? "PON" : pos) });

export const FORMATIONS = [
  {
    id: "4-3-3", label: "4-3-3",
    desc: "Pontas abertos e pressão na frente: o esquema mais ofensivo, mas deixa espaço nas costas dos laterais.",
    attack: 0.05, defense: -0.03, midfield: 0,
    lines: [
      [slot("ata-e", "PON"), slot("ata-c", "ATA"), slot("ata-d", "PON")],
      [slot("mei-e", "MEI"), slot("vol", "VOL"), slot("mei-d", "MEI")],
      [slot("le", "LE"), slot("zag-e", "ZAG"), slot("zag-d", "ZAG"), slot("ld", "LD")],
      [slot("gol", "GOL")],
    ],
  },
  {
    id: "4-4-2", label: "4-4-2",
    desc: "Duas linhas de quatro e dupla de ataque: o mais equilibrado e seguro atrás, sem sobrar gente no meio.",
    attack: -0.01, defense: 0.04, midfield: 1,
    lines: [
      [slot("ata-e", "ATA"), slot("ata-d", "ATA")],
      [slot("mei-e", "MEI"), slot("vol-e", "VOL"), slot("vol-d", "VOL"), slot("mei-d", "MEI")],
      [slot("le", "LE"), slot("zag-e", "ZAG"), slot("zag-d", "ZAG"), slot("ld", "LD")],
      [slot("gol", "GOL")],
    ],
  },
  {
    id: "4-2-3-1", label: "4-2-3-1",
    desc: "Dois volantes protegendo a zaga e um meia de ligação atrás do centroavante: controle e equilíbrio.",
    attack: 0.01, defense: 0.02, midfield: 1.5,
    lines: [
      [slot("ata-c", "ATA")],
      [slot("pon-e", "PON"), slot("mei-c", "MEI"), slot("pon-d", "PON")],
      [slot("vol-e", "VOL"), slot("vol-d", "VOL")],
      [slot("le", "LE"), slot("zag-e", "ZAG"), slot("zag-d", "ZAG"), slot("ld", "LD")],
      [slot("gol", "GOL")],
    ],
  },
  {
    id: "3-5-2", label: "3-5-2",
    desc: "Três zagueiros e cinco no meio: ganha o meio-campo e a posse, mas perde largura no ataque.",
    attack: -0.01, defense: 0.03, midfield: 2.5,
    lines: [
      [slot("ata-e", "ATA"), slot("ata-d", "ATA")],
      [slot("ala-e", "ALA", "ALA_E"), slot("vol-e", "VOL"), slot("mei-c", "MEI"), slot("vol-d", "VOL"), slot("ala-d", "ALA", "ALA_D")],
      [slot("zag-e", "ZAG"), slot("zag-c", "ZAG"), slot("zag-d", "ZAG")],
      [slot("gol", "GOL")],
    ],
  },
];

export const formationById = (id) => FORMATIONS.find((f) => f.id === id) ?? FORMATIONS[0];

// Formação padrão de cada clube (a dos adversários da IA e a inicial do
// clube do jogador, inclusive em save antigo sem o campo). Distribuída
// igualmente entre os 20 clubes — neutralidade total, sem clube favorecido.
export function defaultFormationFor(clubId) {
  const index = CLUBS.findIndex((c) => c.id === clubId);
  return FORMATIONS[(index < 0 ? 0 : index) % FORMATIONS.length].id;
}

// Qualidade relativa de um jogador para montar o 11: titular do elenco na
// frente de reserva, e o peso (protagonismo) desempata dentro da posição.
const rankOf = (p) => (p.bench ? 0 : 100) + p.weight;

// Qualidade para o efeito esportivo de mexer no 11: trocar um titular por
// um reserva enfraquece um pouquinho o time (e promover um nome forte pode
// render um pouquinho), sempre com teto pequeno — ver lineupDeltaXg.
const qualityOf = (p) => (p.bench ? 0.82 : 1) + Math.min(p.weight, 12) * 0.02;

// Monta o 11 de um clube numa formação.
// - unavailable: nomes suspensos (fora do 11 e do banco, automaticamente).
// - overrides: { [slotKey]: nome } ou { [slotKey]: { in: nome, out: nome } }
//   com as trocas manuais do jogador. Quem sai numa troca (out) vai para o
//   banco e não reaparece sozinho em outra vaga do mesmo setor. Troca
//   inválida (suspenso, outro setor, nome que não existe, já escalado) é
//   ignorada e a vaga volta ao automático — o save nunca quebra o jogo.
// - Troca entre dois titulares (pedido do William: meia ↔ volante, ou
//   qualquer par dos 11): overrides nos dois slots com { in, out, swap: true }.
//   O marcador swap libera a regra de setor porque os dois já estão nos 11 —
//   só trocam de vaga/função, a formação não muda. benchOut preserva quem já
//   tinha saído numa troca anterior com o banco.
// Retorna { formation, starters: [{ slot, player }], bench: [player],
//           suspended: [player], deltaXg }.
// `bench` são os disponíveis que ficaram fora do 11 (banco da partida).
export function buildLineup(club, formationId, unavailable = [], overrides = {}) {
  const formation = formationById(formationId);
  const slots = formation.lines.flat();
  const out = new Set(unavailable ?? []);
  const suspended = club.players.filter((p) => out.has(p.name));
  const available = club.players.filter((p) => !out.has(p.name));
  // Se literalmente todo o elenco estiver suspenso, joga com quem tem
  // (mesma rede de segurança que já existia na simulação).
  const pool = available.length >= 11 ? available : club.players;

  const used = new Set();
  const chosen = new Map(); // slotKey -> player

  // Quem saiu numa troca manual fica no banco (não volta sozinho para
  // outra vaga), a menos que o jogador o escale manualmente em outra vaga.
  const manualIn = new Set(Object.values(overrides ?? {})
    .map((v) => (typeof v === "string" ? v : v?.in)).filter(Boolean));
  const swappedOut = new Set(Object.values(overrides ?? {})
    .flatMap((v) => (typeof v === "object" ? [v?.out, ...(v?.benchOut ?? [])] : []))
    .filter((name) => name && !manualIn.has(name)));
  const fillPool = pool.filter((p) => !swappedOut.has(p.name));

  // 1) Trocas manuais válidas primeiro.
  for (const s of slots) {
    const raw = overrides?.[s.key];
    const name = typeof raw === "string" ? raw : raw?.in;
    if (!name) continue;
    const player = pool.find((p) => p.name === name);
    if (!player || used.has(player.name)) continue;
    // Mesmo setor da vaga — ou posição que a vaga aceita (alas do 3-5-2
    // aceitam lateral, que é do setor de defesa). Exceção: troca entre dois
    // titulares (swap: true) vale entre quaisquer vagas dos 11.
    const isStarterSwap = typeof raw === "object" && raw?.swap === true;
    if (!isStarterSwap && sectorOf(player.pos) !== s.sector && !(ACCEPTS[s.accepts] ?? []).includes(player.pos)) continue;
    chosen.set(s.key, player);
    used.add(player.name);
  }

  const bestFor = (s, exactOnly) => {
    const accepts = ACCEPTS[s.accepts] ?? [s.pos];
    let best = null, bestScore = Infinity;
    for (const p of fillPool) {
      if (used.has(p.name)) continue;
      const pref = accepts.indexOf(p.pos);
      if (pref < 0) continue;
      if (exactOnly && pref > 0) continue;
      // Preferência de posição manda; dentro dela, o melhor disponível.
      const score = pref * 1000 - rankOf(p);
      if (score < bestScore) { bestScore = score; best = p; }
    }
    return best;
  };

  // 2) Vagas restantes: primeiro quem é da posição exata (para o volante
  //    não roubar o meia da vaga de meia), depois improviso por preferência.
  for (const exactOnly of [true, false]) {
    for (const s of slots) {
      if (chosen.has(s.key)) continue;
      const player = bestFor(s, exactOnly);
      if (player) { chosen.set(s.key, player); used.add(player.name); }
    }
  }
  // 3) Rede de segurança: qualquer disponível fecha o 11.
  for (const s of slots) {
    if (chosen.has(s.key)) continue;
    const player = fillPool.find((p) => !used.has(p.name))
      ?? pool.find((p) => !used.has(p.name));
    if (player) { chosen.set(s.key, player); used.add(player.name); }
  }

  const starters = slots
    .filter((s) => chosen.has(s.key))
    .map((s) => ({ slot: s, player: chosen.get(s.key) }));
  const bench = pool.filter((p) => !used.has(p.name));

  // Efeito de mexer no 11 automático: diferença de qualidade entre o 11
  // escolhido e o 11 que o jogo montaria sozinho, convertida em xG com
  // teto pequeno. Sem troca manual, o delta é zero.
  let deltaXg = 0;
  if (Object.keys(overrides ?? {}).length > 0) {
    const auto = buildLineup(club, formationId, unavailable, {});
    const autoQuality = auto.starters.reduce((sum, { player }) => sum + qualityOf(player), 0);
    const quality = starters.reduce((sum, { player }) => sum + qualityOf(player), 0);
    deltaXg = Math.max(-0.05, Math.min(0.05, (quality - autoQuality) * 0.12));
  }

  return { formation, starters, bench, suspended, deltaXg };
}

// Reservas que podem entrar numa vaga: disponíveis, fora do 11 e do mesmo
// setor da vaga. Ordenados do melhor para o pior.
export function swapOptions(lineup, slotKey) {
  const entry = lineup.starters.find(({ slot: s }) => s.key === slotKey);
  if (!entry) return [];
  const accepts = ACCEPTS[entry.slot.accepts] ?? [];
  return lineup.bench
    .filter((p) => sectorOf(p.pos) === entry.slot.sector || accepts.includes(p.pos))
    .sort((a, b) => rankOf(b) - rankOf(a));
}
