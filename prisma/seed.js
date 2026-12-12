import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  console.log('Starting Database Seed (zydus-workorder-api)...');

  const defaultRoles = [
    { roleCode: 'USER', roleName: 'Standard User', description: 'Standard user with site-level Work Order & GRN operations' },
    { roleCode: 'INCHARGE', roleName: 'Department Incharge', description: 'Department/Store incharge' },
    { roleCode: 'ADMIN', roleName: 'Admin', description: 'Site administrator with approval access' },
    { roleCode: 'SUPER_ADMIN', roleName: 'Super Administrator', description: 'Full system access across all sites and approved cancellations' }
  ];

  for (const r of defaultRoles) {
    await prisma.role.upsert({
      where: { roleCode: r.roleCode },
      update: { roleName: r.roleName, description: r.description },
      create: r
    });
  }

  const salt = await bcrypt.genSalt(10);
  const adminPassword = await bcrypt.hash('superadmin123', salt);

  const superAdmin = await prisma.user.upsert({
    where: { username: 'superadmin' },
    update: { role: 'SUPER_ADMIN', canCancelApproved: true },
    create: {
      username: 'superadmin',
      name: 'Super Admin',
      email: 'superadmin@zydushospitals.com',
      password: adminPassword,
      role: 'SUPER_ADMIN',
      status: 'active',
      rights: '1',
      canCancelApproved: true
    }
  });

  await prisma.user.updateMany({
    where: {
      OR: [
        { username: { in: ['12212007', '12308014', '10000365'] } },
        { role: 'SUPER_ADMIN' }
      ]
    },
    data: { canCancelApproved: true }
  });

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

  const sitesToSeed = [
    {
      siteId: 2,
      siteName: 'Ahmedabad',
      siteCode: 'AHM',
      headerImage: 'ZAH_header.png',
      billingAddress: 'M/S. Zydus Hospitals & Healthcare Research Pvt.Ltd. Plot No.232, Zydus Hospitals Road(Hebatpur),Nr.Sola Bridge,S.G.Highway, Thaltej, Ahmedabad - 380054.',
      signatoryName: 'For, Zydus Hospitals & Healthcare Research Pvt. Ltd.',
      status: 'Active'
    },
    {
      siteId: 3,
      siteName: 'Columbia Asia',
      siteCode: 'AHM/CA',
      headerImage: 'ZAH_header.png',
      billingAddress: 'M/S. Zydus Hospitals & Healthcare Research Pvt.Ltd. Plot No.221/222, Zydus Hospitals Road(Hebatpur), Thaltej, Ahmedabad - 380054.',
      signatoryName: 'For, Zydus Hospitals & Healthcare Research Pvt. Ltd.',
      status: 'Active'
    },
    {
      siteId: 14,
      siteName: 'Anand',
      siteCode: 'AND',
      headerImage: 'ZAN_header.png',
      billingAddress: '',
      signatoryName: 'For, Zydus Hospitals & Healthcare Research Pvt. Ltd.',
      status: 'Active'
    },
    {
      siteId: 2567859,
      siteName: 'Sitapur Hospital',
      siteCode: 'ZSH',
      headerImage: 'ZSH_header.png',
      billingAddress: 'Zydus Sitapur Hospital (Unit of Ramanbhai Foundation), Final Plot no. 715/1 (Original Plot No. 715) of Draft Town Planning Scheme No. 3 of Sitapur, Tal: Mandal, Dist. Ahmedabad',
      signatoryName: 'For, Zydus Sitapur Hospital (Unit of Ramanbhai Foundation).',
      status: 'Active'
    },
    {
      siteId: 4,
      siteName: 'Vadodara',
      siteCode: 'VAD',
      headerImage: 'ZVH_header.png',
      billingAddress: 'M/S. Survey No. 432 & 436, Plot No. 79, TPS No.20, Shreeyukt, Nr.Akshar Chowk, Old Padra Road, Vadodara - 390020.',
      signatoryName: 'For, Zydus Hospitals & Healthcare Research Pvt. Ltd.',
      status: 'Active'
    },
    {
      siteId: 5,
      siteName: 'Cancer Hospital',
      siteCode: 'AHM/ZCH',
      headerImage: 'ZCH_header.png',
      billingAddress: 'M/S. Zydus Hospitals & Healthcare Research Pvt.Ltd. Plot No.221/222, Zydus Hospitals Road(Hebatpur), Thaltej, Ahmedabad - 380054.',
      signatoryName: 'For, Zydus Hospitals & Healthcare Research Pvt. Ltd.',
      status: 'Active'
    },
    {
      siteId: 100,
      siteName: 'SURAT HOSPITAL',
      siteCode: 'ZHSU',
      headerImage: 'ZHSU_header.png',
      billingAddress: 'Plot No.56/2, Survey No.379/2, TP Scheme No.28, Moje Vesu, Taluka Majura, Surat - 395007',
      signatoryName: 'For, Zydus Hospitals & Healthcare Research Pvt. Ltd.',
      status: 'Active'
    }
  ];

  for (const s of sitesToSeed) {
    await prisma.site.upsert({
      where: { siteId: s.siteId },
      update: {
        siteName: s.siteName,
        siteCode: s.siteCode,
        headerImage: s.headerImage,
        billingAddress: s.billingAddress,
        signatoryName: s.signatoryName,
        status: s.status
      },
      create: s
    });
  }

  await prisma.$executeRawUnsafe(`SELECT setval(pg_get_serial_sequence('stores', 'id'), COALESCE((SELECT MAX(id) FROM stores), 1))`);
  await prisma.$executeRawUnsafe(`SELECT setval(pg_get_serial_sequence('site', 'id'), COALESCE((SELECT MAX(id) FROM site), 1))`);

  console.log(`Seed complete -> superadmin: ${superAdmin.username}, roles: ${defaultRoles.length}, stores: ${storesToSeed.length}, sites: ${sitesToSeed.length}`);
}

main()
  .catch((e) => {
    console.error('Seed Error:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
