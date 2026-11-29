import { passerelle } from './lib/client';

// Ces routes exigent la clé de PRODUCTION. Ce script ne fait que lire.
if (passerelle.keyEnvironment !== 'production') {
  console.error('Ce script exige une clé de production (la clé sandbox reçoit un 403).');
  process.exit(1);
}

// Toutes les pages, chargées à la demande.
for await (const tx of passerelle.transactions.list({
  status: 'SUCCEEDED', // MAJUSCULES pour /transactions
  environment: 'production',
  from: '2026-11-01',
  limit: 100,
})) {
  // amount est une chaîne décimale exacte ("1000.00") : ne la convertissez jamais en number.
  console.log(tx.reference, tx.amount, tx.currency, tx.merchantNetAmount);
}

const stats = await passerelle.transactions.stats({ environment: 'production' });
console.log('Volume encaissé :', stats.succeededVolume, '| net :', stats.netVolume);
