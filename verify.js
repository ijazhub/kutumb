// Verify: file -> S3 -> DB row -> SQS job, and results -> DB tables.
// AWS SDK clients and pg are stubbed; everything else is the real code path.
const path = require('path');
const calls = { s3: [], sqs: [], inserts: [] };
let rxStatus = 'processing';

require.cache[require.resolve('./src/config/aws.js')] = {
  id:'aws', filename:'aws', loaded:true,
  exports: {
    s3Client: { send: async (c) => { calls.s3.push(c.input); return {}; } },
    sqsClient: { send: async (c) => { calls.sqs.push(c.input); return {}; } },
  },
};

function q(text, params) {
  const sql = text.replace(/\s+/g,' ').trim();
  if (sql.startsWith('SELECT id FROM members')) return { rows:[{id:params[0]}], rowCount:1 };
  if (sql.startsWith('INSERT INTO prescriptions'))
    return { rows:[{id:'rx-1', status:'processing', uploaded_at:new Date()}], rowCount:1 };
  if (sql.startsWith('SELECT id, member_id, status FROM prescriptions'))
    return { rows:[{id:'rx-1', member_id:'m-1', status:rxStatus}], rowCount:1 };
  const m = sql.match(/INSERT INTO (\w+)/);
  if (m) calls.inserts.push(m[1]);
  if (sql.includes("SET status = 'completed'")) rxStatus = 'completed';
  return { rows:[], rowCount:0 };
}
require.cache[require.resolve('./src/config/db.js')] = {
  id:'db', filename:'db', loaded:true,
  exports: {
    pool:{end:async()=>{},on:()=>{}},
    query: async (t,p) => q(t,p),
    withTransaction: async (fn) => fn({ query: async (t,p) => q(t,p) }),
  },
};

const svc = require('./src/services/prescription.service');
let fails = 0;
const check = (l,c,e) => { console.log(`${c?'  PASS':'  FAIL'}  ${l}${e?'  '+e:''}`); if(!c) fails++; };

(async () => {
  const file = { originalname:'my rx!.png', mimetype:'image/png', size:1234, buffer:Buffer.from('x') };
  const r = await svc.uploadPrescription(file, 'm-1');

  check('S3 PutObject issued', calls.s3.length === 1);
  check('  correct bucket', calls.s3[0]?.Bucket === 'test-bucket', calls.s3[0]?.Bucket);
  check('  key namespaced by member', /^prescriptions\/m-1\//.test(calls.s3[0]?.Key||''), calls.s3[0]?.Key);
  check('  filename sanitised', !/[ !]/.test(calls.s3[0]?.Key||''));
  check('SQS job sent after S3', calls.sqs.length === 1);
  const job = JSON.parse(calls.sqs[0]?.MessageBody || '{}');
  check('  job carries prescriptionId + s3Key + bucket',
    job.prescriptionId==='rx-1' && !!job.s3Key && job.s3Bucket==='test-bucket');
  check('  job went to the JOBS queue', (calls.sqs[0]?.QueueUrl||'').endsWith('/jobs'));
  check('upload returns processing status', r.status === 'processing');

  // results path
  await svc.saveExtractedResult({
    prescriptionId:'rx-1', status:'completed',
    extraction:{
      visitDate:'2026-08-07', doctorName:'Dr Iyer',
      medicines:[{name:'Metformin 500mg'},{name:'Atorvastatin 10mg'}],
      tests:[{name:'HbA1c'}],
      dietItems:[{title:'Low-carb diet'}],
      doctorNotes:[{detail:'Review in 2 weeks'}],
      diagnoses:[{title:'Type 2 diabetes'}],
    },
  });
  const c = (t) => calls.inserts.filter(x=>x===t).length;
  check('2 medicines written', c('medicines')===2, String(c('medicines')));
  check('1 test written', c('tests')===1, String(c('tests')));
  check('1 diet item written', c('diet_items')===1, String(c('diet_items')));
  check('1 doctor note written', c('doctor_notes')===1, String(c('doctor_notes')));
  check('1 diagnosis written', c('diagnoses')===1, String(c('diagnoses')));
  check('prescription flipped to completed', rxStatus === 'completed');

  // idempotency: SQS redelivery must not duplicate
  const before = calls.inserts.length;
  await svc.saveExtractedResult({ prescriptionId:'rx-1', status:'completed', extraction:{medicines:[{name:'X'}]} });
  check('redelivered message does not duplicate rows', calls.inserts.length === before);

  console.log(fails===0 ? '\nAll checks passed.' : `\n${fails} failed.`);
  process.exit(fails?1:0);
})();
