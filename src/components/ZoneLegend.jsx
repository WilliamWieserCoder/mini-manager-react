export function ZoneLegend({ className = "", division = "A" }) {
  if (division === "B") {
    return (
      <ul className={`zone-legend ${className}`.trim()} aria-label="Legenda das zonas da tabela da Série B">
        <li><i className="dot access" /> Acesso direto à Série A (1º–2º)</li>
        <li><i className="dot playoff" /> Playoff de acesso (3º–6º)</li>
        <li><i className="dot relegation" /> Z4 da Série B (17º–20º)</li>
      </ul>
    );
  }
  return (
    <ul className={`zone-legend ${className}`.trim()} aria-label="Legenda das zonas da tabela">
      <li><i className="dot champion" /> Campeão (1º)</li>
      <li><i className="dot libertadores" /> Libertadores (1º–5º)</li>
      <li><i className="dot pre" /> Pré-Libertadores (6º–7º)</li>
      <li><i className="dot sula" /> Sul-Americana (8º–13º)</li>
      <li><i className="dot relegation" /> Rebaixamento (17º–20º)</li>
    </ul>
  );
}
