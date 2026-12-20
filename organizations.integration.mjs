import assert from 'node:assert/strict';
import { io } from 'socket.io-client';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';

const base = process.env.TEST_API_URL;
assert.match(base || '', /^http:\/\/(localhost|127\.0\.0\.1):\d+$/, 'Use a disposable local server');
const password = randomUUID();
async function request(path, user, body, status = 200, method = body ? 'POST' : 'GET') {
  const r = await fetch(base + path, { method, headers: {
    'Content-Type': 'application/json', Authorization: 'Bearer ' + user?.token,
  }, body: body ? JSON.stringify(body) : undefined });
  if (status) assert.equal(r.status, status, path + ' got ' + r.status);
  if (!status) return r.status;
  return r.ok ? r.json() : null;
}
const account = { name:'Owner', email:'owner@example.test', password };
const keys = JSON.parse(process.env.TEST_OWNER_KEYS);
const create = organizationName => request('/organizations', null, {
  ...account, organizationName, approvalKey:keys[organizationName],
}, 201);
await request('/organizations',null,{...account,organizationName:'North'},403);
await request('/organizations',null,{...account,organizationName:'Wrong',approvalKey:keys.North},403);
await request('/organizations',null,{...account,email:'other@example.test',organizationName:'North',approvalKey:keys.North},403);
const a = await create('North');
const b = await create('South');
await request('/organizations',null,{...account,organizationName:'North',approvalKey:keys.North},409);
const old = a.student.organization.code;
await request('/admin/rotate-code',a,{password:'incorrect'},403);
const {code} = await request('/admin/rotate-code',a,{password});
assert.notEqual(old,code);
await request('/students/login',null,{...account,code:old},401);
await request('/students/signup',null,{...account,code:old},400);
const recovery = await request('/admin/recover',null,{...account,organizationName:'North'});
assert.equal(recovery.student.organization.code,code);

assert.notEqual(code, b.student.organization.code);
assert.equal((await request('/students/login', null, { ...account, code })).student.id, a.student.id);
await request('/students/login', null, { ...account, code: 'INVALID' }, 401);
const join = name => request('/students/signup', null, {
  name, password, email: name+'@example.test', code, role:'ADMIN', organizationId:1,
}, 201);
const [u,v,w,x] = await Promise.all(['one','two','three','four'].map(join));
assert.equal(u.student.role, 'STUDENT');
await request('/admin/rotate-code',u,{password},403);
await request('/admin/recover',null,{...account,email:'one@example.test',organizationName:'North'},401);
assert.equal(u.student.organization.code, undefined);
await request('/students/lookup?email=one@example.test', b, null, 404);
await request('/admin/bookings', u, null, 403);
await request('/batches', null, null, 401);
await request('/batches', u, {}, 403);
const connect = user => io(base, { auth:{token:user.token}, extraHeaders:{Origin:process.env.CORS_ORIGINS}, reconnection:false, timeout:5000 });
const sockets = [connect(u),connect(b)];
try {
  await Promise.all(sockets.map(s=>Promise.race([once(s,'connect'),once(s,'connect_error').then(([err])=>{throw err;})])));
  let north=0, south=0;
  sockets[0].on('poolUpdated',()=>north++);
  sockets[1].on('poolUpdated',()=>south++);
  const batch = await request('/batches', a, { date:'2030-01-01', startTime:'18:00', endTime:'19:00',
    pools:['BOYS','MIXED'].map(type=>({type,capacity:2})) },201);
  const [p,q] = batch.pools;
  await request('/pools',b,{batchId:batch.id,type:'GIRLS',capacity:10},404);
  assert.deepEqual(await request('/batches', b), []);
  assert.deepEqual(await request('/pools', b), []);
  const book = (who, pool, friends=[], status=0) => request('/bookings',who,{
    poolId:pool.id, studentIds:[who,...friends].map(person=>person.student.id),
  },status);
  await book(b,p,[],404);
  await book(u,p,[b],400);
  assert.deepEqual((await Promise.all([book(u,p,[v]),book(v,q,[u])])).sort(),[201,409]);
  const [booking] = await request('/bookings/me',u);
  const organizer = booking.organizerId === u.student.id ? u : v;
  const cancel = (who,status=0) => request('/bookings/'+booking.id+'/cancel',who,null,status,'PATCH');
  await cancel(b,404);
  await cancel(organizer===u?v:u,403);
  assert.deepEqual((await Promise.all([cancel(organizer),cancel(organizer)])).sort(),[200,400]);
  assert.deepEqual((await Promise.all([book(u,p,[v]),book(w,p,[x])])).sort(),[201,409]);
  assert.equal((await request('/pools',u)).reduce((sum,row)=>sum+row.remainingSeats,0),2);
  assert.deepEqual(await request('/admin/bookings',b),[]);
  assert.equal((await request('/admin/bookings',a)).length,2);
  await new Promise(resolve=>setTimeout(resolve,350));
  assert.equal(north,4);
  assert.equal(south,0);
  console.log('PASS organization boundaries, roles, duplicate emails, seats, cancellation, socket isolation');
} finally {
  sockets.forEach(s=>s.close());
}
