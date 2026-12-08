const rawStr = "110-1026";
const alvoOS = rawStr.split('(')[0].trim().toUpperCase();
const alvoLimpo = alvoOS.replace(/[^A-Z0-9]/g, '');

console.log('rawStr:', rawStr);
console.log('alvoOS:', alvoOS);
console.log('alvoLimpo:', alvoLimpo);

// Simula lista de projetos que vem da Omie ou banco
const rows = [
  { codigo: '12345678', nome: '110-1026 (FORD CARGO)' },
  { codigo: '87654321', nome: 'CONSUMO INTERNO' },
  { codigo: '99999999', nome: '110-1026' }
];

let match = rows.find(p => {
  const nomeProj = (p.nome || '').trim().toUpperCase();
  const codProjStr = String(p.codigo || '').trim();
  const nomeProjLimpo = nomeProj.replace(/[^A-Z0-9]/g, '');

  return (
    nomeProj === alvoOS ||
    codProjStr === alvoOS ||
    (alvoLimpo && alvoLimpo.length >= 3 && nomeProjLimpo === alvoLimpo)
  );
});

console.log('Match 1.1:', match);

if (!match && alvoOS.length >= 4) {
  match = rows.find(p => {
    const nomeProj = (p.nome || '').trim().toUpperCase();
    return nomeProj.startsWith(alvoOS);
  });
}

console.log('Match 1.2:', match);

