import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  console.log('Starting Database Seed (zydus-workorder-api)...');

  const storesToSeed = [
    { storeCode: 'CS', storeName: 'Central Store', sequence: 1 },
    { storeCode: 'BIO', storeName: 'Bio-Medical', sequence: 2 },
    { storeCode: 'MKT', storeName: 'Marketing', sequence: 3 },
    { storeCode: 'ENG', storeName: 'Engineering & Maintenance', sequence: 4 },
    { storeCode: 'IT', storeName: 'Information & Technology', sequence: 5 },
    { storeCode: 'OT', storeName: 'OT', sequence: 6 },
    { storeCode: 'mrd', storeName: 'MRD', sequence: 7 },
    { storeCode: 'END', storeName: 'Endoscopy', sequence: 8 },
    { storeCode: 'BBK', storeName: 'Blood Bank', sequence: 9 },
    { storeCode: 'LAB', storeName: 'Laboratory', sequence: 10 },
    { storeCode: 'PHY', storeName: 'Pharmacy', sequence: 11 }
  ];

  for (const st of storesToSeed) {
    await prisma.store.upsert({
      where: { storeCode: st.storeCode },
      update: { storeName: st.storeName, sequence: st.sequence, status: 'Active' },
      create: { ...st, status: 'Active' }
    });
  }

  // Only billingAddress & signatoryName live locally; site name, image & code come dynamically from ZydusApp (mst_sites)
  const sitesToSeed = [
    {
      siteId: 2,
      mstId: 1,
      billingAddress: 'M/S. Zydus Hospitals & Healthcare Research Pvt.Ltd. Plot No.232, Zydus Hospitals Road(Hebatpur),Nr.Sola Bridge,S.G.Highway, Thaltej, Ahmedabad - 380054.',
      signatoryName: 'For, Zydus Hospitals & Healthcare Research Pvt. Ltd.'
    },
    {
      siteId: 3,
      mstId: null,
      billingAddress: 'M/S. Zydus Hospitals & Healthcare Research Pvt.Ltd. Plot No.221/222, Zydus Hospitals Road(Hebatpur), Thaltej, Ahmedabad - 380054.',
      signatoryName: 'For, Zydus Hospitals & Healthcare Research Pvt. Ltd.'
    },
    {
      siteId: 14,
      mstId: 2,
      billingAddress: '',
      signatoryName: 'For, Zydus Hospitals & Healthcare Research Pvt. Ltd.'
    },
    {
      siteId: 2567859,
      mstId: 4,
      billingAddress: 'Zydus Sitapur Hospital (Unit of Ramanbhai Foundation), Final Plot no. 715/1 (Original Plot No. 715) of Draft Town Planning Scheme No. 3 of Sitapur, Tal: Mandal, Dist. Ahmedabad',
      signatoryName: 'For, Zydus Sitapur Hospital (Unit of Ramanbhai Foundation).'
    },
    {
      siteId: 4,
      mstId: 3,
      billingAddress: 'M/S. Survey No. 432 & 436, Plot No. 79, TPS No.20, Shreeyukt, Nr.Akshar Chowk, Old Padra Road, Vadodara - 390020.',
      signatoryName: 'For, Zydus Hospitals & Healthcare Research Pvt. Ltd.'
    },
    {
      siteId: 5,
      mstId: 5,
      billingAddress: 'M/S. Zydus Hospitals & Healthcare Research Pvt.Ltd. Plot No.221/222, Zydus Hospitals Road(Hebatpur), Thaltej, Ahmedabad - 380054.',
      signatoryName: 'For, Zydus Hospitals & Healthcare Research Pvt. Ltd.'
    },
    {
      siteId: 100,
      mstId: null,
      billingAddress: 'Plot No.56/2, Survey No.379/2, TP Scheme No.28, Moje Vesu, Taluka Majura, Surat - 395007',
      signatoryName: 'For, Zydus Hospitals & Healthcare Research Pvt. Ltd.'
    }
  ];

  for (const s of sitesToSeed) {
    await prisma.site.upsert({
      where: { siteId: s.siteId },
      update: {
        mstId: s.mstId,
        billingAddress: s.billingAddress,
        signatoryName: s.signatoryName
      },
      create: s
    });
  }

  await prisma.$executeRawUnsafe(`SELECT setval(pg_get_serial_sequence('stores', 'id'), COALESCE((SELECT MAX(id) FROM stores), 1))`);

  console.log(`Seed complete -> stores: ${storesToSeed.length}, sites: ${sitesToSeed.length}`);
}

main()
  .catch((e) => {
    console.error('Seed Error:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
