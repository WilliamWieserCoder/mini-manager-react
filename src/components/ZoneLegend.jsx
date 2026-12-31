export function ZoneLegend({ className = "", division = "A" }) {
  if (division === "B") {
    return (
      <ul className={`zone-legend ${className}`.trim()} aria-label="Legenda das zonas da tabela da Série B">
        <li><i className="dot access" /> Acesso direto à Série A (1º–2º)</li>
        <li><i className="dot playoff" /> Playoff de acesso (3º–6º)</li>
        <li><i className="dot relegation" /> Rebaixamento à Série C (17º–20º)</li>
      </ul>
    );
  }
  if (division === "C") {
    return (
      <ul className={`zone-legend ${className}`.trim()} aria-label="Legenda das zonas da tabela da Série C">
        <li><i className="dot access" /> Acesso à Série B (1º–4º)</li>
        <li><i className="dot playoff" /> Z4 da Série C (17º–20º, fica na C)</li>
      </ul>
    );
  }
  return (
    <ul className={`zone-legend ${className}`.trim()} aria-label="Legenda das zonas da tabela">
      <li><i className="dot champion" /> Campeão (1º)</li>
      <li><i className="dot libertadores" /> Libertadores (1º–6º)</li>
      <li><i className="dot sula" /> Sul-Americana (7º–12º)</li>
      <li><i className="dot relegation" /> Rebaixamento (17º–20º)</li>
    </ul>
  );
}
