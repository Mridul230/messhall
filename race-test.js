import axios from 'axios';

const TOKEN = process.env.TEST_TOKEN;
if (!TOKEN) throw new Error('Set TEST_TOKEN to a valid test account token');
const POOL_ID = 1; // update this to your fresh test pool's id

async function attemptBooking(studentId) {
  try {
    const res = await axios.post(
      'http://localhost:3001/bookings',
      { poolId: 3, studentIds: [studentId] },
      { headers: { Authorization: `Bearer ${TOKEN}` } }
    );
    console.log(`Student ${studentId}: SUCCESS (booking id ${res.data.id})`);
  } catch (err) {
    console.log(`Student ${studentId}: FAILED (${err.response?.data?.error})`);
  }
}


async function runTest() {
  await Promise.all([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((id) => attemptBooking(id)));
}

runTest();
