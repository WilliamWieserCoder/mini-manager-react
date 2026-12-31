// Atualização 0.2 — escalação e formação (formato híbrido).
//
// O jogador escolhe a formação e o jogo monta automaticamente os 11
// melhores disponíveis para cada posição; depois ele pode trocar qualquer
// titular por um reserva do mesmo setor. Suspenso sai sozinho do 11 e o
// reserva entra. Os clubes da IA também têm formação (repertório normal
// do clube, com a linha de cinco como postura situacional contra
// adversário superior — ver aiFormationFor) e montam o 11 automático.
//
// Efeito de cada formação é pequeno e visível (ataque/defesa em xG, meio em
// pontos de posse), validado em simulação em massa: nenhuma formação é
// botão de vitória, favorito continua favorito e zebra continua possível.
import { allTeams as CLUBS } from "../data/teams.js";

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
  {
    // Pedido do William em 30/12/2026: uma retranca de verdade, com
    // três zagueiros e dois laterais formando a linha de cinco atrás.
    // Diferente das alas do 3-5-2, os laterais aqui são vagas do setor
    // de defesa. O perfil é o mais defensivo do jogo: cria menos, sofre
    // menos e entrega a posse — útil para time fraco segurar resultado,
    // sem virar empate garantido.
    id: "5-3-2", label: "5-3-2",
    desc: "Cinco atrás, com três zagueiros e dois laterais: a retranca para segurar resultado, abrindo mão de posse e ataque.",
    attack: -0.06, defense: 0.08, midfield: -2,
    lines: [
      [slot("ata-e", "ATA"), slot("ata-d", "ATA")],
      [slot("vol-e", "VOL"), slot("mei-c", "MEI"), slot("vol-d", "VOL")],
      [slot("le", "LE"), slot("zag-e", "ZAG"), slot("zag-c", "ZAG"), slot("zag-d", "ZAG"), slot("ld", "LD")],
      [slot("gol", "GOL")],
    ],
  },
];

export const formationById = (id) => FORMATIONS.find((f) => f.id === id) ?? FORMATIONS[0];

// Formação normal de cada clube (a inicial do clube do jogador,
// inclusive em save antigo sem o campo, e o repertório propositivo da
// IA): as quatro formações originais, distribuídas como antes. A linha
// de cinco NÃO é padrão de ninguém — feedback do William em
// 30/12/2026: clube fraco de retranca contra clube fraco não faz
// sentido; a retranca é postura situacional da IA contra adversário
// superior (aiFormationFor, abaixo), e escolha livre do jogador.
export function defaultFormationFor(clubId) {
  const index = CLUBS.findIndex((c) => c.id === clubId);
  return FORMATIONS[(index < 0 ? 0 : index) % 4].id;
}

// Chance de a IA fechar a casinha no 5-3-2 numa partida, conforme a
// diferença de força base para o adversário (feedback do William em
// 30/12/2026: "se o time fraco vai jogar contra um time forte, aí sim
// ele pode adotar essa postura; fraco contra fraco não precisa ser
// retranca contra retranca"). Curva logística transparente, igual para
// os 40 clubes: contra igual ou inferior, retranca é exceção (~2–6%);
// a chance sobe com a superioridade do adversário e satura abaixo de
// 75% — nem contra gigante é certeza, para o pré-jogo seguir tendo
// leitura e surpresa. Fora de casa o clube fecha um pouco mais
// (diferença efetiva +1,5), em casa um pouco menos (−1,5). Clube forte
// quase nunca retranca, mas sem proibição artificial: a regra é a
// mesma para todos, só a diferença de força muda.
export function aiRetrancaChance(clubId, opponentId, isHome = true) {
  const club = CLUBS.find((c) => c.id === clubId);
  const opponent = CLUBS.find((c) => c.id === opponentId);
  if (!club || !opponent) return 0;
  const diff = opponent.strength - club.strength + (isHome ? -1.5 : 1.5);
  return 0.01 + 0.74 / (1 + Math.exp(-(diff - 8) / 3));
}

// Sorteio determinístico por partida (hash FNV-1a da semente): com a
// mesma semente, a escolha é sempre a mesma — é o que garante que a
// formação mostrada no pré-jogo é exatamente a que a IA usa no jogo,
// sem mudar a cada renderização. Sem semente (testes de balanceamento),
// sorteia de verdade.
function seededRoll(seed) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  // Mistura final para espalhar sementes parecidas (rodadas vizinhas).
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x45d9f3b);
  hash ^= hash >>> 16;
  return (hash >>> 0) / 4294967296;
}

// Formação da IA numa partida: 5-3-2 com a chance situacional acima;
// senão, a formação normal do repertório do clube.
export function aiFormationFor(clubId, opponentId, { seed = null, isHome = true } = {}) {
  const chance = aiRetrancaChance(clubId, opponentId, isHome);
  const roll = seed == null
    ? Math.random()
    : seededRoll(`${seed}|${clubId}|${opponentId}|${isHome ? "casa" : "fora"}`);
  return roll < chance ? "5-3-2" : defaultFormationFor(clubId);
}

// Qualidade relativa de um jogador para montar o 11: titular do elenco na
// frente de reserva, e o peso (protagonismo) desempata dentro da posição.
const rankOf = (p) => (p.bench ? 0 : 100) + p.weight;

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
//           suspended: [player] }.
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

  return { formation, starters, bench, suspended };
}

// Reservas que podem entrar numa vaga: disponíveis, fora do 11 e do mesmo
// setor da vaga. Ordenados por overall (0.4), do maior para o menor —
// escolher quem entra vira comparação direta do número exibido.
export function swapOptions(club, lineup, slotKey) {
  const entry = lineup.starters.find(({ slot: s }) => s.key === slotKey);
  if (!entry) return [];
  const accepts = ACCEPTS[entry.slot.accepts] ?? [];
  return lineup.bench
    .filter((p) => sectorOf(p.pos) === entry.slot.sector || accepts.includes(p.pos))
    .sort((a, b) => playerOverall(club, b) - playerOverall(club, a) || rankOf(b) - rankOf(a));
}

// Facilitador de troca por desgaste (pedido do William em 30/12/2026):
// titular "cansado" (mesmo limiar que a interface já sinaliza em laranja,
// 55%+) ganha um botão de um clique para descansar, entrando o reserva
// mais descansado DA POSIÇÃO EXATA da vaga (correção dele em 31/12/2026:
// pelo setor entrava lateral de zagueiro, volante de meia, ponta de
// centroavante — o time ficava uma bagunça; organização primeiro). A
// vaga de ala do 3-5-2 é de ponta, a posição natural dela. Sem reserva
// descansado da posição exata, devolve null e a interface explica em
// vez de improvisar. A troca manual continua livre pelo setor; a regra
// da posição exata é só deste facilitador automático. Para a troca valer
// a pena, quem entra precisa estar fora da faixa de cansado (< 55%) e
// pelo menos 30 pontos menos desgastado que quem sai — nunca trocar por
// alguém igualmente cansado. Empate de desgaste: entra o de maior
// overall. Suspenso/lesionado nem está no banco (buildLineup já os
// tira), então nunca é escolhido. A troca em si usa o mesmo override da
// troca manual: salva, mantém a formação e o overall do 11 recalcula na
// hora. Nada troca sem o clique.
export const REST_WEAR_THRESHOLD = 55;
export const exactPositionOfSlot = (slot) => (slot.pos === "ALA" ? "PON" : slot.pos);
export function restSwapCandidate(club, lineup, slotKey, wearByName = {}) {
  const entry = lineup.starters.find(({ slot: s }) => s.key === slotKey);
  if (!entry) return null;
  const starterWear = wearByName[entry.player.name] ?? 0;
  if (starterWear < REST_WEAR_THRESHOLD) return null;
  const exactPos = exactPositionOfSlot(entry.slot);
  const candidates = lineup.bench
    .filter((p) => p.pos === exactPos)
    .map((p) => ({ player: p, wear: wearByName[p.name] ?? 0 }))
    .filter(({ wear }) => wear < REST_WEAR_THRESHOLD && wear <= starterWear - 30)
    .sort((a, b) => a.wear - b.wear
      || playerOverall(club, b.player) - playerOverall(club, a.player));
  return candidates[0]?.player ?? null;
}

// ===== Atualização 0.4 — overall dos jogadores =====
//
// Ideia do William: se o time tem um overall, cada jogador tem o seu, e o
// número do time é a média dos 11 em campo. O overall nasce do que o jogo
// já sabe — força base do clube + papel no elenco (titular/reserva) +
// protagonismo (weight) comparado ao típico da posição naquele papel —
// com uma lista curta de exceções manuais para nomes que a fórmula não
// captura. A trava do equilíbrio: uma calibração por clube faz a média
// dos 11 de referência (11 automático, todo mundo disponível) bater com
// a força base do clube nas formações (desvio máximo de 0,5), para
// ninguém ganhar nem perder força de graça na virada para a 0.4.
// Overall é derivado dos dados do elenco: não entra no save, então
// temporada em andamento, histórico e trocas seguem intactos. Desgaste
// NÃO derruba o overall exibido (qualidade ≠ condição; o desgaste já tem
// exibição e efeito próprios da 0.3). Quem faz gol/assistência continua
// sendo o weight — overall não conta a estrela duas vezes.

// Weight típico de cada posição, [titular, reserva] (mediana dos elencos).
const TYPICAL_WEIGHT = {
  GOL: [1, 0.1], LD: [3, 2], ZAG: [2.4, 1.6], LE: [3, 1.7],
  VOL: [3.9, 2.5], MEI: [7.1, 4.5], PON: [8, 5.1], ATA: [10.1, 5.6],
};
// Recalibração de 30/12/2026 (pedido do William: "recalibrada em todos os
// times... achei bem desbalanceado" — Balbuena 81 acima de Carlos
// Vinícius 80, destaque do Grêmio na temporada). Causa: o weight é
// protagonismo em gol/assistência, não qualidade; a fórmula original
// pagava caro por ele justamente na defesa (ZAG valia 2 por ponto, numa
// faixa estreita de 2–3), então zagueiro/lateral acima do típico inflava
// e virava o maior overall de vários clubes, enquanto o atacante de
// destaque era achatado (ATA valia só 0,9). Correção na raiz, igual para
// os 20 clubes: coeficiente defensivo bem menor, ofensivo maior, um
// deslocamento pequeno por posição (destaque de ataque/meio fica acima
// da força base; defesa sólida fica na força base) e teto de
// protagonismo menor. Reserva: o protagonismo dele é comparado ao típico
// de reserva, então entra com desconto (×0,6) para reserva de ataque não
// encostar no titular só pelo weight.
const WEIGHT_COEF = { GOL: 0, LD: 0.6, ZAG: 0.5, LE: 0.6, VOL: 0.8, MEI: 1, PON: 1, ATA: 1.1 };
const POSITION_OFFSET = { GOL: -0.2, LD: -0.4, ZAG: -0.3, LE: -0.4, VOL: 0, MEI: 0.5, PON: 0.4, ATA: 0.6 };
// Exceções manuais (lista curta, revisável): nomes cuja importância a
// fórmula subestima. A trava da média continua valendo com elas. Na
// recalibração de 30/12/2026 os valores caíram (Neymar 6→3, Coutinho
// 3→1,5, Gabigol 2→1): a fórmula nova já levanta o destaque de ataque,
// então a exceção grande antiga estourava a régua dos outros clubes.
const OVERALL_EXCEPTIONS = {
  "santos:Neymar": 3,
  "santos:Philippe Coutinho": 1.5,
  "santos:Gabigol": 1,
  "cruzeiro:Cássio": 2,
  "flamengo:Arrascaeta": 1,
};

function rawOverall(club, player) {
  const typical = (TYPICAL_WEIGHT[player.pos] ?? [5, 3])[player.bench ? 1 : 0];
  const coef = WEIGHT_COEF[player.pos] ?? 0.9;
  let protagonismo = (player.weight - typical) * coef;
  if (player.bench) protagonismo *= 0.6;
  protagonismo = Math.max(-3, Math.min(3, protagonismo));
  let value = club.strength + (player.bench ? -2.3 : 0.5)
    + (POSITION_OFFSET[player.pos] ?? 0) + protagonismo
    + (OVERALL_EXCEPTIONS[`${club.id}:${player.name}`] ?? 0);
  // Goleiro reserva parte mais abaixo: é o posto com menos minutos do elenco.
  if (player.pos === "GOL" && player.bench) value -= 2;
  return value;
}

const calibrationCache = new Map();
function calibrationFor(club) {
  if (calibrationCache.has(club.id)) return calibrationCache.get(club.id);
  // A âncora continua nas quatro formações originais, para a entrada do
  // 5-3-2 mexer o mínimo possível nos overalls que o William já
  // conferiu; mas o desvio é conferido nas cinco formações, para a
  // média de referência da linha de cinco também respeitar a trava.
  const anchorXis = FORMATIONS.slice(0, 4).map(
    (f) => buildLineup(club, f.id, [], {}).starters.map(({ player }) => player),
  );
  const referenceXis = FORMATIONS.map(
    (f) => buildLineup(club, f.id, [], {}).starters.map(({ player }) => player),
  );
  const base = club.strength
    - anchorXis.flat().reduce((sum, p) => sum + rawOverall(club, p), 0) / (11 * anchorXis.length);
  // Procura o ajuste fino (passo de 0,001 — o passo antigo de 0,01
  // pulava intervalos estreitos de arredondamento) que minimiza o maior
  // desvio da média dos 11 de referência em relação à força base, nas
  // cinco formações; empate fica com o ajuste mais perto da âncora.
  // Determinístico: mesmo elenco, mesmo overall, em qualquer aparelho.
  let best = null;
  for (let offset = -1.2; offset <= 1.2001; offset += 0.001) {
    const calibration = base + offset;
    const overall = (p) => clampOverall(rawOverall(club, p) + calibration);
    const maxDeviation = Math.max(...referenceXis.map((xi) =>
      Math.abs(xi.reduce((sum, p) => sum + overall(p), 0) / 11 - club.strength)));
    const score = maxDeviation + Math.abs(offset) * 0.001;
    if (!best || score < best.score) best = { calibration, score };
  }
  calibrationCache.set(club.id, best.calibration);
  return best.calibration;
}

// Piso 40 (copas + Série C): clubes da C (força 48–59), convidados
// regionais e estrangeiros fracos precisam de overall abaixo de 55 para a
// média dos 11 acompanhar a força base. Nos 40 clubes atuais o menor
// overall é 56, então o piso novo não muda nenhum número já conferido.
const clampOverall = (value) => Math.max(40, Math.min(93, Math.round(value)));

// Overall inteiro do jogador, na mesma régua da força do clube.
export function playerOverall(club, player) {
  return clampOverall(rawOverall(club, player) + calibrationFor(club));
}

// Overall do time em campo: média simples dos jogadores dados (os 11).
export function playersOverall(club, players) {
  if (!players?.length) return club.strength;
  return players.reduce((sum, p) => sum + playerOverall(club, p), 0) / players.length;
}

export function lineupOverall(club, lineup) {
  return playersOverall(club, (lineup?.starters ?? []).map(({ player }) => player));
}

// Média dos 11 de referência (automático, sem desfalque) numa formação —
// é contra ela que a queda por desfalque é medida no pré-jogo.
export function referenceOverall(club, formationId) {
  return lineupOverall(club, buildLineup(club, formationId, [], {}));
}

