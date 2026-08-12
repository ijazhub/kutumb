const { query } = require('../config/db');

function ageFromDob(dob) {
  if (!dob) return null;
  const birth = new Date(dob);
  const now = new Date();
  let age = now.getFullYear() - birth.getFullYear();
  const m = now.getMonth() - birth.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < birth.getDate())) age -= 1;
  return age;
}

function shape(row) {
  return {
    id: row.id,
    name: row.name,
    relation: row.relation,
    age: ageFromDob(row.dob),
    dob: row.dob,
    bloodGroup: row.blood_group,
    allergies: row.allergies,
    avatarColor: row.avatar_color,
  };
}

async function listMembers() {
  const { rows } = await query(
    `SELECT id, name, relation, dob, blood_group, allergies, avatar_color
       FROM members
      ORDER BY (relation = 'self') DESC, dob NULLS LAST`
  );
  return rows.map(shape);
}

async function createMember({ name, relation, dob, bloodGroup, allergies, avatarColor }) {
  const { rows } = await query(
    `INSERT INTO members (name, relation, dob, blood_group, allergies, avatar_color)
     VALUES ($1,$2,$3,$4,$5,$6)
     RETURNING id, name, relation, dob, blood_group, allergies, avatar_color`,
    [name, relation || 'other', dob || null, bloodGroup || null, allergies || null,
     avatarColor || null]
  );
  return shape(rows[0]);
}

/** Everything the profile slide-out panel renders. */
async function getProfile(memberId) {
  const [member, diagnoses, medicines, tests] = await Promise.all([
    query(
      `SELECT id, name, relation, dob, blood_group, allergies, avatar_color
         FROM members WHERE id = $1`,
      [memberId]
    ),
    query(
      `SELECT title, since_date, doctor_name, notes
         FROM diagnoses WHERE member_id = $1 AND is_active = true
        ORDER BY since_date DESC NULLS LAST`,
      [memberId]
    ),
    query(
      `SELECT name, dosage, instructions, refill_due_date
         FROM medicines WHERE member_id = $1 AND is_active = true
        ORDER BY created_at DESC`,
      [memberId]
    ),
    query(
      `SELECT name, instructions, due_date, status, result
         FROM tests WHERE member_id = $1
        ORDER BY due_date DESC NULLS LAST LIMIT 10`,
      [memberId]
    ),
  ]);

  if (member.rows.length === 0) {
    const err = new Error('Family member not found');
    err.status = 404;
    throw err;
  }

  return {
    ...shape(member.rows[0]),
    diagnoses: diagnoses.rows.map((d) => ({
      title: d.title, since: d.since_date, doctor: d.doctor_name, notes: d.notes,
    })),
    medicines: medicines.rows.map((m) => ({
      name: m.name,
      dosage: [m.dosage, m.instructions].filter(Boolean).join(', '),
      refillDue: m.refill_due_date,
    })),
    tests: tests.rows.map((t) => ({
      name: t.name, status: t.status, dueDate: t.due_date, result: t.result,
    })),
  };
}

/** Stat cards, the four tab-cards, and the history timeline. */
async function getDashboard(memberId) {
  const [medicines, tests, diagnoses, notes, history, memberCount] = await Promise.all([
    query(
      `SELECT name, dosage, instructions, refill_due_date
         FROM medicines WHERE member_id = $1 AND is_active = true
        ORDER BY refill_due_date NULLS LAST`,
      [memberId]
    ),
    query(
      `SELECT name, instructions, due_date, status, result
         FROM tests WHERE member_id = $1
        ORDER BY (status = 'pending') DESC, due_date DESC NULLS LAST
        LIMIT 8`,
      [memberId]
    ),
    query(
      `SELECT title, since_date, doctor_name, notes
         FROM diagnoses WHERE member_id = $1 AND is_active = true
        ORDER BY since_date DESC NULLS LAST`,
      [memberId]
    ),
    query(
      `SELECT title, detail, created_at
         FROM doctor_notes WHERE member_id = $1
        ORDER BY created_at DESC LIMIT 1`,
      [memberId]
    ),
    query(
      `SELECT p.id, p.visit_date, p.uploaded_at, p.doctor_name,
              (SELECT count(*) FROM medicines m WHERE m.prescription_id = p.id) AS medicine_count,
              (SELECT count(*) FROM tests t WHERE t.prescription_id = p.id) AS test_count
         FROM prescriptions p
        WHERE p.member_id = $1 AND p.status = 'completed'
        ORDER BY COALESCE(p.visit_date, p.uploaded_at::date) DESC
        LIMIT 10`,
      [memberId]
    ),
    query('SELECT count(*)::int AS n FROM members'),
  ]);

  return {
    stats: {
      activeMedicines: medicines.rows.length,
      pendingTests: tests.rows.filter((t) => t.status === 'pending').length,
      currentConditions: diagnoses.rows.length,
      familyMembers: memberCount.rows[0].n,
    },
    medicines: medicines.rows.map((m) => ({
      name: m.name,
      detail: [m.dosage, m.instructions].filter(Boolean).join(' · '),
      refillDue: m.refill_due_date,
    })),
    tests: tests.rows.map((t) => ({
      name: t.name,
      detail: t.result
        ? `${t.instructions ? t.instructions + ' · ' : ''}result ${t.result}`
        : t.instructions,
      dueDate: t.due_date,
      status: t.status,
    })),
    diagnoses: diagnoses.rows.map((d) => ({
      title: d.title, since: d.since_date, doctor: d.doctor_name, notes: d.notes,
    })),
    latestNote: notes.rows[0]
      ? { title: notes.rows[0].title, detail: notes.rows[0].detail, at: notes.rows[0].created_at }
      : null,
    history: history.rows.map((h) => ({
      id: h.id,
      date: h.visit_date || h.uploaded_at,
      doctor: h.doctor_name,
      medicineCount: Number(h.medicine_count),
      testCount: Number(h.test_count),
    })),
  };
}

module.exports = { listMembers, createMember, getProfile, getDashboard };
