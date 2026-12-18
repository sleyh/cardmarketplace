import { createDb } from '../tests/db.ts'
const t = Date.now()
const db = await createDb()
console.log('migrations ok in', Date.now() - t, 'ms')
await db.close()
