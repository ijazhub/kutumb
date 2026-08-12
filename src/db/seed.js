/**
 * Seeds the Rao family from the design mockup so the frontend has real data on
 * first run. Idempotent — clears and rebuilds the seeded rows each time.
 *
 *   npm run seed
 */
const { pool, withTransaction } = require('../config/db');

const MEMBERS = [
  { key:'you',         name:'Aditi Rao',      relation:'self',        dob:'1992-04-18', blood:'B+', allergies:'None recorded', color:'var(--brand)' },
  { key:'spouse',      name:'Rohan Rao',      relation:'spouse',      dob:'1990-01-09', blood:'O+', allergies:'Penicillin',    color:'var(--amber)' },
  { key:'father',      name:'Suresh Rao',     relation:'parent',      dob:'1962-07-22', blood:'A+', allergies:'None recorded', color:'var(--steel)' },
  { key:'mother',      name:'Lakshmi Rao',    relation:'parent',      dob:'1965-11-03', blood:'B+', allergies:'Sulfa drugs',   color:'var(--brick)' },
  { key:'grandmother', name:'Saraswati Nair', relation:'grandparent', dob:'1940-02-14', blood:'O+', allergies:'None recorded', color:'#7E8C84' },
  { key:'son',         name:'Aryan Rao',      relation:'child',       dob:'2018-03-30', blood:'B+', allergies:'Peanuts',       color:'var(--steel)' },
  { key:'daughter',    name:'Myra Rao',       relation:'child',       dob:'2021-06-11', blood:'B+', allergies:'None recorded', color:'var(--brick)' },
];

const DIAGNOSES = {
  you: [
    { title:'Type 2 diabetes mellitus', since:'2024-03-01', doctor:'Dr Kavita Iyer', notes:'Managed with Metformin. HbA1c review scheduled for this month.' },
    { title:'Hyperlipidemia', since:'2025-01-01', doctor:'Dr Kavita Iyer', notes:'On Atorvastatin 10mg nightly. Stable on last lipid profile.' },
  ],
  spouse:      [{ title:'Seasonal allergic rhinitis', since:'2019-01-01', doctor:null, notes:null }],
  father:      [{ title:'Hypertension', since:'2015-01-01', doctor:null, notes:null }],
  mother:      [{ title:'Osteoarthritis, knees', since:'2021-01-01', doctor:null, notes:null }],
  grandmother: [
    { title:'Mild cognitive decline', since:'2023-01-01', doctor:null, notes:null },
    { title:'Hypertension', since:'2008-01-01', doctor:null, notes:null },
  ],
};

const MEDICINES = {
  you: [
    { name:'Metformin 500mg', dosage:'1-0-1', instructions:'after meals', refill:2 },
    { name:'Atorvastatin 10mg', dosage:'0-0-1', instructions:'at night', refill:18 },
    { name:'Vitamin D3 60,000 IU', dosage:'1 sachet', instructions:'once weekly, Sunday', refill:6 },
  ],
  spouse: [{ name:'Cetirizine 10mg', dosage:'0-0-1', instructions:'as needed', refill:30 }],
  father: [
    { name:'Amlodipine 5mg', dosage:'1-0-0', instructions:'morning', refill:12 },
    { name:'Aspirin 75mg', dosage:'1-0-0', instructions:'after breakfast', refill:12 },
  ],
  mother: [
    { name:'Calcium + D3', dosage:'1 tablet', instructions:'daily', refill:25 },
    { name:'Paracetamol 500mg', dosage:'SOS', instructions:'as needed for pain', refill:40 },
  ],
  grandmother: [
    { name:'Telmisartan 40mg', dosage:'1-0-0', instructions:'morning', refill:9 },
    { name:'Donepezil 5mg', dosage:'0-0-1', instructions:'at night', refill:9 },
  ],
};

const TESTS = {
  you: [
    { name:'HbA1c', instructions:'Ordered 2 Aug', due:5, status:'pending', result:null },
    { name:'Lipid profile', instructions:'Ordered 2 Aug', due:5, status:'pending', result:null },
    { name:'Vitamin D, 25-OH', instructions:null, due:-48, status:'reviewed', result:'22 ng/mL, low' },
  ],
  spouse:      [{ name:'Annual physical', instructions:null, due:-35, status:'completed', result:'All normal' }],
  father: [
    { name:'ECG', instructions:null, due:-58, status:'completed', result:'Normal' },
    { name:'Kidney function test', instructions:null, due:39, status:'pending', result:null },
  ],
  mother:      [{ name:'Bone density scan', instructions:null, due:-186, status:'completed', result:'Mild osteopenia' }],
  grandmother: [{ name:'Cognitive assessment', instructions:null, due:-111, status:'completed', result:'Stable' }],
  son:         [{ name:'Annual vaccination — Tdap booster', instructions:null, due:13, status:'pending', result:null }],
  daughter:    [{ name:'Growth check-up', instructions:null, due:-37, status:'completed', result:'On track' }],
};

function daysFromNow(n) {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
}

async function seed() {
  await withTransaction(async (client) => {
    // Cascades clear prescriptions and all the record tables.
    await client.query('DELETE FROM members');

    const ids = {};
    for (const m of MEMBERS) {
      const res = await client.query(
        `INSERT INTO members (name, relation, dob, blood_group, allergies, avatar_color)
         VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
        [m.name, m.relation, m.dob, m.blood, m.allergies, m.color]
      );
      ids[m.key] = res.rows[0].id;
    }

    // One completed prescription to hang the seeded records off.
    const rx = await client.query(
      `INSERT INTO prescriptions
         (member_id, s3_key, original_filename, mime_type, status, visit_date,
          doctor_name, clinic_name, processed_at)
       VALUES ($1,'seed/baseline.pdf','baseline.pdf','application/pdf','completed',
          $2,'Dr Kavita Iyer','Manipal Hospital, Old Airport Road, Bengaluru', now())
       RETURNING id`,
      [ids.you, daysFromNow(-5)]
    );
    const rxId = rx.rows[0].id;

    for (const [key, list] of Object.entries(DIAGNOSES)) {
      for (const d of list) {
        await client.query(
          `INSERT INTO diagnoses (member_id, title, since_date, doctor_name, notes, is_active)
           VALUES ($1,$2,$3,$4,$5,true)`,
          [ids[key], d.title, d.since, d.doctor, d.notes]
        );
      }
    }

    for (const [key, list] of Object.entries(MEDICINES)) {
      for (const m of list) {
        await client.query(
          `INSERT INTO medicines
             (prescription_id, member_id, name, dosage, instructions, confidence, is_active, refill_due_date)
           VALUES ($1,$2,$3,$4,$5,0.95,true,$6)`,
          [rxId, ids[key], m.name, m.dosage, m.instructions, daysFromNow(m.refill)]
        );
      }
    }

    for (const [key, list] of Object.entries(TESTS)) {
      for (const t of list) {
        await client.query(
          `INSERT INTO tests
             (prescription_id, member_id, name, instructions, due_date, status, result, confidence)
           VALUES ($1,$2,$3,$4,$5,$6,$7,0.96)`,
          [rxId, ids[key], t.name, t.instructions, daysFromNow(t.due), t.status, t.result]
        );
      }
    }

    await client.query(
      `INSERT INTO doctor_notes (prescription_id, member_id, title, detail, confidence)
       VALUES ($1,$2,'Doctor''s note, 2 Aug visit',
               'Advise low-carb diet, 30 min walk daily. Review after HbA1c results.',0.95)`,
      [rxId, ids.you]
    );

    await client.query(
      `INSERT INTO diet_items (prescription_id, member_id, title, detail, confidence)
       VALUES ($1,$2,'Low-carb diet','Reduce refined sugar',0.89),
              ($1,$2,'Daily walk','30 minutes / day',0.92)`,
      [rxId, ids.you]
    );

    console.log('Seeded the Rao family.');
  });
}

seed()
  .then(() => pool.end())
  .catch((err) => {
    console.error(err);
    pool.end();
    process.exit(1);
  });
