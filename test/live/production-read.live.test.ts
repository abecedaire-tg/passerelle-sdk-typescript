import { describe, expect, it } from 'vitest';
import { GATEWAY_CODES } from '../../src/core/validation';
import { hasProduction, productionClient } from './helpers/live';
import { array, report } from './helpers/shape';
import * as shapes from './helpers/shapes';

// Lectures seules avec la clé de production. Toute requête qui n'est pas un GET est refusée.
// Les listes sont limitées à l'environnement sandbox : aucune donnée réelle n'est lue.
describe.skipIf(!hasProduction)('API réelle, clé de production : lectures seules', () => {
  it('santé des partenaires : formes, et partenaires connus du SDK', async () => {
    const gateways = await productionClient().health.gateways();
    report('GatewayHealth[]', gateways, array(shapes.gatewayHealth));
    expect(gateways.length).toBeGreaterThan(0);
    for (const gateway of gateways) {
      expect(
        GATEWAY_CODES,
        'Nouveau partenaire : ajoutez-le à GATEWAY_CODES, sinon le filtre gatewayCode le refuse.',
      ).toContain(gateway.gatewayCode);
    }
  });

  it('profil marchand et solde : formes (aucune valeur n est affichée)', async () => {
    report('Merchant', await productionClient().merchants.retrieve(), shapes.merchant);
    report('MerchantBalance', await productionClient().merchants.retrieveBalance(), shapes.balance);
  });

  it('transactions : liste, filtre, page hors bornes, détail', async (ctx) => {
    const client = productionClient();
    const page = await client.transactions.list({ environment: 'sandbox', limit: 3 });
    report(
      'Liste de transactions',
      { items: page.data, total: page.total, page: page.page, limit: page.limit },
      shapes.envelope(shapes.transactionSummary),
    );

    const beyond = await client.transactions.list({ environment: 'sandbox', limit: 3, page: 9999 });
    expect(beyond.data).toHaveLength(0);

    const succeeded = await client.transactions.list({
      environment: 'sandbox',
      status: 'SUCCEEDED',
      limit: 2,
    });
    for (const item of succeeded.data) expect(item.status).toBe('SUCCEEDED');

    const first = page.data[0];
    if (first === undefined) return ctx.skip('Aucune transaction sandbox sur ce compte.');
    report(
      'Détail de transaction',
      await client.transactions.retrieve(first.reference),
      shapes.transactionDetail,
    );
  });

  it('statistiques : forme', async () => {
    const stats = await productionClient().transactions.stats({ environment: 'sandbox' });
    report('TransactionStats', stats, shapes.transactionStats);
  });

  it('règlements : enveloppe et éléments', async () => {
    const page = await productionClient().settlements.list();
    report(
      'Liste de règlements',
      { items: page.data, total: page.total, page: page.page, limit: page.limit },
      shapes.envelope(shapes.settlement),
    );
  });

  it('souscriptions : liste sans le détail des échéances', async () => {
    const page = await productionClient().subscriptions.list({ limit: 2 });
    report(
      'Liste de souscriptions',
      { items: page.data, total: page.total, page: page.page, limit: page.limit },
      shapes.envelope(shapes.subscription),
    );
    for (const item of page.data) expect('installments' in item).toBe(false);
  });
});
