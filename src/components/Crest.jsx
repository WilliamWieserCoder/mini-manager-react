import { useState } from "react";
import { CRESTS } from "../data/crests.js";

// Escudo original do clube (mapa em data/crests.js, Wikipédia/Wikimedia);
// nas telas grandes pede a thumbnail de 250px em vez da de 120px. Se a
// imagem falhar, mostra um escudo desenhado com as cores e a sigla.
export function Crest({ club, size = 34 }) {
  const [failed, setFailed] = useState(false);
  const crest = CRESTS[club.id] ?? club.crest;
  if (failed || !crest) {
    return (
      <span className="crest-fallback" style={{ width: size, height: size, background: club.color }} aria-label={`Escudo do ${club.name}`} title={club.name}>
        {club.short}
      </span>
    );
  }
  const src = size >= 56 ? crest.replace("/120px-", "/250px-") : crest;
  return (
    <img className="crest" src={src} alt={`Escudo do ${club.name}`} title={club.name}
      width={size} height={size} loading="lazy" decoding="async" onError={() => setFailed(true)} />
  );
}
