import { useState } from "react";

// Escudo oficial via URL pública (Wikimedia); se a imagem falhar, mostra
// um escudo desenhado com as cores e a sigla do clube.
export function Crest({ club, size = 34 }) {
  const [failed, setFailed] = useState(false);
  if (failed || !club.crest) {
    return (
      <span className="crest-fallback" style={{ width: size, height: size, background: club.color }} aria-label={`Escudo do ${club.name}`} title={club.name}>
        {club.short}
      </span>
    );
  }
  return (
    <img className="crest" src={club.crest} alt={`Escudo do ${club.name}`} title={club.name}
      width={size} height={size} loading="lazy" onError={() => setFailed(true)} />
  );
}
